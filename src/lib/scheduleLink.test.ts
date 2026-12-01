import { merchantMatchesSchedule, normalizePlaceName } from './scheduleLink';

describe('normalizePlaceName', () => {
  it('띄어쓰기·지점명·괄호를 지운다', () => {
    expect(normalizePlaceName('이치란 라멘 도톤보리점')).toBe('이치란라멘');
    expect(normalizePlaceName('스타벅스 (난바지점)')).toBe('스타벅스');
    expect(normalizePlaceName('ICHIRAN Namba')).toBe('ichirannamba');
  });

  it('이름 전체가 "~점"이면 지우지 않는다', () => {
    expect(normalizePlaceName('본점')).toBe('본점');
  });
});

describe('merchantMatchesSchedule', () => {
  it('포함 관계면 같은 가게로 본다 (양방향)', () => {
    expect(merchantMatchesSchedule('이치란', '이치란 라멘 도톤보리점')).toBe(true);
    expect(merchantMatchesSchedule('이치란 라멘 도톤보리점', '이치란 라멘')).toBe(true);
  });

  it('다른 가게는 아니다', () => {
    expect(merchantMatchesSchedule('스시로', '이치란 라멘')).toBe(false);
  });

  it('번역·줄임말은 규칙으로 잡지 않는다(AI 몫)', () => {
    expect(merchantMatchesSchedule('一蘭', '이치란 라멘')).toBe(false);
  });

  it('한 글자·빈 이름은 오탐을 막으려고 연결하지 않는다', () => {
    expect(merchantMatchesSchedule('성', '오사카성 입장')).toBe(false);
    expect(merchantMatchesSchedule('', '이치란')).toBe(false);
  });
});
