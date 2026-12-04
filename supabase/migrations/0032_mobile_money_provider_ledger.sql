-- GUNX SMART BUSINESS: preserve the exact mobile-money provider in financial ledgers.
-- Keep the established method='mobile_money' value for backward compatibility;
-- provider columns distinguish M-Pesa, Airtel Money, Tigo Pesa and HaloPesa.

alter table public.payments
  add column if not exists provider text
  check (provider is null or provider in ('mpesa','airtel_money','tigo_pesa','halopesa'));
alter table public.debt_payments
  add column if not exists provider text
  check (provider is null or provider in ('mpesa','airtel_money','tigo_pesa','halopesa'));
alter table public.sale_refunds
  add column if not exists refund_provider text
  check (refund_provider is null or refund_provider in ('mpesa','airtel_money','tigo_pesa','halopesa'));
alter table public.expenses
  add column if not exists payment_provider text
  check (payment_provider is null or payment_provider in ('mpesa','airtel_money','tigo_pesa','halopesa'));

-- A provider is meaningful only when the generic payment method is mobile_money.
alter table public.payments drop constraint if exists payments_provider_method_check;
alter table public.payments add constraint payments_provider_method_check
  check (provider is null or method = 'mobile_money');
alter table public.debt_payments drop constraint if exists debt_payments_provider_method_check;
alter table public.debt_payments add constraint debt_payments_provider_method_check
  check (provider is null or method = 'mobile_money');
alter table public.sale_refunds drop constraint if exists sale_refunds_provider_method_check;
alter table public.sale_refunds add constraint sale_refunds_provider_method_check
  check (refund_provider is null or refund_method = 'mobile_money');
alter table public.expenses drop constraint if exists expenses_provider_method_check;
alter table public.expenses add constraint expenses_provider_method_check
  check (payment_provider is null or payment_method = 'mobile_money');

create or replace function public.checkout_sale_in_branch_with_provider(
  p_shop_id uuid,
  p_branch_id uuid,
  p_idempotency_key uuid,
  p_items jsonb,
  p_payment_method text default 'cash',
  p_amount_paid numeric default null,
  p_customer_id uuid default null,
  p_expected_total numeric default null,
  p_payment_provider text default null
)
returns table(sale_id uuid, receipt_number text, sale_total numeric)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_sale_id uuid;
  v_receipt text;
  v_total numeric;
  v_existing_provider text;
  v_existing_method text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_idempotency_key is null then raise exception 'Checkout idempotency key required'; end if;
  if not public.has_shop_role(p_shop_id,array['owner','manager','cashier'])
     or not public.has_branch_access(p_shop_id,p_branch_id) then
    raise exception 'Not permitted to checkout in this branch';
  end if;
  if p_payment_method = 'mobile_money' then
    if p_payment_provider is null or p_payment_provider not in ('mpesa','airtel_money','tigo_pesa','halopesa') then
      raise exception 'Choose a supported mobile-money provider';
    end if;
  elsif p_payment_provider is not null then
    raise exception 'Provider can only be set for mobile-money payments';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(
    p_shop_id::text || ':provider-checkout:' || p_idempotency_key::text, 0
  ));

  select s.id, s.receipt_number, s.total, pay.provider, pay.method
    into v_sale_id, v_receipt, v_total, v_existing_provider, v_existing_method
  from public.checkout_requests cr
  join public.sales s on s.id = cr.sale_id
  left join lateral (
    select payment.method, payment.provider
    from public.payments payment
    where payment.sale_id = s.id
    order by payment.received_at desc, payment.id desc
    limit 1
  ) pay on true
  where cr.shop_id = p_shop_id and cr.idempotency_key = p_idempotency_key;

  if v_sale_id is not null then
    if v_existing_method is not null and v_existing_method is distinct from p_payment_method then
      raise exception 'PAYMENT_METHOD_IDEMPOTENCY_MISMATCH: Retry must use the original payment method';
    end if;
    if v_existing_provider is distinct from p_payment_provider then
      raise exception 'PAYMENT_PROVIDER_IDEMPOTENCY_MISMATCH: Retry must use the original provider';
    end if;
    return query select v_sale_id, v_receipt, v_total;
    return;
  end if;

  select result.sale_id, result.receipt_number, result.sale_total
    into v_sale_id, v_receipt, v_total
  from public.checkout_sale_in_branch(
    p_shop_id,p_branch_id,p_idempotency_key,p_items,p_payment_method,
    p_amount_paid,p_customer_id,p_expected_total
  ) result;

  if v_sale_id is null then raise exception 'Branch checkout did not return a sale'; end if;
  if p_payment_method = 'mobile_money' then
    update public.payments set provider = p_payment_provider
    where sale_id = v_sale_id and shop_id = p_shop_id and method = 'mobile_money';
  end if;
  return query select v_sale_id, v_receipt, v_total;
