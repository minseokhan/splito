begin;
create extension if not exists pgtap with schema extensions;
select plan(8);

-- 오늘(KST) 고시가 없으면 시각과 상관없이 '환율 대기'가 아니라 직전 고시 환율로 바로 확정한다.
-- 2026-11-17(화)이 '오늘'. 11-16(월) 고시는 캐시에 있고, 오늘 고시는 아직 없다.
insert into public.fx_rates (base_date, currency, rate) values ('2026-11-16', 'JPY', 9.5);

select is((select base_date::text from public._lookup_fx('JPY', '2026-11-17', '2026-11-17 10:59+09')),
  '2026-11-16', '오늘 결제 · 10:59 저장 → 어제 고시 환율');
select is((select base_date::text from public._lookup_fx('JPY', '2026-11-17', '2026-11-17 23:20+09')),
  '2026-11-16', '오늘 결제 · 11시 이후라도 오늘 고시가 없으면(주말·공휴일·고시 지연) 직전 고시 환율');
select is((select base_date::text from public._lookup_fx('JPY', '2026-11-18', '2026-11-17 23:20+09')),
  '2026-11-16', '현지 날짜가 KST보다 하루 앞서도 직전 고시 환율');
select is((select count(*)::int from public._lookup_fx('JPY', '2026-11-17', '2026-11-18 09:00+09')),
  0, '어제 결제를 다음 날 오전에 저장 → 어제 고시는 이미 나왔으니 pending');

-- 오늘 고시가 캐시에 있으면 오늘 환율이 먼저다
insert into public.fx_rates (base_date, currency, rate) values ('2026-11-17', 'JPY', 9.6);
select is((select base_date::text from public._lookup_fx('JPY', '2026-11-17', '2026-11-17 15:00+09')),
  '2026-11-17', '오늘 고시가 있으면 오늘 환율');
select is((select base_date::text from public._lookup_fx('JPY', '2026-11-18', '2026-11-17 15:00+09')),
  '2026-11-17', '하루 앞선 현지 날짜는 오늘 환율');
delete from public.fx_rates where base_date = '2026-11-17' and currency = 'JPY';

-- 오늘이라도 그 전날이 고시 없음으로 확인 안 됐으면 더 거슬러 가지 않는다
delete from public.fx_rates where base_date = '2026-11-16' and currency = 'JPY';
insert into public.fx_rates (base_date, currency, rate) values ('2026-11-13', 'JPY', 9);
select is((select count(*)::int from public._lookup_fx('JPY', '2026-11-17', '2026-11-17 10:00+09')),
  0, '오늘 오전이어도 월요일이 비어 있으면 금요일로 가지 않는다');

-- 기본값(now())으로 부르는 기존 호출(save_expense·reconfirm)은 그대로 된다
select is((select base_date::text from public._lookup_fx('JPY', '2026-11-13')), '2026-11-13', '인자 2개 호출 유지');

select * from finish();
rollback;
