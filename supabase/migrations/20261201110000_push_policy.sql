-- 푸시 알림 정책(노션 44번): 정책 문구·대상 교체, 새 이벤트 알림, 카테고리별 알림 설정.
-- 발송 경로는 그대로다: 트리거 → _push → pg_net → Edge Function `push` (20261103065810).
-- CRITICAL: 알림 실패는 원래 동작을 막지 않는다. _push가 예외를 삼키고, 새 검사 함수들도 각자 삼킨다.
--
-- 공통 규칙
--   · 내가 한 행동은 나에게 알리지 않는다 — _push가 auth.uid()를 대상에서 뺀다(예산 알림만 예외: 상태 알림).
--   · 카테고리: settle(정산) / expense(지출) / room(여행 방) / budget(예산·공금). 끈 카테고리는 보내지 않는다.
--   · profiles.push_enabled(알림 받기)는 전체 스위치로 남는다. 꺼져 있으면 카테고리와 상관없이 보내지 않는다.
-- 제외(사용자 결정): 야간 모아 보내기, 10분 묶음, D-1, 여행 끝난 다음 날, 3일 리마인드, AI 코칭, 마케팅, 내보내짐.

-- ───────────────────────── 설정 컬럼 ─────────────────────────

alter table public.profiles
  add column push_settle boolean not null default true,
  add column push_expense boolean not null default true,
  add column push_room boolean not null default true,
  add column push_budget boolean not null default true;
-- push_enabled와 같은 방식: 본인 행 UPDATE 정책(profiles_update_own)은 이미 있고, 열 권한만 연다.
grant update (push_settle, push_expense, push_room, push_budget) on public.profiles to authenticated;

-- 예산 80% 알림을 한 번만 보내기 위한 표시. 예산 총액을 바꾸면 지운다(다시 알릴 수 있게).
alter table public.trip_budgets add column alert80_at timestamptz;

create function public._budget_reset_alert() returns trigger
language plpgsql set search_path = '' as $$
begin
  if new.total_krw is distinct from old.total_krw then new.alert80_at := null; end if;
  return new;
end;
$$;
create trigger budget_reset_alert before update on public.trip_budgets
  for each row execute function public._budget_reset_alert();

-- ───────────────────────── 발송 ─────────────────────────

create function public._push(p_category text, p_targets uuid[], p_title text, p_body text, p_path text) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_url text;
  v_secret text;
  v_tokens text[];
begin
  begin
    if coalesce(array_length(p_targets, 1), 0) = 0 then return; end if;
    select decrypted_secret into v_url from vault.decrypted_secrets where name = 'push_endpoint';
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'push_secret';
    if v_url is null or v_secret is null then return; end if;

    select array_agg(t.token) into v_tokens
    from public.push_tokens t join public.profiles p on p.id = t.user_id
    where t.user_id = any (p_targets) and p.push_enabled and p.deleted_at is null
      -- 내가 한 행동은 나에게 알리지 않는다. 예산은 내 지출로 넘는 게 보통이라 예외.
      and (p_category = 'budget' or t.user_id is distinct from auth.uid())
      and case p_category
            when 'settle' then p.push_settle
            when 'expense' then p.push_expense
            when 'room' then p.push_room
            when 'budget' then p.push_budget
          end;
    if v_tokens is null then return; end if;

    perform net.http_post(
      url := v_url,
      headers := jsonb_build_object('Content-Type', 'application/json', 'x-push-secret', v_secret),
      body := jsonb_build_object('tokens', to_jsonb(v_tokens), 'title', p_title, 'body', p_body, 'path', p_path),
      timeout_milliseconds := 5000);
  exception when others then
    raise warning 'push skipped: %', sqlerrm;  -- 알림 실패가 장부 쓰기를 막으면 안 된다
  end;
end;
$$;

-- '이치란 지출' / 가게 이름이 없으면 '지출'
create function public._push_expense_label(p_merchant text) returns text
language sql immutable set search_path = '' as $$
  select coalesce(nullif(btrim(p_merchant), '') || ' ', '') || '지출';
$$;

-- ───────────────────────── 몫 계산·스냅샷 ─────────────────────────

