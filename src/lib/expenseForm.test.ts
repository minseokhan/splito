import {
  addItem,
  defaultCurrency,
  switchCurrency,
  scheduleMatchesCategory,
  pickScheduleByName,
  draftFromExpense,
  draftFromParse,
  emptyDraft,
  kstToday,
  perPersonOriginal,
  splitLabel,
  mergePayload,
  formatAmountInput,
  parseAmountInput,
  previewKrw,
  previewVisibility,
  setAssignees,
  removeItem,
  splitItem,
  mergeSplit,
  toggleWho,
  toDupInput,
  toSavePayload,
  updateItem,
  validateDraft,
  type ExpenseDraft,
  type ParseResult,
} from './expenseForm';

function ids() {
  let n = 0;
  return () => `n${++n}`;
}

const ctx = () => ({
  expenseId: 'e1',
  roomId: 'r1',
  source: 'receipt' as const,
  meMemberId: 'm1',
  todayLocal: '2026-10-22',
  newId: ids(),
});

function parse(over: Partial<ParseResult> = {}): ParseResult {
  return {
    is_receipt: true,
    merchant: '一蘭',
    paid_local_date: '2026-10-21',
    paid_local_time: '18:42',
    currency: 'JPY',
    currency_ambiguous: false,
    total: 3280,
    krw_charged: null,
    card_last4: null,
    category: 'food',
    items: [
      { name_original: 'ラーメン', name_ko: '라멘', quantity: 2, amount: 2000, confidence: 'high' },
      { name_original: 'ビール', name_ko: '맥주', quantity: 1, amount: 1280, confidence: 'high' },
    ],
    confidence: 'high',
    ...over,
  };
}

const sumMilli = (d: ExpenseDraft) => d.items.reduce((a, i) => a + Math.round(i.amountOriginal * 1000), 0);

describe('draftFromParse', () => {
  it('기본값: 결제자 = 나, 카테고리는 AI 값, 박스 position 순서', () => {
    const d = draftFromParse(parse(), ctx());
    expect(d).toMatchObject({
      id: 'e1', roomId: 'r1', source: 'receipt', payerKind: 'member', payerMemberId: 'm1',
      merchant: '一蘭', paidLocalDate: '2026-10-21', paidLocalTime: '18:42', currency: 'JPY',
      category: 'food', needsReview: false,
    });
    expect(d.items.map((i) => [i.position, i.nameKo, i.amountOriginal, i.isAdjustment])).toEqual([
      [0, '라멘', 2000, false],
      [1, '맥주', 1280, false],
    ]);
    expect(d.items.every((i) => i.assigneeMemberIds.length === 0)).toBe(true);
  });

  it('품목 합계 < 총액이면 양수 조정 박스(기타·확인 필요)를 마지막에 추가', () => {
    const d = draftFromParse(parse({ total: 3608 }), ctx());
    const last = d.items[d.items.length - 1];
    expect(last).toMatchObject({ position: 2, nameKo: '기타', amountOriginal: 328, isAdjustment: true, needsReview: true });
    expect(sumMilli(d)).toBe(3608000);
  });

  it('품목 합계 > 총액이면 음수 할인 박스, 소수 3자리도 정수 비교', () => {
    const d = draftFromParse(parse({
      currency: 'USD', total: 0.3,
      items: [
        { name_original: 'a', name_ko: 'a', quantity: 1, amount: 0.1, confidence: 'high' },
        { name_original: 'b', name_ko: 'b', quantity: 1, amount: 0.2, confidence: 'high' },
      ],
    }), ctx());
    expect(d.items).toHaveLength(2); // 0.1+0.2 ≠ 0.3 부동소수 문제로 조정 박스가 생기면 안 된다

    const d2 = draftFromParse(parse({ total: 3000 }), ctx());
    expect(d2.items[2]).toMatchObject({ amountOriginal: -280, isAdjustment: true, needsReview: true });
    expect(sumMilli(d2)).toBe(3000000);
  });

  it('총액만 있고 품목이 없으면 총액 박스 1개', () => {
    const d = draftFromParse(parse({ items: [], total: 15000 }), ctx());
    expect(d.items).toHaveLength(1);
    expect(d.items[0]).toMatchObject({ position: 0, amountOriginal: 15000, isAdjustment: false });
  });

  it('confidence low 품목은 needsReview, 지출 전체 low·통화 모호는 draft.needsReview', () => {
    const d = draftFromParse(parse({
      items: [
        { name_original: 'x', name_ko: 'x', quantity: 1, amount: 2000, confidence: 'low' },
        { name_original: 'y', name_ko: 'y', quantity: 1, amount: 1280, confidence: 'high' },
      ],
    }), ctx());
    expect(d.items.map((i) => i.needsReview)).toEqual([true, false]);
    expect(d.needsReview).toBe(false);
    expect(draftFromParse(parse({ confidence: 'low' }), ctx()).needsReview).toBe(true);
    expect(draftFromParse(parse({ currency_ambiguous: true }), ctx()).needsReview).toBe(true);
  });

  it('결제일이 없으면 오늘(현지) + 확인 필요, 원화 청구액·카드 끝자리 반영', () => {
    const d = draftFromParse(parse({ paid_local_date: null, krw_charged: 30120, card_last4: '1234' }), ctx());
    expect(d.paidLocalDate).toBe('2026-10-22');
    expect(d.needsReview).toBe(true);
    expect(d.krwCharged).toBe(30120);
    expect(d.cardLast4).toBe('1234');
  });
});

