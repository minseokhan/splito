import { router, useLocalSearchParams } from 'expo-router';
import {
  ArrowDown,
  ArrowUp,
  Coins,
  DataTransferBoth,
  EditPencil,
  NavArrowDown,
  NavArrowLeft,
  NavArrowRight,
  NavArrowUp,
  Plus,
  Search,
  StatsUpSquare,
  Trash,
  ViewGrid,
  Wallet,
  Xmark,
} from 'iconoir-react-native';
import { Fragment, useMemo, useRef, useState, type ComponentType } from 'react';
import { Dimensions, Modal, Pressable, RefreshControl, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Circle, Path, type SvgProps } from 'react-native-svg';

import { ActivityRow } from '@/components/ActivityRow';
import { ScheduleSection, type ScheduleRow, type SpotCardState } from '@/components/ScheduleSection';
import { SpotSettleSheet } from '@/components/SpotSettleSheet';
import { ScheduleSheet, draftOf, type ScheduleDraft } from '@/components/ScheduleSheet';
import { Avatar } from '@/components/Avatar';
import { AvatarStack } from '@/components/AvatarStack';
import { afterSheet } from '@/components/BottomSheet';
import { ExpenseCard, type ExpenseSpotBadge } from '@/components/ExpenseCard';
import { FlightIcon } from '@/components/FlightIcon';
import { Icon } from '@/components/Icon';
import { MenuPopover, type MenuAnchor } from '@/components/MenuPopover';
import { roomPeriod } from '@/components/RoomCard';
import { formatKrw } from '@/components/Money';
import { NavBar } from '@/components/NavBar';
import { CATEGORY_ICON } from '@/components/categoryIcon';
import { useToast } from '@/components/Toast';
import { ScheduleDetailSheet } from '@/components/trip/ScheduleDetailSheet';
import { ScheduleEmpty } from '@/components/trip/ScheduleEmpty';
import { SwitchTip, useTipOnce } from '@/components/trip/ScheduleTip';
import { TripSearchSheet } from '@/components/trip/TripSearchSheet';
import { useAuth } from '@/hooks/useAuth';
import {
  useDeleteScheduleItem,
  useHiddenSchedules,
  useSaveScheduleItem,
  useScheduleItems,
  useSetScheduleHidden,
  useTripBooking,
} from '@/hooks/useBooking';
import { useFeed, useReconfirmPendingFx } from '@/hooks/useFeed';
import { useMyPayoutAccount } from '@/hooks/usePayoutAccount';
import { useRoomEvents } from '@/hooks/useRoomEvents';
import { useMyRooms, useRoomMembers } from '@/hooks/useRooms';
import { useConfirmSpotTransfer, useOpenSpotSettle, useRoomSpotSettles, useSendSpotSettle } from '@/hooks/useSpotSettle';
import { eventText, mergeActivity } from '@/lib/activity';
import { CATEGORIES, categoryLabel, type CategoryCode } from '@/lib/category';
import { currencyFlag } from '@/lib/flag';
import { formatForeign } from '@/lib/money';
import { buildScheduleDays, dayKeyOfIndex, scheduleExpenseTitle, type ScheduleItem } from '@/lib/schedule';
import { spotBadgeText, spotProgress, spotStage, spotStatusText, spotTotals, type SpotStage } from '@/lib/spotSettle';
import { buildTripDays, dateTab, entryDate, filterByCategory } from '@/lib/tripDays';
import type { FeedRow } from '@/services/api';
import type { RoomMember } from '@/types/domain';
import { colors } from '@/theme/tokens';

// Modal 두 개를 연달아 띄우면 iOS가 뒤의 것을 무시한다. 팝오버가 닫히는 시간만큼 미룬다.
const AFTER_POPOVER_MS = 300;
const NO_EXPENSES: FeedRow[] = [];

