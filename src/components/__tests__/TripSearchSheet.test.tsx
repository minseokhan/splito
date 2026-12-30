import AsyncStorage from '@react-native-async-storage/async-storage';
import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { TripSearchSheet } from '@/components/trip/TripSearchSheet';
import type { FeedRow } from '@/services/api';

jest.mock('@react-native-async-storage/async-storage', () => ({ getItem: jest.fn(), setItem: jest.fn() }));
jest.mock('@/services/api', () => ({}));

const row = {
  id: 'e1', merchant: '타코야키 와나카', itemNames: ['라무네'], category: 'food', currency: 'JPY', amountOriginal: 1200,
  krwAmount: 10920, paidLocalDate: '2026-10-20',
} as FeedRow;
const onOpenExpense = jest.fn();
const onClose = jest.fn();

beforeEach(async () => {
  jest.clearAllMocks();
  jest.mocked(AsyncStorage.getItem).mockResolvedValue('["타코","우동"]');
  jest.mocked(AsyncStorage.setItem).mockResolvedValue(undefined);
  await render(
    <SafeAreaProvider initialMetrics={{ frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 47, left: 0, right: 0, bottom: 34 } }}>
      <TripSearchSheet
        visible onClose={onClose} recentKey="k" days={[]} expenses={[row]} startDate="2026-10-20" endDate="2026-10-23" ready
        payerName={() => '민지'} onOpenSchedule={jest.fn()} onOpenExpense={onOpenExpense}
      />
    </SafeAreaProvider>,
  );
});

it('최근 검색어를 누르면 검색하고, 결과를 열면 닫히며 검색어가 맨 앞에 남는다', async () => {
  await fireEvent.press(await screen.findByText('우동'));
  expect(screen.getByText('‘우동’에 맞는 일정이나 품목이 없어요')).toBeOnTheScreen();
  await fireEvent.changeText(screen.getByLabelText('일정명·품목명 검색'), '라');
  await fireEvent.press(screen.getByText('1일차 · 10.20 (화) · 민지 결제'));
  expect(onOpenExpense).toHaveBeenCalledWith('e1');
  expect(onClose).toHaveBeenCalled();
  expect(AsyncStorage.setItem).toHaveBeenCalledWith('k', '["라","타코","우동"]');
});

it('최근 검색어를 하나씩·전체 지운다', async () => {
  await fireEvent.press(await screen.findByLabelText('타코 삭제'));
  expect(AsyncStorage.setItem).toHaveBeenLastCalledWith('k', '["우동"]');
  await fireEvent.press(screen.getByText('전체 삭제'));
  expect(screen.queryByText('최근 검색어')).toBeNull();
});