describe('emptyDraft', () => {
  it('결제일 = 오늘(현지), 빈 박스 1개, 결제자 나, 카테고리 기타', () => {
    const d = emptyDraft({ ...ctx(), source: 'manual', currency: 'JPY' });
    expect(d).toMatchObject({
      source: 'manual', paidLocalDate: '2026-10-22', paidLocalTime: null, currency: 'JPY',
      payerMemberId: 'm1', category: 'other', merchant: '', photos: [],
    });
    expect(d.items).toHaveLength(1);
    expect(d.items[0].amountOriginal).toBe(0);
  });
});

describe('splitItem', () => {
  const two = () => draftFromParse(parse({ currency: 'JPY', total: null, items: [
    { name_original: 'ラーメン', name_ko: '라멘', quantity: 2, amount: 2181, confidence: 'high' },
    { name_original: 'b', name_ko: 'b', quantity: 1, amount: 5, confidence: 'high' },
  ] }), ctx());

  it('수량 N개를 1개짜리 N장으로, 같은 자리에. 나머지는 마지막 장, 합 보존', () => {
    const d = setAssignees(two(), two().items[0].id, ['m1']);
    const s = splitItem(d, d.items[0].id, ids());
    expect(sumMilli(s)).toBe(sumMilli(d));
    expect(s.items.map((i) => [i.nameKo, i.quantity, i.amountOriginal])).toEqual([['라멘', 1, 1090], ['라멘', 1, 1091], ['b', 1, 5]]);
    expect(s.items.map((i) => i.position)).toEqual([0, 1, 2]);
    // 사람 지정은 이어받는다
    expect(s.items[1].assigneeMemberIds).toEqual(['m1']);
  });

  it('정수 금액은 정수로 나눈다(원·엔에 소수가 생기지 않게)', () => {
    const d = draftFromParse(parse({ currency: 'KRW', total: null, items: [
      { name_original: 'a', name_ko: 'a', quantity: 3, amount: 10000, confidence: 'high' },
    ] }), ctx());
    expect(splitItem(d, d.items[0].id, ids()).items.map((i) => i.amountOriginal)).toEqual([3333, 3333, 3334]);
  });

  it('수량 1이거나 이미 쪼갠 장은 그대로 둔다', () => {
    const d = two();
    expect(splitItem(d, d.items[1].id, ids())).toBe(d);
    const s = splitItem(d, d.items[0].id, ids());
    expect(splitItem(s, s.items[0].id, ids())).toBe(s);
  });
});

describe('mergeSplit', () => {
  it('쪼갠 장 하나로 그룹 전체를 쪼개기 전 원본으로 되돌린다(쪼갠 뒤 바꾼 지정은 버린다)', () => {
    const d = draftFromParse(parse({ currency: 'JPY', total: null, items: [
      { name_original: 'x', name_ko: 'x', quantity: 1, amount: 1, confidence: 'high' },
      { name_original: 'ラーメン', name_ko: '라멘', quantity: 2, amount: 2180, confidence: 'high' },
    ] }), ctx());
    const s = splitItem(d, d.items[1].id, ids());
    const changed = setAssignees(s, s.items[2].id, ['m2']);
    expect(mergeSplit(changed, changed.items[2].id)).toEqual(d);
  });

  it('쪼갠 장이 아니면 그대로 둔다', () => {
    const d = draftFromParse(parse({}), ctx());
    expect(mergeSplit(d, d.items[0].id)).toBe(d);
  });
});

describe('toggleWho', () => {
  const all = ['a', 'b', 'c'];
  it('지정 없음(전원)에서 누르면 그 사람만 빠진다', () => {
    expect(toggleWho([], 'a', all)).toEqual(['b', 'c']);
  });
  it('켜고 끈다. 다시 전원이 되면 지정 없음으로 돌린다', () => {
    expect(toggleWho(['b'], 'a', all)).toEqual(['b', 'a']);
    expect(toggleWho(['a', 'b'], 'b', all)).toEqual(['a']);
    expect(toggleWho(['a', 'b'], 'c', all)).toEqual([]);
  });
  it('마지막 한 명은 끌 수 없다', () => {
    expect(toggleWho(['a'], 'a', all)).toBeNull();
  });
});

