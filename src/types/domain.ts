import type { CategoryCode } from '../lib/category';

export type MemberId = string;
export type RoomId = string;
export type ExpenseId = string;

export type Krw = number; // 원 단위 정수

export type RoomStatus = 'settled' | 'settling' | 'shared' | 'solo';
export type FxSource = 'kexim' | 'card_krw' | 'krw' | 'manual' | 'pending';
export type ExpenseSource = 'receipt' | 'card_text' | 'card_image' | 'voice' | 'manual';

export type BalanceRow = {
  memberId: MemberId;
  kind: 'user' | 'guest';
  representativeMemberId: MemberId | null;
  joinedAt: string;
  leftAt: string | null;
  paid: Krw;
  owed: Krw;
  net: Krw;
};

// save_expense(p_payload) 형태. DB 키 그대로 둔다.
export type SaveExpensePayload = {
  id: ExpenseId; // 클라이언트 UUID(request_id 겸용)
  room_id: RoomId;
  payer_kind: 'member' | 'pool';
  payer_member_id: MemberId | null;
  source: ExpenseSource;
  merchant: string | null;
  paid_local_date: string; // YYYY-MM-DD
  paid_local_time?: string | null; // HH:MM[:SS]
  currency: string;
  krw_charged?: Krw | null;
  manual_rate?: number | null;
  card_last4?: string | null;
  needs_review?: boolean;
  ai_result?: unknown;
  category?: CategoryCode | null;
  scope_member_ids: MemberId[];
  items: {
    id: string;
    position: number;
    name_original?: string;
    name_ko?: string | null;
    quantity?: number;
    amount_original: number; // 외화 원본(numeric(18,3)), 원화 아님
    needs_review?: boolean;
    is_adjustment?: boolean;
    assignee_member_ids?: MemberId[];
  }[];
  photos?: { storage_path: string; kind: 'receipt' | 'capture' }[];
};

export type MyRoom = {
  roomId: RoomId;
  name: string;
  baseCurrency: string;
  startDate: string | null;
  endDate: string | null;
  status: RoomStatus;
  memberCount: number;
  myNet: Krw;
  /** 이 여행에서 내 몫으로 잡힌 금액 합계(my_expense_shares와 같은 규칙). 순잔액과 다른 값이다. */
  mySpent: Krw;
  totalKrw: Krw;
  /** 패키지 예약이 붙은 방(홈 카드 '패키지' 배지). */
  hasBooking: boolean;
};

// ─── 내 통계 (my-stats-spec) ───
// 금액은 전부 '내 몫' 기준이다. 서버(my_expense_shares)가 지출 1건당 분담액을 내려준다.
export type MyShare = {
  expenseId: ExpenseId;
  paidLocalDate: string;
  category: CategoryCode | null;
  merchant: string | null;
  payerKind: 'member' | 'pool';
  payerMemberId: MemberId | null;
  visibility: 'shared' | 'private';
  currency: string;
  amountOriginal: number;
  krwAmount: Krw | null;
  myShare: Krw;
};

/** 적용한 예산 조정안. perDay는 카테고리별 하루 금액(원). */
export type BudgetPlan = { id: string; title: string; desc?: string; perDay: Partial<Record<CategoryCode, Krw>> };

export type TripBudget = {
  totalKrw: Krw;
  allocMode: 'manual' | 'ai' | 'none';
  alloc: Partial<Record<CategoryCode, Krw>>;
  appliedPlan: BudgetPlan | null;
};

export type RoomMember = {
  id: MemberId;
  kind: 'user' | 'guest';
  userId: string | null;
  name: string; // user는 닉네임, guest는 guest_name
  avatarUrl: string | null;
  representativeMemberId: MemberId | null;
  joinedAt: string;
  leftAt: string | null;
  /**
   * 이 자리 정산(QR)으로만 들어온 사람. 장부에는 들어가지만 동행이 아니다 —
   * 사람 고르는 목록(참여자 팝오버·품목 지정·대표자 후보)에서 빼야 한다.
   * 전체 목록에서 빼면 안 된다: 받을 돈이 남은 동안은 정산 화면에 보여야 한다.
   */
  spotOnly: boolean;
};

// 앱 안 알림 한 줄(노션 44번 ⑦). 서버 _push가 쌓는다. trip은 알림을 보낼 때의 여행 이름이다.
export type AppNotification = {
  id: string;
  category: 'settle' | 'expense' | 'room' | 'budget';
  trip: string;
  body: string;
  path: string;
  createdAt: string;
  readAt: string | null;
};