-- 지출 1건의 사람별 몫(원). 규칙은 export_expense_shares(20261111100000)와 같다 — 자투리는 결제자(공금이면 통장 주인).
-- 삭제됐거나 환율 대기면 빈 결과(= 모두 0).
create function public._expense_shares(p_expense_id uuid) returns table (member_id uuid, share bigint)
language sql stable security definer set search_path = '' as $$
  with e as (
    select x.id, coalesce(x.payer_member_id, r.pool_owner_member_id) as burden
    from public.expenses x join public.rooms r on r.id = x.room_id
    where x.id = p_expense_id and x.deleted_at is null and x.fx_source <> 'pending'
  ), box as (
    select i.id, i.krw_amount, e.burden from public.expense_items i join e on e.id = i.expense_id
  ), eff as (
    select b.id as item_id, s.member_id
    from box b join public.expense_scope s on s.expense_id = p_expense_id
    where exists (select 1 from public.item_assignees a where a.item_id = b.id and a.member_id = s.member_id)
       or not exists (select 1 from public.item_assignees a join public.expense_scope s2
                        on s2.expense_id = p_expense_id and s2.member_id = a.member_id
                      where a.item_id = b.id)
  ), sh as (
    select b.id, b.krw_amount, b.burden, c.n, floor(b.krw_amount::numeric / c.n)::bigint as q
    from box b join (select item_id, count(*) as n from eff group by item_id) c on c.item_id = b.id
  ), ledger (mid, amt) as (
    select f.member_id, s.q from eff f join sh s on s.id = f.item_id
    union all select burden, krw_amount - q * n from sh
  )
  select mid, sum(amt)::bigint from ledger where mid is not null group by mid having sum(amt) <> 0;
$$;

-- 남은 공금(원) = 입금 − 공금 결제. room_balances의 공금 줄과 같은 값.
create function public._pool_remaining(p_room_id uuid) returns bigint
language sql stable security definer set search_path = '' as $$
  select coalesce((select sum(amount_krw) from public.pool_deposits where room_id = p_room_id), 0)
       - coalesce((select sum(krw_amount) from public.expenses
                   where room_id = p_room_id and payer_kind = 'pool' and deleted_at is null and krw_amount is not null), 0);
$$;