describe('addItem', () => {
  it('마지막에 빈 박스 추가, position은 다음 번호', () => {
    const d = addItem(draftFromParse(parse(), ctx()), () => 'add');
    expect(d.items[2]).toMatchObject({ id: 'add', position: 2, amountOriginal: 0, isAdjustment: false, assigneeMemberIds: [] });
  });
});

describe('removeItem', () => {
  it('해당 박스만 빼고 position을 다시 매긴다', () => {
    const d = draftFromParse(parse({ total: null, items: [
      { name_original: 'a', name_ko: 'a', quantity: 1, amount: 1, confidence: 'high' },
      { name_original: 'b', name_ko: 'b', quantity: 1, amount: 2, confidence: 'high' },
      { name_original: 'c', name_ko: 'c', quantity: 1, amount: 3, confidence: 'high' },
    ] }), ctx());
    const r = removeItem(d, d.items[1].id);
    expect(r.items.map((i) => i.nameKo)).toEqual(['a', 'c']);
    expect(r.items.map((i) => i.position)).toEqual([0, 1]);
  });

  it('마지막 한 박스는 지우지 않는다 — 박스 0개 지출은 저장할 수 없다', () => {
    const d = draftFromParse(parse({ total: null, items: [
      { name_original: 'a', name_ko: 'a', quantity: 1, amount: 1, confidence: 'high' },
    ] }), ctx());
    expect(removeItem(d, d.items[0].id)).toBe(d);
  });

  it('없는 id면 그대로', () => {
    const d = draftFromParse(parse(), ctx());
    expect(removeItem(d, 'nope')).toBe(d);
  });
});

describe('validateDraft', () => {
  const base = () => draftFromParse(parse(), ctx());

  it('정상', () => {
    expect(validateDraft(base(), '2026-10-22')).toEqual({ ok: true });
  });
  it('Σ 박스 원본 ≤ 0 → AMOUNT_INVALID', () => {
    const d = base();
    expect(validateDraft({ ...d, items: [] }, '2026-10-22')).toMatchObject({ ok: false, code: 'AMOUNT_INVALID' });
    expect(validateDraft({ ...d, items: [{ ...d.items[0], amountOriginal: 100 }, { ...d.items[1], amountOriginal: -100 }] }, '2026-10-22'))
      .toMatchObject({ ok: false, code: 'AMOUNT_INVALID' });
  });
  it('원화 청구액 ≤ 0 → AMOUNT_INVALID', () => {
    expect(validateDraft({ ...base(), krwCharged: 0 }, '2026-10-22')).toMatchObject({ ok: false, code: 'AMOUNT_INVALID', field: 'krwCharged' });
  });
  it('결제일 > KST 오늘+1 → DATE_IN_FUTURE, +1은 허용(월말 넘김 포함)', () => {
    expect(validateDraft({ ...base(), paidLocalDate: '2026-10-23' }, '2026-10-22')).toEqual({ ok: true });
    expect(validateDraft({ ...base(), paidLocalDate: '2026-10-24' }, '2026-10-22')).toMatchObject({ ok: false, code: 'DATE_IN_FUTURE' });
    expect(validateDraft({ ...base(), paidLocalDate: '2026-11-01' }, '2026-10-31')).toEqual({ ok: true });
    expect(validateDraft({ ...base(), paidLocalDate: '2026-11-02' }, '2026-10-31')).toMatchObject({ ok: false, code: 'DATE_IN_FUTURE' });
  });
  it('형식 오류 → INVALID_INPUT', () => {
    expect(validateDraft({ ...base(), currency: 'jp' }, '2026-10-22')).toMatchObject({ ok: false, code: 'INVALID_INPUT', field: 'currency' });
    expect(validateDraft({ ...base(), paidLocalDate: '10/21' }, '2026-10-22')).toMatchObject({ ok: false, code: 'INVALID_INPUT', field: 'paidLocalDate' });
    expect(validateDraft({ ...base(), cardLast4: '12' }, '2026-10-22')).toMatchObject({ ok: false, code: 'INVALID_INPUT', field: 'cardLast4' });
    expect(validateDraft({ ...base(), payerKind: 'member', payerMemberId: null }, '2026-10-22')).toMatchObject({ ok: false, code: 'INVALID_INPUT', field: 'payer' });
  });
});

