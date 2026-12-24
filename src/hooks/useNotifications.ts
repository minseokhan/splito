import { useMutation, useQuery, useQueryClient, type UseQueryResult } from '@tanstack/react-query';

import { api } from '@/services/api';
import type { AppNotification } from '@/types/domain';

// 알림 목록(노션 44번 ⑦). 최근 30일, 최신순.
export function useNotifications(): UseQueryResult<AppNotification[]> {
  return useQuery({ queryKey: ['notifications'], queryFn: api.notifications });
}

// 홈 종 아이콘의 빨간 점. 조회에 실패하면 점만 안 보인다.
export function useHasUnread(): boolean {
  return useNotifications().data?.some((n) => !n.readAt) ?? false;
}

// ids = 읽음 처리할 알림, null = 전부.
export function useMarkNotificationsRead() {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (ids: string[] | null) => api.markNotificationsRead(ids),
    onSuccess: () => qc.invalidateQueries({ queryKey: ['notifications'] }),
  });
}