-- 몫이 '바뀌었는지' 알려면 바뀌기 전 값이 필요하다. 지출·대상 인원·품목 지정 중 무엇이든 처음 건드리는 순간
-- 트랜잭션 로컬 설정에 몫을 찍어 둔다(set_config(..., true)는 트랜잭션이 끝나면 사라진다).
-- 커밋 시점 트리거(_notify_expense_commit)가 이 값과 최종 값을 비교한 뒤 지운다.
create function public._share_snap(p_expense_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_key text := 'splito.e' || replace(p_expense_id::text, '-', '');
begin
  if p_expense_id is null or coalesce(current_setting(v_key, true), '') <> '' then return; end if;
  perform set_config(v_key,
    coalesce((select jsonb_object_agg(s.member_id, s.share) from public._expense_shares(p_expense_id) s), '{}')::text, true);
end;
$$;

create function public._pool_snap(p_room_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_key text := 'splito.p' || replace(p_room_id::text, '-', '');
begin
  if coalesce(current_setting(v_key, true), '') <> '' then return; end if;
  perform set_config(v_key, public._pool_remaining(p_room_id)::text, true);
end;
$$;

create function public._snap_expense() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then perform public._share_snap(old.id); end if;
  if new.payer_kind = 'pool' or (tg_op = 'UPDATE' and old.payer_kind = 'pool') then
    perform public._pool_snap(new.room_id);
  end if;
  return new;
end;
$$;
create trigger snap_expense before insert or update on public.expenses
  for each row execute function public._snap_expense();

create function public._snap_expense_child() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_table_name = 'expense_scope' then
    perform public._share_snap(case when tg_op = 'DELETE' then old.expense_id else new.expense_id end);
  else  -- item_assignees. 품목이 cascade로 먼저 지워졌으면 못 찾는다 — 그때는 지출 UPDATE가 이미 찍었다.
    perform public._share_snap((select expense_id from public.expense_items
                                where id = case when tg_op = 'DELETE' then old.item_id else new.item_id end));
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end;
$$;
create trigger snap_expense_scope before insert or delete on public.expense_scope
  for each row execute function public._snap_expense_child();
create trigger snap_item_assignees before insert or delete on public.item_assignees
  for each row execute function public._snap_expense_child();

-- ───────────────────────── 예산 · 공금 검사 ─────────────────────────

-- 예산 80%: 내 몫(공동 지출 몫 + 내가 만든 나만 보기)이 총액의 80% 이상이면 한 번 알린다.
-- ponytail: 방의 지출마다 몫을 다시 계산한다(O(지출 수)). 방당 지출이 수백 건을 넘어 느려지면 집계 캐시를 둔다.
create function public._check_budgets(p_room_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  r record;
  v_spent bigint;
begin
  for r in
    select b.user_id, b.total_krw, m.id as member_id
    from public.trip_budgets b
    join public.room_members m on m.room_id = b.room_id and m.user_id = b.user_id and m.left_at is null
    where b.room_id = p_room_id and b.alert80_at is null
  loop
    select coalesce(sum(s.share), 0) into v_spent
    from public.expenses x cross join lateral public._expense_shares(x.id) s
    where x.room_id = p_room_id and x.deleted_at is null and s.member_id = r.member_id
      and (x.visibility = 'shared' or x.created_by = r.user_id);
    if v_spent * 10 >= r.total_krw * 8 then
      update public.trip_budgets set alert80_at = now() where room_id = p_room_id and user_id = r.user_id;
      perform public._push('budget', array[r.user_id], public._push_room_name(p_room_id),
        '예산의 80%를 썼어요', '/rooms/' || p_room_id || '/budget');
    end if;
  end loop;
exception when others then
  raise warning 'budget alert skipped: %', sqlerrm;
end;
$$;

-- 공금 잔액이 0 이상에서 마이너스로 내려간 순간 공금 참여자(입금한 사람 + 통장 주인)에게 알린다.
create function public._check_pool(p_room_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_key text := 'splito.p' || replace(p_room_id::text, '-', '');
  v_before text := coalesce(current_setting(v_key, true), '');
  v_after bigint;
begin
  if v_before = '' then return; end if;
  perform set_config(v_key, '', true);
  v_after := public._pool_remaining(p_room_id);
  if v_before::bigint < 0 or v_after >= 0 then return; end if;
  perform public._push('budget',
    array(select distinct m.user_id from public.room_members m
          where m.room_id = p_room_id and m.kind = 'user' and m.left_at is null
            and (m.id = (select pool_owner_member_id from public.rooms where id = p_room_id)
                 or exists (select 1 from public.pool_deposits d where d.member_id = m.id))
            and m.user_id is distinct from auth.uid()),
    public._push_room_name(p_room_id),
    '공금이 ' || public._push_krw(-v_after) || ' 부족해요',
    '/rooms/' || p_room_id || '/pool');
exception when others then
  raise warning 'pool alert skipped: %', sqlerrm;
end;
$$;

-- ───────────────────────── 지출 (커밋 시점) ─────────────────────────

-- save_expense는 expenses INSERT 뒤에 품목·지정·대상 인원을 넣는다. 그래서 '내 몫'은 커밋 직전에야 확정된다.
drop trigger notify_expense on public.expenses;
drop function public._notify_expense();

create function public._notify_expense_commit() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_key text := 'splito.e' || replace(new.id::text, '-', '');
  v_snap text := coalesce(current_setting(v_key, true), '');
  v_e public.expenses;
  v_label text;
  v_title text;
  v_path text;
  v_spot uuid[];  -- 이 트랜잭션에서 보낸 이 자리 정산의 참여자 — '정산 요청' 알림이 대신한다
  r record;
begin
  perform set_config(v_key, '', true);
  select * into v_e from public.expenses where id = new.id;
  perform public._check_budgets(v_e.room_id);
  perform public._check_pool(v_e.room_id);
  if v_e.visibility <> 'shared' then return null; end if;

  begin
    v_label := public._push_expense_label(v_e.merchant);
    v_title := public._push_room_name(v_e.room_id);
    v_path := '/rooms/' || v_e.room_id || '/expenses/' || v_e.id;

    if tg_op = 'INSERT' then
      -- 품목에 지정된 사람: 내 몫 금액
      for r in
        select m.user_id, s.share
        from public._expense_shares(v_e.id) s
        join public.room_members m on m.id = s.member_id and m.kind = 'user' and m.left_at is null
        where s.share > 0 and exists (select 1 from public.item_assignees a join public.expense_items i on i.id = a.item_id
                                      where i.expense_id = v_e.id and a.member_id = s.member_id)
      loop
        perform public._push('expense', array[r.user_id], v_title,
          v_label || '에 내 몫 ' || public._push_krw(r.share) || '이 추가됐어요', v_path);
      end loop;
      -- 아직 사람을 정하지 않은 품목이 있으면, 지정받지 않은 대상 인원에게 확인 요청
      if exists (select 1 from public.expense_items i where i.expense_id = v_e.id
                   and not exists (select 1 from public.item_assignees a where a.item_id = i.id)) then
        perform public._push('expense',
          array(select m.user_id from public.expense_scope s
                join public.room_members m on m.id = s.member_id and m.kind = 'user' and m.left_at is null
                where s.expense_id = v_e.id
                  and not exists (select 1 from public.item_assignees a join public.expense_items i on i.id = a.item_id
                                  where i.expense_id = v_e.id and a.member_id = s.member_id)),
          v_title,
          public._push_nickname(v_e.created_by) || '님이 ' || v_label || '을 올렸어요. 내 품목을 확인해 주세요',
          v_path);
      end if;
      return null;
    end if;

    if v_snap = '' then return null; end if;  -- 몫과 무관한 변경(메모·일정 연결 등)
    v_spot := array(select p.member_id from public.spot_expenses x
                    join public.spot_settles st on st.id = x.spot_id and st.sent_at = now()
                    join public.spot_participants p on p.spot_id = st.id
                    where x.expense_id = v_e.id);
    for r in
      with n as (select s.member_id, s.share from public._expense_shares(v_e.id) s),
      o as (select key::uuid as member_id, value::text::bigint as share from jsonb_each(v_snap::jsonb)),
      d as (select coalesce(n.member_id, o.member_id) as mid, coalesce(o.share, 0) as os, coalesce(n.share, 0) as ns
            from n full join o on o.member_id = n.member_id)
      select m.user_id, d.os, d.ns from d
      join public.room_members m on m.id = d.mid and m.kind = 'user' and m.left_at is null
      where d.os <> d.ns and not (d.mid = any (v_spot))
    loop
      if r.os <= 0 and r.ns > 0 then
        perform public._push('expense', array[r.user_id], v_title,
          v_label || '에 내 몫 ' || public._push_krw(r.ns) || '이 추가됐어요', v_path);
      elsif v_e.deleted_at is not null then
        perform public._push('expense', array[r.user_id], v_title,
          v_label || '이 삭제돼 내 몫이 바뀌었어요', '/rooms/' || v_e.room_id);
      else
        perform public._push('expense', array[r.user_id], v_title,
          v_label || '이 수정돼 내 몫이 바뀌었어요', v_path);
      end if;
    end loop;
  exception when others then
    raise warning 'expense push skipped: %', sqlerrm;
  end;
  return null;
end;
$$;

create constraint trigger notify_expense_commit after insert or update on public.expenses
  deferrable initially deferred for each row execute function public._notify_expense_commit();

-- 댓글 → 지출을 올린 사람(노션 ② 선택 항목). 문구는 그대로.
create or replace function public._notify_comment() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_e public.expenses;
begin
  select * into v_e from public.expenses where id = new.expense_id;
  if v_e.visibility <> 'shared' then return new; end if;
  perform public._push('expense', array[v_e.created_by], public._push_room_name(new.room_id),
    public._push_nickname(new.author_id) || ': ' || left(new.body, 60),
    '/rooms/' || new.room_id || '/expenses/' || new.expense_id);
  return new;
end;
$$;

-- ───────────────────────── 정산 ─────────────────────────

-- 확인된 송금만 셌을 때 모두 0이면 참여자 전원에게 '정산이 끝났어요'.
create function public._check_all_settled(p_room_id uuid) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if exists (select 1 from public.room_balances(p_room_id, true) b where b.net <> 0) then return; end if;
  perform public._push('settle', public._room_user_ids(p_room_id, null), public._push_room_name(p_room_id),
    public._push_room_name(p_room_id) || ' 정산이 끝났어요', '/rooms/' || p_room_id || '/settle');
exception when others then
  raise warning 'settled push skipped: %', sqlerrm;  -- room_balances가 권한으로 막혀도 송금은 그대로
end;
$$;

create or replace function public._notify_transfer_insert() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if new.confirmed_at is null then
    perform public._push('settle',
      array[public._member_user_id(new.to_member_id)],
      public._push_room_name(new.room_id),
      public._push_nickname(public._member_user_id(new.from_member_id)) || '님이 ' || public._push_krw(new.amount_krw)
        || '을 보냈어요. 확인해 주세요',
      '/rooms/' || new.room_id || '/settle');
  else
    perform public._push('settle',
      array[public._member_user_id(new.from_member_id)],
      public._push_room_name(new.room_id),
      public._push_nickname(public._member_user_id(new.to_member_id)) || '님이 송금을 확인했어요',
      '/rooms/' || new.room_id || '/settle');
    perform public._check_all_settled(new.room_id);
  end if;
  return new;
end;
$$;

create or replace function public._notify_transfer_update() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if old.confirmed_at is null and new.confirmed_at is not null then
    perform public._push('settle',
      array[public._member_user_id(new.from_member_id)],
      public._push_room_name(new.room_id),
      public._push_nickname(public._member_user_id(new.to_member_id)) || '님이 송금을 확인했어요',
      '/rooms/' || new.room_id || '/settle');
    perform public._check_all_settled(new.room_id);
  elsif old.voided_at is null and new.voided_at is not null then
    -- 취소·못 받음은 정책 문구가 없어 기존 문구를 유지한다.
    if new.void_reason = 'cancelled' then
      perform public._push('settle',
        array[public._member_user_id(new.to_member_id)],
        public._push_room_name(new.room_id),
        public._push_nickname(public._member_user_id(new.from_member_id)) || '님이 ' || public._push_krw(new.amount_krw)
          || ' 송금 기록을 취소했어요.',
        '/rooms/' || new.room_id || '/settle');
    else
      perform public._push('settle',
        array[public._member_user_id(new.from_member_id)],
        public._push_room_name(new.room_id),
        public._push_nickname(public._member_user_id(new.to_member_id)) || '님이 ' || public._push_krw(new.amount_krw)
          || '을 아직 못 받았다고 해요.',
        '/rooms/' || new.room_id || '/settle');
    end if;
  end if;
  return new;
end;
$$;

-- ───────────────────────── 이 자리 정산 ─────────────────────────

-- [정산 요청 보내기](send_spot_settle) → 결제자를 뺀 함께한 동행에게 내 금액과 함께.
-- send_spot_settle은 sent_at을 먼저 찍고 참여자를 나중에 넣으므로 커밋 시점에 읽는다.
create function public._notify_spot_sent() returns trigger
language plpgsql security definer set search_path = '' as $$
declare
  v_spot public.spot_settles;
  v_who text;
  r record;
begin
  select * into v_spot from public.spot_settles where id = new.id;
  v_who := public._push_nickname(coalesce(auth.uid(), public._member_user_id(v_spot.payer_member_id)));
  for r in
    select m.user_id, public._spot_share(v_spot.id, p.member_id) as share
    from public.spot_participants p
    join public.room_members m on m.id = p.member_id and m.kind = 'user' and m.left_at is null
    where p.spot_id = v_spot.id and p.member_id <> v_spot.payer_member_id
  loop
    if r.share > 0 then
      perform public._push('settle', array[r.user_id], public._push_room_name(v_spot.room_id),
        v_who || '님이 정산을 요청했어요 · ' || public._push_krw(r.share), '/rooms/' || v_spot.room_id);
    end if;
  end loop;
  return null;
exception when others then
  raise warning 'spot push skipped: %', sqlerrm;
  return null;
end;
$$;

create constraint trigger notify_spot_sent after update on public.spot_settles
  deferrable initially deferred for each row
  when (old.sent_at is null and new.sent_at is not null)
  execute function public._notify_spot_sent();

-- QR로 게스트가 참여 → 결제자
create function public._notify_spot_join() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public._push('room',
    array[public._member_user_id((select payer_member_id from public.spot_settles where id = new.spot_id))],
    public._push_room_name(new.room_id),
    coalesce((select guest_name from public.room_members where id = new.member_id), '누군가') || '님이 이 자리 정산에 참여했어요',
    '/rooms/' || new.room_id);
  return new;
end;
$$;

create trigger notify_spot_join after insert on public.spot_participants
  for each row when (new.is_qr) execute function public._notify_spot_join();

-- ───────────────────────── 여행 방 ─────────────────────────

create or replace function public._notify_join() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  perform public._push('room',
    array(select owner_id from public.rooms where id = new.room_id),
    public._push_room_name(new.room_id),
    public._push_nickname(new.actor_id) || '님이 참여했어요',
    '/rooms/' || new.room_id);
  return new;
end;
$$;

-- 옛 4인자 _push는 더 부르는 곳이 없다.
drop function public._push(uuid[], text, text, text);

revoke execute on function public._push(text, uuid[], text, text, text), public._push_expense_label(text),
  public._expense_shares(uuid), public._pool_remaining(uuid), public._share_snap(uuid), public._pool_snap(uuid),
  public._snap_expense(), public._snap_expense_child(), public._check_budgets(uuid), public._check_pool(uuid),
  public._notify_expense_commit(), public._check_all_settled(uuid), public._notify_spot_sent(),
  public._notify_spot_join(), public._budget_reset_alert()
  from public, anon, authenticated;
