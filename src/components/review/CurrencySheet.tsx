import { Check } from 'iconoir-react-native';
import { Pressable, Text, View } from 'react-native';

import { CURRENCIES } from '@/lib/currency';
import { colors } from '@/theme/tokens';

import { BottomSheet } from '../BottomSheet';
import { Icon } from '../Icon';

type Props = { visible: boolean; onClose: () => void; options: string[]; value: string; onPick: (code: string) => void };

// 입력 통화 고르기(노션 52번). 누르면 바로 바뀌고 닫힌다.
export function CurrencySheet({ visible, onClose, options, value, onPick }: Props) {
  return (
    <BottomSheet visible={visible} onClose={onClose} title="통화 선택" subtitle="결제한 통화로 입력하면 원화로 자동 환산돼요">
      <View className="gap-2">
        {options.map((code) => {
          const c = CURRENCIES.find((x) => x.code === code);
          const on = code === value;
          return (
            <Pressable
              key={code}
              accessibilityRole="radio"
              accessibilityState={{ selected: on }}
              accessibilityLabel={c ? `${code} ${c.label}` : code}
              onPress={() => onPick(code)}
              className={`h-[60px] flex-row items-center gap-3 rounded-button border-[1.5px] px-4 ${on ? 'border-primary bg-sky-50' : 'border-app bg-app'}`}
            >
              <View className="h-9 w-9 items-center justify-center rounded-full border border-line bg-white">
                <Text className="font-semibold text-13 text-ink">{c?.symbol ?? code.slice(0, 1)}</Text>
              </View>
              <View className="flex-1 flex-row items-baseline gap-2">
                <Text className="font-semibold text-base text-ink">{code}</Text>
                {!!c && <Text className="text-sm text-ink-500">{c.label}</Text>}
              </View>
              {on && <Icon as={Check} size={22} color={colors.primary.text} />}
            </Pressable>
          );
        })}
      </View>
    </BottomSheet>
  );
}
