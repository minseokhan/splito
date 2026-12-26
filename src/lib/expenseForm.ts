// 인식 결과 → 작성 중 지출(draft) → save_expense payload. 원화는 넣지 않는다(서버가 확정, ADR-006).
import { addDays } from './calendar';
import { toCategory, type CategoryCode } from './category';
import type { DupCandidate } from './duplicate';
import { allocateLargestRemainder, floorDiv, fromKrwPreview, roundHalfAwayFromZero, splitEvenly, toKrwPreview } from './money';
import type { ExpenseSource, SaveExpensePayload } from '../types/domain';

// parse-expense 응답(supabase/functions/_shared/parseSchema.ts ParsedExpense와 같은 형태)
export type ParseResult = {
  is_receipt: boolean;
  merchant: string | null;
  paid_local_date: string | null;
  paid_local_time: string | null;
  currency: string | null;
  currency_ambiguous: boolean;
  total: number | null;
  krw_charged: number | null;
  card_last4: string | null;
  category: string | null;
  // 이미지일 때만 온다. 서버가 구 버전이면 없을 수 있어 optional.
  photo_kind?: 'receipt' | 'capture' | null;
  // 일정 이름을 보냈을 때 AI가 같은 가게로 본 일정 이름(노션 45번 '✦ 추천'). 구 서버면 없다.
  schedule_hint?: string | null;
  items: { name_original: string; name_ko: string; quantity: number; amount: number; confidence: 'high' | 'low' }[];
  confidence: 'high' | 'low';
};

export type DraftItem = {
  id: string; position: number; nameOriginal: string; nameKo: string; quantity: number;
  amountOriginal: number; needsReview: boolean; isAdjustment: boolean; assigneeMemberIds: string[];
  splitFrom?: DraftItem; // 쪼갠 장이면 쪼개기 전 원본(합치기로 되돌린다). 저장 payload에는 안 들어간다.
};
export type ExpenseDraft = {
  id: string; roomId: string; source: ExpenseSource; payerKind: 'member' | 'pool'; payerMemberId: string | null;
  merchant: string; paidLocalDate: string; paidLocalTime: string | null; currency: string; krwCharged: number | null;
  cardLast4: string | null; category: CategoryCode; items: DraftItem[];
  photos: { storagePath: string; kind: 'receipt' | 'capture' }[]; needsReview: boolean; aiResult: unknown;
};

type Ctx = {
  expenseId: string; roomId: string; source: ExpenseSource; meMemberId: string;
  todayLocal: string; newId: () => string;
};

// 외화 원본은 소수 3자리라 ×1000 정수로 비교·계산한다.
const toMilli = (x: number) => roundHalfAwayFromZero(x * 1000);
const fromMilli = (m: number) => m / 1000;

function item(id: string, position: number, over: Partial<DraftItem> = {}): DraftItem {
  return {
    id, position, nameOriginal: '', nameKo: '', quantity: 1, amountOriginal: 0,
    needsReview: false, isAdjustment: false, assigneeMemberIds: [], ...over,
  };
}

const renumber = (items: DraftItem[]) => items.map((it, position) => ({ ...it, position }));

export function draftFromParse(parse: ParseResult, ctx: Ctx): ExpenseDraft {
  const items = parse.items.map((p, i) => item(ctx.newId(), i, {
    nameOriginal: p.name_original, nameKo: p.name_ko, quantity: p.quantity,
    amountOriginal: p.amount, needsReview: p.confidence === 'low',
  }));
  if (parse.total !== null) {
    if (items.length === 0) {
      items.push(item(ctx.newId(), 0, { amountOriginal: parse.total }));
    } else {
      const diff = toMilli(parse.total) - items.reduce((a, it) => a + toMilli(it.amountOriginal), 0);
      if (diff !== 0) {
        items.push(item(ctx.newId(), items.length, {
          nameKo: '기타', amountOriginal: fromMilli(diff), isAdjustment: true, needsReview: true,
        }));
      }
    }
  }
  if (items.length === 0) items.push(item(ctx.newId(), 0));
  return {
    id: ctx.expenseId, roomId: ctx.roomId, source: ctx.source,
    payerKind: 'member', payerMemberId: ctx.meMemberId,
    merchant: parse.merchant ?? '',
    paidLocalDate: parse.paid_local_date ?? ctx.todayLocal,
    paidLocalTime: parse.paid_local_time,
    currency: parse.currency ?? '',
    krwCharged: parse.krw_charged === null ? null : roundHalfAwayFromZero(parse.krw_charged),
    cardLast4: parse.card_last4,
    category: toCategory(parse.category),
    items, photos: [],
    // 연도 보정은 parse-expense가 confidence low로 표시한다.
    needsReview: parse.confidence === 'low' || parse.currency_ambiguous || parse.paid_local_date === null || parse.currency === null,
    aiResult: parse,
  };
}

