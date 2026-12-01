import { Check, CheckCircle, Minus, Plus, QrCode } from 'iconoir-react-native';
import { Dimensions, Pressable, ScrollView, Text, View } from 'react-native';

import { BottomSheet } from '@/components/BottomSheet';
import { CategoryCircle } from '@/components/CategoryCircle';
import { Icon } from '@/components/Icon';
import { formatKrw } from '@/components/Money';
import type { ScheduleRow } from '@/components/ScheduleSection';
import type { ScheduleCard } from '@/lib/schedule';
import type { SpotStage } from '@/lib/spotSettle';
import { colors } from '@/theme/tokens';

type Props = {
  card: ScheduleCard<ScheduleRow> | null;
  /** '1일차 · 10.20 (월)'. 시간은 시트가 붙인다. */
  dayLabel: string;
  pkg: boolean;
  /** 이 일정의 이 자리 정산 단계와 진행('송금 1/3'). 정산이 없으면 draft. */
  spot: { stage: SpotStage; progress: string };
  onClose: () => void;
  onSpot: () => void;
  onAddExpense: () => void;
};

// 일정 상세 바텀시트(노션 41번 ①·42번 ①). 일정 행을 누르면 열린다.
// 지출이 있으면 하단에 [이 자리 정산](보조) + [+ 지출 추가](주요) 반반, 없으면 [+ 이 일정에 지출 추가] 하나.
export function ScheduleDetailSheet({ card, dayLabel, pkg, spot, onClose, onSpot, onAddExpense }: Props) {
  return (
    <BottomSheet visible={!!card} onClose={onClose}>
      {card && <Body card={card} dayLabel={dayLabel} pkg={pkg} spot={spot} onSpot={onSpot} onAddExpense={onAddExpense} />}
    </BottomSheet>
  );
}

function Body({ card, dayLabel, pkg, spot, onSpot, onAddExpense }: Omit<Props, 'card' | 'onClose'> & { card: ScheduleCard<ScheduleRow> }) {
  const { item, expenses } = card;
  const has = expenses.length > 0;
  const done = spot.stage === 'done';
  const spotLabel = done ? '정산 완료' : spot.stage === 'progress' ? `정산 현황 · ${spot.progress}` : '이 자리 정산';
  return (
    <View className="gap-4">
      <View className="gap-1">
        <Text className="text-13 text-ink-500">{item.startTime ? `${dayLabel} · ${item.startTime}` : dayLabel}</Text>
        <Text className="font-semibold text-xl text-ink">{item.title}</Text>
      </View>

      {pkg && (item.includes.length > 0 || item.excludes.length > 0) && (
        <View className="flex-row flex-wrap gap-1">
          {item.includes.map((l) => (
            <Chip key={l} label={l} on />
          ))}
          {item.excludes.map((l) => (
            <Chip key={l} label={l} on={false} />
          ))}
        </View>
      )}

      <View className="gap-2">
        <View className="flex-row justify-between">
          <Text className="font-semibold text-13 text-ink-500">연결된 지출</Text>
          <Text style={{ fontVariant: ['tabular-nums'] }} className="font-semibold text-13 text-ink">
            {formatKrw(card.sum)}
          </Text>
        </View>
        {has ? (
          <ScrollView style={{ maxHeight: Dimensions.get('window').height * 0.4 }} className="rounded-chip border border-card-line px-3.5">
            {expenses.map((e, i) => (
              <View key={e.id} className={`flex-row items-center gap-2.5 py-3 ${i ? 'border-t border-card-line' : ''}`}>
                <CategoryCircle code={e.category} size={36} />
                <View className="min-w-0 flex-1">
                  <Text className="font-semibold text-15 text-ink" numberOfLines={1}>
                    {e.title}
                  </Text>
                  <Text className="text-xs text-ink-500" numberOfLines={1}>
                    {e.paidLocalTime ? `${e.paidLocalTime.slice(0, 5)} · ${e.who}` : e.who}
                  </Text>
                </View>
                <View className="shrink-0 items-end">
                  <Text style={{ fontVariant: ['tabular-nums'] }} className={`font-semibold text-15 ${e.mainLocal ? 'text-local' : 'text-ink'}`}>
                    {e.main}
                  </Text>
                  {!!e.sub && (
                    <Text style={{ fontVariant: ['tabular-nums'] }} className="text-xs text-ink-300">
                      {e.sub}
                    </Text>
                  )}
                </View>
              </View>
            ))}
          </ScrollView>
        ) : (
          <View className="items-center rounded-chip bg-app py-[22px]">
            <Text className="text-sm text-ink-500">아직 연결된 지출이 없어요</Text>
          </View>
        )}
      </View>

      <View className="flex-row gap-2">
        {has && (
          <Pressable
            accessibilityRole="button"
            onPress={onSpot}
            className={`h-14 flex-1 flex-row items-center justify-center gap-1.5 rounded-button ${done ? 'bg-success-bg' : 'bg-muted active:bg-line'}`}
          >
            <Icon as={done ? CheckCircle : QrCode} size={19} color={done ? colors.success.DEFAULT : colors.ink.DEFAULT} />
            <Text numberOfLines={1} className={`font-semibold text-base ${done ? 'text-success' : 'text-ink'}`}>
              {spotLabel}
            </Text>
          </Pressable>
        )}
        <Pressable
          accessibilityRole="button"
          onPress={onAddExpense}
          className="h-14 flex-1 flex-row items-center justify-center gap-1.5 rounded-button bg-primary active:bg-primary-press"
        >
          <Icon as={Plus} size={20} color={colors.primary.on} />
          <Text numberOfLines={1} className="font-semibold text-base text-primary-on">
            {has ? '지출 추가' : '이 일정에 지출 추가'}
          </Text>
        </Pressable>
      </View>
    </View>
  );
}

// 일정표 카드와 같은 포함/불포함 칩.
function Chip({ label, on }: { label: string; on: boolean }) {
  return (
    <View
      className={`flex-row items-center gap-[3px] rounded-full px-2 py-0.5 ${on ? 'bg-muted' : 'bg-white'}`}
      style={{ borderWidth: 1, borderColor: on ? colors.muted : colors.line.DEFAULT }}
    >
      <Icon as={on ? Check : Minus} size={12} color={on ? colors.ink[700] : colors.ink[400]} />
      <Text className={`font-medium text-xs ${on ? 'text-ink-700' : 'text-ink-400'}`}>{label}</Text>
    </View>
  );
}