describe('toSavePayload', () => {
  const assign = (d: ExpenseDraft, ids: string[][]) => ({ ...d, items: d.items.map((it, i) => ({ ...it, assigneeMemberIds: ids[i] })) });

  it('서버 payload 키와 일치, 원화 금액은 넣지 않는다', () => {
    const base = draftFromParse(parse({ krw_charged: 30120 }), ctx());
    const p = toSavePayload(
      { ...assign(base, [['m1', 'm2'], ['m3']]), photos: [{ storagePath: 'r1/e1/p.jpg', kind: 'receipt' }] },
      'm1',
      ['m1', 'm2', 'm3'],
    );
    expect(Object.keys(p).sort()).toEqual([
      'ai_result', 'card_last4', 'category', 'currency', 'id', 'items', 'krw_charged', 'merchant', 'needs_review',
      'paid_local_date', 'paid_local_time', 'payer_kind', 'payer_member_id', 'photos', 'room_id', 'scope_member_ids', 'source',
    ]);
    expect(Object.keys(p.items[0]).sort()).toEqual([
      'amount_original', 'assignee_member_ids', 'id', 'is_adjustment', 'name_ko', 'name_original', 'needs_review', 'position', 'quantity',
    ]);
    expect(p.photos).toEqual([{ storage_path: 'r1/e1/p.jpg', kind: 'receipt' }]);
    expect(p).toMatchObject({ id: 'e1', room_id: 'r1', krw_charged: 30120, category: 'food' });
    expect(JSON.stringify(p)).not.toMatch(/krw_amount/);
  });

  it('공금 결제면 payer_member_id null, 빈 가맹점은 null', () => {
    const d = { ...draftFromParse(parse(), ctx()), payerKind: 'pool' as const, merchant: '  ' };
    expect(toSavePayload(d, 'm1', ['m1'])).toMatchObject({ payer_kind: 'pool', payer_member_id: null, merchant: null });
  });

  it('scope = 모든 박스 지정 인원의 합집합(중복 없이, 나온 순서)', () => {
    const d = assign(draftFromParse(parse(), ctx()), [['m2', 'm1'], ['m2', 'm3']]);
    expect(toSavePayload(d, 'm1', ['m1', 'm2', 'm3']).scope_member_ids).toEqual(['m2', 'm1', 'm3']);
  });

  it('아무 박스도 지정이 없으면 활동 중인 참여자 전원', () => {
    const d = draftFromParse(parse(), ctx());
    expect(toSavePayload(d, 'm1', ['m1', 'm2']).scope_member_ids).toEqual(['m1', 'm2']);
  });

  it('모든 박스가 나 혼자면 나만 보기(scope = 나)', () => {
    const d = assign(draftFromParse(parse(), ctx()), [['m1'], ['m1']]);
    expect(toSavePayload(d, 'm1', ['m1', 'm2']).scope_member_ids).toEqual(['m1']);
  });

  // 빈 지정 = 전원 1/N 이므로 그 박스는 활동 참여자 전원을 scope에 넣는다.
  // 0명으로 세면 "박스1은 서연, 박스2는 전원"이 scope=[서연]으로 줄어 박스2가 서연 몫이 되고
  // 결제자가 나일 때 지출 전체가 나만 보기로 뒤집혀 정산에서 빠진다.
  it('한 박스라도 지정이 비어 있으면 scope에 활동 참여자 전원이 들어간다', () => {
    const d = assign(draftFromParse(parse(), ctx()), [['m2'], []]);
    // 나온 순서: 박스1의 m2가 먼저, 그 뒤 빈 박스가 보탠 전원.
    expect(toSavePayload(d, 'm1', ['m1', 'm2', 'm3']).scope_member_ids).toEqual(['m2', 'm1', 'm3']);
  });

  it('빈 박스가 섞이면 결제자가 나여도 나만 보기가 되지 않는다', () => {
    const d = assign(draftFromParse(parse(), ctx()), [['m1'], []]);
    expect(previewVisibility(d, 'm1', ['m1', 'm2'])).toBe('shared');
  });

  it('활동 참여자가 비어도 scope는 빈 배열로 내보내지 않는다(서버가 거부)', () => {
    const d = draftFromParse(parse(), ctx());
    expect(toSavePayload(d, 'm1', []).scope_member_ids).toEqual(['m1']);
    // 나조차 없으면 더 채울 값이 없다(화면이 저장 버튼을 누르게 두지 않는다).
    expect(toSavePayload(d, null, []).scope_member_ids).toEqual([]);
  });

  it('카테고리는 draft 값을 그대로 보낸다', () => {
    const d = { ...draftFromParse(parse({ category: 'lodging' }), ctx()), category: 'transport' as const };
    expect(toSavePayload(d, 'm1', ['m1']).category).toBe('transport');
    expect(toSavePayload(draftFromParse(parse({ category: '모르는값' }), ctx()), 'm1', ['m1']).category).toBe('other');
  });
});

