import AsyncStorage from '@react-native-async-storage/async-storage';
import { Xmark } from 'iconoir-react-native';
import { useEffect, useState } from 'react';
import { Pressable, Text, View } from 'react-native';

import { Icon } from '@/components/Icon';
import { colors } from '@/theme/tokens';

const KEY = 'splito:schedule-tip-seen';

// 일정표 첫 사용 툴팁은 기기마다 한 번만(노션 42번 ③). 읽기 전에는 보이지 않게 seen=true로 시작한다.
export function useScheduleTip() {
  const [seen, setSeen] = useState(true);
  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((v) => setSeen(v === '1'))
      .catch(() => {});
  }, []);
  const dismiss = () => {
    if (seen) return;
    setSeen(true);
    AsyncStorage.setItem(KEY, '1').catch(() => {});
  };
  return { seen, dismiss };
}

// 지출이 있는 첫 일정의 이름 바로 아래에 끼워 넣는 말풍선. 다른 일정을 가리지 않는다.
export function ScheduleTip({ onClose }: { onClose: () => void }) {
  return (
    <Pressable
      accessibilityRole="button"
      accessibilityLabel="안내 닫기"
      onPress={onClose}
      className="my-0.5 flex-row items-center gap-2 rounded-chip bg-ink py-2.5 pl-3 pr-2.5"
      style={{ boxShadow: '0 8px 20px -8px rgba(23,32,58,.45)' }}
    >
      {/* 위쪽 왼쪽 화살표 */}
      <View className="absolute -top-[5px] left-3.5 h-2.5 w-2.5 rounded-[2px] bg-ink" style={{ transform: [{ rotate: '45deg' }] }} />
      <Text className="min-w-0 flex-1 text-13 text-primary-on">
        일정을 누르면 함께 쓴 돈을 나누는 <Text className="font-semibold text-tab-num-off">이 자리 정산</Text>을 할 수 있어요
      </Text>
      <View className="h-6 w-6 items-center justify-center">
        <Icon as={Xmark} size={16} color={colors.line.off} />
      </View>
    </Pressable>
  );
}
