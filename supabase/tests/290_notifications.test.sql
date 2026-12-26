begin;
create extension if not exists pgtap with schema extensions;
select plan(29);

-- 앱 안 알림 목록(노션 44번 ⑦)과 푸시 제목(⑥). 실제 트리거 문구와 종류의 짝은 260이 한 번에 확인한다.
-- a=민지(방장) · b=지훈 · c=서연. 토큰은 지훈만 있다.
insert into auth.users (id, raw_user_meta_data) values
  ('00000000-0000-0000-0000-00000000000a', '{"nickname":"민지"}'),
  ('00000000-0000-0000-0000-00000000000b', '{"nickname":"지훈"}'),
  ('00000000-0000-0000-0000-00000000000c', '{"nickname":"서연"}');
insert into public.push_tokens (token, user_id, platform) values
  ('ExponentPushToken[b]', '00000000-0000-0000-0000-00000000000b', 'ios');

create function pg_temp.uid(l text) returns uuid language sql as $$ select ('00000000-0000-0000-0000-00000000000' || l)::uuid $$;
create function pg_temp.as_user(l text) returns void language sql as $$
  select set_config('request.jwt.claims', json_build_object('sub', pg_temp.uid(l), 'role', 'authenticated')::text, true);
$$;
create function pg_temp.r() returns uuid language sql as $$ select current_setting('t.r')::uuid $$;
create function pg_temp.m(l text) returns uuid language sql as $$
  select id from public.room_members where room_id = pg_temp.r() and user_id = pg_temp.uid(l);
$$;
-- 쌓인 알림을 '받는 사람:종류:본문'으로 돌려주고 비운다.
create function pg_temp.got() returns text[] language plpgsql as $$
declare v text[];
begin
  select coalesce(array_agg(right(user_id::text, 1) || ':' || kind || ':' || body order by user_id, body), '{}') into v from public.notifications;
  delete from public.notifications;
  return v;
end $$;
-- 문구 하나의 종류.
create function pg_temp.kind(p_category text, p_body text, p_path text default '/rooms/x') returns text language plpgsql as $$
declare v text;
begin
  perform public._push(p_category, array[pg_temp.uid('c')], '방', p_body, p_path);
  select kind into v from public.notifications where user_id = pg_temp.uid('c');
  delete from public.notifications;
  return v;
end $$;

select pg_temp.as_user('a');
select set_config('t.r', public.create_room('오사카·교토', 'KRW', '2025-10-20', '2025-10-23')::text, true);
select pg_temp.as_user('b');
select public.join_room((select invite_token from public.rooms where id = pg_temp.r()));
select pg_temp.as_user('c');
select public.join_room((select invite_token from public.rooms where id = pg_temp.r()));

-- ───── 1. 쌓기: vault 시크릿도 토큰도 없는 방장에게도 남는다 ─────
select is((select array_agg(trip || '|' || category || '|' || path || '|' || (read_at is null)) from public.notifications where body = '지훈님이 참여했어요'),
  array['오사카·교토|room|/rooms/' || pg_temp.r() || '|true'], '여행 이름·카테고리·경로와 함께 안 읽음으로 쌓인다');
select is(pg_temp.got(), array['a:동행 참여:서연님이 참여했어요', 'a:동행 참여:지훈님이 참여했어요'],
  '푸시 시크릿과 토큰이 없어도 쌓이고, 내가 한 행동은 나에게 쌓이지 않는다');

select vault.create_secret('http://127.0.0.1:54321/functions/v1/push', 'push_endpoint');
select vault.create_secret('test-secret', 'push_secret');

-- ───── 2. 푸시 제목 + 꺼도 쌓임 ─────
select pg_temp.as_user('a');
select public._push('settle', array[pg_temp.uid('a'), pg_temp.uid('b'), pg_temp.uid('b')], '오사카·교토', '민지님이 정산을 요청했어요 · 244,920원', '/rooms/x');
select is((select array_agg(convert_from(body, 'UTF8')::jsonb ->> 'title') from net.http_request_queue),
  array['오사카·교토 · 정산 요청'], '푸시 제목은 여행 이름 · 알림 종류');
