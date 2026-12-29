-- 오늘(KST) 고시가 없으면 '환율 대기' 없이 직전 고시 환율로 바로 확정한다(사용자 결정 2026-12-29).
-- 20261223110000은 11시 전만 그렇게 했다. 그래서 주말·공휴일 당일 11시 이후 저장은 나오지 않을 고시를 자정까지 기다렸다.
-- 오늘 고시가 이미 나왔으면 저장 직전 fx-rate 호출이 캐시를 채우므로 그 환율이 먼저 잡힌다.
-- 지난 날짜는 그대로 '고시 없음'이 확인된 날만 건너뛴다(엉뚱한 날짜 환율로 굳는 것 방지).
create or replace function public._lookup_fx(p_currency text, p_date date, p_now timestamptz default now())
returns table (rate numeric, base_date date)
language sql stable set search_path = '' as $$
  select f.rate, f.base_date from public.fx_rates f
  where f.currency = p_currency and f.base_date <= p_date and f.base_date >= p_date - 10
    and not exists (
      select 1 from generate_series(f.base_date + 1, p_date, interval '1 day') d
      where d::date < (p_now at time zone 'Asia/Seoul')::date
        and not exists (select 1 from public.fx_no_rate_days n where n.base_date = d::date))
  order by f.base_date desc limit 1;
$$;