// 기기 현지 날짜.
function localToday(): string {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

export default function RoomHome() {
  const { roomId } = useLocalSearchParams<{ roomId: string }>();
  // 순잔액·총지출은 서버 my_rooms 값만 쓴다.
  const { data: rooms, isLoading } = useMyRooms();
  const room = rooms?.find((r) => r.roomId === roomId);
  const feed = useFeed(roomId);
  const { data: members = [] } = useRoomMembers(roomId);
  const reconfirm = useReconfirmPendingFx(roomId);
  const events = useRoomEvents(roomId);
  const myId = useAuth().session?.user.id;
  const { data: myAccount } = useMyPayoutAccount();
  const myMemberId = members.find((m) => m.userId === myId)?.id;
  // 피드에는 지출만 둔다. 예외: 나에게 온 계좌 등록 요청은 등록으로 들어가는 유일한 입구라 남긴다(J6 3번).
  const myRequests = useMemo(
    () =>
      (events.data ?? []).filter(
        (e) => e.kind === 'payout_request' && e.targetMemberId === myMemberId && myAccount === null,
      ),
    [events.data, myMemberId, myAccount],
  );
  // 지출 내역은 최신순(노션 11번). groupFeed가 '여행 전' 섹션을 맨 아래에 둔다.
  const sections = useMemo(
    () => mergeActivity(feed.data ?? [], myRequests, room?.startDate ?? null),
    [feed.data, myRequests, room?.startDate],
  );
  const pending = useMemo(() => (feed.data ?? []).filter((r) => r.krwAmount === null), [feed.data]);
  // 카테고리 필터: null = 전체. 지출 내역 보기에서만 쓴다.
  const [category, setCategory] = useState<CategoryCode | null>(null);
  // 일정표 / 지출 내역. 직접 고르기 전(null)에는 지출 내역, 일정·지출이 없는 첫 화면만 일정표다(노션 46번).
  const [view, setView] = useState<'sched' | 'exp' | null>(null);
  // 날짜 탭: [전체] [여행 전] [날짜…]. 누르면 그 날짜의 일정·지출만 보여 준다(필터).
  const days = useMemo(
    () =>
      buildTripDays({
        startDate: room?.startDate ?? null,
        endDate: room?.endDate ?? null,
        sectionKeys: sections.map((s) => s.key),
      }),
    [room?.startDate, room?.endDate, sections],
  );
  const [activeTab, setActiveTab] = useState('all');
  const visibleSections = useMemo(
    () => filterByCategory(sections, category).filter((s) => activeTab === 'all' || s.key === activeTab),
    [sections, category, activeTab],
  );
  const offline = (feed.error as { code?: string } | null)?.code === 'OFFLINE';
  const insets = useSafeAreaInsets();
  // 팝오버(참여자·카테고리·일정 메뉴)는 누른 순간의 화면 좌표를 재서 그 아래에 띄운다.
  const avatarRef = useRef<View>(null);
  const catRef = useRef<View>(null);
  const [peopleAt, setPeopleAt] = useState<{ top: number; right: number } | null>(null);
  const [catAt, setCatAt] = useState<MenuAnchor | null>(null);
  const [moreAt, setMoreAt] = useState<{ item: ScheduleItem; top: number } | null>(null);
  const toast = useToast();
  // ── 일정표: 자유여행·패키지 모두. 패키지(예약 연동)만 시간·포함 사항·이 자리 정산이 있다.
  const { data: booking } = useTripBooking(roomId);
  const scheduleQuery = useScheduleItems(roomId);
  const scheduleItems = useMemo(() => scheduleQuery.data ?? [], [scheduleQuery.data]);
  const { data: hiddenIds = [] } = useHiddenSchedules(roomId);
  const saveSchedule = useSaveScheduleItem(roomId);
  const deleteSchedule = useDeleteScheduleItem(roomId);
  const setHidden = useSetScheduleHidden(roomId);
  const [draft, setDraft] = useState<ScheduleDraft | null>(null);
  const pkg = !!booking;
  const scheduleRows = useMemo<ScheduleRow[]>(() => {
    const name = (r: FeedRow) =>
      r.payerKind === 'pool' ? '공금' : (members.find((m) => m.id === r.payerMemberId)?.name ?? '참여자');
    return (feed.data ?? []).map((r) => {
      const local = r.currency !== 'KRW';
      // 패키지 숨김(하나투어 API 연동 전, 스토어 심사용)
      // const prepay = r.flags.includes('auto_prepay');
      return {
        id: r.id,
        scheduleId: r.scheduleId,
        paidLocalDate: r.paidLocalDate,
        paidLocalTime: r.paidLocalTime,
        createdAt: r.createdAt,
        krwAmount: r.krwAmount,
        // 같은 가게로 연결된 지출은 일정 이름과 겹치므로 품목 요약(노션 45번)
        title: scheduleExpenseTitle(
          r.merchant,
          scheduleItems.find((x) => x.id === r.scheduleId)?.title ?? '',
          r.itemNames,
          r.category,
        ),
        who: `${name(r)} 결제`, // ${prepay ? ' · 하나투어' : ''}
        category: r.category,
        // 외화 크게 + 원화 작게 / 원화 결제는 원화만(노션 11번)
        main: local ? formatForeign(r.amountOriginal, r.currency) : formatKrw(r.krwAmount ?? 0),
        mainLocal: local,
        sub: local && r.krwAmount !== null ? formatKrw(r.krwAmount) : null,
      };
    });
    // feed.data만 보면 되지만 lint 규칙이 feed 전체를 요구한다.
  }, [feed, members, scheduleItems]);
  // ── 이 자리 정산: 일정 상세 시트 하단 버튼 → 바텀시트. 패키지·자유여행 모두(노션 41번)
  const [openSpotId, setOpenSpotId] = useState<string | null>(null);
  // 시트가 열려 있는 동안에는 짧게 다시 묻는다 — QR 참여는 앱 밖(웹)에서 일어난다.
  const { data: spots = [] } = useRoomSpotSettles(roomId, openSpotId !== null);
  const openSpot = useOpenSpotSettle(roomId);
  const sendSpot = useSendSpotSettle(roomId);
  const confirmSpot = useConfirmSpotTransfer(roomId);
  const openSpotSettle = (scheduleId: string) => {
    const known = spots.find((x) => x.scheduleId === scheduleId);
    if (known) return setOpenSpotId(known.id);
    openSpot.mutate(scheduleId, { onSuccess: (x) => setOpenSpotId(x.id), onError: (e) => toast((e as { message?: string }).message ?? '잠시 후 다시 시도해 주세요') });
  };
  // 정산 단계별 표시(노션 41번 ④). 문구·단계 판정은 여기서 만든다(컴포넌트는 표시만).
  //   일정표 노란 요약 줄 = 진행 중만 / 지출 내역 배지 = 진행 중 노랑, 완료 민트 / 일정 상세 버튼 = 단계별 문구.
  const spotView = useMemo(() => {
    const cards = new Map<string, SpotCardState>();
    const badges = new Map<string, ExpenseSpotBadge>();
    const stages = new Map<string, { stage: SpotStage; progress: string }>();
    for (const x of spots) {
      const { due, done } = spotProgress(x.participants, x.payerMemberId);
      const stage = spotStage({ sent: !!x.sentAt, due, done });
      stages.set(x.scheduleId, { stage, progress: `송금 ${done}/${due}` });
      if (stage === 'draft') continue;
      const picked = x.expenses.filter((e) => e.selected);
      const people = x.participants.length;
      if (stage === 'progress') {
        const { share } = spotTotals(picked, people);
        cards.set(x.scheduleId, { text: spotStatusText({ expenseCount: picked.length, people, share, due, done }) });
      }
      const myShare = x.participants.find((p) => p.memberId === myMemberId)?.share ?? null;
      const badge: ExpenseSpotBadge =
        stage === 'done' ? { text: '정산 완료', done: true } : { text: spotBadgeText({ people, myShare, due, done }), done: false };
      for (const e of picked) badges.set(e.id, badge);
    }
    return { cards, badges, stages };
  }, [spots, myMemberId]);
  const openSpotData = spots.find((x) => x.id === openSpotId) ?? null;

  const scheduleDays = useMemo(
    () =>
      buildScheduleDays({
        items: scheduleItems,
        expenses: scheduleRows,
        hiddenIds,
        startDate: room?.startDate ?? null,
        endDate: room?.endDate ?? null,
      }),
    [scheduleItems, scheduleRows, hiddenIds, room?.startDate, room?.endDate],
  );
  const [searching, setSearching] = useState(false);
  const scrollRef = useRef<ScrollView>(null);
  const summaryH = useRef(0);
  // 검색에서 고른 일정: 일정표의 그 날짜로 옮기고 날짜 탭이 맨 위에 오게 한 뒤 상세 시트를 띄운다.
  const openFoundSchedule = (id: string) => {
    const key = scheduleDays.find((d) => d.cards.some((c) => c.item.id === id))?.key;
    setView('sched');
    setActiveTab(days.find((d) => d.key === key)?.key ?? 'all'); // 기간 밖 일정은 탭이 없다
    // 시트 두 장을 연달아 띄우면 iOS가 뒤의 것을 무시한다. 검색 시트가 올라간 뒤에 연다.
    afterSheet(() => {
      scrollRef.current?.scrollTo({ y: summaryH.current, animated: true });
      setDetailId(id);
    });
  };
  // 일정 상세 시트(노션 42번 ①). 행을 누르면 열린다.
  const [detailId, setDetailId] = useState<string | null>(null);
  const detailDay = scheduleDays.find((d) => d.cards.some((c) => c.item.id === detailId));
  const detail = detailDay ? { card: detailDay.cards.find((c) => c.item.id === detailId)!, dayLabel: detailDay.header } : null;
  // 첫 사용 툴팁: 지출이 있는 첫 일정 아래에 한 번만(노션 42번 ③).
  const tip = useTipOnce('schedule');
  // ⇄ 일정표 버튼 안내(노션 46번). X를 누르거나 일정표로 한 번 바꾸면 다시 안 보인다.
  const switchTip = useTipOnce('switch');
  const tipScheduleId = tip.seen
    ? null
    : (scheduleDays.flatMap((d) => d.cards).find((c) => c.expenses.length > 0)?.item.id ?? null);
  // 시트의 날짜 칩·날짜 표시. 여행 전에는 일정을 둘 수 없다.
  const sheetDays = useMemo(
    () => scheduleDays.filter((d) => d.dayIndex > 0).map((d) => ({ dayIndex: d.dayIndex, label: d.header })),
    [scheduleDays],
  );

  // 날짜 탭 칸 폭 = 줄 폭의 1/6. 날짜가 적으면 남는 폭을 나눠 채운다.
  const [tabW, setTabW] = useState(0);
  if (isLoading) return null;
  if (!room) {
    return (
      <View className="flex-1 bg-white" style={{ paddingTop: insets.top }}>
        <NavBar />
        <View className="flex-1 items-center justify-center px-5">
          <Text className="text-base text-ink-700">여행을 찾을 수 없어요</Text>
        </View>
      </View>
    );
  }

  const userName = new Map(members.flatMap((m) => (m.userId ? [[m.userId, m.name] as const] : [])));
  // 아바타 색은 합류 순서(탈퇴 포함)로 고정한다 — 멤버 화면과 같은 규칙.
  const colorIndex = new Map(members.map((m, i) => [m.id, i]));
  // QR로 들어온 사람은 동행이 아니다 — 고르는 목록에서 뺀다(장부에는 그대로 있다).
  const active = members.filter((m) => !m.leftAt && !m.spotOnly);
  const people = active.map((m) => ({
    id: m.id,
    name: m.name,
    colorIndex: colorIndex.get(m.id) ?? 0,
    guest: m.kind === 'guest',
  }));
  // eventText는 profile id(actor)와 참여자 id(target)를 모두 이름으로 찾는다.
  const names = Object.fromEntries([...members.map((m) => [m.id, m.name]), ...userName]);
  // 정산·공금은 혼자여도 바로 화면으로 간다(노션 앱 검토 0번). 혼자면 정산 화면이 초대 안내를 보여 준다.
  const go = (pathname: '/rooms/[roomId]/settle' | '/rooms/[roomId]/pool' | '/rooms/[roomId]/members' | '/rooms/[roomId]/edit') =>
    router.push({ pathname, params: { roomId } });
  // 기간이 없는 방은 날짜를 못 만들어 일정표가 없다 → 지출 내역만, 전환 버튼도 없다.
  const hasSchedule = !!room.startDate;
  // 일정·지출이 하나도 없는 자유여행 방은 일정표 첫 화면(노션 16번).
  const noExpense = !!feed.data && feed.data.length === 0;
  const firstRun = !pkg && !!scheduleQuery.data && scheduleItems.length === 0 && noExpense;
  // 어느 보기로 열지 정해지기 전에는 비워 둔다(지출 내역 → 일정표로 깜빡이지 않게).
  const undecided = view === null && (feed.isLoading || scheduleQuery.isLoading);
  const showSchedule = hasSchedule && (view ?? (firstRun ? 'sched' : 'exp')) === 'sched';
  const flag = currencyFlag(room.baseCurrency);
  // 메뉴는 누른 요소 아래로 8pt 띄운다. 오른쪽 정렬은 화면 폭에서 되짚는다.
  const rightOf = (x: number, w: number) => Math.max(16, Dimensions.get('window').width - (x + w));
  const newDraft = (dayIndex: number, position?: number): ScheduleDraft => ({
    dayIndex,
    position,
    startTime: '',
    title: '',
    includes: [],
    optional: false,
    estAmount: 0,
  });

  // 상단 바 60(왼 4 · 오른 11 — 설정 아이콘 끝이 본문 여백 20과 맞는다, 노션 40번): 뒤로 28 + [아이콘 박스 40 + 제목 17/600 · 기간 13] + 검색·더보기(각 40 원).
  const period = roomPeriod(room);
  const topBar = (
    <View
      className="h-[60px] flex-row items-center gap-0.5 bg-white pl-1 pr-[11px]"
      style={{ zIndex: 1 }}
    >
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="뒤로"
        onPress={() => (router.canGoBack() ? router.back() : router.replace('/home'))}
        hitSlop={4}
        className="p-2"
      >
        <Icon as={NavArrowLeft} size={28} color={colors.ink.DEFAULT} />
      </Pressable>
      <View className="min-w-0 flex-1 flex-row items-center gap-2.5">
        <View className="h-10 w-10 items-center justify-center rounded-chip border border-line bg-white">
          {/* 홈 카드와 같은 규칙: 기본 통화로 나라가 특정되면 국기, 아니면 비행기 */}
          {flag ? <Text className="text-22">{flag}</Text> : <FlightIcon size={22} />}
        </View>
        <View className="min-w-0 flex-1">
          <Text className="font-semibold text-17 leading-[23px] text-ink" numberOfLines={1}>
            {room.name}
          </Text>
          {!!period && <Text className="text-13 leading-[18px] text-ink-300">{period}</Text>}
        </View>
      </View>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="검색"
        onPress={() => setSearching(true)}
        className="h-10 w-10 items-center justify-center rounded-full"
      >
        <Icon as={Search} size={22} color={colors.ink.DEFAULT} />
      </Pressable>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel="여행 방 설정"
        onPress={() => go('/rooms/[roomId]/edit')}
        className="h-10 w-10 items-center justify-center rounded-full"
      >
        <GearIcon />
      </Pressable>
    </View>
  );

  // 요약 카드(노션 19번 ①): canvas(회색) · 둥글기 16 · 안쪽 위·좌우 16 / 아래 12 · 총 지출 줄과 버튼 묶음 사이 14.
  // 카드 아래 → 날짜 탭 12(원본: 간격 16 − 탭 margin-top 4).
  const summary = (
    <View className="px-5 pb-3 pt-1" onLayout={(e) => (summaryH.current = e.nativeEvent.layout.height)}>
      <View className="rounded-box bg-canvas px-4 pb-3 pt-4">
        <View className="flex-row items-start justify-between gap-3">
          <View className="min-w-0 flex-1">
            <Text className="text-xs text-ink">총 지출</Text>
            <Text style={{ fontVariant: ['tabular-nums'] }} className="font-semibold text-22 leading-[29px] text-ink">
              {formatKrw(room.totalKrw)}
            </Text>
          </View>
          <Pressable
            ref={avatarRef}
            accessibilityRole="button"
            accessibilityLabel={`참여자 ${people.length}명 보기`}
            hitSlop={8}
            className="pl-2 pt-1"
            onPress={() =>
              avatarRef.current?.measureInWindow((x, y, w, h) => setPeopleAt({ top: y + h + 6, right: rightOf(x, w) }))
            }
          >
            <AvatarStack people={people} size={30} ring={colors.canvas} />
          </Pressable>
        </View>
        <View className="mt-3.5 flex-row overflow-hidden rounded-button bg-white">
          <Segment
            label="정산하기"
            icon={Coins}
            iconColor={colors.primary.text}
            onPress={() => go('/rooms/[roomId]/settle')}
          />
          <View className="w-px bg-line" />
          <Segment
            label="공금 지갑"
            icon={Wallet}
            iconColor={colors.warning.DEFAULT}
            onPress={() => go('/rooms/[roomId]/pool')}
          />
          <View className="w-px bg-line" />
          <Segment
            label="내 통계"
            icon={StatsUpSquare}
            iconColor={colors.success.DEFAULT}
            onPress={() => router.push({ pathname: '/rooms/[roomId]/my-stats', params: { roomId } })}
          />
        </View>
      </View>
      {(offline || pending.length > 0) && (
        <View className="gap-2 pt-3">
          {offline && (
            <View className="rounded-input border border-warning-line bg-warning-banner px-4 py-3">
              <Text className="text-13 text-warning-deep">인터넷 연결이 끊겼어요. 기록은 연결 후 할 수 있어요.</Text>
            </View>
          )}
          {pending.length > 0 && (
            <Banner
              warning
              disabled={reconfirm.isPending}
              text={reconfirm.isPending ? '환율을 다시 확인하고 있어요' : `환율 대기 ${pending.length}건 · 다시 확정하기`}
              onPress={() => reconfirm.mutate(pending)}
            />
          )}
        </View>
      )}
    </View>
  );

  // 날짜 탭 줄(고정): 좌우 8, 칸 폭 = 줄 폭의 1/6(위 6 · 아래 10), 요일 줄 16 고정, 선택 밑줄 2.5가 구분선을 덮는다.
  // [전체][여행 전][날짜…]가 한 줄로 함께 가로 스크롤된다.
  const tabCell = (d: (typeof days)[number], style?: object) => {
    const t = dateTab(d);
    const on = activeTab === d.key;
    return (
      <Pressable
        key={d.key}
        accessibilityRole="tab"
        accessibilityState={{ selected: on }}
        accessibilityLabel={d.label}
        onPress={() => setActiveTab(d.key)}
        className="items-center pt-1.5"
        style={style}
      >
        <Text className="h-4 text-11 leading-4 text-ink-300">{t.top}</Text>
        <Text numberOfLines={1} className={`pb-2.5 font-semibold text-15 leading-6 ${on ? 'text-ink' : 'text-ink-500'}`}>
          {t.label}
        </Text>
        <View className={`h-[2.5px] self-stretch ${on ? 'bg-local' : ''}`} />
      </Pressable>
    );
  };
  const dateTabs = (
    <View
      className="flex-row bg-white px-2"
      onLayout={(e) => setTabW((e.nativeEvent.layout.width - 16) / 6)}
    >
      <View className="absolute inset-x-0 bottom-0 h-px bg-line" />
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1 }}>
        {days.map((d) => tabCell(d, { minWidth: tabW, flex: 1 }))}
      </ScrollView>
    </View>
  );

  // 보기 전환(노션 19번 ③): 왼쪽 ⇄ 버튼, 오른쪽 카테고리 드롭다운(지출 내역일 때만).
  const toggleRow = (
    <View style={{ zIndex: 10 }} className="min-h-[28px] flex-row items-center justify-between gap-3 px-5 pb-4 pt-4">
      {hasSchedule ? (
        <Pressable
          accessibilityRole="button"
          onPress={() => {
            if (!showSchedule) switchTip.dismiss();
            setView(showSchedule ? 'exp' : 'sched');
          }}
          hitSlop={8}
          className="flex-row items-center gap-1 py-1"
        >
          {/* 원본 hover: 글자·아이콘 ink-500 → ink */}
          {({ pressed }) => (
            <>
              <View style={{ transform: [{ rotate: '90deg' }] }}>
                <Icon as={DataTransferBoth} size={16} color={pressed ? colors.ink.DEFAULT : colors.ink[500]} />
              </View>
              <Text className={`font-semibold text-sm ${pressed ? 'text-ink' : 'text-ink-500'}`}>
                {showSchedule ? '지출 내역' : '일정표'}
              </Text>
            </>
          )}
        </Pressable>
      ) : (
        <View />
      )}
      {!showSchedule && (
        <Pressable
          ref={catRef}
          accessibilityRole="button"
          accessibilityLabel={`카테고리 선택 · ${category ? categoryLabel(category) : '전체'}`}
          onPress={() => catRef.current?.measureInWindow((x, y, w, h) => setCatAt({ top: y + h + 8, right: rightOf(x, w) }))}
          hitSlop={8}
          className="flex-row items-center gap-1 py-0.5 active:opacity-70"
        >
          <Text className="font-semibold text-sm text-ink">{category ? categoryLabel(category) : '전체'}</Text>
          <Icon as={catAt ? NavArrowUp : NavArrowDown} size={16} color={colors.ink.DEFAULT} />
        </Pressable>
      )}
      {hasSchedule && !showSchedule && !switchTip.seen && <SwitchTip onClose={switchTip.dismiss} />}
    </View>
  );

  // 지출 내역(노션 13번): 날짜마다 흰 묶음 카드(위아래 8, 일정표 그 외 지출과 같다 — 앱 검토 10a), 제목·합계는 카드 위 8, 행 구분선 없이 2 간격. 날짜 사이 6 + 위 6.
  const expenseList =
    visibleSections.length === 0 ? (
      feed.isLoading ? null : noExpense ? (
        // 여행 전체 지출 0건: 회색 한 줄만(노션 49번 ①)
        <Text className="px-5 py-10 text-center text-15 text-ink-300">첫 지출을 올려보세요</Text>
      ) : (
        // 지출은 있고 그날·그 품목만 없을 때: 설명 없이 한 줄(시안 flatEmptyText)
        <Text className="px-5 py-7 text-center text-base text-ink-500">
          {category === null ? '이 날은 지출이 없어요' : '해당 품목의 지출이 없어요'}
        </Text>
      )
    ) : (
      <View className="gap-1.5 px-5">
        {visibleSections.map((section) => {
          const sum = section.data.reduce((s, r) => s + ('kind' in r ? 0 : (r.krwAmount ?? 0)), 0);
          const hasExpense = section.data.some((r) => !('kind' in r));
          return (
            <View key={section.key} className="gap-2 pt-1.5">
              <View className="flex-row items-center justify-between">
                <Text className="font-semibold text-13 text-ink-500">{section.title}</Text>
                {hasExpense && (
                  <Text style={{ fontVariant: ['tabular-nums'] }} className="font-semibold text-13 text-ink">
                    {formatKrw(sum)}
                  </Text>
                )}
              </View>
              <View className="gap-0.5 overflow-hidden rounded-box border border-card-line bg-white py-2">
                {section.data.map((item) => (
                  <Fragment key={item.id}>
                    {'kind' in item ? (
                      <ActivityRow
                        text={eventText(item, names)}
                        // 나에게 온 계좌 요청이고 아직 미등록이면 탭해서 바로 등록한다(J6 3번).
                        onPress={
                          item.kind === 'payout_request' && item.targetMemberId === myMemberId && myAccount === null
                            ? () => router.push('/payout-account')
                            : undefined
                        }
                      />
                    ) : (
                      <ExpenseCard
                        row={item}
                        payerName={
                          item.payerKind === 'pool' ? '공금' : (members.find((m) => m.id === item.payerMemberId)?.name ?? '참여자')
                        }
                        recorderName={userName.get(item.createdBy ?? '') ?? '탈퇴한 사용자'}
                        spot={spotView.badges.get(item.id)}
                        onPress={() =>
                          router.push({ pathname: '/rooms/[roomId]/expenses/[expenseId]', params: { roomId, expenseId: item.id } })
                        }
                      />
                    )}
                  </Fragment>
                ))}
              </View>
            </View>
          );
        })}
      </View>
    );

  const scheduleBody = firstRun ? (
    <ScheduleEmpty
      days={days
        .filter((d) => d.key !== 'all' && d.key !== 'pre-trip')
        .map((d, i) => ({ key: d.key, dayIndex: i + 1, label: d.label, sub: `${d.sub} (${dateTab(d).top})` }))
        .filter((d) => activeTab === 'all' || d.key === activeTab)}
      onAddSchedule={(dayIndex) => setDraft(newDraft(dayIndex))}
    />
  ) : (
    <ScheduleSection
      days={activeTab === 'all' ? scheduleDays : scheduleDays.filter((d) => d.key === activeTab)}
      pkg={pkg}
      onOpenSchedule={(item) => {
        tip.dismiss();
        setDetailId(item.id);
      }}
      onMore={(item, pageY) => setMoreAt({ item, top: pageY + 14 })}
      onAddSchedule={(dayIndex) => setDraft(newDraft(dayIndex))}
      // 일정이 하나도 없으면 맨 위 버튼 하나(앱 검토 12번 ②). 날짜는 고른 날짜 탭, '전체'·'여행 전'이면 1일차.
      onAddFirst={
        scheduleItems.length === 0
          ? () => setDraft(newDraft(scheduleDays.find((d) => d.key === activeTab)?.dayIndex || 1))
          : undefined
      }
      onSkip={(scheduleId) => setHidden.mutate({ scheduleId, hidden: true })}
      onUnhide={(dayIndex) =>
        scheduleItems
          .filter((x) => x.dayIndex === dayIndex && hiddenIds.includes(x.id))
          .forEach((x) => setHidden.mutate({ scheduleId: x.id, hidden: false }))
      }
      onOpenExpense={(expenseId) =>
        router.push({ pathname: '/rooms/[roomId]/expenses/[expenseId]', params: { roomId, expenseId } })
      }
      spots={spotView.cards}
      onSpot={openSpotSettle}
      tipScheduleId={tipScheduleId}
      onCloseTip={tip.dismiss}
    />
  );

  return (
    <View className="flex-1 bg-white" style={{ paddingTop: insets.top }}>
      {topBar}
      <ScrollView
        ref={scrollRef}
        stickyHeaderIndices={[1]}
        refreshControl={<RefreshControl refreshing={feed.isRefetching} onRefresh={() => void feed.refetch()} />}
      >
        {summary}
        {dateTabs}
        <View>
          {!undecided && toggleRow}
          {!undecided && <View key={showSchedule ? 'sched' : 'exp'}>{showSchedule ? scheduleBody : expenseList}</View>}
          {/* 지출 올리기 버튼에 가리지 않을 만큼만. 마지막 날짜를 탭 바로 아래로 올리려고 화면 높이만큼 비우던 여백은 없앴다(사용자 결정). */}
          <View style={{ height: 130 }} />
        </View>
      </ScrollView>
      {/* 지출 올리기: 오른쪽 아래 떠 있는 알약 버튼(오른쪽 20 · 높이 52 · 좌우 20 · 16/600 · 아이콘 20). 스크롤해도 그대로 있다. */}
      <Pressable
        accessibilityRole="button"
        onPress={() => router.push({ pathname: '/rooms/[roomId]/expenses/new', params: { roomId, date: entryDate(activeTab, localToday()) } })}
        className="absolute right-5 h-[52px] flex-row items-center gap-1.5 rounded-full bg-primary px-5 active:bg-primary-press"
        style={{
          zIndex: 5,
          // 원본 bottom 40 = 홈 인디케이터 34 + 6
          bottom: Math.max(insets.bottom + 6, 24),
          boxShadow: '0 10px 24px -8px rgba(23,32,58,.45)',
        }}
      >
        <Icon as={Plus} size={20} color={colors.primary.on} />
        <Text className="font-semibold text-base text-primary-on">지출 기록</Text>
      </Pressable>
      <ScheduleSheet
        draft={draft}
        days={sheetDays}
        pkg={pkg}
        saving={saveSchedule.isPending}
        onClose={() => setDraft(null)}
        onSave={(d) =>
          saveSchedule.mutate(
            {
              id: d.id,
              roomId,
              dayIndex: d.dayIndex,
              startTime: d.startTime || null,
              title: d.title,
              includes: d.includes,
              optional: d.optional,
              estAmount: d.estAmount,
              position: d.position,
            },
            {
              onSuccess: () => {
                setDraft(null);
                setView('sched'); // 첫 화면에서 첫 일정을 넣어도 일정표에 그대로 머문다
                toast(d.id ? '일정을 수정했어요' : '일정을 추가했어요');
              },
            },
          )
        }
      />
      <ScheduleDetailSheet
        card={detail?.card ?? null}
        dayLabel={detail?.dayLabel ?? ''}
        pkg={pkg}
        spot={(detailId && spotView.stages.get(detailId)) || { stage: 'draft', progress: '' }}
        onClose={() => setDetailId(null)}
        onSpot={() => {
          const id = detailId;
          setDetailId(null);
          // 시트 두 장을 연달아 띄우면 iOS가 뒤의 것을 무시한다. 앞 시트가 내려간 뒤에 연다.
          if (id) afterSheet(() => openSpotSettle(id));
        }}
        onAddExpense={() => {
          const id = detailId;
          setDetailId(null);
          const date = entryDate(dayKeyOfIndex(detailDay?.dayIndex ?? 0, room.startDate), localToday());
          if (id) router.push({ pathname: '/rooms/[roomId]/expenses/new', params: { roomId, scheduleId: id, date } });
        }}
      />

      <TripSearchSheet
        visible={searching}
        onClose={() => setSearching(false)}
        recentKey={`splito:recent-search:${roomId}:${myId}`}
        days={scheduleDays}
        expenses={feed.data ?? NO_EXPENSES}
        startDate={room.startDate}
        endDate={room.endDate}
        ready={!!feed.data && !!scheduleQuery.data}
        payerName={(r) => (r.payerKind === 'pool' ? '공금' : (members.find((m) => m.id === r.payerMemberId)?.name ?? '참여자'))}
        onOpenSchedule={openFoundSchedule}
        onOpenExpense={(expenseId) =>
          router.push({ pathname: '/rooms/[roomId]/expenses/[expenseId]', params: { roomId, expenseId } })
        }
      />

      {openSpotData && (
        <SpotSettleSheet
          key={openSpotData.id}
          spot={openSpotData}
          members={members}
          myMemberId={myMemberId}
          busy={sendSpot.isPending || confirmSpot.isPending}
          onClose={() => setOpenSpotId(null)}
          onSend={({ expenseIds, memberIds }) =>
            sendSpot.mutate(
              { spotId: openSpotData.id, expenseIds, memberIds },
              {
                onSuccess: () => toast('함께한 사람에게 송금 요청을 보냈어요'),
                onError: (e) => toast((e as { message?: string }).message ?? '잠시 후 다시 시도해 주세요'),
              },
            )
          }
          onConfirm={({ memberId, confirmed }) =>
            confirmSpot.mutate(
              { spotId: openSpotData.id, memberId, confirmed },
              {
                onSuccess: () =>
                  confirmed && toast(`${members.find((m) => m.id === memberId)?.name ?? ''}님 송금을 확인했어요`),
                onError: (e) => toast((e as { message?: string }).message ?? '잠시 후 다시 시도해 주세요'),
              },
            )
          }
        />
      )}
      <PeoplePopover
        at={peopleAt}
        members={active}
        colorIndex={colorIndex}
        myId={myId}
        onClose={() => setPeopleAt(null)}
      />
      <MenuPopover
        at={catAt}
        width={180}
        items={[{ code: null as CategoryCode | null, label: '전체' }, ...CATEGORIES].map((c) => ({
          key: c.code ?? 'all',
          label: c.label,
          icon: c.code ? CATEGORY_ICON[c.code] : ViewGrid,
          selected: category === c.code,
        }))}
        onPick={(key) => {
          setCategory(key === 'all' ? null : (key as CategoryCode));
          setCatAt(null);
        }}
        onClose={() => setCatAt(null)}
      />
      {/* 일정 '…' 메뉴(노션 9번). 순서 변경 권한은 참여자 전원(질문 사항의 기본값) */}
      <MenuPopover
        at={moreAt ? { top: moreAt.top, right: 30 } : null}
        width={172}
        items={[
          { key: 'edit', label: '일정 수정', icon: EditPencil, iconColor: colors.ink.DEFAULT, selected: false },
          { key: 'above', label: '위에 일정 추가', icon: ArrowUp, iconColor: colors.ink.DEFAULT, selected: false },
          { key: 'below', label: '아래에 일정 추가', icon: ArrowDown, iconColor: colors.ink.DEFAULT, selected: false },
          { key: 'delete', label: '일정 삭제', icon: Trash, selected: false, danger: true },
        ]}
        onPick={(key) => {
          const it = moreAt?.item;
          setMoreAt(null);
          if (!it) return;
          if (key === 'delete') {
            deleteSchedule.mutate(it.id, { onSuccess: () => toast('일정을 삭제했어요. 연결된 지출은 그 외 지출로 옮겼어요') });
            return;
          }
          const next = key === 'edit' ? draftOf(it) : newDraft(it.dayIndex, it.position + (key === 'below' ? 1 : 0));
          setTimeout(() => setDraft(next), AFTER_POPOVER_MS);
        }}
        onClose={() => setMoreAt(null)}
      />
    </View>
  );
}