select is(pg_temp.got(), array['b:정산 요청:민지님이 정산을 요청했어요 · 244,920원'], '같은 사람이 대상에 두 번 있어도 한 줄');
delete from net.http_request_queue;

update public.profiles set push_settle = false where id = pg_temp.uid('b');
select public._push('settle', array[pg_temp.uid('b')], '방', '민지님이 송금을 확인했어요', '/rooms/x/settle');
update public.profiles set push_enabled = false where id = pg_temp.uid('b');
select public._push('expense', array[pg_temp.uid('b')], '방', '이치란 지출이 수정돼 내 몫이 바뀌었어요', '/rooms/x');
select is((select count(*) from net.http_request_queue), 0::bigint, '종류나 전체를 끄면 발송하지 않는다');
select is(pg_temp.got(), array['b:송금 확인:민지님이 송금을 확인했어요', 'b:지출 수정:이치란 지출이 수정돼 내 몫이 바뀌었어요'],
  '종류나 전체를 꺼도 목록에는 쌓인다');
update public.profiles set push_settle = true, push_enabled = true where id = pg_temp.uid('b');

select public._push('budget', array[pg_temp.uid('a')], '방', '예산의 80%를 썼어요', '/rooms/x/budget');
select is(pg_temp.got(), array['a:예산:예산의 80%를 썼어요'], '예산은 내가 한 행동이어도 나에게 쌓인다');

-- ───── 3. 실제 송금 트리거: 취소·못 받음 ─────
select pg_temp.as_user('b');
select public.record_transfer('70000000-0000-0000-0000-000000000001', pg_temp.r(), pg_temp.m('b'), pg_temp.m('a'), 1000);
select public.record_transfer('70000000-0000-0000-0000-000000000002', pg_temp.r(), pg_temp.m('b'), pg_temp.m('a'), 2000);
select pg_temp.got();
select public.cancel_transfer('70000000-0000-0000-0000-000000000001');
select is(pg_temp.got(), array['a:송금 취소:지훈님이 1,000원 송금 기록을 취소했어요.'], '송금 취소');
select pg_temp.as_user('a');
select public.reject_transfer('70000000-0000-0000-0000-000000000002');
select is(pg_temp.got(), array['b:송금 확인:민지님이 2,000원을 아직 못 받았다고 해요.'], '아직 못 받음은 송금 확인');

-- ───── 4. 닉네임·가게 이름·댓글이 다른 종류를 흉내 내도 속지 않는다 ─────
select is(pg_temp.kind('settle', '송금을 확인했어요님이 정산을 요청했어요 · 5,000원'), '정산 요청', '닉네임이 송금 확인 문구여도 정산 요청');
select is(pg_temp.kind('settle', '님이 정산을 요청했어요 · 5원님이 송금을 확인했어요'), '송금 확인', '닉네임이 정산 요청 문구여도 송금 확인');
select is(pg_temp.kind('settle', '님이 송금을 확인했어요 정산이 끝났어요'), '정산 완료', '방 이름이 송금 확인 문구여도 정산 완료');
select is(pg_temp.kind('expense', '삭제돼 내 몫이 바뀌었어요 지출에 내 몫 100원이 추가됐어요'), '새 지출', '가게 이름이 삭제 문구여도 새 지출');
select is(pg_temp.kind('expense', '카페: 봄 지출이 삭제돼 내 몫이 바뀌었어요'), '지출 삭제', '가게 이름에 콜론이 있어도 댓글이 아니다');
select is(pg_temp.kind('expense', '민지: 이 지출이 삭제돼 내 몫이 바뀌었어요'), '댓글', '댓글 내용이 다른 문구로 끝나도 댓글');
select is(pg_temp.kind('room', '이 자리 정산에님이 참여했어요'), '동행 참여', '닉네임이 이 자리 정산 문구여도 동행 참여');

-- ───── 5. 30일 지난 알림 ─────
insert into public.notifications (user_id, category, kind, trip, body, path, created_at) values
  (pg_temp.uid('b'), 'room', '동행 참여', '방', '31일 전', '/rooms/x', now() - interval '31 days'),
  (pg_temp.uid('b'), 'room', '동행 참여', '방', '29일 전', '/rooms/x', now() - interval '29 days'),
  (pg_temp.uid('c'), 'room', '동행 참여', '방', '31일 전', '/rooms/x', now() - interval '31 days');
