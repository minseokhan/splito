-- '이 자리 정산' 요청 알림도 정산 화면으로 보낸다(노션 44번 ①: 정산 요청 받음 → 정산 화면). 경로 말고는 20261201110000과 같다.
create or replace function public._notify_spot_sent() returns trigger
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
        v_who || '님이 정산을 요청했어요 · ' || public._push_krw(r.share), '/rooms/' || v_spot.room_id || '/settle');
    end if;
  end loop;
  return null;
exception when others then
  raise warning 'spot push skipped: %', sqlerrm;
  return null;
end;
$$;

-- 이미 쌓인 알림도 고친다. settle 알림 중 여행 방으로 가던 것은 이것뿐이다.
update public.notifications set path = path || '/settle' where category = 'settle' and path !~ '/settle$';
