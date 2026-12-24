import { FunctionsFetchError, FunctionsHttpError } from '@supabase/supabase-js';

import { type CategoryCode, toCategory } from '@/lib/category';
import type { DupCandidate } from '@/lib/duplicate';
import { toUserError, type UserError } from '@/lib/errors';
import type { ParseResult } from '@/lib/expenseForm';
import type { VoiceParse } from '@/lib/voice';
import type { RoomEvent } from '@/lib/activity';
import type { TransferRecord } from '@/lib/settleView';
import type { ScheduleItem } from '@/lib/schedule';
import type { SpotExpense, SpotParticipant } from '@/lib/spotSettle';
import type { BookingInfo } from './hanatour';
import type { Json, Tables } from '@/types/database';
import type { AppNotification, BalanceRow, BudgetPlan, ExpenseId, FxSource, Krw, MemberId, MyRoom, MyShare, RoomId, RoomMember, RoomStatus, SaveExpensePayload, TripBudget } from '@/types/domain';

import { supabase } from './supabase';

export type Room = Tables<'rooms'>;

// 피드 한 줄. 박스는 상세에서만 읽는다. 결제자(참여자 ID)·기록자(profile ID) 이름은 멤버 목록으로 붙인다.
export type FeedRow = {
  id: ExpenseId;
  merchant: string | null;
  paidLocalDate: string;
  paidLocalTime: string | null;
  createdAt: string;
  currency: string;
  amountOriginal: number;
  krwAmount: number | null;
  fxSource: FxSource;
  source: string;
  payerKind: 'member' | 'pool';
  payerMemberId: MemberId | null;
  createdBy: string | null;
  needsReview: boolean;
  visibility: 'shared' | 'private';
  category: CategoryCode;
  scheduleId: string | null; // 패키지 일정 연결. 정산·예산 계산은 이 값을 보지 않는다.
  flags: string[]; // 'auto_prepay' | 'budget_excluded' 같은 표시용 태그
  itemNames: string[]; // 일정표 품목 요약용('라멘 ×2'). 2개 이상이면 수량을 붙인다(노션 45번)
};

// 이 자리 정산 한 건. 금액은 서버가 계산하지 않고 박스 원화를 그대로 준다 —
// 1인 금액은 lib/spotSettle이 장부와 같은 규칙으로 접는다.
export type SpotSettle = {
  id: string;
  roomId: RoomId;
  scheduleId: string;
  scheduleTitle: string;
  scheduleTime: string;
  payerMemberId: MemberId;
  token: string;
  sentAt: string | null;
  /** QR 참여자에게 보여줄 계좌가 결제자에게 등록돼 있는가 */
  payerHasAccount: boolean;
  expenses: (SpotExpense & { selected: boolean })[];
  participants: SpotParticipantRow[];
};

/**
 * 보낸 뒤에는 서버가 계산한 share가 정답이다 — 품목 지정이 바뀌면 사람마다 금액이 달라지므로
 * 화면이 1/n로 다시 계산하면 안 된다(작성 중에는 화면이 즉시 미리보기를 만든다).
 */
export type SpotParticipantRow = SpotParticipant & { reportedAt: string | null; share: number };

// 복합 FK 임베드는 생성 타입이 추론하지 못해 행 타입을 직접 적는다.
export type ExpenseDetail = Tables<'expenses'> & {
  expense_items: (Tables<'expense_items'> & { item_assignees: { member_id: string }[] })[];
  expense_scope: { member_id: string }[];
  expense_photos: { storage_path: string; kind: string }[];
};

// 정산 전 확인 단계(명세 4)용 한 줄. RLS가 남의 '나만 보기' 지출은 돌려주지 않는다.
export type PrivateExpenseRow = {
  id: ExpenseId;
  merchant: string | null;
  paidLocalDate: string;
  currency: string;
  amountOriginal: number;
  krwAmount: Krw | null;
};

export type CommentRow = { id: string; authorId: string; body: string; createdAt: string };

export type PayoutAccount = {
  registered: boolean;
  bankName: string | null;
  holderName: string | null;
  accountMasked: string | null;
  accountNumber: string | null; // 본인이거나 내가 줄 돈이 있을 때만 원문
};

export type InvitePreview = {
  roomId: RoomId;
  roomName: string;
  inviterNickname: string;
  memberCount: number;
  alreadyMember: boolean;
  startDate: string | null;
  endDate: string | null;
  baseCurrency: string;
  expenseCount: number;
  members: { name: string; guest: boolean }[]; // 방장 먼저, 참여 순
  guests: { memberId: MemberId; name: string }[]; // 나 고르기 후보. 이 방에 내 행이 있으면 빈 배열
};

export type CurrentInvite = { token: string; code: string; expiresAt: string };

// 서버 JOIN_UNAVAILABLE(게스트 삭제·이미 연결됨). 에러 표(lib/errors)에 없는 코드라 여기서 문구를 붙인다.
const JOIN_UNAVAILABLE: UserError = { code: 'UNKNOWN', message: '참여할 수 없는 여행이에요.' };

