// 여행 상세 검색(클로드 디자인 'Splito App'의 sr 블록). 이미 받아 둔 일정·지출에서만 찾는다.
import { expenseTitle, weekday } from './feed';
import { formatKrw } from './money';
import { dayHeader, dayIndexOfDate, type SchedulableExpense, type ScheduleDay } from './schedule';
import { md } from './tripDays';

/** 강조할 글자(mid)와 그 앞뒤. */
export type Marked = { pre: string; mid: string; post: string };

// 공백·대소문자 무시 부분 일치. 강조 위치는 원문 기준으로 되돌린다.
export function matchText(text: string, query: string): Marked | null {
  const key = query.replace(/\s/g, '').toLowerCase();
  if (!key) return null;
  let norm = '';
  const at: number[] = []; // norm의 글자 → 원문 위치
  for (let i = 0; i < text.length; i += 1) {
    if (/\s/.test(text[i])) continue;
    const c = text[i].toLowerCase();
    norm += c;
    for (let k = 0; k < c.length; k += 1) at.push(i);
  }
  const p = norm.indexOf(key);
  if (p < 0) return null;
  const from = at[p];
  const to = at[p + key.length - 1] + 1;
  return { pre: text.slice(0, from), mid: text.slice(from, to), post: text.slice(to) };
}

type SearchableExpense = Pick<SchedulableExpense, 'id' | 'paidLocalDate'> & {
  merchant: string | null;
  itemNames: string[];
  category: string;
};

type Args<E> = {
  query: string;
  days: ScheduleDay<SchedulableExpense>[];
  expenses: E[];
  startDate: string | null;
  endDate: string | null;
};

export type TripSearchResult<E> = {
  schedules: { id: string; title: Marked; meta: string }[];
  expenses: {
    row: E;
    title: Marked;
    /** 제목이 아니라 품목·연결된 일정 이름이 맞았을 때, 왜 나왔는지 */
    why: { label: '품목' | '일정'; text: Marked } | null;
    day: string;
    scheduleTitle: string | null;
  }[];
};

export function searchTrip<E extends SearchableExpense>({ query, days, expenses, startDate, endDate }: Args<E>): TripSearchResult<E> {
  const out: TripSearchResult<E> = { schedules: [], expenses: [] };
  const linked = new Map<string, string>(); // 지출 id → 연결된 일정 이름
  for (const d of days) {
    for (const c of d.cards) {
      c.expenses.forEach((e) => linked.set(e.id, c.item.title));
      const title = matchText(c.item.title, query);
      if (!title) continue;
      const spent = c.expenses.length ? `지출 ${c.expenses.length}건${c.sum > 0 ? ` ${formatKrw(c.sum)}` : ''}` : '지출 없음';
      out.schedules.push({
        id: c.item.id,
        title,
        meta: `${d.header}${c.item.startTime ? ` ${c.item.startTime}` : ''} · ${spent}`,
      });
    }
  }
  for (const row of expenses) {
    const name = expenseTitle(row.merchant, row.itemNames, row.category);
    const schedule = linked.get(row.id) ?? null;
    const title = matchText(name, query);
    let why: TripSearchResult<E>['expenses'][number]['why'] = null;
    if (!title) {
      const item = row.itemNames.map((n) => matchText(n, query)).find((m) => m !== null);
      const sched = schedule ? matchText(schedule, query) : null;
      if (item) why = { label: '품목', text: item };
      else if (sched) why = { label: '일정', text: sched };
      else continue;
    }
    const dayIndex = dayIndexOfDate(row.paidLocalDate, startDate, endDate);
    // 여행이 끝난 뒤 결제는 '여행 전'이 아니라 날짜만 쓴다.
    const outside = !startDate || row.paidLocalDate >= startDate;
    out.expenses.push({
      row,
      title: title ?? { pre: name, mid: '', post: '' },
      why,
      day: dayIndex === 0 && outside ? `${md(row.paidLocalDate)} (${weekday(row.paidLocalDate)})` : dayHeader(dayIndex, startDate),
      scheduleTitle: why?.label === '일정' ? null : schedule,
    });
  }
  return out;
}

const RECENT_MAX = 6;

export function addRecent(list: string[], query: string): string[] {
  const q = query.trim();
  return q ? [q, ...list.filter((v) => v !== q)].slice(0, RECENT_MAX) : list;
}
