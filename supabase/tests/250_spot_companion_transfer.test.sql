begin;
create extension if not exists pgtap with schema extensions;
select plan(14);

-- 이 자리 정산: 동행(QR 아님)도 결제자에게 바로 송금한다(노션 41번 ②).
-- 결제자가 [받았어요]를 누르면 송금이 장부에 남는다 → room_balances가 그 몫을 최종 정산에서 뺀다.
-- 아직 못 받은 몫은 아무것도 하지 않아도 여행 정산에 그대로 남는다(안전장치).

-- ───── fixture ─────
-- 방 R: a · b · c · d. 일정에 b가 결제한 90,000원 지출을 붙이고 a·b·c 셋이 나눈다(1인 30,000원).
insert into auth.users (id, raw_user_meta_data)
select ('00000000-0000-0000-0000-00000000000' || l)::uuid, jsonb_build_object('nickname', upper(l))
from unnest('{a,b,c,d}'::text[]) l;

create function pg_temp.uid(l text) returns uuid language sql as $$ select ('00000000-0000-0000-0000-00000000000' || l)::uuid $$;
create function pg_temp.as_user(l text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid(l), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.r() returns uuid language sql as $$ select current_setting('t.r')::uuid $$;
create function pg_temp.m(l text) returns uuid language sql as $$
  select id from public.room_members where room_id = pg_temp.r() and user_id = pg_temp.uid(l);
$$;
create function pg_temp.spot() returns uuid language sql as $$ select current_setting('t.spot')::uuid $$;
create function pg_temp.net(p_member uuid) returns bigint language sql as $$
  select b.net from public.room_balances(pg_temp.r(), false) b where b.member_id = p_member;
$$;
create function pg_temp.confirm(p_member uuid, p_on boolean) returns text language sql as $$
  select format('select public.confirm_spot_transfer(%L, %L, %L)', pg_temp.spot(), p_member, p_on);
$$;

select pg_temp.as_user('a');
select set_config('t.r', public.create_room('오사카 3일', 'KRW', '2025-10-20', '2025-10-22')::text, true);
select pg_temp.as_user('b');
select public.join_room((select invite_token from public.rooms where id = pg_temp.r()));
select pg_temp.as_user('c');
select public.join_room((select invite_token from public.rooms where id = pg_temp.r()));
select pg_temp.as_user('d');
select public.join_room((select invite_token from public.rooms where id = pg_temp.r()));

select pg_temp.as_user('a');
select set_config('t.s', public.save_schedule_item(jsonb_build_object(
  'room_id', pg_temp.r(), 'day_index', 1, 'title', '쿠시카츠 다루마'))::text, true);

-- b가 결제한 지출(처음 대상은 방 전원). 이 자리 정산이 a·b·c로 좁힌다.
select pg_temp.as_user('b');
select set_config('t.e', gen_random_uuid()::text, true);
select public.save_expense(jsonb_build_object(
  'id', current_setting('t.e'), 'room_id', pg_temp.r(), 'payer_kind', 'member', 'payer_member_id', pg_temp.m('b'),
  'source', 'manual', 'merchant', '쿠시카츠 다루마', 'paid_local_date', '2025-10-20', 'currency', 'KRW',
  'scope_member_ids', (select jsonb_agg(id) from public.room_members where room_id = pg_temp.r()),
  'items', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'position', 0,
    'name_original', '모둠', 'amount_original', 90000))));
select public.set_expense_meta(current_setting('t.e')::uuid, current_setting('t.s')::uuid);

select pg_temp.as_user('a');
select set_config('t.spot', (public.open_spot_settle(current_setting('t.s')::uuid) ->> 'id'), true);

-- ───── 보내기 전에는 확인할 수 없다 ─────
select pg_temp.as_user('b');
select throws_ok(pg_temp.confirm(pg_temp.m('a'), true), 'P0001', 'INVALID_INPUT',
  '보내기 전에는 송금을 확인할 수 없다');

select pg_temp.as_user('a');
select public.send_spot_settle(pg_temp.spot(), array[current_setting('t.e')::uuid],
  array[pg_temp.m('a'), pg_temp.m('b'), pg_temp.m('c')]);

select is(pg_temp.net(pg_temp.m('a')), -30000::bigint, '보낸 직후 동행 a는 1인분(30,000원)을 진다');
select is(pg_temp.net(pg_temp.m('b')), 60000::bigint, '결제자 b는 두 사람 몫을 받을 돈으로 들고 있다');

-- ───── 동행도 바로 송금 ─────
select pg_temp.as_user('a');
select throws_ok(pg_temp.confirm(pg_temp.m('c'), true), 'P0001', 'FORBIDDEN',
  '결제자가 아니면 동행의 송금을 확인할 수 없다');

select pg_temp.as_user('b');
select lives_ok(pg_temp.confirm(pg_temp.m('a'), true), '결제자는 동행(QR 아님)의 송금도 확인할 수 있다');
select ok((select t.confirmed_at is not null and t.amount_krw = 30000
           and t.from_member_id = pg_temp.m('a') and t.to_member_id = pg_temp.m('b')
           from public.spot_participants p join public.transfers t on t.id = p.transfer_id
           where p.spot_id = pg_temp.spot() and p.member_id = pg_temp.m('a')),
  '확인은 a → b 30,000원 확정 송금으로 남는다');
select is(pg_temp.net(pg_temp.m('a')), 0::bigint, '이 자리에서 받은 몫은 여행 최종 정산에서 빠진다');
select is(pg_temp.net(pg_temp.m('c')), -30000::bigint, '아직 못 받은 c의 몫은 여행 정산에 그대로 남는다');
select is(pg_temp.net(pg_temp.m('b')), 30000::bigint, '결제자는 못 받은 c의 몫만 받을 돈으로 남는다');
select is((select (p ->> 'confirmed')::boolean
           from jsonb_array_elements(public.open_spot_settle(current_setting('t.s')::uuid) -> 'participants') p
           where (p ->> 'member_id')::uuid = pg_temp.m('a')), true,
  '시트 payload에 동행의 송금 완료가 실린다');

-- ───── 되돌리기·잘못된 대상 ─────
select lives_ok(pg_temp.confirm(pg_temp.m('a'), false), '확인을 되돌릴 수 있다');
select is(pg_temp.net(pg_temp.m('a')), -30000::bigint, '되돌리면 다시 여행 정산에 합쳐진다');
select throws_ok(pg_temp.confirm(pg_temp.m('b'), true), 'P0001', 'INVALID_INPUT',
  '결제자 자신은 확인 대상이 아니다');
select throws_ok(pg_temp.confirm(pg_temp.m('d'), true), 'P0001', 'INVALID_INPUT',
  '이 정산에 함께하지 않은 사람은 확인할 수 없다');

select * from finish();
rollback;