// 직접 입력·음성: 결제일 = 오늘(현지), 통화 = 방 기본 통화. 박스 지정은 빈 상태로 시작한다(= 전원 1/N).
export function emptyDraft(ctx: Ctx & { currency: string }): ExpenseDraft {
  return {
    id: ctx.expenseId, roomId: ctx.roomId, source: ctx.source,
    payerKind: 'member', payerMemberId: ctx.meMemberId,
    merchant: '', paidLocalDate: ctx.todayLocal, paidLocalTime: null, currency: ctx.currency,
    krwCharged: null, cardLast4: null, category: 'other',
    items: [item(ctx.newId(), 0)], photos: [], needsReview: false, aiResult: null,
  };
}

// [수정]: 저장된 지출(api.expensePayload) → 편집용 draft. 박스 id를 유지해야 save_expense가 같은 박스로 갱신한다.
export function draftFromExpense(p: SaveExpensePayload): ExpenseDraft {
  return {
    id: p.id, roomId: p.room_id, source: p.source, payerKind: p.payer_kind, payerMemberId: p.payer_member_id,
    merchant: p.merchant ?? '', paidLocalDate: p.paid_local_date, paidLocalTime: p.paid_local_time ?? null,
    currency: p.currency, krwCharged: p.krw_charged ?? null, cardLast4: p.card_last4 ?? null,
    category: toCategory(p.category),
    items: p.items.map((it) => item(it.id, it.position, {
      nameOriginal: it.name_original ?? '', nameKo: it.name_ko ?? '', quantity: it.quantity ?? 1,
      amountOriginal: it.amount_original, needsReview: it.needs_review ?? false, isAdjustment: it.is_adjustment ?? false,
      assigneeMemberIds: [...(it.assignee_member_ids ?? [])],
    })),
    photos: (p.photos ?? []).map((ph) => ({ storagePath: ph.storage_path, kind: ph.kind })),
    needsReview: p.needs_review ?? false, aiResult: p.ai_result ?? null,
  };
}

// 쪼개기: 수량 N(≥2) 박스를 1개짜리 N장으로, 같은 자리에. 금액은 N등분하고 나머지는 마지막 장에 붙인다.
// 정수 금액은 정수로 나눈다(원·엔에 소수가 생기지 않게). 사람 지정은 이어받는다.
export function splitItem(d: ExpenseDraft, itemId: string, newId: () => string): ExpenseDraft {
  const idx = d.items.findIndex((it) => it.id === itemId);
  const src = d.items[idx];
  const n = src?.quantity ?? 0;
  if (!src || src.splitFrom || !Number.isInteger(n) || n < 2) return d;
  const m = toMilli(src.amountOriginal);
  const step = Number.isInteger(src.amountOriginal) ? 1000 : 1;
  const unit = floorDiv(m, n * step) * step;
  const parts = Array.from({ length: n }, (_, i) => ({
    ...src, id: newId(), quantity: 1, assigneeMemberIds: [...src.assigneeMemberIds], splitFrom: src,
    amountOriginal: fromMilli(i === n - 1 ? m - unit * (n - 1) : unit),
  }));
  const items = [...d.items];
  items.splice(idx, 1, ...parts);
  return { ...d, items: renumber(items) };
}

// 합치기: 쪼갠 장 하나로 그 그룹 전체를 쪼개기 전 원본으로 되돌린다. 쪼갠 뒤 바꾼 지정은 버린다.
export function mergeSplit(d: ExpenseDraft, itemId: string): ExpenseDraft {
  const orig = d.items.find((it) => it.id === itemId)?.splitFrom;
  if (!orig) return d;
  const idx = d.items.findIndex((it) => it.splitFrom?.id === orig.id);
  const items = d.items.filter((it) => it.splitFrom?.id !== orig.id);
  items.splice(idx, 0, orig);
  return { ...d, items: renumber(items) };
}

// 먹은 사람 칩 토글. 지정 없음 = 전원이 켜진 상태라, 누르면 그 사람이 빠진다.
// 다시 전원이 되면 지정 없음([])으로 돌리고, 마지막 한 명은 끌 수 없다(null).
export function toggleWho(cur: string[], memberId: string, allIds: string[]): string[] | null {
  const base = cur.length ? cur : allIds;
  const on = base.includes(memberId);
  if (on && base.length === 1) return null;
  const next = on ? base.filter((x) => x !== memberId) : [...base, memberId];
  return allIds.every((x) => next.includes(x)) ? [] : next;
}