select public._push('room', array[pg_temp.uid('b')], '방', '하나님이 참여했어요', '/rooms/x');
select is(pg_temp.got(), array['b:동행 참여:29일 전', 'b:동행 참여:하나님이 참여했어요', 'c:동행 참여:31일 전'],
  '새 알림이 올 때 받는 사람의 30일 지난 알림만 지운다');

-- ───── 6. 쌓기와 발송은 서로의 실패에 영향이 없다 ─────
delete from net.http_request_queue;
alter table public.notifications add constraint t_block check (false) not valid;
select lives_ok($$ select public._push('room', array[pg_temp.uid('b')], '방', '하나님이 참여했어요', '/rooms/x') $$, '쌓기가 실패해도 에러가 새지 않는다');
select is((select array_agg(convert_from(body, 'UTF8')::jsonb ->> 'title') from net.http_request_queue), array['방 · 동행 참여'],
  '쌓기가 실패해도 푸시는 간다');
alter table public.notifications drop constraint t_block;
alter table public.push_tokens rename column token to token_x;
select lives_ok($$ select public._push('room', array[pg_temp.uid('b')], '방', '두리님이 참여했어요', '/rooms/x') $$, '발송이 실패해도 에러가 새지 않는다');
alter table public.push_tokens rename column token_x to token;
select is(pg_temp.got(), array['b:동행 참여:두리님이 참여했어요'], '발송이 실패해도 목록에는 남는다');

-- ───── 7. RLS·권한·읽음 처리 ─────
insert into public.notifications (id, user_id, category, kind, trip, body, path) values
  ('90000000-0000-0000-0000-000000000001', pg_temp.uid('b'), 'room', '동행 참여', '방', '하나', '/rooms/x'),
  ('90000000-0000-0000-0000-000000000002', pg_temp.uid('b'), 'room', '동행 참여', '방', '둘', '/rooms/x'),
  ('90000000-0000-0000-0000-000000000003', pg_temp.uid('c'), 'room', '동행 참여', '방', '셋', '/rooms/x');
select ok(not has_function_privilege('anon', 'public.mark_notifications_read(uuid[])', 'EXECUTE')
  and not has_table_privilege('anon', 'public.notifications', 'SELECT'), 'anon은 읽기도 읽음 처리도 못 한다');
select ok(not has_table_privilege('authenticated', 'public.notifications', 'INSERT,UPDATE,DELETE,TRUNCATE'), '직접 쓰기 권한이 없다');
select pg_temp.as_user('b');
set local role authenticated;
select is((select array_agg(body order by body) from public.notifications), array['둘', '하나'], '내 알림만 보인다');
select public.mark_notifications_read(array['90000000-0000-0000-0000-000000000001', '90000000-0000-0000-0000-000000000003']::uuid[]);
reset role;
select is((select array_agg(body order by body) from public.notifications where read_at is not null), array['하나'],
  '고른 알림만 읽음이 되고 남의 알림 id는 무시한다');
set local role authenticated;
select public.mark_notifications_read();
reset role;
select is((select array_agg(body order by body) from public.notifications where read_at is null), array['셋'], '인자가 없으면 내 알림 전부를 읽음으로 바꾼다');
select set_config('request.jwt.claims', '', true);
select throws_ok($$ select public.mark_notifications_read() $$, 'UNAUTHENTICATED', '로그인하지 않으면 거부');

-- ───── 8. 회원 탈퇴 ─────
select pg_temp.as_user('b');
select public.delete_my_account();
select is((select array_agg(body) from public.notifications), array['셋'], '탈퇴하면 내 알림이 지워진다');
select public._push('budget', array[pg_temp.uid('b')], '방', '예산의 80%를 썼어요', '/rooms/x/budget');
select is((select count(*) from public.notifications where user_id = pg_temp.uid('b')), 0::bigint, '탈퇴한 사람에게는 쌓지 않는다');

select * from finish();
rollback;
