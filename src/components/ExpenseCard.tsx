import { CheckCircle, QrCode } from 'iconoir-react-native';
import { Pressable, Text, View } from 'react-native';
import Animated, { FadeIn } from 'react-native-reanimated';

import { payerRecorderLabel } from '@/lib/feed';
import { formatForeign, formatKrw } from '@/lib/money';
import type { FeedRow } from '@/services/api';
import { colors } from '@/theme/tokens';

import { Badge } from './Badge';
import { CategoryCircle } from './CategoryCircle';
import { Icon } from './Icon';

/** 이 자리 정산에 들어간 지출의 배지(노션 41번 ④). 진행 중 노랑 / 완료 민트 '정산 완료'. */
export type ExpenseSpotBadge = { text: string; done: boolean };

type Props = { row: FeedRow; payerName: string; recorderName: string; spot?: ExpenseSpotBadge; onPress: () => void };

// 지출 내역 한 줄(최소 높이 64 · 위아래 10 · 좌우 16). 구분선 없이 여백으로 나눈다(노션 13번). 누르면 바탕 app.
// 금액은 결제한 통화를 크게(외화면 local 강조색), 확정 원화를 작게 아래에 둔다. 원화 결제는 원화만(11번).
export function ExpenseCard({ row, payerName, recorderName, spot, onPress }: Props) {
  const pending = row.krwAmount === null;
  const foreign = row.currency !== 'KRW';
  const original = formatForeign(row.amountOriginal, row.currency);
  const merchant = row.merchant ?? '이름 없는 지출';
  return (
    <Animated.View entering={FadeIn.duration(200)}>
      <Pressable
        accessibilityRole="button"
        accessibilityLabel={`${merchant} ${pending ? `${original} 환율 대기` : formatKrw(row.krwAmount!)}`}
        onPress={onPress}
        className="min-h-16 flex-row items-center gap-2.5 px-4 py-2.5 active:bg-app"
      >
        <CategoryCircle code={row.category} size={40} />
        <View className="flex-1 gap-[3px]">
          <View className="flex-row items-center gap-1.5">
            <Text className="shrink font-semibold text-15 text-ink" numberOfLines={1}>
              {merchant}
            </Text>
            {row.visibility === 'private' && <Badge kind="private" />}
            {row.needsReview && <Badge kind="review" />}
          </View>
          <Text className="text-13 text-ink-400" numberOfLines={1}>
            {payerRecorderLabel(payerName, recorderName)}
          </Text>
          {spot && (
            <View
              className={`mt-0.5 flex-row items-center gap-1 self-start rounded-badge px-2 py-0.5 ${spot.done ? 'bg-success-bg' : 'bg-warning-spot'}`}
            >
              <Icon
                as={spot.done ? CheckCircle : QrCode}
                size={12}
                color={spot.done ? colors.success.DEFAULT : colors.warning['spot-text']}
              />
              <Text className={`font-semibold text-11 ${spot.done ? 'text-success' : 'text-warning-spot-text'}`}>{spot.text}</Text>
            </View>
          )}
        </View>
        <View className="items-end gap-[2px]">
          <Text
            style={{ fontVariant: ['tabular-nums'] }}
            className={`font-semibold text-15 ${foreign ? 'text-local' : 'text-ink'}`}
          >
            {original}
          </Text>
          {pending ? (
            <View className="flex-row">
              <Badge kind="pending" />
            </View>
          ) : (
            foreign && (
              <Text style={{ fontVariant: ['tabular-nums'] }} className="text-xs text-ink-300">
                {formatKrw(row.krwAmount!)}
              </Text>
            )
          )}
        </View>
      </Pressable>
    </Animated.View>
  );
}