// 둥근 톱니바퀴(노션 40번): 옆 검색 돋보기와 같은 22px · 선 1.5(24 기준) · 둥근 끝. 시안 SVG 그대로.
function GearIcon() {
  return (
    <Svg width={22} height={22} viewBox="0 0 24 24" fill="none" stroke={colors.ink.DEFAULT} strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round">
      <Path d="M12.22 2h-.44a2 2 0 0 0-2 2v.18a2 2 0 0 1-1 1.73l-.43.25a2 2 0 0 1-2 0l-.15-.08a2 2 0 0 0-2.73.73l-.22.38a2 2 0 0 0 .73 2.73l.15.1a2 2 0 0 1 1 1.72v.51a2 2 0 0 1-1 1.74l-.15.09a2 2 0 0 0-.73 2.73l.22.38a2 2 0 0 0 2.73.73l.15-.08a2 2 0 0 1 2 0l.43.25a2 2 0 0 1 1 1.73V20a2 2 0 0 0 2 2h.44a2 2 0 0 0 2-2v-.18a2 2 0 0 1 1-1.73l.43-.25a2 2 0 0 1 2 0l.15.08a2 2 0 0 0 2.73-.73l.22-.39a2 2 0 0 0-.73-2.73l-.15-.08a2 2 0 0 1-1-1.74v-.5a2 2 0 0 1 1-1.74l.15-.09a2 2 0 0 0 .73-2.73l-.22-.38a2 2 0 0 0-2.73-.73l-.15.08a2 2 0 0 1-2 0l-.43-.25a2 2 0 0 1-1-1.73V4a2 2 0 0 0-2-2z" />
      <Circle cx={12} cy={12} r={3} />
    </Svg>
  );
}

