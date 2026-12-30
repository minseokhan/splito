import * as AppleAuthentication from 'expo-apple-authentication';
import * as Linking from 'expo-linking';
import * as WebBrowser from 'expo-web-browser';

import { buildConsentUpdate, consentSchema, nicknameSchema, type ConsentInput } from '@/lib/profile';

import { clearPushToken, registerPushToken } from './push';
import { supabase } from './supabase';

const REDIRECT_TO = 'splito://auth/callback';

// 로그인 진행 중(대기 중인 PKCE verifier가 있음)일 때만 콜백 코드를 교환한다(ARCHITECTURE §6.1).
let loginInProgress = false;

export function isLoginInProgress(): boolean {
  return loginInProgress;
}

// signInWithProvider와 app/auth/callback 라우트가 함께 쓴다. 먼저 호출한 쪽만 교환한다.
export async function completeSignIn(url: string): Promise<void> {
  if (!loginInProgress) return;
  loginInProgress = false;
  const { code } = Linking.parse(url).queryParams ?? {};
  if (typeof code !== 'string') throw new Error('LOGIN_CANCELLED');
  const { error } = await supabase.auth.exchangeCodeForSession(code);
  if (error) throw error;
}

// 네이버는 Supabase 커스텀 OIDC 제공자(대시보드에서 등록, config.toml 미지원)다(ADR-005).
export async function signInWithProvider(provider: 'kakao' | 'custom:naver'): Promise<void> {
  const { data, error } = await supabase.auth.signInWithOAuth({
    provider,
    options: { redirectTo: REDIRECT_TO, skipBrowserRedirect: true },
  });
  if (error) throw error;
  loginInProgress = true;
  try {
    const result = await WebBrowser.openAuthSessionAsync(data.url, REDIRECT_TO);
    if (result.type !== 'success') throw new Error('LOGIN_CANCELLED');
    await completeSignIn(result.url);
  } finally {
    loginInProgress = false;
  }
}

// iOS 전용. 브라우저 없이 시스템 시트로 받은 ID 토큰을 Supabase에 넘긴다(ADR-005).
export async function signInWithApple(): Promise<void> {
  // 최상단에서 import하면 이 모듈이 없는 옛 dev 빌드가 켜지자마자 죽는다.
  // eslint-disable-next-line @typescript-eslint/no-require-imports
  const Crypto: typeof import('expo-crypto') = require('expo-crypto');
  const nonce = Crypto.randomUUID();
  const { identityToken, fullName } = await AppleAuthentication.signInAsync({
    requestedScopes: [AppleAuthentication.AppleAuthenticationScope.FULL_NAME, AppleAuthentication.AppleAuthenticationScope.EMAIL],
    nonce: await Crypto.digestStringAsync(Crypto.CryptoDigestAlgorithm.SHA256, nonce),
  }).catch((e: { code?: string }) => {
    throw e.code === 'ERR_REQUEST_CANCELED' ? new Error('LOGIN_CANCELLED') : e;
  });
  const { error } = await supabase.auth.signInWithIdToken({ provider: 'apple', token: identityToken!, nonce });
  if (error) throw error;
  // Apple은 이름을 첫 로그인에만 준다. 가입 화면이 닉네임 기본값으로 쓴다. 실패해도 직접 입력하면 된다.
  if (fullName?.givenName || fullName?.familyName) {
    await supabase.auth.updateUser({ data: { full_name: AppleAuthentication.formatFullName(fullName) } }).catch(() => undefined);
  }
}

export async function signOut(): Promise<void> {
  await clearPushToken().catch(() => undefined); // 토큰 정리 실패가 로그아웃을 막지 않는다
  const { error } = await supabase.auth.signOut();
  if (error) throw error;
}

// 회원 탈퇴(노션 26번). 서버가 계정·계좌·푸시 토큰을 지운 뒤라 세션도 무효 — 로컬 세션만 정리한다.
export async function deleteAccount(): Promise<void> {
  const { error } = await supabase.rpc('delete_my_account');
  if (error) throw error;
  await supabase.auth.signOut({ scope: 'local' }).catch(() => undefined);
}

async function myId(): Promise<string> {
  const { data } = await supabase.auth.getSession();
  const id = data.session?.user.id;
  if (!id) throw new Error('AUTH_EXPIRED');
  return id;
}

export async function updateConsent(input: ConsentInput): Promise<void> {
  const update = buildConsentUpdate(consentSchema.parse(input), new Date());
  const { error } = await supabase.from('profiles').update(update).eq('id', await myId());
  if (error) throw error;
}

export async function updateNickname(nickname: string): Promise<void> {
  const { error } = await supabase
    .from('profiles')
    .update({ nickname: nicknameSchema.parse(nickname) })
    .eq('id', await myId());
  if (error) throw error;
}

// 알림을 끄면 이 기기 토큰도 지운다(계정 플래그만 끄면 재설치 때 옛 토큰이 남는다).
export async function updatePushEnabled(enabled: boolean): Promise<void> {
  const { error } = await supabase.from('profiles').update({ push_enabled: enabled }).eq('id', await myId());
  if (error) throw error;
  if (enabled) await registerPushToken();
  else await clearPushToken();
}

// 내 정보의 마케팅 수신 토글. 필수 동의 시각은 건드리지 않는다.
export async function updateMarketing(optIn: boolean): Promise<void> {
  const { error } = await supabase
    .from('profiles')
    .update({ marketing_opt_in: optIn, marketing_opt_in_at: optIn ? new Date().toISOString() : null })
    .eq('id', await myId());
  if (error) throw error;
}

// dev 전용: Supabase 이메일 로그인으로 테스트 계정에 들어간다(상대방 화면 확인용).
// 계정은 splito-dev에만 있고 호출부는 __DEV__로 막혀 있어, 릴리스 빌드에는 진입점이 없다.
export const TEST_USERS = [
  { email: 'mock-jihoon@splito.invalid', nickname: '지훈' },
  { email: 'mock-seoyeon@splito.invalid', nickname: '서연' },
] as const;

export async function signInAsTestUser(email: string): Promise<void> {
  const { error } = await supabase.auth.signInWithPassword({ email, password: 'splito-dev-1234' });
  if (error) throw error;
}