describe('updateItem · setAssignees', () => {
  const d = () => draftFromParse(parse(), ctx());
  it('금액을 바꾸고 확인 필요를 해제한다', () => {
    const x = d();
    const id = x.items[0].id;
    const y = updateItem(x, id, { amountOriginal: 2500, needsReview: false });
    expect(y.items[0]).toMatchObject({ amountOriginal: 2500, needsReview: false });
    expect(y.items[1]).toBe(x.items[1]);
  });
  it('박스의 지정 인원을 그대로 바꾼다(다른 박스는 그대로)', () => {
    const x = d();
    const y = setAssignees(x, x.items[0].id, ['m1', 'm3']);
    expect(y.items[0].assigneeMemberIds).toEqual(['m1', 'm3']);
    expect(y.items[1]).toBe(x.items[1]);
  });
});

describe('parseAmountInput', () => {
  it.each([
    ['3,280', 3280],
    ['12.5', 12.5],
    ['-1,000', -1000],
    ['0.125', 0.125],
  ])('%s → %s', (s, v) => expect(parseAmountInput(s)).toBe(v));
  it.each(['', '-', 'abc', '1.2345', '1..2'])('%s → null', (s) => expect(parseAmountInput(s)).toBeNull());
});

describe('formatAmountInput', () => {
  it.each([
    ['2000', '2,000'],
    ['1234567', '1,234,567'],
    ['12a3,4', '1,234'],
    ['1234.5', '1,234.5'],
    ['1.23456', '1.234'],
    ['-1000', '-1,000'],
    ['007', '7'],
    ['0', '0'],
    ['', ''],
  ])('%s → %s', (s, v) => expect(formatAmountInput(s)).toBe(v));
  it('되돌려 읽으면 같은 값', () => expect(parseAmountInput(formatAmountInput('98765.4'))).toBe(98765.4));
});

describe('previewKrw', () => {
  const base = (over: Partial<ExpenseDraft> = {}) => ({ ...draftFromParse(parse(), ctx()), ...over });
  it('환율로 총액을 구하고 박스에 최대 잔여 배분한다(합계 = 총액)', () => {
    const p = previewKrw(base(), 9.1234)!;
    expect(p.totalKrw).toBe(29925); // 3280 × 9.1234 = 29924.75
    expect(p.boxKrw.reduce((a, b) => a + b, 0)).toBe(29925);
  });
  it('승인 문자 청구액이 있으면 그 금액이 총액이다', () => {
    expect(previewKrw(base({ krwCharged: 30000 }), null)!.totalKrw).toBe(30000);
  });
  it('KRW는 환율 없이 원본 그대로', () => {
    const x = base({ currency: 'KRW' });
    expect(previewKrw(x, null)!.totalKrw).toBe(3280);
  });
  it('환율이 없거나 원본 합계 ≤ 0이면 null', () => {
    expect(previewKrw(base(), null)).toBeNull();
    const x = base();
    expect(previewKrw({ ...x, items: x.items.map((it) => ({ ...it, amountOriginal: 0 })) }, 9)).toBeNull();
  });
});

// 서버(save_expense) 판정과 같은 규칙. 화면 한 줄 표시용.
describe('previewVisibility', () => {
  const base = (over: Partial<ExpenseDraft> = {}) => ({ ...draftFromParse(parse(), ctx()), ...over });
  const withAssignees = (ids: string[][]) => base({ items: base().items.map((it, i) => ({ ...it, assigneeMemberIds: ids[i] })) });

  it('내가 결제 + 모든 박스가 나 혼자 → private', () => {
    expect(previewVisibility(withAssignees([['m1'], ['m1']]), 'm1', ['m1', 'm2'])).toBe('private');
    // 참여자가 나뿐이면 지정이 비어도 나만 보기
    expect(previewVisibility(base(), 'm1', ['m1'])).toBe('private');
  });
  it('남이 한 박스라도 들어가면 shared', () => {
    expect(previewVisibility(withAssignees([['m1'], ['m1', 'm2']]), 'm1', ['m1', 'm2'])).toBe('shared');
    expect(previewVisibility(withAssignees([['m2'], ['m2']]), 'm1', ['m1', 'm2'])).toBe('shared');
  });
  it('지정이 비어 있으면 전원이라 shared', () => {
    expect(previewVisibility(base(), 'm1', ['m1', 'm2'])).toBe('shared');
  });
  it('남이 결제했거나 공금 결제면 shared', () => {
    expect(previewVisibility(withAssignees([['m1'], ['m1']]), 'm1', ['m1'])).toBe('private');
    expect(previewVisibility({ ...withAssignees([['m1'], ['m1']]), payerMemberId: 'm2' }, 'm1', ['m1'])).toBe('shared');
    expect(previewVisibility({ ...withAssignees([['m1'], ['m1']]), payerKind: 'pool', payerMemberId: null }, 'm1', ['m1'])).toBe('shared');
  });
});