export function addItem(d: ExpenseDraft, newId: () => string): ExpenseDraft {
  return { ...d, items: [...d.items, item(newId(), d.items.length)] };
}

// 박스 0개 지출은 저장할 수 없으므로(validateDraft의 Σ > 0) 마지막 한 박스는 남긴다.
export function removeItem(d: ExpenseDraft, itemId: string): ExpenseDraft {
  if (d.items.length <= 1) return d;
  const items = d.items.filter((it) => it.id !== itemId);
  return items.length === d.items.length ? d : { ...d, items: renumber(items) };
}

export function validateDraft(d: ExpenseDraft, todayKst: string):
  { ok: true } | { ok: false; code: 'AMOUNT_INVALID' | 'DATE_IN_FUTURE' | 'INVALID_INPUT'; field?: string } {
  if (!/^[A-Z]{3}$/.test(d.currency)) return { ok: false, code: 'INVALID_INPUT', field: 'currency' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(d.paidLocalDate)) return { ok: false, code: 'INVALID_INPUT', field: 'paidLocalDate' };
  if (d.cardLast4 !== null && !/^\d{4}$/.test(d.cardLast4)) return { ok: false, code: 'INVALID_INPUT', field: 'cardLast4' };
  if (d.payerKind === 'member' && !d.payerMemberId) return { ok: false, code: 'INVALID_INPUT', field: 'payer' };
  if (d.items.reduce((a, it) => a + toMilli(it.amountOriginal), 0) <= 0) return { ok: false, code: 'AMOUNT_INVALID', field: 'items' };
  if (d.krwCharged !== null && d.krwCharged <= 0) return { ok: false, code: 'AMOUNT_INVALID', field: 'krwCharged' };
  if (d.paidLocalDate > addDays(todayKst, 1)) return { ok: false, code: 'DATE_IN_FUTURE', field: 'paidLocalDate' };
  return { ok: true };
}

// scope는 draft에 두지 않고 저장 시점에 박스 지정의 합집합으로 만든다.
// 빈 지정은 '전원 1/N'이라 그 박스는 활동 참여자 전원을 보탠다(0명으로 세면 전원 1/N이
// 남은 몇 명 몫으로 줄고, 결제자가 나일 때 지출 전체가 나만 보기로 뒤집힌다).
// 서버는 scope 0명을 거부하므로(SCOPE_EMPTY) 참여자 목록까지 비면 마지막으로 나 혼자로 채운다.
export function effScope(d: ExpenseDraft, meMemberId: string | null, activeMemberIds: string[]): string[] {
  const union = [
    ...new Set(d.items.flatMap((it) => (it.assigneeMemberIds.length ? it.assigneeMemberIds : activeMemberIds))),
  ];
  if (union.length > 0) return union;
  return meMemberId ? [meMemberId] : [];
}

// 공개 범위는 save_expense가 판정한다. 아래는 같은 규칙의 화면 표시용 미리보기.
// ponytail: 남이 만든 지출을 편집하는 경우(서버는 shared 유지)는 draft에 created_by가 없어 구분하지 않는다.
export function previewVisibility(d: ExpenseDraft, meMemberId: string | null, activeMemberIds: string[]): 'shared' | 'private' {
  const scope = effScope(d, meMemberId, activeMemberIds);
  return d.payerKind === 'member' && d.payerMemberId === meMemberId && scope.length === 1 && scope[0] === meMemberId
    ? 'private'
    : 'shared';
}

export function toSavePayload(d: ExpenseDraft, meMemberId: string | null, activeMemberIds: string[]): SaveExpensePayload {
  return {
    id: d.id,
    room_id: d.roomId,
    payer_kind: d.payerKind,
    payer_member_id: d.payerKind === 'pool' ? null : d.payerMemberId,
    source: d.source,
    merchant: d.merchant.trim() || null,
    paid_local_date: d.paidLocalDate,
    paid_local_time: d.paidLocalTime,
    currency: d.currency,
    krw_charged: d.krwCharged,
    card_last4: d.cardLast4,
    needs_review: d.needsReview,
    ai_result: d.aiResult,
    category: d.category,
    scope_member_ids: effScope(d, meMemberId, activeMemberIds),
    items: d.items.map((it) => ({
      id: it.id,
      position: it.position,
      name_original: it.nameOriginal,
      name_ko: it.nameKo || null,
      quantity: it.quantity,
      amount_original: it.amountOriginal,
      needs_review: it.needsReview,
      is_adjustment: it.isAdjustment,
      assignee_member_ids: it.assigneeMemberIds,
    })),
    photos: d.photos.map((p) => ({ storage_path: p.storagePath, kind: p.kind })),
  };
}

