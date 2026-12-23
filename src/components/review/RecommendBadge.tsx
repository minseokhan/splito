import { Text, View } from 'react-native';

// 일정 이름 옆 노란 배지(노션 40·45번). '추천' = 카테고리 키워드·AI 판단(자동 선택 아님), '자동 연결' = 가게 이름이 일정 이름과 같아 자동 선택함.
// 시안: 글자 #E89400(warning) on #FFF5DC(warning-bg), 별 #F2B705(pass-star), 11px 600, 1px 6px, 둥글기 8.
export function RecommendBadge({ label = '추천' }: { label?: '추천' | '자동 연결' }) {
  return (
    <View className="flex-shrink-0 flex-row items-center gap-0.5 rounded-badge bg-warning-bg px-1.5 py-px">
      <Text className="text-11 text-pass-star">✦</Text>
      <Text className="font-semibold text-11 text-warning">{label}</Text>
    </View>
  );
}
