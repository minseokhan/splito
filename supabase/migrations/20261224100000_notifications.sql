-- 앱 안 알림 목록(노션 44번 ⑦)과 푸시 제목 '여행 이름 · 알림 종류'(⑥).
-- 모든 알림이 _push를 지나므로 여기서 한 번만 쌓는다. 푸시를 껐거나 토큰이 없어도 목록에는 남는다.
create table public.notifications (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.profiles (id) on delete cascade,
  category text not null check (category in ('settle', 'expense', 'room', 'budget')),
  kind text not null,        -- 푸시 제목에 붙는 종류('정산 요청', '공금' 등)
  trip text not null,        -- 알림을 보낼 때의 여행 이름
  body text not null,
  path text not null,
  created_at timestamptz not null default now(),
  read_at timestamptz
);
create index notifications_user_created_idx on public.notifications (user_id, created_at desc);

alter table public.notifications enable row level security;
create policy notifications_select on public.notifications for select to authenticated using (user_id = (select auth.uid()));

revoke all on public.notifications from anon, authenticated;
grant select on public.notifications to authenticated;

-- p_ids가 null이면 내 알림 전부. 남의 알림 id는 조용히 무시한다.
create function public.mark_notifications_read(p_ids uuid[] default null) returns void
language plpgsql security definer set search_path = '' as $$
begin
  if auth.uid() is null then
    raise exception 'UNAUTHENTICATED';
  end if;
  update public.notifications set read_at = now()
   where user_id = auth.uid() and read_at is null and (p_ids is null or id = any (p_ids));
end;
$$;
revoke execute on function public.mark_notifications_read(uuid[]) from public, anon;
grant execute on function public.mark_notifications_read(uuid[]) to authenticated;

create or replace function public._push(p_category text, p_targets uuid[], p_title text, p_body text, p_path text) returns void
language plpgsql security definer set search_path = '' as $$
declare v_url text; v_secret text; v_tokens text[]; v_kind text := '알림';
begin
  if coalesce(array_length(p_targets, 1), 0) = 0 then return; end if;

  -- 1) 목록에 쌓기. 발송과 예외 블록을 나눠 한쪽이 실패해도 다른 쪽은 된다.
  begin
    -- ponytail: 종류를 문구 끝맺음으로 정한다(부르는 트리거 10개를 다시 정의하지 않으려고).
    -- 트리거 문구를 바꾸면 여기도 바꿔야 한다 — 260 테스트가 어긋남을 잡는다. 종류가 더 늘면 인자로 받을 것.
    -- 닉네임·가게 이름·방 이름은 문구 앞쪽에만 오므로 끝맺음은 흉내 낼 수 없다. 댓글만 끝이 자유 글이라 먼저 가른다.
    v_kind := case p_category
      when 'settle' then case
        when p_body ~ '님이 정산을 요청했어요 · [0-9,]+원$' then '정산 요청'
        when p_body like '%을 보냈어요. 확인해 주세요' or p_body like '%님이 송금을 확인했어요'
          or p_body like '%을 아직 못 받았다고 해요.' then '송금 확인'
        when p_body like '% 송금 기록을 취소했어요.' then '송금 취소'
        when p_body like '% 정산이 끝났어요' then '정산 완료'
        else '정산' end
      when 'expense' then case
        when starts_with(p_body, public._push_nickname(auth.uid()) || ': ') then '댓글'
        when p_body like '%이 추가됐어요' or p_body like '%을 올렸어요. 내 품목을 확인해 주세요' then '새 지출'
        when p_body like '%이 수정돼 내 몫이 바뀌었어요' then '지출 수정'
        when p_body like '%이 삭제돼 내 몫이 바뀌었어요' then '지출 삭제'
        else '지출' end
      when 'room' then case
        when p_body like '%님이 이 자리 정산에 참여했어요' then '이 자리 정산'
        else '동행 참여' end
      when 'budget' then case when p_path like '%/pool' then '공금' else '예산' end
      else v_kind end;

    insert into public.notifications (user_id, category, kind, trip, body, path)
    select p.id, p_category, v_kind, p_title, p_body, p_path
    from public.profiles p
    where p.id = any (p_targets) and p.deleted_at is null
      -- 발송과 같은 규칙: 내가 한 행동은 나에게 알리지 않는다(예산은 예외).
      and (p_category = 'budget' or p.id is distinct from auth.uid());

    -- 목록은 최근 30일만 보여 준다. 예약 작업(pg_cron)이 없어 새 알림이 올 때 그 사람 것만 치운다.
    delete from public.notifications where user_id = any (p_targets) and created_at < now() - interval '30 days';
  exception when others then
    raise warning 'notification skipped: %', sqlerrm;
  end;

  -- 2) 발송
  begin
    select decrypted_secret into v_url from vault.decrypted_secrets where name = 'push_endpoint';
    select decrypted_secret into v_secret from vault.decrypted_secrets where name = 'push_secret';
    if v_url is null or v_secret is null then return; end if;

    select array_agg(t.token) into v_tokens
    from public.push_tokens t
    join public.profiles p on p.id = t.user_id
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
      body := jsonb_build_object('tokens', to_jsonb(v_tokens), 'title', p_title || ' · ' || v_kind, 'body', p_body, 'path', p_path),
      timeout_milliseconds := 5000
    );
  exception when others then
    raise warning 'push skipped: %', sqlerrm;  -- 알림 실패가 장부 쓰기를 막으면 안 된다
  end;
end;
$$;

-- 회원 탈퇴는 profiles를 남기므로(deleted_at) cascade가 돌지 않는다. 알림도 여기서 지운다.
create or replace function public.delete_my_account() returns void
language plpgsql security definer set search_path = '' as $$
declare
  v_uid uuid := auth.uid();
begin
  if v_uid is null then
    raise exception 'UNAUTHENTICATED';
  end if;

  delete from public.payout_accounts where user_id = v_uid;
  delete from public.push_tokens where user_id = v_uid;
  delete from public.notifications where user_id = v_uid;
  -- 동의 기록(terms_*·age14·overseas·ai_notice)은 분쟁 대비로 남긴다(PRD: 탈퇴 후 1년 보관).
  update public.profiles
     set nickname = '', avatar_url = null, marketing_opt_in = false, push_enabled = false, deleted_at = now()
   where id = v_uid;
  delete from auth.users where id = v_uid;  -- identities·sessions·refresh tokens는 auth 쪽 cascade로 함께 지워진다
end;
$$;