export function updateItem(
  d: ExpenseDraft, itemId: string,
  patch: Partial<Pick<DraftItem, 'nameOriginal' | 'nameKo' | 'quantity' | 'amountOriginal' | 'needsReview'>>,
): ExpenseDraft {
  return { ...d, items: d.items.map((it) => (it.id === itemId ? { ...it, ...patch } : it)) };
}

// 박스별 먹은 사람. 빈 배열 = 활동 중인 참여자 전원 1/N.
export function setAssignees(d: ExpenseDraft, itemId: string, memberIds: string[]): ExpenseDraft {
  return { ...d, items: d.items.map((it) => (it.id === itemId ? { ...it, assigneeMemberIds: memberIds } : it)) };
}

// "3,280" → 3280, 소수 3자리까지, 음수(할인) 허용. 형식이 틀리면 null.
export function parseAmountInput(text: string): number | null {
  const s = text.replace(/,/g, '').trim();
  if (!/^-?\d+(\.\d{1,3})?$/.test(s)) return null;
  return Number(s);
}

// 금액 입력칸 표시용: 숫자(·소수점 3자리·앞 '-')만 남기고 천 단위 쉼표. parseAmountInput으로 되읽는다.
export function formatAmountInput(text: string): string {
  const s = text.replace(/[^\d.-]/g, '');
  const [int, ...dec] = s.replace(/-/g, '').split('.');
  const grouped = int.replace(/^0+(?=\d)/, '').replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return (s.startsWith('-') ? '-' : '') + grouped + (dec.length ? `.${dec.join('').slice(0, 3)}` : '');
}

// 미리보기 전용(확정은 save_expense). 청구액 > KRW > 환율 순. 원본 합계 ≤ 0이거나 환율이 없으면 null.
export function previewKrw(d: ExpenseDraft, ratePerUnit: number | null): { totalKrw: number; boxKrw: number[] } | null {
  const milli = d.items.reduce((a, it) => a + toMilli(it.amountOriginal), 0);
  if (milli <= 0) return null;
  const totalKrw = d.krwCharged ?? (d.currency === 'KRW' ? roundHalfAwayFromZero(fromMilli(milli))
    : ratePerUnit === null ? null : toKrwPreview(fromMilli(milli), ratePerUnit));
  if (totalKrw === null) return null;
  return { totalKrw, boxKrw: allocateLargestRemainder(totalKrw, d.items.map((it) => ({ position: it.position, amount: it.amountOriginal }))) };
}

// 직접 기록의 기본 입력 통화(노션 52번): 여행 시작 전 결제는 원화, 그 밖에는 방 통화.
export function defaultCurrency(paidLocalDate: string, startDate: string | null, base: string): string {
  return startDate && paidLocalDate < startDate ? 'KRW' : base;
}

// 입력 통화 바꾸기(노션 52번): 원화 가치를 유지한 채 품목 금액을 새 통화로 바꾼다. 환율은 1단위당 원, 모르면 null(원화는 쓰지 않음).
// 환산할 수 없으면 숫자는 그대로 두고 통화만 바꾼다(items 참조가 그대로다).
// ponytail: 최소 단위로 반올림해서 원화↔외화를 오가면 몇 원 어긋날 수 있다. 문제되면 바꾸기 전 금액을 기억해 되돌린다.
export function switchCurrency(d: ExpenseDraft, to: string, rateFrom: number | null, rateTo: number | null): ExpenseDraft {
  if (to === d.currency) return d;
  const next = { ...d, currency: to, krwCharged: to === 'KRW' ? null : d.krwCharged };
  const p = previewKrw(d, rateFrom);
  // 통화를 못 읽은 영수증에 통화를 정해 주는 것이면 읽은 숫자가 곧 그 통화 금액이다.
  if (!p || p.totalKrw <= 0 || (!d.currency && to !== 'KRW')) return next;
  let amounts = p.boxKrw;
  if (to !== 'KRW') {
    if (rateTo === null) return next;
    const { minor, scale } = fromKrwPreview(p.totalKrw, rateTo, to);
    amounts = allocateLargestRemainder(minor, d.items.map((it, i) => ({ position: it.position, amount: p.boxKrw[i] }))).map((m) => m / scale);
  }
  // 쪼갠 장의 원본(합치기용)도 새 통화로: 같은 원본에서 나온 장들의 합.
  const origMilli = (id: string) => d.items.reduce((a, it, i) => (it.splitFrom?.id === id ? a + toMilli(amounts[i]) : a), 0);
  return {
    ...next,
    items: d.items.map((it, i) => ({
      ...it,
      amountOriginal: amounts[i],
      ...(it.splitFrom ? { splitFrom: { ...it.splitFrom, amountOriginal: fromMilli(origMilli(it.splitFrom.id)) } } : {}),
    })),
  };
}

