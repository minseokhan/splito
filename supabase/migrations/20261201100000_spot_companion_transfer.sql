-- 이 자리 정산: 함께한 사람 모두 결제자에게 바로 송금한다(노션 41번 ②).
--
-- 지금까지는 QR 참여자만 [받았어요]로 확인할 수 있었고, 동행 몫은 '여행 정산에 포함'으로 고정이었다.
-- 비싼 자리를 동행끼리 먼저 나누는 중간 정산이 막혀 있었다.
--
-- 장부 설계는 그대로다: 확인 = record_transfer(참여자 → 결제자, 그 사람 몫).
--   받은 몫은 송금으로 남으므로 room_balances가 여행 최종 정산에서 자동으로 뺀다.
--   못 받은 몫은 아무것도 하지 않아도 expense_scope 그대로 여행 정산에 남는다(안전장치).
--   → 새 상태 컬럼·room_balances 수정 없음.
--
-- 바뀐 점(최신 정의 20261104080405 기준):
--   1) is_qr 조건 제거 — 동행·게스트도 확인 대상.
--   2) 결제자 자신은 대상이 아니다(예전엔 record_transfer의 from = to 검사에 기대고 있었다).
--   3) 보내기 전에는 확인할 수 없다 — 몫이 아직 정해지지 않았다.

create or replace function public.confirm_spot_transfer(p_spot_id uuid, p_member_id uuid, p_confirmed boolean) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_spot public.spot_settles;
  v_p public.spot_participants;
  v_share bigint;
  v_tid uuid;
begin
  if auth.uid() is null then raise exception using errcode = 'P0001', message = 'FORBIDDEN'; end if;
  select * into v_spot from public.spot_settles where id = p_spot_id;
  if not found or public.my_member_id(v_spot.room_id) is distinct from v_spot.payer_member_id then
    raise exception using errcode = 'P0001', message = 'FORBIDDEN';
  end if;
  if v_spot.sent_at is null then raise exception using errcode = 'P0001', message = 'INVALID_INPUT'; end if;
  select * into v_p from public.spot_participants
  where spot_id = p_spot_id and member_id = p_member_id and member_id <> v_spot.payer_member_id for update;
  if not found then raise exception using errcode = 'P0001', message = 'INVALID_INPUT'; end if;

  if p_confirmed then
    if v_p.transfer_id is not null
       and exists (select 1 from public.transfers where id = v_p.transfer_id and voided_at is null) then
      return;  -- 이미 확인함(멱등)
    end if;
    v_share := public._spot_share(p_spot_id, p_member_id);
    if v_share <= 0 then raise exception using errcode = 'P0001', message = 'AMOUNT_INVALID'; end if;
    v_tid := gen_random_uuid();
    perform public.record_transfer(v_tid, v_spot.room_id, p_member_id, v_spot.payer_member_id, v_share);
    update public.spot_participants set transfer_id = v_tid
    where spot_id = p_spot_id and member_id = p_member_id;
  elsif v_p.transfer_id is not null then
    perform public.reject_transfer(v_p.transfer_id);
    update public.spot_participants set transfer_id = null
    where spot_id = p_spot_id and member_id = p_member_id;
  end if;
end;
$$;
revoke execute on function public.confirm_spot_transfer(uuid, uuid, boolean) from public, anon;
grant execute on function public.confirm_spot_transfer(uuid, uuid, boolean) to authenticated;