end;
$$;
revoke all on function public.checkout_sale_in_branch_with_provider(uuid,uuid,uuid,jsonb,text,numeric,uuid,numeric,text) from public, anon;
grant execute on function public.checkout_sale_in_branch_with_provider(uuid,uuid,uuid,jsonb,text,numeric,uuid,numeric,text) to authenticated;

-- A stable key makes retries safe even when the client times out after commit.
alter table public.debt_payments
  add column if not exists idempotency_key uuid;
create unique index if not exists debt_payments_shop_idempotency_key_uidx
  on public.debt_payments(shop_id,idempotency_key)
  where idempotency_key is not null;

create or replace function public.record_debt_payment_in_branch_with_provider(
  p_branch_id uuid,
  p_debt_id uuid,
  p_amount numeric,
  p_method text default 'cash',
  p_note text default null,
  p_idempotency_key uuid default null,
  p_provider text default null
)
returns numeric
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_shop_id uuid;
  v_balance numeric(14,2);
  v_existing_amount numeric(14,2);
  v_existing_method text;
  v_existing_provider text;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_idempotency_key is null then raise exception 'Debt payment idempotency key required'; end if;
  if p_amount is null or p_amount <= 0 then raise exception 'Payment amount must be positive'; end if;
  if p_method not in ('cash','mobile_money','bank') then raise exception 'Unsupported payment method'; end if;
  if p_method = 'mobile_money' then
    if p_provider is null or p_provider not in ('mpesa','airtel_money','tigo_pesa','halopesa') then
      raise exception 'Choose a supported mobile-money provider';
    end if;
  elsif p_provider is not null then
    raise exception 'Provider can only be set for mobile-money payments';
  end if;
  if not public.has_branch_access((select d.shop_id from public.debts d where d.id=p_debt_id),p_branch_id) then
    raise exception 'Not permitted to record debt payment in this branch';
  end if;

  select d.shop_id into v_shop_id
  from public.debts d
  where d.id = p_debt_id and d.branch_id = p_branch_id
  for update;
  if not found then raise exception 'Debt not found in selected branch'; end if;
  if not public.has_shop_role(v_shop_id,array['owner','manager','cashier']) then
    raise exception 'Not permitted to record debt payment';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(
    v_shop_id::text || ':provider-debt-payment:' || p_idempotency_key::text, 0
  ));

  select dp.amount,dp.method,dp.provider into
    v_existing_amount,v_existing_method,v_existing_provider
  from public.debt_payments dp
  where dp.shop_id=v_shop_id and dp.idempotency_key=p_idempotency_key;

  if found then
    if v_existing_amount is distinct from round(p_amount,2)
       or v_existing_method is distinct from p_method
       or v_existing_provider is distinct from p_provider then
      raise exception 'DEBT_PAYMENT_IDEMPOTENCY_MISMATCH: Retry must use the original amount and payment details';
    end if;
    select d.balance into v_balance from public.debts d
    where d.id=p_debt_id and d.shop_id=v_shop_id;
    return v_balance;
  end if;

  select d.balance into v_balance
  from public.debts d
  where d.id=p_debt_id and d.shop_id=v_shop_id;
  if round(p_amount,2)>v_balance then raise exception 'Payment exceeds outstanding balance'; end if;

  v_balance := v_balance - round(p_amount,2);
  insert into public.debt_payments(
    shop_id,debt_id,amount,method,note,received_by,provider,idempotency_key
  ) values (
    v_shop_id,p_debt_id,round(p_amount,2),p_method,
    nullif(trim(coalesce(p_note,'')),''),auth.uid(),p_provider,p_idempotency_key
  );
  update public.debts set balance=v_balance where id=p_debt_id and shop_id=v_shop_id;
  return v_balance;
