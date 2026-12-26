begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

-- 푸시 알림 정책(노션 44번): 문구·대상·딥링크·카테고리 설정·'내 행동은 나에게 알리지 않음'.
-- 발송은 pg_net 큐(net.http_request_queue)에 들어간 본문으로 확인한다.
-- 지출 알림은 커밋 시점(deferred 트리거)에 돈다 — 품목·대상 인원이 다 들어간 뒤에 '내 몫'을 계산해야 해서다.
-- 테스트는 한 트랜잭션이라 `set constraints all immediate`로 그 시점을 당긴다(pg_temp.sent()).

-- ───── fixture ─────
-- a=민지(방장) · b=지훈 · c=서연. 셋 다 토큰이 있다.
insert into auth.users (id, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', '{"nickname":"민지"}'),
  ('00000000-0000-0000-0000-00000000000b', '{"nickname":"지훈"}'),
  ('00000000-0000-0000-0000-00000000000c', '{"nickname":"서연"}');
insert into public.push_tokens (token, user_id, platform) values
  ('ExponentPushToken[a]', '00000000-0000-0000-0000-00000000000a', 'ios'),
  ('ExponentPushToken[b]', '00000000-0000-0000-0000-00000000000b', 'ios'),
  ('ExponentPushToken[c]', '00000000-0000-0000-0000-00000000000c', 'ios');
select vault.create_secret('http://127.0.0.1:54321/functions/v1/push', 'push_endpoint');
select vault.create_secret('test-secret', 'push_secret');

create function pg_temp.uid(l text) returns uuid language sql as $$ select ('00000000-0000-0000-0000-00000000000' || l)::uuid $$;
create function pg_temp.as_user(l text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid(l), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.r() returns uuid language sql as $$ select current_setting('t.r')::uuid $$;
create function pg_temp.m(l text) returns uuid language sql as $$
  select id from public.room_members where room_id = pg_temp.r() and user_id = pg_temp.uid(l);
$$;
-- 커밋 시점 트리거를 지금 돌리고, 큐에 쌓인 알림을 '받는 사람:본문'으로 정렬해 돌려준 뒤 비운다.
create function pg_temp.sent() returns text[] language plpgsql as $$
declare v text[];
begin
  set constraints all immediate;
  set constraints all deferred;
  select coalesce(array_agg(x order by x), '{}') into v from (
    select substring(t from 'Token\[(.)\]') || ':' || (q.b ->> 'body') as x
    from (select convert_from(body, 'UTF8')::jsonb b from net.http_request_queue) q,
         jsonb_array_elements_text(q.b -> 'tokens') t) z;
  delete from net.http_request_queue;
  return v;
end $$;
-- 큐에 있는 알림들의 딥링크(중복 제거). sent()보다 먼저 부른다.
create function pg_temp.paths() returns text[] language plpgsql as $$
begin
  set constraints all immediate;
  set constraints all deferred;
  return (select coalesce(array_agg(distinct convert_from(body, 'UTF8')::jsonb ->> 'path'), '{}') from net.http_request_queue);
end $$;
-- l이 결제한 지출. p_items = [{name, amount, who:[l...]}], p_scope = 대상 인원 글자.
-- p_id를 주면 그 지출을 같은 내용 규칙으로 다시 저장(수정)한다.
create function pg_temp.exp(l text, p_merchant text, p_items jsonb, p_scope text[], p_pool boolean default false,
  p_id uuid default null)
returns uuid language plpgsql as $$
declare v_id uuid := coalesce(p_id, gen_random_uuid());
begin
  perform pg_temp.as_user(l);
  perform public.save_expense(jsonb_build_object(
    'id', v_id, 'room_id', pg_temp.r(),
    'payer_kind', case when p_pool then 'pool' else 'member' end,
    'payer_member_id', case when p_pool then null else pg_temp.m(l) end,
    'source', 'manual', 'merchant', p_merchant, 'paid_local_date', '2025-10-20', 'currency', 'KRW',
    'scope_member_ids', (select jsonb_agg(pg_temp.m(s)) from unnest(p_scope) s),
    'items', (select jsonb_agg(jsonb_build_object('id', gen_random_uuid(), 'position', i.n - 1,
                'name_original', i.x ->> 'name', 'amount_original', (i.x ->> 'amount')::numeric,
                'assignee_member_ids', (select coalesce(jsonb_agg(pg_temp.m(w)), '[]')
                                        from jsonb_array_elements_text(coalesce(i.x -> 'who', '[]')) w)))
              from jsonb_array_elements(p_items) with ordinality i(x, n))),
    (select version from public.expenses where id = p_id));
  return v_id;
end $$;

-- ───── 1. 알림 설정 컬럼 ─────
select is((select array[push_settle, push_expense, push_room, push_budget] from public.profiles where id = pg_temp.uid('b')),
  array[true, true, true, true], '카테고리 알림은 기본으로 모두 켜져 있다');
select ok((select bool_and(has_column_privilege('authenticated', 'public.profiles', c, 'UPDATE'))
           from unnest('{push_settle,push_expense,push_room,push_budget}'::text[]) c),
  '본인이 카테고리 알림을 직접 켜고 끌 수 있다(컬럼 UPDATE 권한)');

-- ───── 2. 여행 방: 초대로 참여 → 방장 ─────
select pg_temp.as_user('a');
select set_config('t.r', public.create_room('오사카·교토', 'KRW', '2025-10-20', '2025-10-23')::text, true);
select pg_temp.as_user('b');
select public.join_room((select invite_token from public.rooms where id = pg_temp.r()));
select pg_temp.as_user('c');
select public.join_room((select invite_token from public.rooms where id = pg_temp.r()));
select is(pg_temp.paths(), array['/rooms/' || pg_temp.r()], '참여 알림은 여행 방으로 연결된다');
select is(pg_temp.sent(), array['a:서연님이 참여했어요', 'a:지훈님이 참여했어요'], '누가 참여하면 방장에게만 알린다');

-- ───── 3. 지출 올림: 지정된 사람은 '내 몫 추가', 나머지는 '내 품목 확인' ─────
-- 라멘 10,000(지훈 지정) + 맥주 6,000(미지정 → 셋이 2,000씩). 지훈 몫 12,000.
select set_config('t.e', pg_temp.exp('a', '이치란',
  '[{"name":"라멘","amount":10000,"who":["b"]},{"name":"맥주","amount":6000}]', '{a,b,c}')::text, true);
select is(pg_temp.paths(), array['/rooms/' || pg_temp.r() || '/expenses/' || current_setting('t.e')],
  '지출 알림은 지출 상세로 연결된다');
select is(pg_temp.sent(), array['b:이치란 지출에 내 몫 12,000원이 추가됐어요',
                                'c:민지님이 이치란 지출을 올렸어요. 내 품목을 확인해 주세요'],
  '품목에 지정된 사람은 내 몫 금액, 미지정 품목이 있으면 나머지 대상 인원은 확인 요청 — 올린 사람은 제외');

-- ───── 4. 품목 지정 변경 → 몫이 바뀐 사람 ─────
-- 맥주를 서연에게 지정: 지훈 12,000 → 10,000, 서연 2,000 → 6,000, 민지 2,000 → 0(행위자라 제외).
select pg_temp.exp('a', '이치란', '[{"name":"라멘","amount":10000,"who":["b"]},{"name":"맥주","amount":6000,"who":["c"]}]',
  '{a,b,c}', false, current_setting('t.e')::uuid);
select is(pg_temp.sent(), array['b:이치란 지출이 수정돼 내 몫이 바뀌었어요', 'c:이치란 지출이 수정돼 내 몫이 바뀌었어요'],
  '지출 수정으로 내 몫이 달라지면 알린다');
select pg_temp.as_user('a');

-- ───── 5. 카테고리 끄기 + 삭제 ─────
update public.profiles set push_expense = false where id = pg_temp.uid('c');
select public.delete_expense(current_setting('t.e')::uuid,
  (select version from public.expenses where id = current_setting('t.e')::uuid));
select is(pg_temp.paths(), array['/rooms/' || pg_temp.r()], '삭제된 지출 알림은 여행 방으로 연결된다');
select is(pg_temp.sent(), array['b:이치란 지출이 삭제돼 내 몫이 바뀌었어요'],
  '지출 삭제로 몫이 사라지면 알리고, 지출 알림을 끈 사람에게는 보내지 않는다');
update public.profiles set push_expense = true where id = pg_temp.uid('c');

-- ───── 6. 정산: 보냈어요 → 받았어요 → 모두 정산 완료 ─────
-- 저녁 20,000(민지 결제, 민지·지훈) → 지훈이 10,000을 보내면 끝난다.
select pg_temp.exp('a', '저녁', '[{"name":"코스","amount":20000}]', '{a,b}');
select is(pg_temp.sent(), array['b:민지님이 저녁 지출을 올렸어요. 내 품목을 확인해 주세요'],
  '대상 인원에 없는 사람(서연)에게는 지출 알림을 보내지 않는다');
select pg_temp.as_user('b');
select public.record_transfer('70000000-0000-0000-0000-000000000001', pg_temp.r(), pg_temp.m('b'), pg_temp.m('a'), 10000);
select is(pg_temp.paths(), array['/rooms/' || pg_temp.r() || '/settle'], '송금 알림은 정산 화면으로 연결된다');
select is(pg_temp.sent(), array['a:지훈님이 10,000원을 보냈어요. 확인해 주세요'], '[보냈어요] → 받을 사람에게 확인 요청');
select pg_temp.as_user('a');
select public.confirm_transfer('70000000-0000-0000-0000-000000000001');
select is(pg_temp.sent(), array['b:민지님이 송금을 확인했어요', 'b:오사카·교토 정산이 끝났어요', 'c:오사카·교토 정산이 끝났어요'],
  '[받았어요] → 보낸 사람에게 확인 알림, 모두 끝났으면 참여자 전원(나 제외)에게 완료 알림');

-- ───── 7. 댓글 → 지출 올린 사람 ─────
select pg_temp.as_user('b');
insert into public.comments (expense_id, room_id, author_id, body)
select id, pg_temp.r(), pg_temp.uid('b'), '잘 먹었어요' from public.expenses where merchant = '저녁';
select is(pg_temp.sent(), array['a:지훈: 잘 먹었어요'], '댓글은 지출을 올린 사람에게만 알린다');

-- ───── 8. 이 자리 정산: 요청 보냄 → 함께한 동행, QR 참여 → 결제자 ─────
select pg_temp.as_user('a');
select set_config('t.s', public.save_schedule_item(jsonb_build_object(
  'room_id', pg_temp.r(), 'day_index', 1, 'start_time', '18:30', 'title', '도톤보리 석식'))::text, true);
select set_config('t.e3', pg_temp.exp('a', '도톤보리', '[{"name":"식사","amount":30000}]', '{a,b,c}')::text, true);
select pg_temp.as_user('a');
select public.set_expense_meta(current_setting('t.e3')::uuid, current_setting('t.s')::uuid);
select pg_temp.sent();
select set_config('t.spot', public.open_spot_settle(current_setting('t.s')::uuid) ->> 'id', true);
select public.send_spot_settle(current_setting('t.spot')::uuid, array[current_setting('t.e3')::uuid],
  array[pg_temp.m('a'), pg_temp.m('b')]);
select ok('/rooms/' || pg_temp.r() || '/settle' = any (pg_temp.paths()), '이 자리 정산 요청 알림은 정산 화면으로 연결된다');
select is(pg_temp.sent(), array['b:민지님이 정산을 요청했어요 · 15,000원', 'c:도톤보리 지출이 수정돼 내 몫이 바뀌었어요'],
  '이 자리 정산 요청은 함께한 동행에게 내 금액과 함께, 빠진 사람에게는 몫 변경을 알린다');
select set_config('request.jwt.claims', '', true);  -- QR 웹(로그인 없음)
select public.spot_join((select token from public.spot_settles where id = current_setting('t.spot')::uuid), '하나');
select is(pg_temp.paths(), array['/rooms/' || pg_temp.r()], '이 자리 정산 참여 알림은 여행 방으로 연결된다');
select is(pg_temp.sent(), array['a:하나님이 이 자리 정산에 참여했어요'], 'QR로 게스트가 참여하면 결제자에게 알린다');

-- ───── 9. 예산 80% ─────
-- 지훈의 지금까지 몫: 저녁 10,000 + 도톤보리 10,000(QR 참여로 셋이 나눔) = 20,000. 예산 30,000 → 24,000부터 알린다.
select pg_temp.as_user('b');
select public.save_trip_budget(pg_temp.r(), 30000, 'none', '{}');
select pg_temp.exp('a', '간식', '[{"name":"타코야키","amount":5000}]', '{a,b}');  -- 지훈 +2,500 → 22,500
select ok(not ('b:예산의 80%를 썼어요' = any (pg_temp.sent())), '80% 전에는 예산 알림이 없다');
select pg_temp.exp('a', '쇼핑', '[{"name":"기념품","amount":10000}]', '{a,b}');  -- 지훈 +5,000 → 27,500
select is(pg_temp.paths(), array['/rooms/' || pg_temp.r() || '/budget', '/rooms/' || pg_temp.r() || '/expenses/'
  || (select id from public.expenses where merchant = '쇼핑')], '예산 알림은 예산 화면으로 연결된다');
select ok('b:예산의 80%를 썼어요' = any (pg_temp.sent()), '내 몫이 예산의 80%를 넘으면 나에게 알린다');
select pg_temp.exp('a', '커피', '[{"name":"라떼","amount":2000}]', '{a,b}');  -- 28,500
select ok(not ('b:예산의 80%를 썼어요' = any (pg_temp.sent())), '예산 알림은 한 번만 보낸다');
-- 예산을 다시 정하면 다시 알릴 수 있다. 내 지출(나만 보기)로 넘어도 알린다 — 상태 알림이라 행위자 제외 규칙의 예외다.
select pg_temp.as_user('b');
select public.save_trip_budget(pg_temp.r(), 50000, 'none', '{}');
select pg_temp.exp('b', '혼자 쇼핑', '[{"name":"가방","amount":20000}]', '{b}');  -- 28,500 + 20,000 = 48,500 ≥ 40,000
select is(pg_temp.sent(), array['b:예산의 80%를 썼어요'], '예산을 바꾸면 다시 알리고, 내가 쓴 지출로 넘어도 알린다');

-- ───── 10. 공금 잔액 부족 → 공금 참여자 ─────
select pg_temp.as_user('a');
select public.set_pool(pg_temp.r(), true, pg_temp.m('a'), '{}');
select public.upsert_pool_deposits(pg_temp.r(), jsonb_build_array(
  jsonb_build_object('member_id', pg_temp.m('a'), 'amount_krw', 5000),
  jsonb_build_object('member_id', pg_temp.m('b'), 'amount_krw', 5000)));
select pg_temp.exp('a', '택시', '[{"name":"택시","amount":8000}]', '{a,b}', true);
select ok(not exists (select 1 from unnest(pg_temp.sent()) x where x like '%공금%'), '공금이 남아 있으면 알리지 않는다');
select pg_temp.exp('a', '전철', '[{"name":"전철","amount":7000}]', '{a,b}', true);  -- 10,000 − 15,000 = −5,000
select ok('/rooms/' || pg_temp.r() || '/pool' = any (pg_temp.paths()), '공금 부족 알림은 공금 화면으로 연결된다');
select ok('b:공금이 5,000원 부족해요' = any (pg_temp.sent()), '공금이 마이너스가 되면 공금 참여자에게 알린다(행위자 제외)');
select pg_temp.exp('a', '버스', '[{"name":"버스","amount":1000}]', '{a,b}', true);
select ok(not exists (select 1 from unnest(pg_temp.sent()) x where x like '%공금%'), '이미 부족한 상태면 다시 알리지 않는다');

-- ───── 11. 알림 받기(전체) 끄기 ─────
update public.profiles set push_enabled = false where id = pg_temp.uid('b');
select pg_temp.exp('a', '야식', '[{"name":"라멘","amount":4000}]', '{a,b}');
select is(pg_temp.sent(), '{}'::text[], '알림 받기를 끄면 카테고리와 상관없이 보내지 않는다');

-- ───── 12. 알림 종류(노션 44번 ⑥): 위에서 실제 트리거가 만든 문구 전부의 종류. 금액은 N으로 접는다 ─────
select is((select array_agg(x order by x collate "C") from
    (select distinct kind || ' ← ' || regexp_replace(body, '[0-9,]+원', 'N원') as x from public.notifications
     where kind <> '새 지출' or body like '%이치란%') z),  -- 가게만 다른 새 지출은 하나만 본다
  array['공금 ← 공금이 N원 부족해요',
        '댓글 ← 지훈: 잘 먹었어요',
        '동행 참여 ← 서연님이 참여했어요',
        '동행 참여 ← 지훈님이 참여했어요',
        '새 지출 ← 민지님이 이치란 지출을 올렸어요. 내 품목을 확인해 주세요',
        '새 지출 ← 이치란 지출에 내 몫 N원이 추가됐어요',
        '송금 확인 ← 민지님이 송금을 확인했어요',
        '송금 확인 ← 지훈님이 N원을 보냈어요. 확인해 주세요',
        '예산 ← 예산의 80%를 썼어요',
        '이 자리 정산 ← 하나님이 이 자리 정산에 참여했어요',
        '정산 완료 ← 오사카·교토 정산이 끝났어요',
        '정산 요청 ← 민지님이 정산을 요청했어요 · N원',
        '지출 삭제 ← 이치란 지출이 삭제돼 내 몫이 바뀌었어요',
        '지출 수정 ← 도톤보리 지출이 수정돼 내 몫이 바뀌었어요',
        '지출 수정 ← 이치란 지출이 수정돼 내 몫이 바뀌었어요'], '트리거 문구마다 종류가 맞다');

select * from finish();
rollback;
