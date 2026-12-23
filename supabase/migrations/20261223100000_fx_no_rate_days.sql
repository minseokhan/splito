-- 결제일 환율이 엉뚱한 날짜로 확정되던 문제.
-- _lookup_fx는 '결제일부터 10일 안의 가장 최근 캐시'를 썼다. 그런데 캐시(fx_rates)는 fx-rate Edge Function이
-- 조회한 날짜만 채우고, 고시가 없던 날(주말·휴일·당일 고시 전)은 기록하지 않는다. 그래서 결제일 캐시가 아직
-- 없으면(오전 고시 전 저장, 결제일을 바꾸고 미리보기 응답 전에 저장, 미리보기 없이 저장) 며칠 전 캐시로
-- 'kexim' 확정됐고, 확정값은 다시 계산되지 않는다(dev 실데이터: 평일 결제 10건이 직전 고시일 환율로 남음).
--
-- 고침: fx-rate가 '지난 날짜인데 고시가 없음'을 fx_no_rate_days에 남기고, _lookup_fx는 사이 날짜가 전부
-- 거기 있을 때만 이전 고시일로 거슬러 간다. 아니면 0행 = pending → 그날 고시 뒤 reconfirm_pending_fx가 채운다.
-- save_expense·reconfirm_pending_fx는 _lookup_fx만 부르므로 고치지 않는다.

create table public.fx_no_rate_days (
  base_date date primary key,
  created_at timestamptz not null default now()
);
-- 쓰기는 fx-rate(service role)만. 클라이언트는 읽을 일이 없어 정책을 두지 않는다.
alter table public.fx_no_rate_days enable row level security;

create or replace function public._lookup_fx(p_currency text, p_date date) returns table (rate numeric, base_date date)
language sql stable set search_path = '' as $$
  select f.rate, f.base_date from public.fx_rates f
  where f.currency = p_currency and f.base_date <= p_date and f.base_date >= p_date - 10
    and not exists (
      select 1 from generate_series(f.base_date + 1, p_date, interval '1 day') d
      where not exists (select 1 from public.fx_no_rate_days n where n.base_date = d::date))
  order by f.base_date desc limit 1;
$$;

revoke execute on function public._lookup_fx(text, date) from public, anon, authenticated;
