-- Apply later payments to an outstanding POS sale without creating a second debt ledger.
-- The sale's amount_paid remains the single source of truth for its remaining balance.
create table if not exists public.sale_balance_payment_requests (
 shop_id uuid not null references public.shops(id) on delete cascade,
 idempotency_key uuid not null,
 sale_id uuid not null references public.sales(id) on delete restrict,
 payload_hash text not null,
 created_at timestamptz not null default now(),
 primary key(shop_id,idempotency_key)
);
alter table public.sale_balance_payment_requests enable row level security;
revoke all on public.sale_balance_payment_requests from public,anon,authenticated;

create or replace function public.record_sale_balance_payment(
 p_shop_id uuid,
 p_sale_id uuid,
 p_idempotency_key uuid,
 p_amount numeric,
 p_method text default 'cash',
 p_provider text default null,
 p_reference text default null
)
returns numeric
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
 v_sale public.sales%rowtype;
 v_hash text;
 v_existing_hash text;
 v_existing_sale uuid;
 v_balance numeric(14,2);
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if p_shop_id is null or p_sale_id is null or p_idempotency_key is null then
  raise exception 'Shop, sale and idempotency key are required';
 end if;
 if p_amount is null or p_amount<=0 or p_amount>1000000000 or round(p_amount,2)<>p_amount then
  raise exception 'Invalid repayment amount';
 end if;
 if p_method not in ('cash','mobile_money','bank') then raise exception 'Unsupported repayment method'; end if;
 if p_method='cash' and nullif(trim(coalesce(p_provider,'')),'') is not null then raise exception 'Cash does not use a provider'; end if;
 if p_method='mobile_money' and (
  coalesce(p_provider,'') not in ('mpesa','halopesa','mixx_by_yas','airtel_money')
  or nullif(trim(coalesce(p_reference,'')),'') is null
 ) then raise exception 'Valid mobile provider and transaction reference are required'; end if;
 if p_method='bank' and (
  coalesce(p_provider,'') not in ('nmb','crdb','nbc')
  or nullif(trim(coalesce(p_reference,'')),'') is null
 ) then raise exception 'Valid bank and transaction reference are required'; end if;
 if length(trim(coalesce(p_reference,'')))>120 then raise exception 'Payment reference is too long'; end if;

 v_hash:=md5(jsonb_build_object(
  'sale_id',p_sale_id,'amount',p_amount,'method',p_method,
  'provider',p_provider,'reference',p_reference
 )::text);
 perform pg_advisory_xact_lock(hashtextextended(p_shop_id::text||p_idempotency_key::text,0));
 select r.payload_hash,r.sale_id into v_existing_hash,v_existing_sale
 from public.sale_balance_payment_requests r
 where r.shop_id=p_shop_id and r.idempotency_key=p_idempotency_key;
 if v_existing_sale is not null then
  if v_existing_hash is distinct from v_hash or v_existing_sale is distinct from p_sale_id then
   raise exception 'Repayment idempotency key was reused with different details';
  end if;
  select greatest(s.total-s.amount_paid,0)::numeric(14,2) into v_balance
  from public.sales s where s.shop_id=p_shop_id and s.id=v_existing_sale;
  return v_balance;
 end if;

 select * into v_sale from public.sales s
 where s.shop_id=p_shop_id and s.id=p_sale_id for update;
 if not found then raise exception 'Sale not found'; end if;
 if v_sale.branch_id is null or not public.has_branch_access(p_shop_id,v_sale.branch_id) then
  raise exception 'Not assigned to the sale branch' using errcode='42501';
 end if;
 if not (
  public.has_shop_role(p_shop_id,array['owner','cashier']::text[])
  or public.has_shop_permission(p_shop_id,'debts.manage')
 ) then
  raise exception 'Debt repayment permission required' using errcode='42501';
 end if;
 if v_sale.customer_id is null then raise exception 'Sale has no registered customer'; end if;
 if v_sale.status in ('voided','refunded') then raise exception 'Voided or refunded sale cannot receive a debt payment'; end if;
 if exists(select 1 from public.branch_daily_closings c
  where c.shop_id=p_shop_id and c.branch_id=v_sale.branch_id
   and c.business_date=(now() at time zone 'Africa/Dar_es_Salaam')::date) then
  raise exception 'BRANCH_DAY_CLOSED: repayment is disabled after daily close';
 end if;
 v_balance:=round(v_sale.total-v_sale.amount_paid,2);
 if p_amount>v_balance then raise exception 'Repayment exceeds outstanding sale balance'; end if;

 update public.sales
 set amount_paid=amount_paid+round(p_amount,2),
     status=case when amount_paid+round(p_amount,2)>=total then 'completed' else 'partially_paid' end
 where id=p_sale_id and shop_id=p_shop_id;

 insert into public.payments(
  shop_id,sale_id,customer_id,method,amount,payment_provider,provider_reference
 ) values (
  p_shop_id,p_sale_id,v_sale.customer_id,p_method,round(p_amount,2),
  case when p_method='cash' then null else p_provider end,
  nullif(trim(coalesce(p_reference,'')),'')
 );

 insert into public.sale_balance_payment_requests(shop_id,idempotency_key,sale_id,payload_hash)
 values(p_shop_id,p_idempotency_key,p_sale_id,v_hash);

 return round(v_balance-p_amount,2);
end;
$$;
revoke all on function public.record_sale_balance_payment(uuid,uuid,uuid,numeric,text,text,text) from public,anon;
grant execute on function public.record_sale_balance_payment(uuid,uuid,uuid,numeric,text,text,text) to authenticated;

comment on function public.record_sale_balance_payment(uuid,uuid,uuid,numeric,text,text,text)
is 'Records an idempotent payment against a POS sale balance, updates the sale status, and writes to the payments ledger atomically.';
