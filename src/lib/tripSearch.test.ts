import { buildScheduleDays, type ScheduleItem } from './schedule';
import { addRecent, matchText, searchTrip } from './tripSearch';

const item = (id: string, dayIndex: number, title: string, startTime: string | null = null): ScheduleItem => ({
  id, dayIndex, startTime, position: 0, title, includes: [], excludes: [], optional: false, estAmount: 0, edited: false,
});
const exp = (id: string, merchant: string | null, itemNames: string[], over: object = {}) => ({
  id, merchant, itemNames, category: 'food', scheduleId: null as string | null,
  paidLocalDate: '2026-10-20', paidLocalTime: null, createdAt: '2026-10-20T00:00:00Z', krwAmount: 1000 as number | null, ...over,
});

const range = { startDate: '2026-10-20', endDate: '2026-10-23' };
const expenses = [
  exp('e1', '이치란 라멘', ['라멘 ×2'], { scheduleId: 's1' }),
  exp('e2', '타코야키 와나카', ['타코야키 8개', '라무네']),
  exp('e3', '유니클로', ['양말'], { scheduleId: 's1' }),
];
const items = [item('s1', 1, '오사카성 공원'), item('s2', 3, '기요미즈데라', '10:30')];
const run = (query: string, list = expenses) =>
  searchTrip({ query, days: buildScheduleDays({ items, expenses: list, hiddenIds: [], ...range }), expenses: list, ...range });

describe('matchText', () => {
  it('처음 맞은 자리를 앞·일치·뒤로 나눈다', () => {
    expect(matchText('이치란 라멘', '라')).toEqual({ pre: '이치란 ', mid: '라', post: '멘' });
  });
  it('공백·대소문자를 무시하고 원문 그대로 강조한다', () => {
    expect(matchText('ABC-MART 난바', 'mart난')).toEqual({ pre: 'ABC-', mid: 'MART 난', post: '바' });
    expect(matchText('도톤보리', ' 도톤 보리 ')).toEqual({ pre: '', mid: '도톤보리', post: '' });
  });
  it('빈 검색어·불일치는 null', () => {
    expect(matchText('라멘', '  ')).toBeNull();
    expect(matchText('라멘', '우동')).toBeNull();
  });
});

describe('searchTrip', () => {
  it('일정 이름과 지출의 가게·품목 이름에서 찾는다', () => {
    const r = run('라');
    expect(r.schedules.map((s) => [s.id, s.meta])).toEqual([['s2', '3일차 · 10.22 (목) 10:30 · 지출 없음']]);
    expect(r.expenses.map((e) => e.row.id)).toEqual(['e1', 'e2']);
    expect(r.expenses[0].why).toBeNull(); // 제목이 맞으면 품목 줄은 없다
    expect(r.expenses[1].title).toEqual({ pre: '타코야키 와나카', mid: '', post: '' });
    expect(r.expenses[1].why).toEqual({ label: '품목', text: { pre: '', mid: '라', post: '무네' } });
  });
  it('일정 이름만 맞으면 연결된 지출도 이유와 함께 나온다', () => {
    const r = run('오사카성');
    expect(r.schedules[0].meta).toBe('1일차 · 10.20 (화) · 지출 2건 2,000원');
    expect(r.expenses.map((e) => [e.row.id, e.why?.label, e.scheduleTitle])).toEqual([
      ['e1', '일정', null], // 이유 줄에 이미 있으니 날짜 줄에서는 뺀다
      ['e3', '일정', null],
    ]);
    expect(run('유니클로').expenses[0].scheduleTitle).toBe('오사카성 공원');
  });
  it('날짜: 여행 중은 일차, 시작 전은 여행 전, 끝난 뒤는 날짜만', () => {
    const list = ['2026-10-01', '2026-10-21', '2026-10-25'].map((d) => exp(d, '카페', [], { paidLocalDate: d }));
    expect(run('카페', list).expenses.map((e) => e.day)).toEqual(['여행 전', '2일차 · 10.21 (수)', '10.25 (일)']);
  });
  it('빈 검색어면 결과가 없다', () => {
    expect(run(' ')).toEqual({ schedules: [], expenses: [] });
  });
});

it('최근 검색어: 최신이 앞, 중복 제거, 6개까지', () => {
  expect(addRecent(['a', 'b'], ' b ')).toEqual(['b', 'a']);
  expect(addRecent(['1', '2', '3', '4', '5', '6'], '7')).toEqual(['7', '1', '2', '3', '4', '5']);
  expect(addRecent(['a'], ' ')).toEqual(['a']);
});