describe('toDupInput', () => {
  it('원본 합계와 미리보기 원화로 중복 비교 입력을 만든다', () => {
    expect(toDupInput(draftFromParse(parse(), ctx()), 29925)).toEqual({
      merchant: '一蘭', paidLocalDate: '2026-10-21', paidLocalTime: '18:42', currency: 'JPY',
      amountOriginal: 3280, krwAmount: 29925,
    });
  });
});

describe('mergePayload', () => {
  const existing = {
    ...toSavePayload(draftFromParse(parse(), ctx()), 'm1', ['m1']),
    id: 'old', photos: [{ storage_path: 'r1/old/a.jpg', kind: 'receipt' as const }],
  };
  it('기존 박스는 그대로 두고 사진을 덧붙이며 청구액이 있으면 적용한다', () => {
    const d = { ...draftFromParse(parse(), ctx()), krwCharged: 30000 };
    const p = mergePayload(existing, d, [{ storage_path: 'r1/old/b.jpg', kind: 'capture' }]);
    expect(p.items).toBe(existing.items);
    expect(p.photos).toEqual([...existing.photos, { storage_path: 'r1/old/b.jpg', kind: 'capture' }]);
    expect(p.krw_charged).toBe(30000);
  });
  it('청구액이 없으면 기존 값을 유지한다', () => {
    const p = mergePayload({ ...existing, krw_charged: 100 }, draftFromParse(parse(), ctx()), []);
    expect(p.krw_charged).toBe(100);
  });
});

describe('kstToday · perPersonOriginal', () => {
  it('UTC 15시 이후는 KST 다음 날', () => {
    expect(kstToday(new Date('2026-10-21T14:59:00Z'))).toBe('2026-10-21');
    expect(kstToday(new Date('2026-10-21T15:00:00Z'))).toBe('2026-10-22');
  });
  it('원본 금액을 floor로 나눈다(소수 3자리)', () => {
    expect(perPersonOriginal(3280, 2)).toBe(1640);
    expect(perPersonOriginal(10, 3)).toBe(3.333);
    expect(perPersonOriginal(-100, 3)).toBe(-33.334);
  });
});

describe('draftFromExpense', () => {
  const saved = {
    id: 'e1', room_id: 'r1', payer_kind: 'member' as const, payer_member_id: 'm2', source: 'receipt' as const,
    merchant: '一蘭', paid_local_date: '2026-10-21', paid_local_time: '18:42:00', currency: 'JPY',
    krw_charged: null, manual_rate: null, card_last4: '1234', needs_review: true, ai_result: { x: 1 },
    category: 'food' as const, scope_member_ids: ['m1', 'm2'],
    items: [
      { id: 'i1', position: 0, name_original: 'ラーメン', name_ko: '라멘', quantity: 2, amount_original: 2000,
        needs_review: false, is_adjustment: false, assignee_member_ids: ['m1'] },
      { id: 'i2', position: 1, name_original: '', name_ko: null, quantity: 1, amount_original: -100,
        needs_review: true, is_adjustment: true, assignee_member_ids: ['m2'] },
    ],
    photos: [{ storage_path: 'r1/e1/p.jpg', kind: 'receipt' as const }],
  };

  it('저장된 지출을 draft로 바꾸고 다시 payload로 바꾸면 같은 값(박스 id·지정·사진 유지)', () => {
    const d = draftFromExpense(saved);
    expect(d).toMatchObject({ id: 'e1', payerMemberId: 'm2', paidLocalTime: '18:42:00', needsReview: true, category: 'food' });
    expect(d.items[1]).toMatchObject({ id: 'i2', nameKo: '', amountOriginal: -100, isAdjustment: true });
    // scope는 draft에 담지 않고 박스 지정의 합집합으로 다시 만든다.
    const { manual_rate: _, ...rest } = saved;
    expect(toSavePayload(d, 'm1', ['m1', 'm2'])).toEqual(rest);
  });

  it('모르는 카테고리는 기타로 접는다', () => {
    expect(draftFromExpense({ ...saved, category: 'nope' as never }).category).toBe('other');
    expect(draftFromExpense({ ...saved, category: null }).category).toBe('other');
  });
});

describe('splitLabel', () => {
  it('일부만 고르면 인원 · 1인 금액', () => {
    expect(splitLabel(3, 4, '5,007원')).toBe('3명 · 1인 5,007원');
  });
  it('고를 수 있는 사람을 모두 고르면 전원을 붙인다', () => {
    expect(splitLabel(4, 4, '3,755원')).toBe('전원 4명 · 1인 3,755원');
  });
});

