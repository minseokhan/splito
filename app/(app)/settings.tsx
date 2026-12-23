import * as Application from 'expo-application';
import { router } from 'expo-router';
import { Bank, Bell, CheckCircleSolid, Circle, Coins, CreditCard, LogOut, Mail, NavArrowRight, Page, ShieldCheck, Suitcase, UserXmark, Wallet, WarningCircle } from 'iconoir-react-native';
import { useState, type ComponentType, type ReactNode } from 'react';
import { Linking, Pressable, ScrollView, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import type { SvgProps } from 'react-native-svg';

import { BottomSheet } from '@/components/BottomSheet';
import { Icon } from '@/components/Icon';
import { NavBar } from '@/components/NavBar';
import { PrimaryButton } from '@/components/PrimaryButton';
import { TextField } from '@/components/TextField';
import { useToast } from '@/components/Toast';
import { useAuth } from '@/hooks/useAuth';
import { useMyPayoutAccount } from '@/hooks/usePayoutAccount';
import { useMyRooms } from '@/hooks/useRooms';
import { toUserError } from '@/lib/errors';
import { nicknameSchema } from '@/lib/profile';
import { unsettledLines } from '@/lib/withdraw';
import { api } from '@/services/api';
import { deleteAccount, signOut, updateMarketing, updateNickname, updatePushEnabled } from '@/services/auth';
import { colors } from '@/theme/tokens';

const LINK_DOMAIN = process.env.EXPO_PUBLIC_LINK_DOMAIN ?? 'splito-trip.vercel.app';

type RowProps = { icon: ComponentType<SvgProps>; label: string; value?: string; onPress?: () => void; right?: ReactNode; danger?: boolean };

function Row({ icon, label, value, onPress, right, danger }: RowProps) {
  return (
    <Pressable
      accessibilityRole={onPress ? 'button' : undefined}
      disabled={!onPress}
      onPress={onPress}
      className="flex-row items-center gap-3 px-5 py-4 active:bg-app"
    >
      <Icon as={icon} size={22} color={danger ? colors.danger.DEFAULT : colors.ink[500]} />
      <Text className={`flex-1 font-semibold text-base ${danger ? 'text-danger' : 'text-ink'}`}>{label}</Text>
      {value && <Text className="text-sm text-ink-400">{value}</Text>}
      {right !== undefined ? right : onPress && <Icon as={NavArrowRight} size={18} color={colors.ink[300]} />}
    </Pressable>
  );
}

// 알림 설정 카테고리(노션 44번). 서버 _push가 같은 컬럼으로 거른다.
// 아이콘은 여행 상세와 같은 것(정산 Coins · 공금 Wallet)을 쓴다(앱 검토 이미지 4번).
const PUSH_CATEGORIES = [
  { column: 'push_settle', label: '정산', icon: Coins },
  { column: 'push_expense', label: '지출', icon: CreditCard },
  { column: 'push_room', label: '여행 방', icon: Suitcase },
  { column: 'push_budget', label: '예산·공금', icon: Wallet },
] as const;
type PushColumn = (typeof PUSH_CATEGORIES)[number]['column'];

// 토글 46×28.
function Toggle({ on, label, onChange, disabled }: { on: boolean; label: string; onChange: (on: boolean) => void; disabled?: boolean }) {
  return (
    <Pressable
      accessibilityRole="switch"
      accessibilityLabel={label}
      accessibilityState={{ checked: on, disabled }}
      disabled={disabled}
      onPress={() => onChange(!on)}
      hitSlop={8}
      // 46×28 트랙 + 22 손잡이(여백 3). 크기는 style로 고정해 레이아웃 계산이 흔들리지 않게 한다.
      style={{
        width: 46,
        height: 28,
        borderRadius: 14,
        padding: 3,
        justifyContent: 'center',
        alignItems: on ? 'flex-end' : 'flex-start',
        backgroundColor: on ? colors.primary.DEFAULT : colors.line.DEFAULT,
        opacity: disabled ? 0.4 : 1,
      }}
    >
      <View style={{ width: 22, height: 22, borderRadius: 11, backgroundColor: '#FFFFFF', boxShadow: '0 1px 3px rgba(19,25,39,.2)' }} />
    </Pressable>
  );
}

export default function Settings() {
  const { session, profile, refreshProfile } = useAuth();
  const { data: account } = useMyPayoutAccount();
  const { data: rooms } = useMyRooms();
  const [wdOpen, setWdOpen] = useState(false);
  const [wdAgree, setWdAgree] = useState(false);
  const [wdBusy, setWdBusy] = useState(false);
  const unsettled = unsettledLines(rooms ?? []);
  const toast = useToast();
  const [editOpen, setEditOpen] = useState(false);
  const [nickname, setNickname] = useState('');
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [marketing, setMarketing] = useState<boolean>();
  const [push, setPush] = useState<boolean>();
  const pushOn = push ?? (profile?.push_enabled ?? true);
  const togglePush = async (on: boolean) => {
    setPush(on);
    try {
      await updatePushEnabled(on);
      await refreshProfile();
      toast(on ? '알림을 켰어요' : '알림을 껐어요');
    } catch (e) {
      setPush(!on);
      toast(toUserError(e).message);
    }
  };
  // 카테고리 토글. 전체 '알림 받기'가 꺼져 있으면 서버가 어차피 보내지 않으므로 누를 수 없게 둔다.
  const [cats, setCats] = useState<Partial<Record<PushColumn, boolean>>>({});
  const catOn = (c: PushColumn) => cats[c] ?? profile?.[c] ?? true;
  const toggleCat = async (c: PushColumn, on: boolean) => {
    setCats((s) => ({ ...s, [c]: on }));
    try {
      await api.updatePushCategory(c, on);
      await refreshProfile();
    } catch (e) {
      setCats((s) => ({ ...s, [c]: !on }));
      toast(toUserError(e).message);
    }
  };
  const marketingOn = marketing ?? !!profile?.marketing_opt_in;
  const toggleMarketing = async (on: boolean) => {
    setMarketing(on);
    try {
      await updateMarketing(on);
      await refreshProfile();
      toast(on ? '마케팅 정보 수신에 동의했어요' : '마케팅 정보 수신을 껐어요');
    } catch (e) {
      setMarketing(!on);
      toast(toUserError(e).message);
    }
  };

  const name = profile?.nickname ?? '';
  const naver = session?.user.app_metadata.provider === 'custom:naver';

  const openEdit = () => {
    setNickname(name);
    setError(undefined);
    setEditOpen(true);
  };
  const saveNickname = async () => {
    setSaving(true);
    try {
      await updateNickname(nickname);
      await refreshProfile();
      setEditOpen(false);
      toast('닉네임을 바꿨어요');
    } catch (e) {
      setError(toUserError(e).message);
    } finally {
      setSaving(false);
    }
  };
  const withdraw = async () => {
    setWdBusy(true);
    try {
      await deleteAccount();
      setWdOpen(false);
      router.replace('/(auth)/login');
      toast('탈퇴했어요. 그동안 이용해 주셔서 고마워요');
    } catch (e) {
      toast(toUserError(e).message);
    } finally {
      setWdBusy(false);
    }
  };
  const logout = async () => {
    await signOut().catch(() => undefined);
    router.replace('/(auth)/login');
  };

  return (
    <SafeAreaView edges={['top']} className="flex-1 bg-muted">
      <NavBar title="내 정보" />
      <ScrollView contentContainerClassName="gap-4 px-5 pb-10 pt-2">
        <View className="flex-row items-center gap-3.5 rounded-card bg-white p-5">
          <View className="h-[60px] w-[60px] items-center justify-center rounded-full bg-sky-100">
            <Text className="font-semibold text-xl text-primary-text">{name.slice(0, 1)}</Text>
          </View>
          <View className="flex-1 gap-1">
            <Text className="font-semibold text-xl text-ink" numberOfLines={1}>
              {name}
            </Text>
            <View className="flex-row items-center gap-1.5">
              <View className={`h-4 w-4 rounded-full ${naver ? 'bg-naver' : 'bg-kakao'}`} />
              <Text className="text-13 text-ink-400">{naver ? '네이버로 로그인' : '카카오로 로그인'}</Text>
            </View>
          </View>
          <Pressable accessibilityRole="button" onPress={openEdit} hitSlop={8}>
            <Text className="font-semibold text-sm text-primary-text">닉네임 수정</Text>
          </Pressable>
        </View>

        <View className="overflow-hidden rounded-card bg-white py-1">
          <Row
            icon={Bank}
            label="받을 계좌"
            value={account ? `${account.bankName} ${account.accountLast4}` : '등록하기'}
            onPress={() => router.push('/payout-account')}
          />
          <Row icon={Page} label="이용약관" onPress={() => Linking.openURL(`https://${LINK_DOMAIN}/terms`)} />
          <Row icon={ShieldCheck} label="개인정보 처리방침" onPress={() => Linking.openURL(`https://${LINK_DOMAIN}/privacy`)} />
          <Row icon={Mail} label="마케팅 정보 수신" right={<Toggle on={marketingOn} label="마케팅 정보 수신" onChange={(on) => void toggleMarketing(on)} />} />
        </View>

        <View className="overflow-hidden rounded-card bg-white py-1">
          <Row icon={Bell} label="알림 받기" right={<Toggle on={pushOn} label="알림 받기" onChange={(on) => void togglePush(on)} />} />
          {PUSH_CATEGORIES.map(({ column, label, icon }) => {
            // 작은 아이콘(18)의 가운데를 '알림 받기' 벨 아이콘(22, 왼쪽 20)의 가운데 31에 맞춘다 → 왼쪽 22.
            // 전체가 꺼졌거나 이 카테고리만 꺼졌으면 그 줄을 흐리게 둔다.
            const lit = pushOn && catOn(column);
            return (
            <View key={column} className="flex-row items-center gap-2 py-3.5 pl-[22px] pr-5">
              <Icon as={icon} size={18} color={lit ? colors.ink[500] : colors.ink[300]} />
              <Text className={`flex-1 text-15 ${lit ? 'text-ink-700' : 'text-ink-300'}`}>{label}</Text>
              <Toggle
                on={catOn(column)}
                label={`${label} 알림`}
                disabled={!pushOn}
                onChange={(on) => void toggleCat(column, on)}
              />
            </View>
            );
          })}
        </View>

        <View className="overflow-hidden rounded-card bg-white py-1">
          <Row icon={LogOut} label="로그아웃" onPress={logout} right={null} />
          <Row
            icon={UserXmark}
            label="회원 탈퇴"
            danger
            right={null}
            onPress={() => {
              setWdAgree(false);
              setWdOpen(true);
            }}
          />
        </View>

        <Text className="text-center text-xs text-ink-300">버전 {Application.nativeApplicationVersion ?? '-'}</Text>
      </ScrollView>

      <BottomSheet visible={editOpen} onClose={() => setEditOpen(false)} title="닉네임 수정">
        <TextField
          accessibilityLabel="닉네임"
          value={nickname}
          onChangeText={setNickname}
          maxLength={12}
          placeholder="1~12자"
          autoFocus
          right={<Text className="font-medium text-13 text-ink-400">{`${nickname.length}/12`}</Text>}
        />
        {error && <Text className="text-13 text-danger">{error}</Text>}
        <PrimaryButton title="저장" disabled={!nicknameSchema.safeParse(nickname).success} loading={saving} onPress={saveNickname} />
      </BottomSheet>

      {/* 회원 탈퇴 확인(노션 26번). 정산이 남아 있어도 탈퇴할 수 있고, 장부에는 '탈퇴한 사용자'로 남는다. */}
      <BottomSheet
        visible={wdOpen}
        onClose={() => setWdOpen(false)}
        title="정말 탈퇴할까요?"
        subtitle="탈퇴하면 내 계정과 받을 계좌 정보가 삭제되고, 다시 되돌릴 수 없어요."
      >
        {unsettled.length > 0 && (
          <View className="flex-row items-start gap-2.5 rounded-input bg-warning-bg px-3.5 py-3">
            <Icon as={WarningCircle} size={18} color={colors.warning.text} />
            <View className="flex-1 gap-0.5">
              <Text className="font-semibold text-sm text-ink">정산이 남은 여행이 있어요</Text>
              <Text className="text-13 leading-5 text-ink-700">
                {unsettled.join('\n')}
                {"\n탈퇴해도 동행에게는 내 지출과 정산 내역이 '탈퇴한 사용자'로 남아요."}
              </Text>
            </View>
          </View>
        )}
        <Pressable
          accessibilityRole="checkbox"
          accessibilityLabel="위 내용을 확인했어요"
          accessibilityState={{ checked: wdAgree }}
          onPress={() => setWdAgree((v) => !v)}
          hitSlop={8}
          className="flex-row items-center gap-2 self-start"
        >
          <Icon as={wdAgree ? CheckCircleSolid : Circle} size={22} color={wdAgree ? colors.danger.DEFAULT : colors.line.off} />
          <Text className="text-sm text-ink">위 내용을 확인했어요</Text>
        </Pressable>
        <View className="flex-row gap-2">
          {/* 두 버튼 너비를 같게: 같은 flex:1 칸에 넣고 버튼은 칸을 꽉 채운다. */}
          <View style={{ flex: 1 }}>
            <PrimaryButton title="취소" variant="muted" onPress={() => setWdOpen(false)} />
          </View>
          <View style={{ flex: 1 }}>
          <Pressable
            accessibilityRole="button"
            accessibilityLabel="탈퇴하기"
            accessibilityState={{ disabled: !wdAgree || wdBusy }}
            disabled={!wdAgree || wdBusy}
            onPress={() => void withdraw()}
            className={`h-14 items-center justify-center rounded-button ${wdAgree ? 'bg-danger active:opacity-80' : 'bg-line'}`}
          >
            <Text className={`font-semibold text-17 ${wdAgree ? 'text-white' : 'text-ink-300'}`}>탈퇴하기</Text>
          </Pressable>
          </View>
        </View>
      </BottomSheet>
    </SafeAreaView>
  );
}
