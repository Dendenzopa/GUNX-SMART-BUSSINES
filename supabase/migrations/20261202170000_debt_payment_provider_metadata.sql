-- Preserve provider and verification metadata for repayments on manual debt records.
alter table public.debt_payments
 add column if not exists payment_provider text,
 add column if not exists provider_reference text,
 add column if not exists verification_status text not null default 'unverified';

update public.debt_payments
set verification_status=case when method='cash' then 'cash_received' else 'unverified' end
where verification_status is null or verification_status='unverified';

alter table public.debt_payments drop constraint if exists debt_payments_provider_method_check;
alter table public.debt_payments add constraint debt_payments_provider_method_check check (
 (method='cash' and payment_provider is null)
 or (method='mobile_money' and (payment_provider is null or payment_provider in ('mpesa','halopesa','mixx_by_yas','airtel_money')))
 or (method='bank' and (payment_provider is null or payment_provider in ('nmb','crdb','nbc')))
);
alter table public.debt_payments drop constraint if exists debt_payments_verification_status_check;
alter table public.debt_payments add constraint debt_payments_verification_status_check
 check (verification_status in ('cash_received','unverified','verified','rejected'));
alter table public.debt_payments drop constraint if exists debt_payments_provider_reference_length_check;
alter table public.debt_payments add constraint debt_payments_provider_reference_length_check
 check (provider_reference is null or length(trim(provider_reference)) between 1 and 120);

create or replace function public.set_debt_payment_verification_status()
returns trigger
language plpgsql
set search_path=public,pg_temp
as $$
begin
 if new.method='cash' then
  new.payment_provider:=null;
  new.provider_reference:=nullif(trim(coalesce(new.provider_reference,'')),'');
  new.verification_status:='cash_received';
 elsif new.method in ('mobile_money','bank') then
  new.payment_provider:=nullif(trim(coalesce(new.payment_provider,'')),'');
  new.provider_reference:=nullif(trim(coalesce(new.provider_reference,'')),'');
  new.verification_status:='unverified';
 else
  new.payment_provider:=null;
  new.provider_reference:=null;
  new.verification_status:='unverified';
 end if;
 return new;
end;
$$;
drop trigger if exists debt_payments_set_verification_status on public.debt_payments;
create trigger debt_payments_set_verification_status
before insert on public.debt_payments
for each row execute function public.set_debt_payment_verification_status();

comment on column public.debt_payments.verification_status
is 'Cash repayments are recorded as cash_received; mobile/bank repayments remain unverified until confirmed.';
