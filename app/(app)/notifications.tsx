import { router } from 'expo-router';
import { BellOff, Coins, Group, Page, Wallet } from 'iconoir-react-native';
import { useState, type ComponentType } from 'react';
import { Pressable, RefreshControl, SectionList, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { SvgProps } from 'react-native-svg';

import { Icon } from '@/components/Icon';
import { NavBar } from '@/components/NavBar';
import { useToast } from '@/components/Toast';
import { useAuth } from '@/hooks/useAuth';
import { useMarkNotificationsRead, useNotifications } from '@/hooks/useNotifications';
import { toUserError } from '@/lib/errors';
import { groupNotifications, notificationTime } from '@/lib/notifications';
import { notificationPath } from '@/lib/push';
import { updatePushEnabled } from '@/services/auth';
import { colors } from '@/theme/tokens';
import type { AppNotification } from '@/types/domain';

const CATEGORY: Record<AppNotification['category'], { label: string; icon: ComponentType<SvgProps>; bg: string; fg: string }> = {
  settle: { label: '정산', icon: Coins, bg: colors.sky[50], fg: colors.primary.text },
  // TODO(token): 시안 #FFEFE8/#E0592A. 가장 가까운 카테고리 색을 쓴다.
  expense: { label: '지출', icon: Page, bg: colors.cat.food.bg, fg: colors.cat.food.icon },
  room: { label: '여행 방', icon: Group, bg: colors.mint[50], fg: colors.mint[600] },
  budget: { label: '예산·공금', icon: Wallet, bg: colors.warning.bg, fg: colors.warning.DEFAULT },
};

function NotificationRow({ item, now, onPress }: { item: AppNotification; now: Date; onPress: () => void }) {
  const { label, icon, bg, fg } = CATEGORY[item.category];
  const unread = !item.readAt;
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className={`flex-row items-start gap-3 px-5 py-3.5 active:bg-muted ${unread ? 'bg-ice' : 'bg-white'}`}
    >
      <View style={{ backgroundColor: bg }} className="h-10 w-10 items-center justify-center rounded-full">
        <Icon as={icon} size={20} color={fg} />
      </View>
      <View className="flex-1 gap-[3px]">
        <Text className="text-xs text-ink-300" numberOfLines={1}>
          <Text style={{ color: fg }} className="font-semibold">
            {label}
          </Text>
          {`  · ${item.trip}`}
        </Text>
        <Text className={`text-15 leading-[22.5px] text-ink ${unread ? 'font-semibold' : ''}`}>{item.body}</Text>
        <Text className="text-xs text-ink-300">{notificationTime(item.createdAt, now)}</Text>
      </View>
      {unread && <View accessible accessibilityLabel="읽지 않음" className="mt-1.5 h-2 w-2 rounded-full bg-primary" />}
    </Pressable>
  );
}

// 푸시가 꺼져 있을 때만 보인다. 목록은 꺼져 있어도 쌓인다.
function PushOffBox() {
  const { refreshProfile } = useAuth();
  const toast = useToast();
  const [busy, setBusy] = useState(false);
  const turnOn = async () => {
    setBusy(true);
    try {
      await updatePushEnabled(true);
      await refreshProfile();
      toast('알림을 켰어요');
    } catch (e) {
      toast(toUserError(e).message);
    } finally {
      setBusy(false);
    }
  };
  return (
    <View className="mx-5 mb-3 mt-1 flex-row items-center gap-3 rounded-box bg-app py-3.5 pl-4 pr-3.5">
      <Icon as={BellOff} size={22} color={colors.ink[300]} />
      <View className="flex-1 gap-0.5">
        <Text className="font-semibold text-sm text-ink">알림이 꺼져 있어요</Text>
        <Text className="text-13 leading-[19.5px] text-ink-500">정산 요청이나 송금 확인을 놓칠 수 있어요</Text>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="알림 켜기"
        disabled={busy}
        onPress={() => void turnOn()}
        hitSlop={4}
        className="h-9 items-center justify-center rounded-button bg-primary px-3.5 active:bg-primary-press"
      >
        <Text className="font-semibold text-sm text-primary-on">켜기</Text>
      </Pressable>
    </View>
  );
}

// 알림 목록(노션 44번 ⑦). 홈의 종 아이콘으로 들어온다.
export default function NotificationsScreen() {
  const { profile } = useAuth();
  const toast = useToast();
  const { data, isError, refetch } = useNotifications();
  const markRead = useMarkNotificationsRead();
  const [pulling, setPulling] = useState(false);
  const now = new Date();
  const list = data ?? [];

  const open = (n: AppNotification) => {
    if (!n.readAt) markRead.mutate([n.id]);
    const path = notificationPath({ path: n.path });
    if (path) router.push(path as never);
  };
  const readAll = () => markRead.mutate(null, { onError: (e) => toast(toUserError(e).message) });
  const pull = async () => {
    setPulling(true);
    await refetch();
    setPulling(false);
  };

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-white">
      <NavBar
        title="알림"
        right={
          list.some((n) => !n.readAt) && (
            <Pressable accessibilityRole="button" disabled={markRead.isPending} onPress={readAll} hitSlop={4} className="p-2 active:opacity-60">
              <Text className="font-semibold text-sm text-ink-500">모두 읽음</Text>
            </Pressable>
          )
        }
      />
      <SectionList
        sections={groupNotifications(list, now)}
        keyExtractor={(n) => n.id}
        stickySectionHeadersEnabled={false}
        contentContainerStyle={{ flexGrow: 1, paddingBottom: 40 }}
        refreshControl={<RefreshControl refreshing={pulling} onRefresh={() => void pull()} />}
        ListHeaderComponent={profile && !profile.push_enabled ? <PushOffBox /> : null}
        renderSectionHeader={({ section }) => (
          <Text className="px-5 pb-1.5 pt-3.5 font-semibold text-13 text-ink-500">{section.title}</Text>
        )}
        renderItem={({ item }) => <NotificationRow item={item} now={now} onPress={() => open(item)} />}
        ListEmptyComponent={
          data || isError ? (
            <View className="flex-1 items-center justify-center px-5 py-20">
              <Text className="text-center text-15 text-ink-500">
                {data ? '아직 알림이 없어요' : '알림을 불러오지 못했어요. 아래로 당겨 다시 시도해 주세요'}
              </Text>
            </View>
          ) : null
        }
        ListFooterComponent={data ? <Text className="px-5 pt-5 text-center text-xs text-ink-300">최근 30일 알림만 보여요</Text> : null}
      />
    </SafeAreaView>
  );
}
