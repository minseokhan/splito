import { notificationPath } from './push';

const ROOM = '10000000-0000-0000-0000-000000000001';
const EXPENSE = '30000000-0000-0000-0000-000000000002';

describe('notificationPath', () => {
  it('지출 상세 경로를 받는다', () => {
    expect(notificationPath({ path: `/rooms/${ROOM}/expenses/${EXPENSE}` })).toBe(`/rooms/${ROOM}/expenses/${EXPENSE}`);
  });

  it('정산 경로를 받는다', () => {
    expect(notificationPath({ path: `/rooms/${ROOM}/settle` })).toBe(`/rooms/${ROOM}/settle`);
  });

  it('여행 방·예산·공금 경로를 받는다(참여·이 자리 정산·예산 80%·공금 부족 알림)', () => {
    for (const path of [`/rooms/${ROOM}`, `/rooms/${ROOM}/budget`, `/rooms/${ROOM}/pool`]) {
      expect(notificationPath({ path })).toBe(path);
    }
  });

  it('아는 모양이 아니면 버린다', () => {
    expect(notificationPath({ path: '/settings' })).toBeNull();
    expect(notificationPath({ path: `/rooms/${ROOM}/edit` })).toBeNull();
    expect(notificationPath({ path: `/rooms/${ROOM}/` })).toBeNull();
    expect(notificationPath({ path: `/rooms/${ROOM}/expenses/${EXPENSE}/../../edit` })).toBeNull();
    expect(notificationPath({ path: `/rooms/not-a-uuid/settle` })).toBeNull();
    expect(notificationPath({ path: `https://evil.example/rooms/${ROOM}/settle` })).toBeNull();
  });

  it('path가 없거나 문자열이 아니면 버린다', () => {
    expect(notificationPath(null)).toBeNull();
    expect(notificationPath(undefined)).toBeNull();
    expect(notificationPath({})).toBeNull();
    expect(notificationPath({ path: 1 })).toBeNull();
  });
});
