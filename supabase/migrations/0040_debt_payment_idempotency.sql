-- GUNX SMART BUSINESS: make branch debt repayments safe to retry after timeouts.
-- This is a forward-only migration so installations that already applied 0032
-- receive the idempotency protection without editing migration history.

alter table public.debt_payments
  add column if not exists idempotency_key uuid;

create unique index if not exists debt_payments_shop_idempotency_key_uidx
  on public.debt_payments(shop_id,idempotency_key)
  where idempotency_key is not null;

-- The older provider-aware overload did not accept an idempotency key.
-- Revoke it so updated clients cannot accidentally bypass the safe entry point.
revoke all on function public.record_debt_payment_in_branch_with_provider(uuid,uuid,numeric,text,text,text)
  from public, anon, authenticated;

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
  v_existing_debt_id uuid;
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

  select d.shop_id into v_shop_id
  from public.debts d
  where d.id = p_debt_id and d.branch_id = p_branch_id
  for update;
  if not found then raise exception 'Debt not found in selected branch'; end if;
  if not public.has_shop_role(v_shop_id,array['owner','manager','cashier'])
     or not public.has_branch_access(v_shop_id,p_branch_id) then
    raise exception 'Not permitted to record debt payment in this branch';
  end if;

  perform pg_advisory_xact_lock(hashtextextended(
    v_shop_id::text || ':provider-debt-payment:' || p_idempotency_key::text, 0
  ));

  select dp.debt_id,dp.amount,dp.method,dp.provider
    into v_existing_debt_id,v_existing_amount,v_existing_method,v_existing_provider
  from public.debt_payments dp
  where dp.shop_id=v_shop_id and dp.idempotency_key=p_idempotency_key;

  if found then
    if v_existing_debt_id is distinct from p_debt_id
       or v_existing_amount is distinct from round(p_amount,2)
       or v_existing_method is distinct from p_method
       or v_existing_provider is distinct from p_provider then
      raise exception 'DEBT_PAYMENT_IDEMPOTENCY_MISMATCH: Retry must use the original debt, amount and payment details';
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

revoke all on function public.record_debt_payment_in_branch_with_provider(uuid,uuid,numeric,text,text,uuid,text)
  from public, anon;
grant execute on function public.record_debt_payment_in_branch_with_provider(uuid,uuid,numeric,text,text,uuid,text)
  to authenticated;

comment on column public.debt_payments.idempotency_key is
  'Stable client-generated key preventing duplicate debt repayment records on retries.';