type SegmentProps = {
  label: string;
  icon: ComponentType<SvgProps>;
  iconColor: string;
  onPress: () => void;
};

// 요약 카드 버튼 묶음 한 칸: 높이 36 · 13/600 · 아이콘 16 · 아이콘↔글자 5.
function Segment({ label, icon, iconColor, onPress }: SegmentProps) {
  return (
    <Pressable
      accessibilityRole="button"
      onPress={onPress}
      className="h-11 flex-1 flex-row items-center justify-center gap-[5px] active:bg-app"
    >
      <Icon as={icon} size={16} color={iconColor} />
      <Text className="font-semibold text-13 text-ink">{label}</Text>
    </Pressable>
  );
}

type BannerProps = { text: string; onPress: () => void; warning?: boolean; disabled?: boolean };

function Banner({ text, onPress, warning, disabled }: BannerProps) {
  return (
    <Pressable
      accessibilityRole="button"
      disabled={disabled}
      onPress={onPress}
      className={`min-h-[44px] flex-row items-center gap-2 rounded-button px-4 py-2.5 ${
        warning ? 'border border-warning-line bg-warning-banner' : 'border border-line bg-white'
      }`}
    >
      <Text className={`flex-1 font-semibold text-base ${warning ? 'text-warning-text' : 'text-primary-text'}`}>{text}</Text>
      <Icon as={NavArrowRight} size={18} color={warning ? colors.warning.DEFAULT : colors.ink[300]} />
    </Pressable>
  );
}

