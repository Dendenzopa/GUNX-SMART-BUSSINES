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


-- Extend the branch report after the debt-payment provider columns exist.
create or replace function public.get_branch_payment_provider_breakdown(
 p_shop_id uuid,p_branch_id uuid,p_business_date date default null
)
returns table(method text,provider text,verification_status text,total_amount numeric,payment_count bigint)
language plpgsql stable security definer set search_path=public,pg_temp
as $$
declare v_date date:=coalesce(p_business_date,(now() at time zone 'Africa/Dar_es_Salaam')::date);
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if not public.has_branch_access(p_shop_id,p_branch_id) then raise exception 'Not assigned to this branch' using errcode='42501'; end if;
 if not (public.has_shop_role(p_shop_id,array['owner']::text[]) or public.has_shop_role(p_shop_id,array['cashier']::text[]) or public.has_shop_permission(p_shop_id,'payments.view')) then
  raise exception 'Payment report permission required' using errcode='42501';
 end if;
 return query
 select x.method,x.provider,x.verification_status,coalesce(sum(x.amount),0)::numeric,count(*)::bigint
 from (
  select p.method,coalesce(p.payment_provider,'') as provider,p.verification_status,p.amount,p.received_at,
         p.shop_id,s.branch_id,s.created_by as actor_id
  from public.payments p join public.sales s on s.id=p.sale_id and s.shop_id=p.shop_id
  where s.status not in ('voided','refunded')
  union all
  select dp.method,coalesce(dp.payment_provider,'') as provider,dp.verification_status,dp.amount,dp.received_at,
         dp.shop_id,d.branch_id,dp.received_by as actor_id
  from public.debt_payments dp join public.debts d on d.id=dp.debt_id and d.shop_id=dp.shop_id
 ) x
 where x.shop_id=p_shop_id and x.branch_id=p_branch_id
  and (x.received_at at time zone 'Africa/Dar_es_Salaam')::date=v_date
  and (public.has_shop_role(p_shop_id,array['owner']::text[])
   or (public.has_shop_role(p_shop_id,array['cashier']::text[]) and x.actor_id=auth.uid())
   or public.has_shop_permission(p_shop_id,'payments.view'))
 group by x.method,x.provider,x.verification_status
 order by x.method,x.provider,x.verification_status;
end;
$$;
