import { Text, View } from 'react-native';

// 일정 이름 옆 노란 배지(노션 40·46번). 가게 이름·AI 판단·카테고리 키워드가 맞는 일정. 표시만 하고 자동 선택하지 않는다.
// 시안: 글자 #E89400(warning) on #FFF5DC(warning-bg), 별 #F2B705(pass-star), 11px 600, 1px 6px, 둥글기 8.
export function RecommendBadge() {
  return (
    <View className="flex-shrink-0 flex-row items-center gap-0.5 rounded-badge bg-warning-bg px-1.5 py-px">
      <Text className="text-11 text-pass-star">✦</Text>
      <Text className="font-semibold text-11 text-warning">추천</Text>
    </View>
  );
}
