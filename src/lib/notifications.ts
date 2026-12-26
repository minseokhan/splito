// 알림 목록 표시 규칙(노션 44번 ⑦). 날짜는 기기의 달력 날짜로 센다.

// 달력 날짜 차이(오늘 = 0, 어제 = 1). 서버 시계가 앞서면 음수가 된다.
function daysAgo(at: Date, now: Date): number {
  const day = (d: Date) => Date.UTC(d.getFullYear(), d.getMonth(), d.getDate());
  return (day(now) - day(at)) / 86_400_000;
}

export function notificationTime(iso: string, now: Date): string {
  const at = new Date(iso);
  const days = daysAgo(at, now);
  if (days === 1) return '어제';
  if (days > 1) return `${at.getMonth() + 1}.${at.getDate()}`;
  const minutes = Math.floor((now.getTime() - at.getTime()) / 60_000);
  if (minutes < 1) return '방금';
  return minutes < 60 ? `${minutes}분 전` : `${Math.floor(minutes / 60)}시간 전`;
}

// SectionList 모양. 노션에는 '오늘 / 이전 7일'만 있어 나머지(30일까지)는 '이전 30일'로 묶는다.
export function groupNotifications<T extends { createdAt: string }>(list: T[], now: Date): { title: string; data: T[] }[] {
  const title = (n: T) => {
    const days = daysAgo(new Date(n.createdAt), now);
    return days <= 0 ? '오늘' : days <= 7 ? '이전 7일' : '이전 30일';
  };
  return ['오늘', '이전 7일', '이전 30일']
    .map((t) => ({ title: t, data: list.filter((n) => title(n) === t) }))
    .filter((g) => g.data.length > 0);
}