// 노션 52번: 입력 통화
describe('defaultCurrency', () => {
  it('결제일이 여행 시작 전이면 원화, 시작일부터는 방 통화', () => {
    expect(defaultCurrency('2026-10-19', '2026-10-20', 'JPY')).toBe('KRW');
    expect(defaultCurrency('2026-10-20', '2026-10-20', 'JPY')).toBe('JPY');
    expect(defaultCurrency('2026-11-30', '2026-10-20', 'JPY')).toBe('JPY');
  });
  it('시작일이 없으면 방 통화', () => {
    expect(defaultCurrency('2026-10-19', null, 'JPY')).toBe('JPY');
  });
});

describe('switchCurrency', () => {
  const make = (currency: string, amounts: number[], over: Partial<ExpenseDraft> = {}): ExpenseDraft => {
    let d = emptyDraft({ ...ctx(), currency });
    while (d.items.length < amounts.length) d = addItem(d, () => `x${d.items.length}`);
    return { ...d, items: d.items.map((it, i) => ({ ...it, amountOriginal: amounts[i] })), ...over };
  };
  const amounts = (d: ExpenseDraft) => d.items.map((it) => it.amountOriginal);

  it('외화 → 원화: 화면에 보이던 원화 배분이 그대로 품목 금액이 된다', () => {
    const d = make('JPY', [2000, 1280]);
    const next = switchCurrency(d, 'KRW', 9.1234, null);
    expect(next.currency).toBe('KRW');
    expect(amounts(next)).toEqual(previewKrw(d, 9.1234)!.boxKrw);
    expect(amounts(next).reduce((a, b) => a + b, 0)).toBe(29925);
  });
  it('원화 → 외화: 통화의 최소 단위로 맞추고 품목 합이 총액과 같다', () => {
    expect(amounts(switchCurrency(make('KRW', [18247, 11678]), 'JPY', null, 9.1234))).toEqual([2000, 1280]);
    expect(amounts(switchCurrency(make('KRW', [10000]), 'USD', null, 1390.5))).toEqual([7.19]);
    expect(amounts(switchCurrency(make('KRW', [1000, 1000, 1000]), 'JPY', null, 9)).reduce((a, b) => a + b, 0)).toBe(333);
  });
  it('외화 → 다른 외화는 원화를 거친다', () => {
    expect(amounts(switchCurrency(make('USD', [10]), 'JPY', 1400, 10))).toEqual([1400]);
  });
  it('할인(음수) 품목도 부호를 지킨다', () => {
    expect(amounts(switchCurrency(make('JPY', [1000, -100]), 'KRW', 10, null))).toEqual([10000, -1000]);
  });
  it('환율을 모르거나 금액이 비어 있으면 숫자는 그대로, 통화만 바꾼다', () => {
    expect(switchCurrency(make('JPY', [3280]), 'KRW', null, null)).toMatchObject({ currency: 'KRW', items: [{ amountOriginal: 3280 }] });
    expect(switchCurrency(make('KRW', [3280]), 'JPY', null, null)).toMatchObject({ currency: 'JPY', items: [{ amountOriginal: 3280 }] });
    expect(switchCurrency(make('JPY', [0]), 'KRW', 9, null)).toMatchObject({ currency: 'KRW', items: [{ amountOriginal: 0 }] });
  });
  it('승인 문자 청구액이 있으면 그 금액으로 바꾸고, 원화가 되면 청구액은 비운다', () => {
    const next = switchCurrency(make('JPY', [3280], { krwCharged: 30100 }), 'KRW', null, null);
    expect(amounts(next)).toEqual([30100]);
    expect(next.krwCharged).toBeNull();
  });
  it('통화를 못 읽은 영수증에 외화를 정하면 청구액이 있어도 읽은 숫자를 지킨다', () => {
    expect(switchCurrency(make('', [3280], { krwCharged: 30100 }), 'JPY', null, 9)).toMatchObject({
      currency: 'JPY', krwCharged: 30100, items: [{ amountOriginal: 3280 }],
    });
  });
  it('쪼갠 품목은 바꾼 뒤에도 같은 값으로 합쳐진다', () => {
    const d = make('JPY', [3000]);
    const split = splitItem({ ...d, items: [{ ...d.items[0], quantity: 3 }] }, d.items[0].id, ids());
    const next = switchCurrency(split, 'KRW', 9.1234, null);
    const merged = mergeSplit(next, next.items[0].id);
    expect(amounts(merged)).toEqual([27370]);
  });
  it('같은 통화면 그대로', () => {
    const d = make('JPY', [3280]);
    expect(switchCurrency(d, 'JPY', 9, 9)).toBe(d);
  });
});

