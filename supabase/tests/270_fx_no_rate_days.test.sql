begin;
create extension if not exists pgtap with schema extensions;
select plan(10);

-- 결제일 환율: 결제일 캐시가 비어 있을 때 '아무 이전 캐시'로 확정하지 않는다.
-- 이전 고시일로 거슬러 가는 건 사이 날짜가 전부 '고시 없음'으로 확인됐을 때만(fx-rate가 기록).
-- 2026-11-13(금) 고시, 11-14·15 주말, 11-16(월) 고시는 아직 캐시에 없음.
insert into auth.users (id, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', '{"nickname":"Alice"}');
insert into public.fx_rates (base_date, currency, rate) values ('2026-11-13', 'JPY', 9);

create function pg_temp.pl(p_date text, p_id uuid default gen_random_uuid()) returns jsonb language sql as $$
  select jsonb_build_object(
    'id', p_id, 'room_id', current_setting('t.room'), 'payer_kind', 'member', 'payer_member_id', current_setting('t.ma'),
    'source', 'manual', 'merchant', '가게', 'paid_local_date', p_date, 'currency', 'JPY',
    'scope_member_ids', jsonb_build_array(current_setting('t.ma')),
    'items', jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'position', 0, 'name_original', 'a', 'amount_original', 1000)));
$$;

set local role authenticated;
select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000a","role":"authenticated"}', true);
select set_config('t.room', public.create_room('도쿄', 'JPY')::text, true);
select set_config('t.ma', public.my_member_id(current_setting('t.room')::uuid)::text, true);

-- 표
select ok((select relrowsecurity from pg_class where oid = 'public.fx_no_rate_days'::regclass), 'fx_no_rate_days RLS 켜짐');
select throws_ok($$insert into public.fx_no_rate_days (base_date) values ('2026-11-14')$$, '42501', null,
  'authenticated 직접 INSERT 불가');

-- 사이 날짜가 확인 안 됐으면 이전 캐시로 확정하지 않는다
select is(public.save_expense(pg_temp.pl('2026-11-16')) ->> 'fx_source', 'pending',
  '월요일 결제 + 그날 캐시 없음 → 금요일 환율 아님(pending)');
select is(public.save_expense(pg_temp.pl('2026-11-15')) ->> 'fx_source', 'pending',
  '주말이라도 고시 없음 확인 전이면 pending');

reset role;
insert into public.fx_no_rate_days (base_date) values ('2026-11-14'), ('2026-11-15');
set local role authenticated;
select is(public.save_expense(pg_temp.pl('2026-11-15')) ->> 'fx_base_date', '2026-11-13',
  '주말이 고시 없음으로 확인되면 직전 고시일');
select is(public.save_expense(pg_temp.pl('2026-11-16')) ->> 'fx_source', 'pending',
  '월요일은 여전히 pending(그날 고시를 기다림)');

-- 결제일을 바꾸면 그 날짜 환율로 다시 잡힌다(바꾼 날짜 캐시가 없으면 pending, 옛 날짜 환율 유지 아님)
select set_config('t.e', gen_random_uuid()::text, true);
select is(public.save_expense(pg_temp.pl('2026-11-13', current_setting('t.e')::uuid)) ->> 'fx_base_date', '2026-11-13',
  '금요일 결제 → 금요일 환율');
select is(public.save_expense(pg_temp.pl('2026-11-16', current_setting('t.e')::uuid), 1) ->> 'fx_source', 'pending',
  '결제일을 월요일로 수정 + 캐시 없음 → 금요일 환율로 남지 않음');

-- 월요일 고시가 들어오면 재확정이 그날 환율로 채운다
reset role;
insert into public.fx_rates (base_date, currency, rate) values ('2026-11-16', 'JPY', 9.5);
set local role authenticated;
select is(public.reconfirm_pending_fx(current_setting('t.room')::uuid), 4, '재확정 4건(월요일 2·일요일 1·수정 1)');
select is((select fx_base_date || '|' || krw_amount from public.expenses where id = current_setting('t.e')::uuid),
  '2026-11-16|9500', '수정한 지출은 월요일 환율로 확정');

select * from finish();
rollback;
