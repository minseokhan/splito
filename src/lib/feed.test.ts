import { dateTitle, expenseTitle, groupFeed, newestFirst, payerRecorderLabel, visibleToMe } from './feed';

const row = (id: string, paidLocalDate: string, createdAt: string) => ({ id, paidLocalDate, createdAt });

describe('groupFeed', () => {
  const rows = [
    row('a', '2026-10-20', '2026-10-20T01:00:00Z'), // 시작일 당일 → 여행 중
    row('b', '2026-10-19', '2026-10-19T01:00:00Z'), // 시작 전
    row('c', '2026-10-21', '2026-10-21T01:00:00Z'),
    row('d', '2026-10-21', '2026-10-21T05:00:00Z'),
    row('e', '2026-10-01', '2026-10-01T01:00:00Z'),
  ];

  it('결제일 내림차순, 같은 날은 created_at 내림차순, 시작 전은 맨 아래 "여행 전"', () => {
    const s = groupFeed(rows, '2026-10-20');
    expect(s.map((x) => x.title)).toEqual(['10월 21일 (수)', '10월 20일 (화)', '여행 전']);
    expect(s[0].data.map((r) => r.id)).toEqual(['d', 'c']);
    expect(s[1].data.map((r) => r.id)).toEqual(['a']);
    expect(s[2].key).toBe('pre-trip');
    expect(s[2].data.map((r) => r.id)).toEqual(['b', 'e']);
  });

  it('시작일 null이면 "여행 전" 없이 전부 날짜 그룹', () => {
    const s = groupFeed(rows, null);
    expect(s.map((x) => x.key)).toEqual(['2026-10-21', '2026-10-20', '2026-10-19', '2026-10-01']);
  });

  it('빈 목록', () => {
    expect(groupFeed([], '2026-10-20')).toEqual([]);
  });

  it('입력을 변경하지 않는다', () => {
    const copy = [...rows];
    groupFeed(rows, null);
    expect(rows).toEqual(copy);
  });
});

// 노션 11번: 같은 날은 결제 시각 늦은 순 → 시각이 없거나 같으면 기록 시각 늦은 순.
describe('newestFirst', () => {
  const r = (id: string, paidLocalDate: string, paidLocalTime: string | null, createdAt: string) => ({
    id,
    paidLocalDate,
    paidLocalTime,
    createdAt,
  });
  const ids = (rows: { id: string }[]) => rows.map((x) => x.id);

  it('결제일 늦은 순', () => {
    const rows = [r('a', '2026-10-20', '23:00', 'z'), r('b', '2026-10-21', '01:00', 'a')];
    expect(ids([...rows].sort(newestFirst))).toEqual(['b', 'a']);
  });

  it('같은 날은 결제 시각 늦은 순, 시각 없는 지출은 뒤', () => {
    const rows = [
      r('noTime', '2026-10-20', null, '2026-10-20T23:00:00Z'),
      r('noon', '2026-10-20', '12:05', '2026-10-20T01:00:00Z'),
      r('night', '2026-10-20', '19:10', '2026-10-20T00:00:00Z'),
    ];
    expect(ids([...rows].sort(newestFirst))).toEqual(['night', 'noon', 'noTime']);
  });

  it('시각이 같거나 없으면 기록 시각 늦은 순', () => {
    const rows = [
      r('t1', '2026-10-20', '12:00', '2026-10-20T01:00:00Z'),
      r('t2', '2026-10-20', '12:00', '2026-10-20T02:00:00Z'),
      r('n1', '2026-10-20', null, '2026-10-20T01:00:00Z'),
      r('n2', '2026-10-20', null, '2026-10-20T02:00:00Z'),
    ];
    expect(ids([...rows].sort(newestFirst))).toEqual(['t2', 't1', 'n2', 'n1']);
  });

  it('groupFeed도 같은 순서를 쓴다', () => {
    const rows = [
      r('sangria', '2026-10-20', '13:00', '2026-10-20T05:00:00Z'),
      r('rossio', '2026-10-20', '18:30', '2026-10-20T01:00:00Z'),
      r('pingo', '2026-10-20', null, '2026-10-20T09:00:00Z'),
    ];
    expect(ids(groupFeed(rows, null)[0].data)).toEqual(['rossio', 'sangria', 'pingo']);
  });
});

// 노션 4번: 제목은 선택값. 비면 첫 품목명 → 카테고리명.
describe('expenseTitle', () => {
  it('제목이 있으면 그대로', () => {
    expect(expenseTitle('호시우', ['커피'], 'food')).toBe('호시우');
  });
  it('제목이 비면 첫 품목명', () => {
    expect(expenseTitle(null, ['라멘 ×2', '맥주'], 'food')).toBe('라멘 ×2');
    expect(expenseTitle('  ', ['라멘'], 'food')).toBe('라멘');
  });
  it('품목도 없으면 카테고리명', () => {
    expect(expenseTitle(null, [], 'transport')).toBe('교통');
    expect(expenseTitle('', [], 'other')).toBe('기타');
  });
});

describe('dateTitle', () => {
  it('요일 표기', () => {
    expect(dateTitle('2026-10-21')).toBe('10월 21일 (수)');
    expect(dateTitle('2026-10-25')).toBe('10월 25일 (일)');
    expect(dateTitle('2026-01-03')).toBe('1월 3일 (토)');
  });
});

describe('payerRecorderLabel', () => {
  it('같으면 결제만, 다르면 기록자도', () => {
    expect(payerRecorderLabel('민지', '민지')).toBe('민지 결제');
    expect(payerRecorderLabel('민지', '지훈')).toBe('민지 결제 · 지훈 기록');
  });
});

describe('visibleToMe', () => {
  const rows = [
    { id: 'shared-mine', visibility: 'shared', createdBy: 'me' },
    { id: 'shared-other', visibility: 'shared', createdBy: 'other' },
    { id: 'private-mine', visibility: 'private', createdBy: 'me' },
    { id: 'private-other', visibility: 'private', createdBy: 'other' },
  ];

  it('남의 나만 보기만 빠지고 내 것은 남는다', () => {
    expect(visibleToMe(rows, 'me').map((r) => r.id)).toEqual(['shared-mine', 'shared-other', 'private-mine']);
  });

  it('로그인 전·작성자 불명이면 나만 보기는 전부 빠진다', () => {
    expect(visibleToMe(rows, undefined).map((r) => r.id)).toEqual(['shared-mine', 'shared-other']);
    expect(visibleToMe([{ id: 'x', visibility: 'private', createdBy: null }], 'me')).toEqual([]);
  });
});
