import AsyncStorage from '@react-native-async-storage/async-storage';
import { Calendar, NavArrowLeft, NavArrowRight, Search, Xmark } from 'iconoir-react-native';
import { useEffect, useMemo, useState } from 'react';
import { Modal, Pressable, ScrollView, Text, View, useWindowDimensions } from 'react-native';
import Animated, { Easing, FadeIn, FadeOut, SlideInUp, SlideOutUp } from 'react-native-reanimated';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Badge } from '@/components/Badge';
import { CategoryCircle } from '@/components/CategoryCircle';
import { Icon } from '@/components/Icon';
import { Input } from '@/components/Input';
import { useKeyboardHeight } from '@/hooks/useKeyboardHeight';
import { formatForeign, formatKrw } from '@/lib/money';
import type { SchedulableExpense, ScheduleDay } from '@/lib/schedule';
import { addRecent, searchTrip, type Marked } from '@/lib/tripSearch';
import type { FeedRow } from '@/services/api';
import { colors } from '@/theme/tokens';

type Props = {
  visible: boolean;
  onClose: () => void;
  /** 최근 검색어 저장 키. 여행·계정마다 따로 둔다. */
  recentKey: string;
  days: ScheduleDay<SchedulableExpense>[];
  expenses: FeedRow[];
  startDate: string | null;
  endDate: string | null;
  /** 일정·지출을 다 받았는가. 받기 전에는 '없어요'라고 하지 않는다. */
  ready: boolean;
  payerName: (row: FeedRow) => string;
  onOpenSchedule: (scheduleId: string) => void;
  onOpenExpense: (expenseId: string) => void;
};

const EXIT_MS = 200;

// 여행 상세 검색(클로드 디자인 srDown): 위에서 내려오는 흰 시트, 아래 둥글기 20, 최대 높이 72%.
// Modal을 닫는 방식은 BottomSheet와 같다 — 올라가는 애니메이션이 끝난 뒤에 Modal을 내린다.
export function TripSearchSheet({ visible, onClose, ...body }: Props) {
  const [mounted, setMounted] = useState(visible);
  if (visible && !mounted) setMounted(true);
  useEffect(() => {
    if (visible) return;
    const t = setTimeout(() => setMounted(false), EXIT_MS);
    return () => clearTimeout(t);
  }, [visible]);

  return (
    <Modal visible={mounted} transparent animationType="none" statusBarTranslucent navigationBarTranslucent onRequestClose={onClose}>
      {visible && (
        <>
          <Animated.View entering={FadeIn.duration(200)} exiting={FadeOut.duration(EXIT_MS)} className="absolute inset-0 bg-[rgba(23,32,58,0.45)]">
            <Pressable accessibilityLabel="닫기" onPress={onClose} className="flex-1" />
          </Animated.View>
          <Animated.View
            entering={SlideInUp.duration(260).easing(Easing.bezier(0.2, 0.8, 0.2, 1))}
            exiting={SlideOutUp.duration(EXIT_MS)}
            pointerEvents="box-none"
            className="absolute inset-0"
          >
            {/* 내려오는 동안 내용이 늘면(최근 검색어 로드) entering이 시작 높이를 붙들어 잘린다 → 크기가 고정된 바깥 뷰를 움직인다. */}
            <View className="overflow-hidden rounded-b-sheet bg-white">
              <Body onClose={onClose} {...body} />
            </View>
          </Animated.View>
        </>
      )}
    </Modal>
  );
}

