import { InfoCircle, Plus } from 'iconoir-react-native';
import { Pressable, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { colors } from '@/theme/tokens';

type Day = { key: string; dayIndex: number; label: string; sub: string };

type Props = {
  /** 여행 기간 날짜만(여행 전 제외). */
  days: Day[];
  onAddSchedule: (dayIndex: number) => void;
};

// 일정표 첫 화면 — 일정·지출이 0건인 자유여행 방(노션 16번).
export function ScheduleEmpty({ days, onAddSchedule }: Props) {
  return (
    <View className="gap-3 px-5">
      {/* 회색 한 줄 안내(노션 49번 ②). 지출 내역의 '첫 지출을 올려보세요'와 같은 스타일 */}
      <Text className="px-3 pb-2 pt-5 text-center text-15 text-ink-300">아직 여행 일정이 없어요</Text>
      <View className="rounded-box border border-card-line bg-white py-1.5">
        {days.map((d) => (
          <Pressable
            key={d.key}
            accessibilityRole="button"
            accessibilityLabel={`${d.label} 일정 추가`}
            onPress={() => onAddSchedule(d.dayIndex)}
            className="flex-row items-center gap-3 px-4 py-3 active:bg-app"
          >
            <View className="h-2.5 w-2.5 rounded-full bg-white" style={{ borderWidth: 2, borderColor: colors.line.off }} />
            <View className="min-w-0 flex-1 flex-row items-baseline gap-1.5">
              <Text className="font-semibold text-15 text-ink">{d.label}</Text>
              <Text className="text-13 text-ink-300">{d.sub}</Text>
            </View>
            <View className="flex-row items-center gap-[3px]">
              <Icon as={Plus} size={15} color={colors.primary.text} />
              <Text className="font-semibold text-13 text-primary-text">일정 추가</Text>
            </View>
          </Pressable>
        ))}
      </View>
      <View className="flex-row items-start gap-1.5 px-1 py-0.5">
        <View className="mt-0.5">
          <Icon as={InfoCircle} size={15} color={colors.ink[300]} />
        </View>
        <Text className="flex-1 text-xs text-ink-500">일정 없이도 아래 [지출 기록]으로 지출을 바로 올릴 수 있어요.</Text>
      </View>
    </View>
  );
}
