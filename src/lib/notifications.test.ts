import { groupNotifications, notificationTime } from './notifications';

// 기기 시간대와 상관없이 같은 결과가 나오게 로컬 시각으로 만든다.
const at = (month: number, day: number, h = 0, m = 0) => new Date(2025, month - 1, day, h, m).toISOString();
const NOW = new Date(2025, 9, 23, 14, 0);

describe('notificationTime', () => {
  it.each([
    [at(10, 23, 14, 0), '방금'],
    [at(10, 23, 13, 55), '5분 전'],
    [at(10, 23, 13, 1), '59분 전'],
    [at(10, 23, 13, 0), '1시간 전'],
    [at(10, 23, 0, 0), '14시간 전'],
    [at(10, 22, 23, 59), '어제'],
    [at(10, 22, 0, 0), '어제'],
    [at(10, 21, 23, 59), '10.21'],
    [at(9, 30, 9, 0), '9.30'],
  ])('%s → %s', (iso, expected) => {
    expect(notificationTime(iso, NOW)).toBe(expected);
  });

  it('자정 직후에는 몇 분 전이라도 어제다(묶음과 맞춘다)', () => {
    expect(notificationTime(at(10, 22, 23, 55), new Date(2025, 9, 23, 0, 5))).toBe('어제');
  });

  it('서버 시계가 앞서도 방금이다', () => {
    expect(notificationTime(at(10, 23, 14, 2), NOW)).toBe('방금');
  });
});

describe('groupNotifications', () => {
  const n = (id: string, createdAt: string) => ({ id, createdAt });

  it('오늘 / 이전 7일 / 이전 30일로 묶고 순서를 지킨다', () => {
    const list = [n('a', at(10, 23, 13)), n('b', at(10, 23, 0)), n('c', at(10, 22, 23, 59)), n('d', at(10, 16, 0)), n('e', at(10, 15, 23, 59)), n('f', at(9, 23, 14))];
    expect(groupNotifications(list, NOW).map((g) => [g.title, g.data.map((x) => x.id)])).toEqual([
      ['오늘', ['a', 'b']],
      ['이전 7일', ['c', 'd']],
      ['이전 30일', ['e', 'f']],
    ]);
  });

  it('빈 묶음은 만들지 않는다', () => {
    expect(groupNotifications([], NOW)).toEqual([]);
    expect(groupNotifications([n('a', at(10, 20))], NOW).map((g) => g.title)).toEqual(['이전 7일']);
  });

  it('서버 시계가 앞선 알림은 오늘이다', () => {
    expect(groupNotifications([n('a', at(10, 24, 0, 1))], NOW)[0].title).toBe('오늘');
  });
});
