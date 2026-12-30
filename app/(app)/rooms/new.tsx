import { router } from 'expo-router';
import { Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { BrandSymbol } from '@/components/Logo';
import { NavBar } from '@/components/NavBar';
import { RoomForm } from '@/components/RoomForm';
import { useCreateRoom } from '@/hooks/useRooms';

export default function NewRoom() {
  const create = useCreateRoom();

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-white">
      {/* 패키지 숨김 동안은 홈에서 바로 온다. 선택 화면이 돌아오면 title="직접 만들기" */}
      <NavBar title="새 여행" />
      <RoomForm
        heading="어디로 떠나나요?"
        submitLabel="만들기"
        defaultValues={{ name: '', baseCurrency: 'KRW', startDate: '', endDate: '' }}
        onSubmit={async (v) => {
          const roomId = await create.mutateAsync({
            name: v.name,
            baseCurrency: v.baseCurrency,
            startDate: v.startDate || undefined,
            endDate: v.endDate || undefined,
          });
          router.replace({ pathname: '/rooms/[roomId]', params: { roomId } });
        }}
      >
        <View className="flex-row items-center gap-2 rounded-chip bg-sky-100 px-3 py-2">
          <BrandSymbol height={24} />
          <Text className="flex-1 text-13 leading-[21px] text-ink">생성 후 함께하는 동행을 초대할 수 있어요!</Text>
        </View>
      </RoomForm>
    </SafeAreaView>
  );
}
