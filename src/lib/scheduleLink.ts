// 지출-일정 자동 연결(노션 45번)의 규칙 비교. 번역·줄임말('一蘭'↔'이치란')은 여기서 잡지 않고
// 영수증 인식 AI가 '✦ 추천'으로 돌려준다.

// 띄어쓰기·괄호·지점명('도톤보리점', '난바지점')을 지운 비교용 이름.
export function normalizePlaceName(name: string): string {
  const words = name
    .replace(/\([^)]*\)|\[[^\]]*\]/g, ' ')
    .trim()
    .split(/\s+/)
    .filter(Boolean);
  // 첫 단어는 가게 이름 자체일 수 있어(예: '본점') 남긴다.
  const kept = words.filter((w, i) => i === 0 || !/점$/.test(w));
  return kept.join('').toLowerCase();
}

// 포함 관계면 같은 가게. 한 글자는 오탐('성' ↔ '오사카성')이 많아 연결하지 않는다.
export function merchantMatchesSchedule(merchant: string, scheduleTitle: string): boolean {
  const a = normalizePlaceName(merchant);
  const b = normalizePlaceName(scheduleTitle);
  if (a.length < 2 || b.length < 2) return false;
  return a.includes(b) || b.includes(a);
}
