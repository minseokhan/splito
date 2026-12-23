import { fireEvent, render, screen } from '@testing-library/react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';

import { DateSheet } from '@/components/DateSheet';

const metrics = { frame: { x: 0, y: 0, width: 390, height: 844 }, insets: { top: 0, left: 0, right: 0, bottom: 0 } };
const wrap = (ui: React.ReactElement) => render(<SafeAreaProvider initialMetrics={metrics}>{ui}</SafeAreaProvider>);
const band = { start: '2026-12-19', end: '2026-12-31' };

// 앱 검토 2번: AI가 연도를 잘못 읽은 결제일(2020)을 달력으로 고칠 때 틀린 연도가 남지 않게.
describe('결제일 DateSheet 보호', () => {
  it('결제일 연도가 여행과 다르면 여행 시작 달로 연다', async () => {
    await wrap(<DateSheet visible value="2020-12-21" band={band} resultLabel={(d) => d} onPick={jest.fn()} onClose={jest.fn()} />);
    expect(screen.getByText('2026년 12월')).toBeTruthy();
  });

  it('여행 기간 밖 날짜는 [선택] 한 번으로 확정하지 않고, 연도까지 적은 경고 뒤 [이 날짜로]로 확정한다', async () => {
    const onPick = jest.fn();
    await wrap(<DateSheet visible value="2020-12-21" band={band} resultLabel={(d) => d} onPick={onPick} onClose={jest.fn()} />);
    await fireEvent.press(screen.getByRole('button', { name: '선택' }));
    expect(onPick).not.toHaveBeenCalled();
    expect(screen.getByText(/여행 기간 밖 날짜예요\(2020년 12월 21일/)).toBeTruthy();
    await fireEvent.press(screen.getByRole('button', { name: '이 날짜로' }));
    expect(onPick).toHaveBeenCalledWith('2020-12-21');
  });

  it('여행 기간 안 날짜는 [선택] 한 번으로 확정한다', async () => {
    const onPick = jest.fn();
    await wrap(<DateSheet visible value="2026-12-20" band={band} resultLabel={(d) => d} onPick={onPick} onClose={jest.fn()} />);
    await fireEvent.press(screen.getByRole('button', { name: '선택' }));
    expect(onPick).toHaveBeenCalledWith('2026-12-20');
  });
});