// 닫히면 언마운트되어 검색어가 지워진다.
function Body({
  onClose,
  recentKey,
  days,
  expenses,
  startDate,
  endDate,
  ready,
  payerName,
  onOpenSchedule,
  onOpenExpense,
}: Omit<Props, 'visible'>) {
  const insets = useSafeAreaInsets();
  const { height } = useWindowDimensions();
  const keyboard = useKeyboardHeight();
  const [query, setQuery] = useState('');
  const [recent, setRecent] = useState<string[]>([]);
  useEffect(() => {
    AsyncStorage.getItem(recentKey)
      .then((v) => v && setRecent(JSON.parse(v)))
      .catch(() => {});
  }, [recentKey]);
  const saveRecent = (list: string[]) => {
    setRecent(list);
    AsyncStorage.setItem(recentKey, JSON.stringify(list)).catch(() => {});
  };
  const found = useMemo(
    () => searchTrip({ query, days, expenses, startDate, endDate }),
    [query, days, expenses, startDate, endDate],
  );
  const q = query.trim();
  const none = ready && !!q && found.schedules.length === 0 && found.expenses.length === 0;
  // 결과를 열었을 때만 최근 검색어로 남긴다(시안 remember).
  const open = (go: () => void) => {
    saveRecent(addRecent(recent, query));
    onClose();
    go();
  };

  return (
    // 키보드가 올라오면 시트 끝이 가리지 않게 그 위까지만 쓴다.
    <View style={{ paddingTop: insets.top, maxHeight: Math.min(height * 0.72, height - keyboard - 16) }}>
      <View className="flex-row items-center gap-1.5 pb-2.5 pl-2 pr-4 pt-1.5">
        <Pressable accessibilityRole="button" accessibilityLabel="뒤로" onPress={onClose} className="h-10 w-10 items-center justify-center">
          <Icon as={NavArrowLeft} size={28} />
        </Pressable>
        <View className="h-11 min-w-0 flex-1 flex-row items-center gap-2 rounded-input bg-muted px-3">
          <Icon as={Search} size={18} color={colors.ink[300]} />
          <Input
            autoFocus
            autoCorrect={false}
            returnKeyType="search"
            accessibilityLabel="일정명·품목명 검색"
            placeholder="일정이나 품목 이름으로 검색"
            value={query}
            onChangeText={setQuery}
            className="h-full min-w-0 flex-1 font-semibold text-input-16 text-ink"
          />
          {!!query && (
            <Pressable
              accessibilityRole="button"
              accessibilityLabel="검색어 지우기"
              hitSlop={12}
              onPress={() => setQuery('')}
              className="h-5 w-5 items-center justify-center rounded-full bg-line-off"
            >
              <Icon as={Xmark} size={12} color="#FFFFFF" />
            </Pressable>
          )}
        </View>
      </View>
      <ScrollView
        style={{ flexGrow: 0 }}
        keyboardShouldPersistTaps="handled"
        // 스크롤해도 키보드는 그대로. 손가락을 키보드까지 끌어내리면 따라 내려간다(iOS 기본 동작).
        keyboardDismissMode="interactive"
        contentContainerClassName="px-6 pb-6 pt-2"
      >
        {!q && recent.length > 0 && (
          <>
            <View className="mb-2.5 flex-row items-baseline justify-between">
              <Text className="font-semibold text-15 text-ink">최근 검색어</Text>
              <Pressable accessibilityRole="button" hitSlop={12} onPress={() => saveRecent([])}>
                <Text className="text-13 text-ink-300">전체 삭제</Text>
              </Pressable>
            </View>
            <View className="mb-2 flex-row flex-wrap gap-2">
              {recent.map((v) => (
                <View key={v} className="h-[34px] max-w-full flex-row items-center gap-0.5 rounded-full border border-line pl-3.5 pr-1.5">
                  <Pressable accessibilityRole="button" onPress={() => setQuery(v)} className="shrink">
                    <Text numberOfLines={1} className="text-sm text-ink-700">
                      {v}
                    </Text>
                  </Pressable>
                  <Pressable
                    accessibilityRole="button"
                    accessibilityLabel={`${v} 삭제`}
                    onPress={() => saveRecent(recent.filter((x) => x !== v))}
                    className="h-6 w-6 items-center justify-center"
                  >
                    <Icon as={Xmark} size={13} color={colors.ink[300]} />
                  </Pressable>
                </View>
              ))}
            </View>
          </>
        )}

        {found.schedules.length > 0 && (
          <View className={found.expenses.length > 0 ? 'mb-7' : ''}>
            <Text className="mb-0.5 font-semibold text-13 text-ink-500">일정 {found.schedules.length}</Text>
            {found.schedules.map((s, i) => (
              <Pressable
                key={s.id}
                accessibilityRole="button"
                onPress={() => open(() => onOpenSchedule(s.id))}
                className={`min-h-[60px] flex-row items-center gap-3 py-2.5 active:bg-app ${i ? 'border-t border-line-row' : ''}`}
              >
                <View className="h-10 w-10 items-center justify-center rounded-full bg-sky-50">
                  <Icon as={Calendar} size={20} color={colors.primary.text} />
                </View>
                <View className="min-w-0 flex-1 gap-0.5">
                  <MarkedText text={s.title} className="font-semibold text-15 text-ink" />
                  <Text className="text-xs text-ink-300">{s.meta}</Text>
                </View>
                <Icon as={NavArrowRight} size={16} color={colors.ink[300]} />
              </Pressable>
            ))}
          </View>
        )}

        {found.expenses.length > 0 && (
          <View>
            <Text className="mb-0.5 font-semibold text-13 text-ink-500">지출 {found.expenses.length}</Text>
            {found.expenses.map(({ row, title, why, day, scheduleTitle }, i) => {
              const foreign = row.currency !== 'KRW';
              return (
                <Pressable
                  key={row.id}
                  accessibilityRole="button"
                  onPress={() => open(() => onOpenExpense(row.id))}
                  className={`min-h-[64px] flex-row items-center gap-3 py-3 active:bg-app ${i ? 'border-t border-line-row' : ''}`}
                >
                  <CategoryCircle code={row.category} size={40} />
                  <View className="min-w-0 flex-1 gap-0.5">
                    <MarkedText text={title} className="font-semibold text-15 text-ink" />
                    {why && (
                      <View className="flex-row items-center gap-1.5">
                        <View className="rounded-badge bg-muted px-1.5 py-px">
                          <Text className="font-semibold text-11 text-ink-500">{why.label}</Text>
                        </View>
                        <MarkedText text={why.text} className="shrink text-13 text-ink-700" />
                      </View>
                    )}
                    <Text numberOfLines={1} className="text-xs text-ink-300">
                      {[day, `${payerName(row)} 결제`, scheduleTitle].filter(Boolean).join(' · ')}
                    </Text>
                  </View>
                  <View className="shrink-0 items-end gap-0.5">
                    <Text
                      style={{ fontVariant: ['tabular-nums'] }}
                      className={`font-semibold text-15 ${foreign ? 'text-local' : 'text-ink'}`}
                    >
                      {formatForeign(row.amountOriginal, row.currency)}
                    </Text>
                    {row.krwAmount === null ? (
                      <Badge kind="pending" />
                    ) : (
                      foreign && (
                        <Text style={{ fontVariant: ['tabular-nums'] }} className="text-xs text-ink-300">
                          {formatKrw(row.krwAmount)}
                        </Text>
                      )
                    )}
                  </View>
                </Pressable>
              );
            })}
          </View>
        )}

        {none && (
          <View className="items-center gap-1.5 pb-2 pt-6">
            <Icon as={Search} size={28} color={colors.line.off} />
            <Text className="text-center font-semibold text-15 text-ink">‘{q}’에 맞는 일정이나 품목이 없어요</Text>
            <Text className="text-center text-13 text-ink-300">다른 이름이나 짧은 단어로 검색해 보세요</Text>
          </View>
        )}
      </ScrollView>
    </View>
  );
}

function MarkedText({ text, className }: { text: Marked; className: string }) {
  return (
    <Text numberOfLines={1} className={className}>
      {text.pre}
      <Text className="font-semibold text-primary-text">{text.mid}</Text>
      {text.post}
    </Text>
  );
}
