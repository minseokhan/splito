import { addDays, calendarOpenMonth, localDate, dateLabel, monthGrid, monthTitle, shiftMonth, shortDate, tripDayTag, WEEKDAYS } from './calendar';

describe('monthGrid', () => {
  it('일요일부터 시작하는 7열 격자, 1일 앞은 빈칸', () => {
    // 2026-10-01은 목요일 → 앞에 빈칸 4개(일·월·화·수)
    const g = monthGrid('2026-10');
    expect(g.slice(0, 5)).toEqual([null, null, null, null, '2026-10-01']);
    expect(g.filter((c) => c !== null)).toHaveLength(31);
    // 빈칸 4 + 31일 = 35로 딱 5주라 뒤 빈칸이 없다
    expect(g).toHaveLength(35);
    expect(g[34]).toBe('2026-10-31');
  });

  it('마지막 날 뒤는 빈칸으로 채운다', () => {
    // 2026-11-01은 일요일, 30일까지 → 30 + 빈칸 5 = 35
    const g = monthGrid('2026-11');
    expect(g).toHaveLength(35);
    expect(g.slice(30)).toEqual([null, null, null, null, null]);
  });

  it('길이는 항상 7의 배수', () => {
    for (const m of ['2026-01', '2026-02', '2026-10', '2027-02', '2028-02']) {
      const g = monthGrid(m);
      expect(g.length % 7).toBe(0);
      expect(g.filter((c) => c === null).length + g.filter((c) => c !== null).length).toBe(g.length);
    }
  });

  it('윤년 2월은 29일까지', () => {
    expect(monthGrid('2028-02').filter((c) => c !== null)).toHaveLength(29);
    expect(monthGrid('2027-02').filter((c) => c !== null)).toHaveLength(28);
  });

  it('1일이 일요일이면 앞 빈칸이 없다', () => {
    // 2026-11-01은 일요일
    expect(monthGrid('2026-11')[0]).toBe('2026-11-01');
  });

  it('날짜는 모두 같은 달의 YYYY-MM-DD', () => {
    const g = monthGrid('2026-10').filter((c): c is string => c !== null);
    expect(g.every((d) => d.startsWith('2026-10') && /^\d{4}-\d{2}-\d{2}$/.test(d))).toBe(true);
    expect(g).toEqual([...g].sort());
  });
});

describe('shiftMonth', () => {
  it.each([
    ['2026-10', 1, '2026-11'],
    ['2026-12', 1, '2027-01'],
    ['2026-01', -1, '2025-12'],
    ['2026-10', -1, '2026-09'],
    ['2026-10', 0, '2026-10'],
  ])('%s %s → %s', (m, delta, want) => expect(shiftMonth(m, delta)).toBe(want));
});

describe('monthTitle · dateLabel · WEEKDAYS', () => {
  it('월 제목은 0을 떼고 보여준다', () => {
    expect(monthTitle('2026-01')).toBe('2026년 1월');
    expect(monthTitle('2026-10')).toBe('2026년 10월');
  });

  it('사람이 읽는 날짜 + 요일', () => {
    expect(dateLabel('2026-10-22')).toBe('2026년 10월 22일 (목)');
    expect(dateLabel('2026-11-01')).toBe('2026년 11월 1일 (일)');
  });

  it('요일 라벨은 일요일부터 7개', () => {
    expect(WEEKDAYS).toEqual(['일', '월', '화', '수', '목', '금', '토']);
  });
});

describe('addDays', () => {
  it('월·연 넘김도 UTC로 계산한다', () => {
    expect(addDays('2026-10-31', 1)).toBe('2026-11-01');
    expect(addDays('2026-12-31', 1)).toBe('2027-01-01');
    expect(addDays('2026-03-01', -1)).toBe('2026-02-28');
    expect(addDays('2026-10-22', 0)).toBe('2026-10-22');
  });
});

describe('localDate', () => {
  it('기기 현지 시각의 날짜(KST가 아님) — 포르투갈 23일 밤이면 한국이 24일이어도 23일', () => {
    expect(localDate(new Date(2026, 11, 23, 23, 30))).toBe('2026-12-23');
    expect(localDate(new Date(2026, 0, 5, 0, 1))).toBe('2026-01-05');
  });
});

describe('calendarOpenMonth', () => {
  it('결제일 연도가 여행 시작 연도와 같으면 결제일의 달로 연다', () => {
    expect(calendarOpenMonth('2026-12-21', '2026-12-19')).toBe('2026-12');
    expect(calendarOpenMonth('2026-10-28', '2026-11-17')).toBe('2026-10');
  });
  it('연도가 다르면(AI가 연도를 잘못 읽음) 여행 시작 달로 연다(앱 검토 2번)', () => {
    expect(calendarOpenMonth('2020-12-21', '2026-12-19')).toBe('2026-12');
  });
  it('연말·연초 여행이면 종료일 연도도 같은 해로 본다', () => {
    expect(calendarOpenMonth('2027-01-02', '2026-12-30', '2027-01-03')).toBe('2027-01');
  });
  it('여행 기간이 없거나 결제일이 비면 결제일 달 / 없음', () => {
    expect(calendarOpenMonth('2020-12-21', null)).toBe('2020-12');
    expect(calendarOpenMonth('', '2026-12-19')).toBe('2026-12');
    expect(calendarOpenMonth('', null)).toBeNull();
  });
});

describe('shortDate · tripDayTag', () => {
  it("'10.21 (수)' 형식", () => {
    expect(shortDate('2026-10-21')).toBe('10.21 (수)');
  });
  it('여행 기간 안은 n일차, 앞은 여행 전, 뒤는 여행 후', () => {
    expect(tripDayTag('2026-10-21', '2026-10-20', '2026-10-23')).toBe('2일차');
    expect(tripDayTag('2026-10-19', '2026-10-20', '2026-10-23')).toBe('여행 전');
    expect(tripDayTag('2026-10-24', '2026-10-20', '2026-10-23')).toBe('여행 후');
  });
  it('기간이 없으면 빈 문자열', () => {
    expect(tripDayTag('2026-10-21', null, null)).toBe('');
  });
});
