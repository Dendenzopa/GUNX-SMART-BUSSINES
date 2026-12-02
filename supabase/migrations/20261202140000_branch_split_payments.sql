-- Transactional split tender for branch checkout. Electronic methods are recorded as unverified;
-- selecting a provider never claims that money was received or confirmed by the provider.
alter table public.payments
  add column if not exists payment_provider text,
  add column if not exists provider_reference text,
  add column if not exists verification_status text not null default 'unverified';

update public.payments
set verification_status = case when method = 'cash' then 'cash_received' else 'unverified' end
where verification_status is null or verification_status = 'unverified';

alter table public.payments drop constraint if exists payments_provider_method_check;
alter table public.payments add constraint payments_provider_method_check check (
  (method = 'cash' and payment_provider is null)
  or (method = 'mobile_money' and (payment_provider is null or payment_provider in ('mpesa','halopesa','mixx_by_yas','airtel_money')))
  or (method = 'bank' and (payment_provider is null or payment_provider in ('nmb','crdb','nbc')))
  or (method = 'credit' and payment_provider is null)
);
alter table public.payments drop constraint if exists payments_verification_status_check;
alter table public.payments add constraint payments_verification_status_check
  check (verification_status in ('cash_received','unverified','verified','rejected'));
alter table public.payments drop constraint if exists payments_provider_reference_length_check;
alter table public.payments add constraint payments_provider_reference_length_check
  check (provider_reference is null or length(trim(provider_reference)) between 1 and 120);

create or replace function public.set_payment_verification_status()
returns trigger
language plpgsql
set search_path=public,pg_temp
as $$
begin
  if new.method = 'cash' then
    new.payment_provider := null;
    new.provider_reference := nullif(trim(coalesce(new.provider_reference,'')),'');
    new.verification_status := 'cash_received';
  elsif new.method in ('mobile_money','bank') then
    new.verification_status := 'unverified';
    new.payment_provider := nullif(trim(coalesce(new.payment_provider,'')),'');
    new.provider_reference := nullif(trim(coalesce(new.provider_reference,'')),'');
  else
    new.payment_provider := null;
    new.provider_reference := null;
    new.verification_status := 'unverified';
  end if;
  return new;
end;
$$;

drop trigger if exists payments_set_verification_status on public.payments;
create trigger payments_set_verification_status
before insert on public.payments
for each row execute function public.set_payment_verification_status();

create table if not exists public.payment_checkout_requests (
  shop_id uuid not null references public.shops(id) on delete cascade,
  idempotency_key uuid not null,
  branch_id uuid not null,
  sale_id uuid not null references public.sales(id) on delete restrict,
  payload_hash text not null,
  created_at timestamptz not null default now(),
  primary key (shop_id,idempotency_key),
  unique (sale_id)
);
alter table public.payment_checkout_requests enable row level security;
revoke all on public.payment_checkout_requests from public,anon,authenticated;

