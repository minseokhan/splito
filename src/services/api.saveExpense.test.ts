import type { SaveExpensePayload } from '@/types/domain';

import { api } from './api';
import { supabase } from './supabase';

jest.mock('./supabase', () => ({ supabase: { functions: { invoke: jest.fn() }, rpc: jest.fn() } }));

const invoke = jest.mocked(supabase.functions.invoke);
const rpc = supabase.rpc as unknown as jest.Mock;
const payload = (over: Partial<SaveExpensePayload> = {}) =>
  ({ id: 'e1', paid_local_date: '2026-12-27', currency: 'EUR', ...over }) as SaveExpensePayload;

beforeEach(() => {
  jest.clearAllMocks();
  invoke.mockResolvedValue({ data: { status: 'pending' }, error: null } as never);
  rpc.mockResolvedValue({ data: { id: 'e1', version: 1 }, error: null });
});

it('외화는 결제일 환율을 먼저 조회한 뒤 저장한다', async () => {
  await api.saveExpense(payload(), null);
  expect(invoke).toHaveBeenCalledWith('fx-rate', { body: { date: '2026-12-27', currency: 'EUR' } });
  expect(invoke.mock.invocationCallOrder[0]).toBeLessThan(rpc.mock.invocationCallOrder[0]!);
});

it('환율 조회가 실패해도 저장은 한다', async () => {
  invoke.mockRejectedValue(new Error('offline'));
  await expect(api.saveExpense(payload(), null)).resolves.toEqual({ id: 'e1', version: 1 });
});

it.each([{ currency: 'KRW' }, { krw_charged: 1000 }, { manual_rate: 1400 }])('환율이 필요 없으면 조회하지 않는다 %j', async (over) => {
  await api.saveExpense(payload(over), null);
  expect(invoke).not.toHaveBeenCalled();
});