end;
$$;
revoke all on function public.record_debt_payment_in_branch_with_provider(uuid,uuid,numeric,text,text,uuid,text) from public, anon;
grant execute on function public.record_debt_payment_in_branch_with_provider(uuid,uuid,numeric,text,text,uuid,text) to authenticated;

create or replace function public.refund_sale_in_branch_with_provider(
  p_shop_id uuid,
  p_branch_id uuid,
  p_sale_id uuid,
  p_idempotency_key uuid,
  p_items jsonb,
  p_reason text,
  p_refund_method text default 'cash',
  p_refund_provider text default null
)
returns table(refund_id uuid, refund_total numeric)
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_refund_id uuid;
  v_total numeric;
  v_existing_provider text;
  v_existing_method text;
  v_sale_branch uuid;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_idempotency_key is null then raise exception 'Refund idempotency key required'; end if;
  if not public.has_shop_role(p_shop_id,array['owner','manager'])
     or not public.has_branch_access(p_shop_id,p_branch_id) then
    raise exception 'Not permitted to refund in this branch';
  end if;
  select s.branch_id into v_sale_branch from public.sales s
  where s.id=p_sale_id and s.shop_id=p_shop_id;
  if not found or v_sale_branch is distinct from p_branch_id then
    raise exception 'Sale does not belong to the selected branch';
  end if;
  if p_refund_method = 'mobile_money' then
    if p_refund_provider is null or p_refund_provider not in ('mpesa','airtel_money','tigo_pesa','halopesa') then
      raise exception 'Choose a supported mobile-money refund provider';
    end if;
  elsif p_refund_provider is not null then
    raise exception 'Provider can only be set for mobile-money refunds';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(
    p_shop_id::text || ':provider-refund:' || p_idempotency_key::text, 0
  ));
  select r.id,r.refund_total,r.refund_provider,r.refund_method
    into v_refund_id,v_total,v_existing_provider,v_existing_method
  from public.sale_refunds r
  where r.shop_id=p_shop_id and r.idempotency_key=p_idempotency_key;
  if v_refund_id is not null then
    if v_existing_method is distinct from p_refund_method then
      raise exception 'REFUND_METHOD_IDEMPOTENCY_MISMATCH: Retry must use the original refund method';
    end if;
    if v_existing_provider is distinct from p_refund_provider then
      raise exception 'REFUND_PROVIDER_IDEMPOTENCY_MISMATCH: Retry must use the original provider';
    end if;
    return query select v_refund_id,v_total;
    return;
  end if;

  select result.refund_id,result.refund_total
    into v_refund_id,v_total
  from public.refund_sale_in_branch(
    p_shop_id,p_branch_id,p_sale_id,p_idempotency_key,p_items,p_reason,p_refund_method
  ) result;

  if p_refund_method='mobile_money' then
    update public.sale_refunds set refund_provider=p_refund_provider
    where id=v_refund_id and shop_id=p_shop_id;
  end if;
  return query select v_refund_id,v_total;
end;
$$;
revoke all on function public.refund_sale_in_branch_with_provider(uuid,uuid,uuid,uuid,jsonb,text,text,text) from public, anon;
grant execute on function public.refund_sale_in_branch_with_provider(uuid,uuid,uuid,uuid,jsonb,text,text,text) to authenticated;


-- Require updated clients to use provider-aware entry points. The SECURITY
-- DEFINER wrappers above can still call these legacy branch functions internally.
revoke all on function public.checkout_sale_in_branch(uuid,uuid,uuid,jsonb,text,numeric,uuid,numeric)
  from public, anon, authenticated;
revoke all on function public.record_debt_payment_in_branch(uuid,uuid,numeric,text,text)
  from public, anon, authenticated;
revoke all on function public.refund_sale_in_branch(uuid,uuid,uuid,uuid,jsonb,text,text)
  from public, anon, authenticated;

comment on column public.payments.provider is 'Exact mobile-money provider when method is mobile_money.';
comment on column public.debt_payments.provider is 'Exact mobile-money provider when method is mobile_money.';
comment on column public.sale_refunds.refund_provider is 'Exact mobile-money provider used for the refund.';
comment on column public.expenses.payment_provider is 'Exact mobile-money provider used to pay the expense.';