describe('scheduleMatchesCategory', () => {
  it('카테고리와 일정 이름이 맞으면 추천', () => {
    expect(scheduleMatchesCategory('food', '도톤보리 먹방')).toBe(true);
    expect(scheduleMatchesCategory('sightseeing', 'USJ 입장')).toBe(true);
    expect(scheduleMatchesCategory('food', '오사카성 공원')).toBe(false);
    expect(scheduleMatchesCategory('other', '도톤보리 먹방')).toBe(false);
  });
});

// 노션 40번 키워드 표(프로토타입 REC_KW와 같음)
describe('scheduleMatchesCategory 키워드 표', () => {
  const cases: [string, string[]][] = [
    ['food', ['석식', '저녁 자유식', '점심', '아침', '먹방', '이치란 라멘', '맛집', '카페', '디저트', '타코야키', '야키니쿠', '뷔페']],
    ['transport', ['공항 이동', '간사이공항', '버스', '기차', '지하철', '택시', '오사카 → 교토', '항공', '난바역', '패스포트']],
    ['shopping', ['린쿠 아울렛', '쇼핑', '신사이바시 자유시간', '구로몬 시장', '백화점', '돈키호테', '면세', '도톤보리 거리']],
    ['sightseeing', ['입장', '투어', '유니버설 스튜디오', '나라 공원', '오사카성', '기요미즈데라', '절', '체험', '박물관', '전망대', '신사', '사원', '주유패스', 'USJ']],
    ['lodging', ['호텔', '숙소', '체크인', '체크아웃', '료칸', '숙박']],
  ];
  it.each(cases)('%s 키워드가 든 일정은 추천', (category, titles) => {
    for (const t of titles) expect([t, scheduleMatchesCategory(category, t)]).toEqual([t, true]);
  });
  it('여러 카테고리에 걸리면 각 카테고리에서 모두 추천(호텔 석식 뷔페 = 식비·숙소)', () => {
    expect(scheduleMatchesCategory('food', '호텔 석식 뷔페')).toBe(true);
    expect(scheduleMatchesCategory('lodging', '호텔 석식 뷔페')).toBe(true);
    expect(scheduleMatchesCategory('shopping', '호텔 석식 뷔페')).toBe(false);
  });
  it('기타는 추천 없음, 카테고리를 바꾸면 결과가 바뀐다', () => {
    expect(scheduleMatchesCategory('other', '호텔 석식 뷔페')).toBe(false);
    expect(scheduleMatchesCategory('food', '오사카성')).toBe(false);
    expect(scheduleMatchesCategory('sightseeing', '오사카성')).toBe(true);
  });
});

// 지출-일정 자동 연결(노션 45번) 후보 고르기
describe('pickScheduleByName', () => {
  const s = (id: string, dayIndex: number, title: string) => ({ id, dayIndex, title });
  const items = [s('d1', 1, '이치란 라멘'), s('a', 2, '이치란 라멘'), s('b', 2, '오사카성'), s('c', 2, '이치란 라멘 난바점'), s('e', 3, '이치란 라멘')];
  const ichiran = (t: string) => t.startsWith('이치란');
  const base = { items, dayIndex: 2, paidTime: '18:00', linkedIds: new Set<string>(), matches: ichiran };
  it('같은 이름 일정이 여러 날이면 결제일 일정', () => {
    expect(pickScheduleByName(base)).toBe('a');
    expect(pickScheduleByName({ ...base, dayIndex: 3 })).toBe('e');
  });
  it('맞는 일정이 없으면 null', () => {
    expect(pickScheduleByName({ ...base, matches: () => false })).toBeNull();
    expect(pickScheduleByName({ ...base, dayIndex: 4 })).toBeNull();
  });
  it('같은 날 같은 가게가 2개면 아직 지출이 안 붙은 일정 우선', () => {
    expect(pickScheduleByName({ ...base, linkedIds: new Set(['a']) })).toBe('c');
    expect(pickScheduleByName({ ...base, linkedIds: new Set(['a', 'c']) })).toBe('a');
  });
  it('새벽(4시 전) 결제는 전날 일정도 비교한다', () => {
    const night = { ...base, dayIndex: 3, matches: (t: string) => t === '오사카성' };
    expect(pickScheduleByName({ ...night, paidTime: '01:30' })).toBe('b');
    expect(pickScheduleByName({ ...night, paidTime: '03:59' })).toBe('b');
    expect(pickScheduleByName({ ...night, paidTime: '04:00' })).toBeNull();
    expect(pickScheduleByName({ ...night, paidTime: null })).toBeNull();
    // 결제일 일정이 먼저, 이미 붙었으면 전날 일정
    expect(pickScheduleByName({ ...base, dayIndex: 3, paidTime: '00:10' })).toBe('e');
    expect(pickScheduleByName({ ...base, dayIndex: 3, paidTime: '00:10', linkedIds: new Set(['e']) })).toBe('a');
  });
});
