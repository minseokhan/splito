import * as AppleAuthentication from 'expo-apple-authentication';

import { signInWithApple } from './auth';
import { supabase } from './supabase';

jest.mock('expo-apple-authentication', () => ({
  AppleAuthenticationScope: { FULL_NAME: 0, EMAIL: 1 },
  signInAsync: jest.fn(),
  formatFullName: jest.fn(() => '한민석'),
}));
jest.mock('expo-crypto', () => ({
  CryptoDigestAlgorithm: { SHA256: 'SHA-256' },
  randomUUID: () => 'raw-nonce',
  digestStringAsync: async (_algorithm: string, value: string) => `hashed:${value}`,
}));
jest.mock('./push', () => ({ clearPushToken: jest.fn(), registerPushToken: jest.fn() }));
jest.mock('./supabase', () => ({ supabase: { auth: { signInWithIdToken: jest.fn(), updateUser: jest.fn() } } }));

const signInAsync = jest.mocked(AppleAuthentication.signInAsync);
const signInWithIdToken = jest.mocked(supabase.auth.signInWithIdToken);
const updateUser = jest.mocked(supabase.auth.updateUser);
const credential = (fullName: object | null) => ({ identityToken: 'id-token', fullName }) as never;

beforeEach(() => {
  jest.clearAllMocks();
  signInWithIdToken.mockResolvedValue({ error: null } as never);
  updateUser.mockResolvedValue({ error: null } as never);
});

describe('signInWithApple', () => {
  it('Apple에는 해시한 nonce를, Supabase에는 원본 nonce를 보낸다', async () => {
    signInAsync.mockResolvedValue(credential(null));
    await signInWithApple();
    expect(signInAsync).toHaveBeenCalledWith(expect.objectContaining({ nonce: 'hashed:raw-nonce' }));
    expect(signInWithIdToken).toHaveBeenCalledWith({ provider: 'apple', token: 'id-token', nonce: 'raw-nonce' });
  });

  it('첫 로그인에만 오는 이름을 계정에 저장한다', async () => {
    signInAsync.mockResolvedValue(credential({ givenName: '민석', familyName: '한' }));
    await signInWithApple();
    expect(updateUser).toHaveBeenCalledWith({ data: { full_name: '한민석' } });
  });

  it('두 번째 로그인처럼 이름이 비어 있으면 저장된 이름을 건드리지 않는다', async () => {
    signInAsync.mockResolvedValue(credential({ givenName: null, familyName: null }));
    await signInWithApple();
    expect(updateUser).not.toHaveBeenCalled();
  });

  it('이름 저장에 실패해도 로그인은 성공한다', async () => {
    signInAsync.mockResolvedValue(credential({ givenName: '민석', familyName: '한' }));
    updateUser.mockRejectedValue(new Error('network'));
    await expect(signInWithApple()).resolves.toBeUndefined();
  });

  it('사용자가 닫으면 LOGIN_CANCELLED로 바꾼다', async () => {
    signInAsync.mockRejectedValue(Object.assign(new Error('canceled'), { code: 'ERR_REQUEST_CANCELED' }));
    await expect(signInWithApple()).rejects.toThrow('LOGIN_CANCELLED');
    expect(signInWithIdToken).not.toHaveBeenCalled();
  });

  it('Supabase가 거절하면 에러를 그대로 던진다', async () => {
    signInAsync.mockResolvedValue(credential(null));
    const error = new Error('provider disabled');
    signInWithIdToken.mockResolvedValue({ error } as never);
    await expect(signInWithApple()).rejects.toBe(error);
  });
});