type PeoplePopoverProps = {
  at: { top: number; right: number } | null;
  members: RoomMember[];
  colorIndex: Map<string, number>;
  myId: string | undefined;
  onClose: () => void;
};

// 아바타 스택 아래에 붙는 참여자 목록 카드(폭 200, 노션 15번). 내보내기는 여행 방 설정 > 참여자에서만.
function PeoplePopover({ at, members, colorIndex, myId, onClose }: PeoplePopoverProps) {
  return (
    <Modal visible={!!at} transparent animationType="fade" onRequestClose={onClose}>
      <View className="flex-1">
        <Pressable style={StyleSheet.absoluteFill} accessibilityLabel="닫기" onPress={onClose} />
        {at && (
          <View
            className="gap-1 rounded-chip border border-card-line bg-white p-3"
            style={{
              position: 'absolute',
              top: at.top,
              right: at.right,
              width: 200,
              boxShadow: '0 10px 32px -4px rgba(23,32,58,.16), 0 6px 14px -6px rgba(23,32,58,.12)',
            }}
          >
            <View className="flex-row items-center justify-between gap-4 px-1 pb-1.5">
              <Text className="font-semibold text-sm text-ink">참여자 {members.length}명</Text>
              <Pressable accessibilityRole="button" accessibilityLabel="참여자 목록 닫기" hitSlop={8} onPress={onClose}>
                <Icon as={Xmark} size={18} color={colors.ink[400]} />
              </Pressable>
            </View>
            <ScrollView style={{ maxHeight: 264 }} showsVerticalScrollIndicator={false}>
              {members.map((m) => (
                <View key={m.id} className="flex-row items-center gap-2.5 px-1 py-1.5">
                  <Avatar name={m.name} colorIndex={colorIndex.get(m.id) ?? 0} guest={m.kind === 'guest'} size={30} />
                  <Text className="min-w-0 flex-1 font-semibold text-sm text-ink" numberOfLines={1}>
                    {m.name}
                  </Text>
                  {(m.userId === myId || m.kind === 'guest') && (
                    <Text className="shrink-0 text-13 text-ink-300" numberOfLines={1}>
                      {m.userId === myId ? '나' : '게스트'}
                    </Text>
                  )}
                </View>
              ))}
            </ScrollView>
          </View>
        )}
      </View>
    </Modal>
  );
}