// supabase 응답의 error를 사용자 에러로 바꿔 throw한다.
function unwrap<T>({ data, error }: { data: T | null; error: unknown }): T {
  if (error) throw toUserError(error);
  return data as T; // error가 없으면 data가 있다
}

export type FxRateResult =
  | { base_date: string; rate: number; source: 'kexim' | 'krw' }
  | { status: 'pending' | 'unsupported' };

const PARSE_TIMEOUT_MS = 30_000;

// Edge Function 에러를 사용자 에러로 바꾼다. 본문은 {error:{code}}(_shared/http.ts).
async function functionError(error: unknown): Promise<unknown> {
  if (error instanceof FunctionsHttpError) {
    const body = await (error.context as Response).json().catch(() => null);
    return toUserError(body ?? { status: (error.context as Response).status });
  }
  if (error instanceof FunctionsFetchError) {
    const cause = error.context as { name?: string } | undefined;
    return cause?.name === 'AbortError' ? toUserError({ message: 'PARSE_TIMEOUT' }) : toUserError(cause);
  }
  return toUserError(error);
}

// _spot_payload(jsonb) → SpotSettle. 키 이름만 바꾸고 계산은 하지 않는다.
function toSpotSettle(raw: unknown): SpotSettle {
  const r = raw as Record<string, never>;
  const num = (v: unknown) => Number(v ?? 0);
  return {
    id: r.id,
    roomId: r.room_id,
    scheduleId: r.schedule_id,
    scheduleTitle: r.schedule_title ?? '',
    scheduleTime: r.schedule_time ?? '',
    payerMemberId: r.payer_member_id,
    token: r.token,
    sentAt: r.sent_at ?? null,
    payerHasAccount: !!r.payer_has_account,
    expenses: ((r.expenses ?? []) as Record<string, never>[]).map((e) => ({
      id: e.id,
      merchant: e.merchant ?? '지출',
      payerMemberId: e.payer_member_id,
      krwAmount: num(e.krw_amount),
      boxes: ((e.boxes ?? []) as unknown[]).map(num),
      currency: e.currency,
      amountOriginal: num(e.amount_original),
      selected: !!e.selected,
    })),
    participants: ((r.participants ?? []) as Record<string, never>[]).map((p) => ({
      memberId: p.member_id,
      isQr: !!p.is_qr,
      reportedAt: p.reported_at ?? null,
      share: num(p.share),
      confirmed: !!p.confirmed,
    })),
  };
}

