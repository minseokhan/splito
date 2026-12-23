-- 오늘(KST) 오전 11시 수출입은행 고시 전에 저장한 지출은 '환율 대기' 대신 직전 고시 환율로 바로 확정한다
-- (사용자 결정 2026-12-23: 대기 없이 어제 환율이면 충분). 11시 이후 저장이면 지금처럼 오늘 고시를 기다린다.
-- 20261223100000의 규칙(사이 날짜가 전부 '고시 없음'일 때만 거슬러 감)에 '오늘·11시 전'을 고시 없음처럼 더한다.
-- p_now는 테스트용 — save_expense·reconfirm_pending_fx는 인자 2개로 불러 now()를 쓴다.
drop function public._lookup_fx(text, date);

create function public._lookup_fx(p_currency text, p_date date, p_now timestamptz default now())
returns table (rate numeric, base_date date)
language sql stable set search_path = '' as $$
  select f.rate, f.base_date from public.fx_rates f
  where f.currency = p_currency and f.base_date <= p_date and f.base_date >= p_date - 10
    and not exists (
      select 1 from generate_series(f.base_date + 1, p_date, interval '1 day') d
      where not exists (select 1 from public.fx_no_rate_days n where n.base_date = d::date)
        and not (d::date = (p_now at time zone 'Asia/Seoul')::date
                 and (p_now at time zone 'Asia/Seoul')::time < time '11:00'))
  order by f.base_date desc limit 1;
$$;

revoke execute on function public._lookup_fx(text, date, timestamptz) from public, anon, authenticated;
