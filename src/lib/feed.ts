import { categoryLabel } from './category';

export type FeedSection<T> = { key: string; title: string; data: T[] };

type Ordered = { paidLocalDate: string; paidLocalTime?: string | null; createdAt: string };

// 최신순(앱 검토 11번): 결제일 늦은 순 → 결제 시각 늦은 순(없으면 뒤) → 기록 시각 늦은 순.
// = ORDER BY paid_local_date DESC, paid_local_time DESC NULLS LAST, created_at DESC. HH:MM이라 문자열 비교로 충분하다.
export function newestFirst(a: Ordered, b: Ordered): number {
  const ta = a.paidLocalTime ?? '';
  const tb = b.paidLocalTime ?? '';
  return b.paidLocalDate.localeCompare(a.paidLocalDate) || tb.localeCompare(ta) || b.createdAt.localeCompare(a.createdAt);
}

// 지출 제목은 선택값(앱 검토 4번). 비면 첫 품목명, 그것도 없으면 카테고리명.
export function expenseTitle(merchant: string | null, itemNames: string[], category: string): string {
  return merchant?.trim() || itemNames[0] || categoryLabel(category);
}

const WEEKDAYS = ['일', '월', '화', '수', '목', '금', '토'];

// isoDate는 YYYY-MM-DD 현지 날짜. 기기 시간대와 무관하게 UTC로 요일을 구한다.
export function weekday(isoDate: string): string {
  const [y, m, d] = isoDate.split('-').map(Number);
  return WEEKDAYS[new Date(Date.UTC(y, m - 1, d)).getUTCDay()];
}

export function dateTitle(isoDate: string): string {
  const [, m, d] = isoDate.split('-').map(Number);
  return `${m}월 ${d}일 (${weekday(isoDate)})`;
}

// 방 시작일 이전 결제는 맨 아래 "여행 전" 섹션(시작일 당일은 여행 중). 기간 밖도 숨기지 않는다(PRD §8).
export function groupFeed<T extends Ordered>(rows: T[], roomStartDate: string | null): FeedSection<T>[] {
  const sorted = [...rows].sort(newestFirst);
  const sections: FeedSection<T>[] = [];
  const preTrip: T[] = [];
  for (const r of sorted) {
    if (roomStartDate && r.paidLocalDate < roomStartDate) {
      preTrip.push(r);
      continue;
    }
    const last = sections[sections.length - 1];
    if (last?.key === r.paidLocalDate) last.data.push(r);
    else sections.push({ key: r.paidLocalDate, title: dateTitle(r.paidLocalDate), data: [r] });
  }
  if (preTrip.length) sections.push({ key: 'pre-trip', title: '여행 전', data: preTrip });
  return sections;
}

export function payerRecorderLabel(payer: string, recorder: string): string {
  return payer === recorder ? `${payer} 결제` : `${payer} 결제 · ${recorder} 기록`;
}

// 남의 '나만 보기' 지출은 피드·장부에서 뺀다. RLS가 1차 방어선이고 이건 2차(AI-15).
// 작성자를 모르면(로그인 전·탈퇴) 내 것이 아니므로 뺀다.
export function visibleToMe<T extends { visibility: string; createdBy: string | null }>(
  rows: T[],
  myUserId: string | undefined,
): T[] {
  return rows.filter((r) => r.visibility !== 'private' || (!!myUserId && r.createdBy === myUserId));
}