export const api = {
  async createRoom(input: { name: string; baseCurrency: string; startDate?: string; endDate?: string }): Promise<RoomId> {
    return unwrap(
      await supabase.rpc('create_room', {
        p_name: input.name,
        p_base_currency: input.baseCurrency,
        p_start_date: input.startDate,
        p_end_date: input.endDate,
      }),
    );
  },

  async updateRoom(input: { roomId: RoomId; name: string; baseCurrency: string; startDate: string | null; endDate: string | null }): Promise<void> {
    unwrap(
      await supabase.rpc('update_room', {
        p_room_id: input.roomId,
        p_name: input.name,
        p_base_currency: input.baseCurrency,
        // 생성 타입이 함수 인자의 null 허용을 모델링하지 않는다. update_room은 기간 두 칸을 null로 받아 비운다.
        p_start_date: input.startDate as string,
        p_end_date: input.endDate as string,
      }),
    );
  },

  async deleteRoom(roomId: RoomId): Promise<void> {
    unwrap(await supabase.rpc('delete_room', { p_room_id: roomId }));
  },

  async removeMember(input: { roomId: RoomId; memberId: MemberId }): Promise<void> {
    unwrap(await supabase.rpc('remove_member', { p_room_id: input.roomId, p_member_id: input.memberId }));
  },

  async previewInvite(token: string): Promise<InvitePreview> {
    const r = unwrap(await supabase.rpc('preview_invite_detail', { p_token: token })) as {
      room_id: string;
      room_name: string;
      inviter_nickname: string | null;
      member_count: number;
      already_member: boolean;
      start_date: string | null;
      end_date: string | null;
      base_currency: string;
      expense_count: number;
      members: { name: string; guest: boolean }[];
      guests: { member_id: string; name: string }[];
    };
    return {
      roomId: r.room_id,
      roomName: r.room_name,
      inviterNickname: r.inviter_nickname ?? '',
      memberCount: r.member_count,
      alreadyMember: r.already_member,
      startDate: r.start_date,
      endDate: r.end_date,
      baseCurrency: r.base_currency,
      expenseCount: r.expense_count,
      members: r.members,
      guests: r.guests.map((g) => ({ memberId: g.member_id, name: g.name })),
    };
  },

  // guestMemberId가 있으면 그 게스트를 내 계정으로 연결해 참여한다(나 고르기).
  async joinRoom(input: { token: string; guestMemberId?: MemberId }): Promise<RoomId> {
    const res = input.guestMemberId
      ? await supabase.rpc('join_room_as_guest', { p_token: input.token, p_guest_member_id: input.guestMemberId })
      : await supabase.rpc('join_room', { p_token: input.token });
    if ((res.error as { message?: string } | null)?.message === 'JOIN_UNAVAILABLE') throw JOIN_UNAVAILABLE;
    return unwrap(res);
  },

  // 참여 코드 6자리 → 초대 토큰. 서버는 없거나 만료된 코드에 null을 준다(실패 기록이 롤백되지 않게) → INVITE_INVALID.
  // 1시간에 10번 틀리면 TOO_MANY_ATTEMPTS — 에러 표에 없어 UNKNOWN('잠시 후 다시 시도해 주세요')으로 보인다.
  async resolveInviteCode(code: string): Promise<string> {
    const token = unwrap(await supabase.rpc('resolve_invite_code', { p_code: code })) as string | null;
    if (!token) throw toUserError({ message: 'INVITE_INVALID' });
    return token;
  },

  // 초대 시트용 현재 링크·코드. 7일이 지났으면 서버가 새로 발급해 준다.
  async currentInvite(roomId: RoomId): Promise<CurrentInvite> {
    const r = unwrap(await supabase.rpc('current_invite', { p_room_id: roomId })) as { token: string; code: string; expires_at: string };
    return { token: r.token, code: r.code, expiresAt: r.expires_at };
  },

  async myRooms(): Promise<MyRoom[]> {
    const rows = unwrap(await supabase.rpc('my_rooms'));
    return rows.map((r) => ({
      roomId: r.room_id,
      name: r.name,
      baseCurrency: r.base_currency,
      startDate: r.start_date,
      endDate: r.end_date,
      status: r.status as RoomStatus,
      memberCount: r.member_count,
      myNet: r.my_net,
      mySpent: r.my_spent,
      totalKrw: r.total_krw,
      hasBooking: r.has_booking,
    }));
  },

  // 내 통계: 지출 1건당 내 분담액. 기간·카테고리 집계는 화면에서 한다(src/lib/budget.ts).
  async myExpenseShares(roomId: RoomId): Promise<MyShare[]> {
    const rows = unwrap(await supabase.rpc('my_expense_shares', { p_room_id: roomId }));
    return rows.map((r) => ({
      expenseId: r.expense_id,
      paidLocalDate: r.paid_local_date,
      category: r.category as CategoryCode | null,
      merchant: r.merchant,
      payerKind: r.payer_kind as 'member' | 'pool',
      payerMemberId: r.payer_member_id,
      visibility: r.visibility as 'shared' | 'private',
      currency: r.currency,
      amountOriginal: Number(r.amount_original),
      krwAmount: r.krw_amount,
      myShare: r.my_share,
    }));
  },

  async myBudget(roomId: RoomId): Promise<TripBudget | null> {
    const rows = unwrap(await supabase.from('trip_budgets').select('*').eq('room_id', roomId));
    const row = rows[0];
    if (!row) return null;
    return {
      totalKrw: row.total_krw,
      allocMode: row.alloc_mode as TripBudget['allocMode'],
      alloc: (row.alloc ?? {}) as Partial<Record<CategoryCode, number>>,
      appliedPlan: (row.applied_plan ?? null) as TripBudget['appliedPlan'],
    };
  },

  async saveBudget(input: { roomId: RoomId; totalKrw: number; allocMode: TripBudget['allocMode']; alloc: Partial<Record<CategoryCode, number>> }): Promise<void> {
    unwrap(
      await supabase.rpc('save_trip_budget', {
        p_room_id: input.roomId,
        p_total_krw: input.totalKrw,
        p_alloc_mode: input.allocMode,
        p_alloc: input.alloc,
      }),
    );
  },

  async applyBudgetPlan(input: { roomId: RoomId; plan: BudgetPlan | null }): Promise<void> {
    unwrap(await supabase.rpc('apply_budget_plan', { p_room_id: input.roomId, p_plan: input.plan }));
  },

  // member_profiles 뷰에는 FK가 없어 임베드할 수 없으므로 두 번 조회해 합친다.
  async roomMembers(roomId: RoomId): Promise<RoomMember[]> {
    const members = unwrap(
      await supabase.from('room_members').select('*').eq('room_id', roomId).order('joined_at').order('id'),
    );
    const userIds = members.flatMap((m) => (m.user_id ? [m.user_id] : []));
    const profiles = userIds.length
      ? unwrap(await supabase.from('member_profiles').select('*').in('id', userIds))
      : [];
    const byId = new Map(profiles.map((p) => [p.id, p]));
    return members.map((m) => {
      const p = m.user_id ? byId.get(m.user_id) : undefined;
      return {
        id: m.id,
        kind: m.kind as RoomMember['kind'],
        userId: m.user_id,
        name: m.guest_name ?? p?.nickname ?? '탈퇴한 사용자',
        avatarUrl: p?.avatar_url ?? null,
        representativeMemberId: m.representative_member_id,
        joinedAt: m.joined_at,
        leftAt: m.left_at,
        spotOnly: m.spot_only,
      };
    });
  },

  async room(roomId: RoomId): Promise<Room> {
    return unwrap(await supabase.from('rooms').select('*').eq('id', roomId).single());
  },

  // 여행 패스 구매 기록. 없으면 null(무료 이용 중).
  async roomPass(roomId: RoomId): Promise<Tables<'room_passes'> | null> {
    return unwrap(await supabase.from('room_passes').select('*').eq('room_id', roomId).maybeSingle());
  },

  // 비용 때문에 자동 재시도하지 않는다(ARCHITECTURE §5.2). 사용자가 signal로 취소하면 원래 에러를 그대로 던진다.
  async parseExpense(
    req: { roomId: RoomId; kind: 'image' | 'text' | 'ocr'; storagePath?: string; text?: string; baseCurrency: string; roomStartDate?: string;
      schedules?: { date: string; title: string }[] },
    signal?: AbortSignal,
  ): Promise<ParseResult> {
    const { data, error } = await supabase.functions.invoke<ParseResult>('parse-expense', {
      body: {
        room_id: req.roomId,
        kind: req.kind,
        storage_path: req.storagePath,
        text: req.text,
        base_currency: req.baseCurrency,
        room_start_date: req.roomStartDate,
        schedules: req.schedules,
      },
      signal,
      timeout: PARSE_TIMEOUT_MS,
    });
    if (error) throw signal?.aborted ? error : await functionError(error);
    return data!;
  },

  // 음성으로 입력: 한 발화 → 가게·사람·품목·금액 여러 건(parse-expense kind 'voice'). names = 사람 인식에 쓸 참여자 이름,
  // stores = 화면에 이미 있는 가게(같은 가게를 같은 이름으로 묶게), current = 화면의 품목(이어 말하기로 고치기·가게 이름 바꾸기).
  async parseVoice(req: {
    roomId: RoomId;
    text: string;
    names: string[];
    stores: string[];
    baseCurrency: string;
    current: { key: string; store: string | null; title: string; quantity: number; amount: number; who: string[] }[];
  }): Promise<VoiceParse> {
    const { data, error } = await supabase.functions.invoke<VoiceParse>('parse-expense', {
      body: {
        room_id: req.roomId,
        kind: 'voice',
        text: req.text,
        names: req.names,
        stores: req.stores,
        base_currency: req.baseCurrency,
        ...(req.current.length ? { current: req.current } : {}),
      },
      timeout: PARSE_TIMEOUT_MS,
    });
    if (error) throw await functionError(error);
    return data!;
  },

  // AI 예산 코칭(내 통계). kind='alloc'이면 카테고리 배분 비율, 'plans'면 조정안 2~3개.
  async budgetCoach<T extends { alloc: Partial<Record<CategoryCode, number>> } | { plans: BudgetPlan[] }>(
    body: Record<string, unknown>,
  ): Promise<T> {
    const { data, error } = await supabase.functions.invoke<T>('budget-coach', { body });
    if (error) throw await functionError(error);
    if (!data) throw new Error('EMPTY');
    return data;
  },

  async fxRate(date: string, currency: string): Promise<FxRateResult> {
    const { data, error } = await supabase.functions.invoke<FxRateResult>('fx-rate', { body: { date, currency } });
    if (error) throw await functionError(error);
    return data!;
  },

  async saveExpense(payload: SaveExpensePayload, expectedVersion: number | null): Promise<{ id: string; version: number }> {
    const r = unwrap(
      await supabase.rpc('save_expense', {
        p_payload: payload as unknown as Json,
        p_expected_version: expectedVersion ?? undefined,
      }),
    ) as { id: string; version: number };
    return { id: r.id, version: r.version };
  },

  // 중복 감지용: sinceIso 이후에 기록된 활성 지출(lib/duplicate는 72시간 창을 쓴다).
  async recentExpenses(roomId: RoomId, sinceIso: string): Promise<DupCandidate[]> {
    const rows = unwrap(
      await supabase
        .from('expenses')
        .select('id, merchant, paid_local_date, paid_local_time, currency, amount_original, krw_amount, created_at')
        .eq('room_id', roomId)
        .is('deleted_at', null)
        .gte('created_at', sinceIso),
    );
    return rows.map((r) => ({
      id: r.id,
      merchant: r.merchant,
      paidLocalDate: r.paid_local_date,
      paidLocalTime: r.paid_local_time,
      currency: r.currency,
      amountOriginal: Number(r.amount_original),
      krwAmount: r.krw_amount,
      createdAt: r.created_at,
    }));
  },

  async feed(roomId: RoomId): Promise<FeedRow[]> {
    const rows = unwrap(
      await supabase
        .from('expenses')
        .select(
          'id, merchant, paid_local_date, paid_local_time, created_at, currency, amount_original, krw_amount, fx_source, source, payer_kind, payer_member_id, created_by, needs_review, visibility, category, schedule_id, flags, expense_items(name_ko, name_original, quantity, position)',
        )
        .eq('room_id', roomId)
        .is('deleted_at', null)
        .order('paid_local_date', { ascending: false })
        .order('created_at', { ascending: false })
        .order('position', { referencedTable: 'expense_items' }),
    );
    return rows.map((r) => ({
      id: r.id,
      merchant: r.merchant,
      paidLocalDate: r.paid_local_date,
      paidLocalTime: r.paid_local_time,
      createdAt: r.created_at,
      currency: r.currency,
      amountOriginal: Number(r.amount_original),
      krwAmount: r.krw_amount,
      fxSource: r.fx_source as FxSource,
      source: r.source,
      payerKind: r.payer_kind as FeedRow['payerKind'],
      payerMemberId: r.payer_member_id,
      createdBy: r.created_by,
      needsReview: r.needs_review,
      visibility: r.visibility as FeedRow['visibility'],
      category: toCategory(r.category),
      scheduleId: r.schedule_id,
      flags: r.flags,
      itemNames: (r.expense_items ?? []).map(
        (i) => `${i.name_ko?.trim() || i.name_original}${i.quantity > 1 ? ` ×${i.quantity}` : ''}`,
      ),
    }));
  },

  async expense(id: ExpenseId): Promise<ExpenseDetail> {
    return unwrap<ExpenseDetail>(
      await supabase
        .from('expenses')
        .select('*, expense_items(*, item_assignees(member_id)), expense_scope(member_id), expense_photos(storage_path, kind)')
        .eq('id', id)
        .is('deleted_at', null)
        .order('position', { referencedTable: 'expense_items' })
        .single()
        .overrideTypes<ExpenseDetail, { merge: false }>(),
    );
  },

  // 내 '나만 보기' 지출(날짜순). RLS가 남의 private 행을 막으므로 created_by 조건은 두지 않는다.
  async myPrivateExpenses(roomId: RoomId): Promise<PrivateExpenseRow[]> {
    const rows = unwrap(
      await supabase
        .from('expenses')
        .select('id, merchant, paid_local_date, currency, amount_original, krw_amount')
        .eq('room_id', roomId)
        .eq('visibility', 'private')
        .is('deleted_at', null)
        .order('paid_local_date'),
    );
    return rows.map((r) => ({
      id: r.id,
      merchant: r.merchant,
      paidLocalDate: r.paid_local_date,
      currency: r.currency,
      amountOriginal: Number(r.amount_original),
      krwAmount: r.krw_amount,
    }));
  },

  // 방 활동 시스템 메시지. INSERT는 RPC 안에서만 한다(ARCHITECTURE §3). 최근 200건만 읽는다.
  async roomEvents(roomId: RoomId): Promise<RoomEvent[]> {
    const rows = unwrap(
      await supabase
        .from('room_events')
        .select('id, kind, actor_id, target_member_id, payload, created_at')
        .eq('room_id', roomId)
        .order('created_at', { ascending: false })
        .limit(200),
    );
    return rows.map((r) => ({
      id: r.id,
      kind: r.kind as RoomEvent['kind'],
      actorId: r.actor_id,
      targetMemberId: r.target_member_id,
      payload: r.payload as Record<string, unknown>,
      createdAt: r.created_at,
    }));
  },

  // 소프트 삭제된 댓글은 숨긴다. 작성자 이름은 멤버 목록(userId)으로 붙인다.
  async comments(expenseId: ExpenseId): Promise<CommentRow[]> {
    const rows = unwrap(
      await supabase.from('comments').select('id, author_id, body, created_at').eq('expense_id', expenseId).is('deleted_at', null).order('created_at'),
    );
    return rows.map((r) => ({ id: r.id, authorId: r.author_id, body: r.body, createdAt: r.created_at }));
  },

  // comments는 직접 INSERT 예외(ARCHITECTURE §4). RLS가 author_id = 본인·방 멤버를 강제한다. id는 클라이언트 UUID.
  async addComment(input: { id: string; expenseId: ExpenseId; roomId: RoomId; authorId: string; body: string }): Promise<void> {
    unwrap(
      await supabase
        .from('comments')
        .insert({ id: input.id, expense_id: input.expenseId, room_id: input.roomId, author_id: input.authorId, body: input.body }),
    );
  },

  // 본문만 고칠 수 있다(컬럼 권한 body·deleted_at). RLS가 본인 행만 허용한다.
  async editComment(id: string, body: string): Promise<void> {
    unwrap(await supabase.from('comments').update({ body }).eq('id', id));
  },

  // RLS가 본인 행만 고치게 한다. 남의 댓글이면 0행이라 조용히 끝난다.
  async deleteComment(id: string): Promise<void> {
    unwrap(await supabase.from('comments').update({ deleted_at: new Date().toISOString() }).eq('id', id));
  },

  async deleteExpense(id: ExpenseId, expectedVersion: number): Promise<void> {
    unwrap(await supabase.rpc('delete_expense', { p_id: id, p_expected_version: expectedVersion }));
  },

  // 확정된 건수를 돌려준다. 호출 전에 fx-rate로 캐시를 채운다(ARCHITECTURE §5.1).
  async reconfirmPendingFx(roomId: RoomId): Promise<number> {
    return unwrap(await supabase.rpc('reconfirm_pending_fx', { p_room_id: roomId }));
  },

  // [합치기]용: 저장된 지출을 save_expense payload 형태로 다시 읽는다(원화는 서버 값이라 넣지 않는다).
  async expensePayload(id: string): Promise<{ payload: SaveExpensePayload; version: number }> {
    const e = await api.expense(id);
    return {
      version: e.version,
      payload: {
        id: e.id,
        room_id: e.room_id,
        payer_kind: e.payer_kind as SaveExpensePayload['payer_kind'],
        payer_member_id: e.payer_member_id,
        source: e.source as SaveExpensePayload['source'],
        merchant: e.merchant,
        paid_local_date: e.paid_local_date,
        paid_local_time: e.paid_local_time,
        currency: e.currency,
        krw_charged: e.krw_charged,
        // 수동 환율로 확정된 지출은 같은 환율을 다시 보내야 재확정되지 않는다.
        manual_rate: e.fx_source === 'manual' ? Number(e.fx_rate) : null,
        card_last4: e.card_last4,
        needs_review: e.needs_review,
        category: toCategory(e.category),
        ai_result: e.ai_result,
        scope_member_ids: e.expense_scope.map((s) => s.member_id),
        items: e.expense_items.map((it) => ({
          id: it.id,
          position: it.position,
          name_original: it.name_original,
          name_ko: it.name_ko,
          quantity: Number(it.quantity),
          amount_original: Number(it.amount_original),
          needs_review: it.needs_review,
          is_adjustment: it.is_adjustment,
          assignee_member_ids: it.item_assignees.map((a) => a.member_id),
        })),
        photos: e.expense_photos.map((p) => ({ storage_path: p.storage_path, kind: p.kind as 'receipt' | 'capture' })),
      },
    };
  },

  // 순잔액의 유일한 정답(ADR-007). fx_pending_count는 모든 행에 같은 값이 실린다.
  async roomBalances(roomId: RoomId, confirmedOnly = false): Promise<{ rows: BalanceRow[]; fxPendingCount: number }> {
    const rows = unwrap(await supabase.rpc('room_balances', { p_room_id: roomId, p_confirmed_only: confirmedOnly }));
    return {
      fxPendingCount: rows[0]?.fx_pending_count ?? 0,
      rows: rows.map((r) => ({
        memberId: r.member_id,
        kind: r.kind as BalanceRow['kind'],
        representativeMemberId: r.representative_member_id,
        joinedAt: r.joined_at,
        leftAt: r.left_at,
        paid: r.paid,
        owed: r.owed,
        net: r.net,
      })),
    };
  },

  // expenses에는 updated_at이 없어 이력의 마지막 시각을 장부 변경 시각으로 쓴다.
  async lastExpenseChangeAt(roomId: RoomId): Promise<string | null> {
    const rows = unwrap(
      await supabase.from('expense_history').select('at').eq('room_id', roomId).order('at', { ascending: false }).limit(1),
    );
    return rows[0]?.at ?? null;
  },

  async transfers(roomId: RoomId): Promise<TransferRecord[]> {
    const rows = unwrap(
      await supabase
        .from('transfers')
        .select('id, from_member_id, to_member_id, amount_krw, confirmed_at, voided_at, void_reason, created_at')
        .eq('room_id', roomId)
        .order('created_at'),
    );
    return rows.map((r) => ({
      id: r.id,
      from: r.from_member_id,
      to: r.to_member_id,
      amount: r.amount_krw,
      confirmedAt: r.confirmed_at,
      voidedAt: r.voided_at,
      voidReason: r.void_reason as TransferRecord['voidReason'],
      createdAt: r.created_at,
    }));
  },

  // id는 클라이언트 UUID라 같은 요청을 다시 보내도 1건만 남는다.
  async recordTransfer(input: { id: string; roomId: RoomId; from: MemberId; to: MemberId; amount: Krw }): Promise<void> {
    unwrap(
      await supabase.rpc('record_transfer', {
        p_id: input.id,
        p_room_id: input.roomId,
        p_from_member_id: input.from,
        p_to_member_id: input.to,
        p_amount_krw: input.amount,
      }),
    );
  },

  async confirmTransfer(id: string): Promise<void> {
    unwrap(await supabase.rpc('confirm_transfer', { p_id: id }));
  },

  async rejectTransfer(id: string): Promise<void> {
    unwrap(await supabase.rpc('reject_transfer', { p_id: id }));
  },

  async cancelTransfer(id: string): Promise<void> {
    unwrap(await supabase.rpc('cancel_transfer', { p_id: id }));
  },

  async setPayoutAccount(input: { bankCode: string; bankName: string; holderName: string; accountNumber: string }): Promise<void> {
    unwrap(
      await supabase.rpc('set_payout_account', {
        p_bank_code: input.bankCode,
        p_bank_name: input.bankName,
        p_holder_name: input.holderName,
        p_account_number: input.accountNumber,
      }),
    );
  },

  // 내 계좌 요약. RLS가 본인 행만 보여준다. 원문은 암호문뿐이라 읽지 않는다.
  async myPayoutAccount(): Promise<{ bankCode: string; bankName: string; holderName: string; accountLast4: string } | null> {
    const { data: r, error } = await supabase.from('payout_accounts').select('bank_code, bank_name, holder_name, account_last4').maybeSingle();
    if (error) throw toUserError(error);
    return r && { bankCode: r.bank_code, bankName: r.bank_name, holderName: r.holder_name, accountLast4: r.account_last4 };
  },

  async getPayoutAccount(roomId: RoomId, ownerMemberId: MemberId): Promise<PayoutAccount> {
    const [r] = unwrap(await supabase.rpc('get_payout_account', { p_room_id: roomId, p_owner_member_id: ownerMemberId }));
    return {
      registered: r?.registered ?? false,
      bankName: r?.bank_name ?? null,
      holderName: r?.holder_name ?? null,
      accountMasked: r?.account_masked ?? null,
      accountNumber: r?.account_number ?? null,
    };
  },

  async requestPayoutAccount(roomId: RoomId, ownerMemberId: MemberId): Promise<void> {
    unwrap(await supabase.rpc('request_payout_account', { p_room_id: roomId, p_owner_member_id: ownerMemberId }));
  },

  // 게스트(ADR-011). 대표자를 비우면 서버가 호출자로 정한다.
  async addGuest(input: { roomId: RoomId; name: string; representativeMemberId?: MemberId }): Promise<MemberId> {
    return unwrap(
      await supabase.rpc('add_guest', {
        p_room_id: input.roomId,
        p_name: input.name,
        p_representative_member_id: input.representativeMemberId,
      }),
    );
  },

  // 안 넘긴 값은 서버가 유지한다.
  async updateGuest(input: { memberId: MemberId; name?: string; representativeMemberId?: MemberId }): Promise<void> {
    unwrap(
      await supabase.rpc('update_guest', {
        p_member_id: input.memberId,
        p_name: input.name,
        p_representative_member_id: input.representativeMemberId,
      }),
    );
  },

  async removeGuest(memberId: MemberId): Promise<void> {
    unwrap(await supabase.rpc('remove_guest', { p_member_id: memberId }));
  },

  // 끌 때는 주인을 null로 보낸다(서버가 주인·카드를 비운다). 키를 빼면 함수 시그니처가 안 맞아 null을 그대로 보낸다.
  async setPool(input: { roomId: RoomId; enabled: boolean; ownerMemberId: MemberId | null; cardLast4: string[] }): Promise<void> {
    unwrap(
      await supabase.rpc('set_pool', {
        p_room_id: input.roomId,
        p_enabled: input.enabled,
        p_owner_member_id: input.ownerMemberId as string,
        p_card_last4: input.cardLast4,
      }),
    );
  },

  // 0원은 서버가 삭제한다(사람당 1행).
  async upsertPoolDeposits(input: { roomId: RoomId; rows: { memberId: MemberId; amountKrw: Krw }[] }): Promise<void> {
    unwrap(
      await supabase.rpc('upsert_pool_deposits', {
        p_room_id: input.roomId,
        p_rows: input.rows.map((r) => ({ member_id: r.memberId, amount_krw: r.amountKrw })),
      }),
    );
  },

  async poolDeposits(roomId: RoomId): Promise<{ memberId: MemberId; amountKrw: Krw }[]> {
    const rows = unwrap(await supabase.from('pool_deposits').select('member_id, amount_krw').eq('room_id', roomId));
    return rows.map((r) => ({ memberId: r.member_id, amountKrw: r.amount_krw }));
  },

  // ───────── 패키지 예약 ─────────
  // 같은 예약번호가 이미 다른 방에 붙어 있는지. 내가 그 방 참여자가 아니면 방 이름은 가려서 온다.
  async bookingOwner(bookingNo: string): Promise<{ roomId: RoomId | null; roomName: string | null } | null> {
    const r = unwrap(
      await supabase.rpc('booking_owner', { p_provider: 'hanatour', p_booking_no: bookingNo }),
    ) as { room_id: string | null; room_name: string | null } | null;
    return r ? { roomId: r.room_id, roomName: r.room_name } : null;
  },

  async linkBooking(input: { roomId: RoomId; booking: BookingInfo }): Promise<void> {
    unwrap(await supabase.rpc('link_booking', { p_room_id: input.roomId, p_payload: input.booking as unknown as Json }));
  },

  async refetchBooking(input: { roomId: RoomId; booking: BookingInfo }): Promise<void> {
    unwrap(await supabase.rpc('refetch_booking', { p_room_id: input.roomId, p_payload: input.booking as unknown as Json }));
  },

  async unlinkBooking(roomId: RoomId): Promise<void> {
    unwrap(await supabase.rpc('unlink_booking', { p_room_id: roomId }));
  },

  async tripBooking(roomId: RoomId): Promise<Tables<'trip_bookings'> | null> {
    return unwrap(await supabase.from('trip_bookings').select('*').eq('room_id', roomId).maybeSingle());
  },

  async scheduleItems(roomId: RoomId): Promise<ScheduleItem[]> {
    const rows = unwrap(
      await supabase
        .from('schedule_items')
        .select('id, day_index, start_time, position, title, includes, excludes, optional, est_amount, edited_at')
        .eq('room_id', roomId)
        .order('day_index')
        .order('position'),
    );
    return rows.map((r) => ({
      id: r.id,
      dayIndex: r.day_index,
      startTime: r.start_time,
      position: r.position,
      title: r.title,
      includes: r.includes,
      excludes: r.excludes,
      optional: r.optional,
      estAmount: r.est_amount,
      edited: r.edited_at !== null,
    }));
  },

  // 내가 숨긴 선택관광만 돌아온다(RLS).
  async hiddenScheduleIds(roomId: RoomId): Promise<string[]> {
    const rows = unwrap(await supabase.from('schedule_hides').select('schedule_id').eq('room_id', roomId));
    return rows.map((r) => r.schedule_id);
  },

  async saveScheduleItem(input: {
    id?: string;
    roomId: RoomId;
    dayIndex: number;
    startTime: string | null;
    title: string;
    includes: string[];
    optional: boolean;
    estAmount: number;
    position?: number; // 새 일정을 넣을 자리([위에/아래에 일정 추가]). 없으면 그날 맨 아래
  }): Promise<string> {
    return unwrap(
      await supabase.rpc('save_schedule_item', {
        p_payload: {
          id: input.id ?? null,
          room_id: input.roomId,
          day_index: input.dayIndex,
          start_time: input.startTime,
          title: input.title,
          includes: input.includes,
          optional: input.optional,
          est_amount: input.estAmount,
          position: input.position ?? null,
        },
      }),
    );
  },

  async deleteScheduleItem(id: string): Promise<void> {
    unwrap(await supabase.rpc('delete_schedule_item', { p_id: id }));
  },

  async setScheduleHidden(input: { scheduleId: string; hidden: boolean }): Promise<void> {
    unwrap(await supabase.rpc('set_schedule_hidden', { p_schedule_id: input.scheduleId, p_hidden: input.hidden }));
  },

  // 지출의 표시용 메타만 바꾼다. 금액·배분·환율은 save_expense가 이미 확정한 그대로 둔다.
  async setExpenseMeta(input: { expenseId: ExpenseId; scheduleId: string | null; flags?: string[] }): Promise<void> {
    unwrap(
      // 생성 타입이 null 인자를 표현하지 못한다. 연결 해제는 인자를 빼서 SQL 기본값 null로 보낸다.
      await supabase.rpc('set_expense_meta', {
        p_expense_id: input.expenseId,
        ...(input.scheduleId ? { p_schedule_id: input.scheduleId } : {}),
        ...(input.flags ? { p_flags: input.flags } : {}),
      }),
    );
  },

  async roomSpotSettles(roomId: RoomId): Promise<SpotSettle[]> {
    const rows = unwrap(await supabase.rpc('room_spot_settles', { p_room_id: roomId }));
    return (rows as unknown[]).map(toSpotSettle);
  },

  async openSpotSettle(scheduleId: string): Promise<SpotSettle> {
    return toSpotSettle(unwrap(await supabase.rpc('open_spot_settle', { p_schedule_id: scheduleId })));
  },

  async sendSpotSettle(input: { spotId: string; expenseIds: ExpenseId[]; memberIds: MemberId[] }): Promise<SpotSettle> {
    return toSpotSettle(
      unwrap(
        await supabase.rpc('send_spot_settle', {
          p_spot_id: input.spotId,
          p_expense_ids: input.expenseIds,
          p_member_ids: input.memberIds,
        }),
      ),
    );
  },

  async confirmSpotTransfer(input: { spotId: string; memberId: MemberId; confirmed: boolean }): Promise<void> {
    unwrap(
      await supabase.rpc('confirm_spot_transfer', {
        p_spot_id: input.spotId,
        p_member_id: input.memberId,
        p_confirmed: input.confirmed,
      }),
    );
  },

  async ackAiNotice(): Promise<void> {
    const { data } = await supabase.auth.getSession();
    const uid = data.session?.user.id;
    if (!uid) throw toUserError({ status: 401 });
    unwrap(await supabase.from('profiles').update({ ai_notice_ack_at: new Date().toISOString() }).eq('id', uid));
  },

  // 내 정보 > 알림 설정: 카테고리별 켜고 끄기(노션 44번). 전체 스위치(push_enabled)와 별개 컬럼이다.
  async updatePushCategory(column: 'push_settle' | 'push_expense' | 'push_room' | 'push_budget', on: boolean): Promise<void> {
    const { data } = await supabase.auth.getSession();
    const uid = data.session?.user.id;
    if (!uid) throw toUserError({ status: 401 });
    const patch: Partial<Record<typeof column, boolean>> = {};
    patch[column] = on;
    unwrap(await supabase.from('profiles').update(patch).eq('id', uid));
  },

  // 알림 목록: 최근 30일, 최신순(노션 44번 ⑦). RLS가 내 것만 돌려준다.
  async notifications(): Promise<AppNotification[]> {
    const since = new Date(Date.now() - 30 * 24 * 60 * 60 * 1000).toISOString();
    const rows = unwrap(
      await supabase
        .from('notifications')
        .select('id, category, trip, body, path, created_at, read_at')
        .gte('created_at', since)
        .order('created_at', { ascending: false }),
    );
    return rows.map((r) => ({
      id: r.id,
      category: r.category as AppNotification['category'],
      trip: r.trip,
      body: r.body,
      path: r.path,
      createdAt: r.created_at,
      readAt: r.read_at,
    }));
  },

  // ids가 null이면 내 알림 전부를 읽음으로 바꾼다.
  async markNotificationsRead(ids: string[] | null): Promise<void> {
    unwrap(await supabase.rpc('mark_notifications_read', ids ? { p_ids: ids } : {}));
  },
};