export function toDupInput(d: ExpenseDraft, krwPreview: number | null): Omit<DupCandidate, 'id' | 'createdAt'> {
  return {
    merchant: d.merchant || null, paidLocalDate: d.paidLocalDate, paidLocalTime: d.paidLocalTime, currency: d.currency,
    amountOriginal: fromMilli(d.items.reduce((a, it) => a + toMilli(it.amountOriginal), 0)), krwAmount: krwPreview,
  };
}

// [합치기]: 기존 지출의 박스·지정은 그대로, 사진만 덧붙이고 승인 문자 청구액이 있으면 적용한다.
export function mergePayload(
  existing: SaveExpensePayload, d: ExpenseDraft, photos: NonNullable<SaveExpensePayload['photos']>,
): SaveExpensePayload {
  return { ...existing, photos: [...(existing.photos ?? []), ...photos], krw_charged: d.krwCharged ?? existing.krw_charged ?? null };
}

export function kstToday(now: Date): string {
  return new Date(now.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
}

// 품목 박스 오른쪽 "3명 · 1인 5,007원". 고를 수 있는 사람을 모두 고르면 "전원 4명 · 1인 3,755원".
// 아무도 안 고른 경우('전원 1/N')는 화면이 따로 쓴다.
export function splitLabel(n: number, total: number, per: string): string {
  return `${n === total ? '전원 ' : ''}${n}명 · 1인 ${per}`;
}

// 사람 지정 시트의 "1인 ¥1,640"(미리보기). 원화 확정 분담은 서버가 한다.
export function perPersonOriginal(amountOriginal: number, n: number): number {
  return fromMilli(splitEvenly(toMilli(amountOriginal), n).perPerson);
}

// ponytail: 키워드 몇 개로 맞추는 단순 규칙(노션 40번 표 = 프로토타입 REC_KW). 오탐이 문제되면 일정에 카테고리 컬럼을 두고 그걸 비교한다.
const SCHEDULE_KEYWORDS: Partial<Record<string, RegExp>> = {
  food: /식|저녁|점심|아침|먹|라멘|맛집|카페|디저트|타코|야키|뷔페/,
  transport: /이동|공항|버스|기차|지하철|택시|→|항공|역|패스포트/,
  shopping: /아울렛|쇼핑|자유시간|시장|백화점|돈키호테|면세|거리/,
  sightseeing: /입장|투어|스튜디오|공원|성|데라|절|체험|박물관|전망|신사|사원|패스|USJ/,
  lodging: /호텔|숙소|체크인|체크아웃|료칸|숙박/,
};

// 카테고리↔일정 이름이 맞으면 '✦ 추천' 라벨(자동 선택은 하지 않는다).
export function scheduleMatchesCategory(category: string, title: string): boolean {
  return !!SCHEDULE_KEYWORDS[category]?.test(title);
}

// 지출-일정 자동 연결(노션 45번). matches = 가게 이름 규칙 비교 또는 AI가 고른 일정 이름.
// 결제일 일정 → 새벽(4시 전) 결제면 전날 일정도 → 그중 아직 지출이 안 붙은 일정 우선.
// 날짜를 못 읽은 영수증은 draftFromParse가 결제일을 기록일로 채워 두므로 여기서 따로 다루지 않는다.
export function pickScheduleByName(a: {
  items: { id: string; dayIndex: number; title: string }[];
  dayIndex: number;
  paidTime: string | null;
  linkedIds: ReadonlySet<string>;
  matches: (title: string) => boolean;
}): string | null {
  const early = !!a.paidTime && Number(a.paidTime.slice(0, 2)) < 4;
  const days = early ? [a.dayIndex, a.dayIndex - 1] : [a.dayIndex];
  const cands = days.flatMap((d) => a.items.filter((x) => x.dayIndex === d && a.matches(x.title)));
  return (cands.find((x) => !a.linkedIds.has(x.id)) ?? cands[0])?.id ?? null;
}
