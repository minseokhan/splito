import { act, fireEvent, render, screen } from '@testing-library/react-native';
import { Pressable, Text } from 'react-native';

import { BottomSheet } from '../BottomSheet';
import { ToastProvider, useToast } from '../Toast';

jest.mock('react-native-safe-area-context', () => jest.requireActual('react-native-safe-area-context/jest/mock').default);

function Send() {
  const toast = useToast();
  return (
    <Pressable accessibilityRole="button" onPress={() => toast('보냈어요')}>
      <Text>보내기</Text>
    </Pressable>
  );
}

// 시트는 네이티브 Modal이라 앱 루트에 그린 토스트를 덮는다. 시트가 열려 있으면 시트 안에도 떠야 보인다.
it('시트가 열린 채 띄운 토스트는 시트 안에도 보이고 1.8초 뒤 사라진다', async () => {
  jest.useFakeTimers();
  await render(
    <ToastProvider>
      <BottomSheet visible onClose={jest.fn()}>
        <Send />
      </BottomSheet>
    </ToastProvider>,
  );
  await fireEvent.press(screen.getByRole('button', { name: '보내기' }));
  expect(screen.getAllByText('보냈어요')).toHaveLength(2); // 루트 + 시트 안
  await act(async () => jest.advanceTimersByTime(2500));
  expect(screen.queryByText('보냈어요')).toBeNull();
  jest.useRealTimers();
});