create or replace function public.checkout_sale_with_payment_splits(
  p_shop_id uuid,
  p_branch_id uuid,
  p_idempotency_key uuid,
  p_items jsonb,
  p_payments jsonb,
  p_customer_id uuid default null,
  p_expected_total numeric default null
)
returns table(sale_id uuid,receipt_number text,sale_total numeric)
language plpgsql
security definer
set search_path=public,pg_temp
as $$
declare
  v_paid numeric(14,2);
  v_sale_id uuid;
  v_receipt text;
  v_total numeric(14,2);
  v_hash text;
  v_existing_hash text;
  v_existing_sale uuid;
  v_method text;
  v_provider text;
  v_amount numeric(14,2);
  v_reference text;
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if p_shop_id is null or p_branch_id is null or p_idempotency_key is null then
    raise exception 'Shop, branch and idempotency key are required';
  end if;
  if jsonb_typeof(p_payments) is distinct from 'array' or jsonb_array_length(p_payments)>8 then
    raise exception 'Payment splits must be an array containing no more than eight entries';
  end if;
  if jsonb_typeof(p_items) is distinct from 'array' or jsonb_array_length(p_items)=0 then
    raise exception 'At least one sale item is required';
  end if;

  v_hash := md5(jsonb_build_object(
    'branch_id',p_branch_id,'items',p_items,'payments',p_payments,
    'customer_id',p_customer_id,'expected_total',p_expected_total
  )::text);

  -- Use the same transaction-scoped lock as the underlying checkout RPC.
  perform pg_advisory_xact_lock(hashtextextended(p_shop_id::text || p_idempotency_key::text,0));
  select r.payload_hash,r.sale_id into v_existing_hash,v_existing_sale
  from public.payment_checkout_requests r
  where r.shop_id=p_shop_id and r.idempotency_key=p_idempotency_key;
  if v_existing_sale is not null then
    if v_existing_hash is distinct from v_hash then
      raise exception 'Idempotency key was reused with different payment details';
    end if;
    return query select s.id,s.receipt_number,s.total from public.sales s where s.id=v_existing_sale;
    return;
  end if;

  if exists (select 1 from public.checkout_requests cr where cr.shop_id=p_shop_id and cr.idempotency_key=p_idempotency_key) then
    raise exception 'Idempotency key was already used by the legacy checkout contract';
  end if;

  if exists (
    select 1 from jsonb_to_recordset(p_payments)
      as x(method text,provider text,amount numeric,reference text)
    where x.method is null or x.method not in ('cash','mobile_money','bank')
       or x.amount is null or x.amount<=0 or x.amount>1000000000
       or round(x.amount,2)<>x.amount
       or (x.method='cash' and nullif(trim(coalesce(x.provider,'')),'') is not null)
       or (x.method='mobile_money' and (coalesce(x.provider,'') not in ('mpesa','halopesa','mixx_by_yas','airtel_money') or nullif(trim(coalesce(x.reference,'')),'') is null))
       or (x.method='bank' and (coalesce(x.provider,'') not in ('nmb','crdb','nbc') or nullif(trim(coalesce(x.reference,'')),'') is null))
       or length(trim(coalesce(x.reference,'')))>120
  ) then
    raise exception 'Invalid payment split, provider or reference';
  end if;

  select coalesce(sum(x.amount),0)::numeric(14,2) into v_paid
  from jsonb_to_recordset(p_payments) as x(method text,provider text,amount numeric,reference text);
  if v_paid<0 then raise exception 'Invalid total paid'; end if;

  -- The established checkout remains the authority for pricing, stock locks,
  -- tenant/role checks, free-plan limits, sale creation and stock ledger updates.
  select r.sale_id,r.receipt_number,r.sale_total
    into v_sale_id,v_receipt,v_total
  from public.checkout_sale_in_branch(
    p_shop_id,p_branch_id,p_idempotency_key,p_items,
    case when v_paid=0 then 'credit' else 'cash' end,
    v_paid,p_customer_id,p_expected_total
  ) r;

  if v_paid<v_total and p_customer_id is null then
    raise exception 'A customer must be selected when any sale balance remains unpaid';
  end if;

  -- Replace the base checkout's single aggregate payment row with the exact
  -- tender lines, all inside the same database transaction.
  delete from public.payments p where p.shop_id=p_shop_id and p.sale_id=v_sale_id;
  for v_method,v_provider,v_amount,v_reference in
    select x.method,x.provider,x.amount,x.reference
    from jsonb_to_recordset(p_payments)
      as x(method text,provider text,amount numeric,reference text)
  loop
    insert into public.payments(
      shop_id,sale_id,customer_id,method,amount,payment_provider,provider_reference
    ) values (
      p_shop_id,v_sale_id,p_customer_id,v_method,v_amount,
      case when v_method='cash' then null else v_provider end,
      nullif(trim(coalesce(v_reference,'')),'')
    );
  end loop;

  insert into public.payment_checkout_requests(shop_id,idempotency_key,branch_id,sale_id,payload_hash)
  values(p_shop_id,p_idempotency_key,p_branch_id,v_sale_id,v_hash);

  return query select v_sale_id,v_receipt,v_total;
end;
$$;

revoke all on function public.checkout_sale_with_payment_splits(uuid,uuid,uuid,jsonb,jsonb,uuid,numeric) from public,anon;
grant execute on function public.checkout_sale_with_payment_splits(uuid,uuid,uuid,jsonb,jsonb,uuid,numeric) to authenticated;

comment on function public.checkout_sale_with_payment_splits(uuid,uuid,uuid,jsonb,jsonb,uuid,numeric)
is 'Performs branch checkout once and records split cash/mobile/bank tenders atomically. Mobile and bank entries remain unverified until separately confirmed.';
