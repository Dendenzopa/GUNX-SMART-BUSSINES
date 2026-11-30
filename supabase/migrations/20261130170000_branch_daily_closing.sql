-- GUNX SMART BUSINESS: branch-scoped expenses, daily closing and daily summaries.
alter table public.expenses add column if not exists branch_id uuid;
alter table public.expenses add column if not exists payment_method text not null default 'cash';
alter table public.expenses add constraint expenses_payment_method_check
  check(payment_method in ('cash','mobile_money','bank'));
alter table public.expenses add constraint expenses_branch_fk
  foreign key(shop_id,branch_id) references public.branches(shop_id,id) on delete restrict;
update public.expenses e
set branch_id=b.id
from public.branches b
where b.shop_id=e.shop_id and b.is_primary and e.branch_id is null;
create index if not exists expenses_shop_branch_date_idx on public.expenses(shop_id,branch_id,expense_date desc);

-- Attribute manual debts and their repayments to a branch.
alter table public.debts add column if not exists branch_id uuid;
alter table public.debts drop constraint if exists debts_branch_fk;
alter table public.debts add constraint debts_branch_fk
 foreign key(shop_id,branch_id) references public.branches(shop_id,id) on delete restrict;
update public.debts d set branch_id=b.id
from public.branches b where b.shop_id=d.shop_id and b.is_primary and d.branch_id is null;
create or replace function public.assign_debt_primary_branch()
returns trigger language plpgsql security definer set search_path=public,pg_temp
as $assign_debt_primary$
begin
 if new.branch_id is null then
  select b.id into new.branch_id from public.branches b
  where b.shop_id=new.shop_id and b.is_primary and b.active;
 end if;
 if new.branch_id is null then raise exception 'A primary branch is required for every debt'; end if;
 return new;
end;
$assign_debt_primary$;
revoke all on function public.assign_debt_primary_branch() from public,anon,authenticated;
drop trigger if exists debts_assign_primary_branch on public.debts;
create trigger debts_assign_primary_branch before insert on public.debts
for each row execute function public.assign_debt_primary_branch();

alter table public.debts alter column branch_id set not null;
create index if not exists debts_shop_branch_created_idx
 on public.debts(shop_id,branch_id,created_at desc);

drop policy if exists debts_role_select on public.debts;
create policy debts_role_select on public.debts
for select to authenticated using(
 (public.has_shop_role(shop_id,array['owner','cashier']::text[])
  or public.has_shop_permission(shop_id,'debts.manage'))
 and public.has_branch_access(shop_id,branch_id)
);

drop policy if exists debt_payments_role_select on public.debt_payments;
create policy debt_payments_role_select on public.debt_payments
for select to authenticated using(
 (public.has_shop_role(shop_id,array['owner','cashier']::text[])
  or public.has_shop_permission(shop_id,'debts.manage'))
 and exists(select 1 from public.debts d
  where d.shop_id=debt_payments.shop_id and d.id=debt_payments.debt_id
   and public.has_branch_access(d.shop_id,d.branch_id))
);

create or replace function public.create_branch_manual_debt(
 p_shop_id uuid,p_branch_id uuid,p_customer_name text,p_amount numeric,p_description text default null
)
returns uuid language plpgsql security definer set search_path=public,pg_temp
as $create_branch_debt$
declare v_debt_id uuid;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if not public.has_branch_access(p_shop_id,p_branch_id) then
  raise exception 'Not assigned to this branch' using errcode='42501';
 end if;
 if exists(select 1 from public.branch_daily_closings c
  where c.shop_id=p_shop_id and c.branch_id=p_branch_id
   and c.business_date=(now() at time zone 'Africa/Dar_es_Salaam')::date) then
  raise exception 'Branch day is already closed';
 end if;
 if not (public.has_shop_role(p_shop_id,array['owner','cashier']::text[])
   or public.has_shop_permission(p_shop_id,'debts.manage')) then
  raise exception 'Not permitted to create debt' using errcode='42501';
 end if;
 v_debt_id:=public.create_manual_debt(p_shop_id,p_customer_name,p_amount,p_description);
 update public.debts set branch_id=p_branch_id where shop_id=p_shop_id and id=v_debt_id;
 if not found then raise exception 'Debt could not be attributed to the selected branch'; end if;
 return v_debt_id;
end;
$create_branch_debt$;
revoke all on function public.create_branch_manual_debt(uuid,uuid,text,numeric,text) from public,anon;
grant execute on function public.create_branch_manual_debt(uuid,uuid,text,numeric,text) to authenticated;

create or replace function public.record_branch_debt_payment(
 p_debt_id uuid,p_amount numeric,p_method text default 'cash',p_note text default null
)
returns numeric language plpgsql security definer set search_path=public,pg_temp
as $record_branch_debt_payment$
declare v_shop_id uuid;v_branch_id uuid;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select shop_id,branch_id into v_shop_id,v_branch_id from public.debts where id=p_debt_id for update;
 if not found then raise exception 'Debt not found'; end if;
 if not public.has_branch_access(v_shop_id,v_branch_id) then
  raise exception 'Not assigned to the debt branch' using errcode='42501';
 end if;
 if exists(select 1 from public.branch_daily_closings c
  where c.shop_id=v_shop_id and c.branch_id=v_branch_id
   and c.business_date=(now() at time zone 'Africa/Dar_es_Salaam')::date) then
  raise exception 'Branch day is already closed';
 end if;
 return public.record_debt_payment(p_debt_id,p_amount,p_method,p_note);
end;
$record_branch_debt_payment$;
revoke all on function public.record_branch_debt_payment(uuid,numeric,text,text) from public,anon;
grant execute on function public.record_branch_debt_payment(uuid,numeric,text,text) to authenticated;
-- Legacy shop-wide debt RPCs must not bypass branch access checks.
revoke all on function public.create_manual_debt(uuid,text,numeric,text) from public,anon,authenticated;
revoke all on function public.record_debt_payment(uuid,numeric,text,text) from public,anon,authenticated;



create table if not exists public.branch_daily_closings (
 id uuid primary key default gen_random_uuid(),
 shop_id uuid not null references public.shops(id) on delete cascade,
 branch_id uuid not null,
 business_date date not null,
 idempotency_key uuid not null,
 opening_cash numeric(14,2) not null check(opening_cash>=0),
 counted_cash numeric(14,2) not null check(counted_cash>=0),
 expected_cash numeric(14,2) not null,
 cash_difference numeric(14,2) not null,
 gross_sales numeric(14,2) not null default 0,
 refund_total numeric(14,2) not null default 0,
 net_sales numeric(14,2) not null default 0,
 cash_received numeric(14,2) not null default 0,
 mobile_money_received numeric(14,2) not null default 0,
 bank_received numeric(14,2) not null default 0,
 credit_outstanding numeric(14,2) not null default 0,
 cash_refunds numeric(14,2) not null default 0,
 mobile_money_refunds numeric(14,2) not null default 0,
 bank_refunds numeric(14,2) not null default 0,
 cash_expenses numeric(14,2) not null default 0,
 other_expenses numeric(14,2) not null default 0,
 expense_total numeric(14,2) not null default 0,
 sale_count bigint not null default 0,
 closed_by uuid not null references auth.users(id),
 closed_at timestamptz not null default now(),
 constraint branch_daily_closings_shop_branch_date_unique unique(shop_id,branch_id,business_date),
 constraint branch_daily_closings_shop_id_unique unique(shop_id,id),
 constraint branch_daily_closings_idempotency_unique unique(shop_id,idempotency_key),
 foreign key(shop_id,branch_id) references public.branches(shop_id,id) on delete restrict
);
create index if not exists branch_daily_closings_branch_date_idx
 on public.branch_daily_closings(shop_id,branch_id,business_date desc);
alter table public.branch_daily_closings enable row level security;
drop policy if exists branch_daily_closings_branch_read on public.branch_daily_closings;
create policy branch_daily_closings_branch_read on public.branch_daily_closings
for select to authenticated
using(public.has_branch_access(shop_id,branch_id)
  and (public.has_shop_role(shop_id,array['owner']::text[]) or public.has_shop_permission(shop_id,'reports.view')));
revoke all on public.branch_daily_closings from anon,authenticated;
grant select on public.branch_daily_closings to authenticated;

-- A single trusted aggregate is shared by live summary and the immutable close snapshot.
create or replace function public.calculate_branch_daily_totals(
 p_shop_id uuid,p_branch_id uuid,p_business_date date
)
returns table(
 gross_sales numeric, sale_count bigint, refund_total numeric,
 cash_received numeric,mobile_money_received numeric,bank_received numeric,
 credit_outstanding numeric,cash_refunds numeric,mobile_money_refunds numeric,bank_refunds numeric,
 cash_expenses numeric,other_expenses numeric,expense_total numeric
)
language sql stable security definer
set search_path=public,pg_temp
as $$
 select
  coalesce((select sum(s.total) from public.sales s
    where s.shop_id=p_shop_id and s.branch_id=p_branch_id and s.status<>'voided'
      and (s.created_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0),
  coalesce((select count(*) from public.sales s
    where s.shop_id=p_shop_id and s.branch_id=p_branch_id and s.status<>'voided'
      and (s.created_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0),
  coalesce((select sum(r.refund_total) from public.sale_refunds r
    join public.sales s on s.id=r.sale_id and s.shop_id=r.shop_id
    where r.shop_id=p_shop_id and s.branch_id=p_branch_id
      and (r.created_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0),
  coalesce((select sum(p.amount) from public.payments p
    join public.sales s on s.id=p.sale_id and s.shop_id=p.shop_id
    where p.shop_id=p_shop_id and s.branch_id=p_branch_id and p.method='cash'
      and (p.received_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0)
  + coalesce((select sum(dp.amount) from public.debt_payments dp
    join public.debts d on d.id=dp.debt_id and d.shop_id=dp.shop_id
    where dp.shop_id=p_shop_id and d.branch_id=p_branch_id and dp.method='cash'
      and (dp.received_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0),
  coalesce((select sum(p.amount) from public.payments p
    join public.sales s on s.id=p.sale_id and s.shop_id=p.shop_id
    where p.shop_id=p_shop_id and s.branch_id=p_branch_id and p.method='mobile_money'
      and (p.received_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0)
  + coalesce((select sum(dp.amount) from public.debt_payments dp
    join public.debts d on d.id=dp.debt_id and d.shop_id=dp.shop_id
    where dp.shop_id=p_shop_id and d.branch_id=p_branch_id and dp.method='mobile_money'
      and (dp.received_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0),
  coalesce((select sum(p.amount) from public.payments p
    join public.sales s on s.id=p.sale_id and s.shop_id=p.shop_id
    where p.shop_id=p_shop_id and s.branch_id=p_branch_id and p.method='bank'
      and (p.received_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0)
  + coalesce((select sum(dp.amount) from public.debt_payments dp
    join public.debts d on d.id=dp.debt_id and d.shop_id=dp.shop_id
    where dp.shop_id=p_shop_id and d.branch_id=p_branch_id and dp.method='bank'
      and (dp.received_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0),
  coalesce((select sum(greatest(s.total-s.amount_paid,0)) from public.sales s
    where s.shop_id=p_shop_id and s.branch_id=p_branch_id and s.status not in ('voided','refunded')
      and (s.created_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0)
  + coalesce((select sum(d.balance) from public.debts d
    where d.shop_id=p_shop_id and d.branch_id=p_branch_id
      and (d.created_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0),
  coalesce((select sum(r.refund_total) from public.sale_refunds r
    join public.sales s on s.id=r.sale_id and s.shop_id=r.shop_id
    where r.shop_id=p_shop_id and s.branch_id=p_branch_id and r.refund_method='cash'
      and (r.created_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0),
  coalesce((select sum(r.refund_total) from public.sale_refunds r
    join public.sales s on s.id=r.sale_id and s.shop_id=r.shop_id
    where r.shop_id=p_shop_id and s.branch_id=p_branch_id and r.refund_method='mobile_money'
      and (r.created_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0),
  coalesce((select sum(r.refund_total) from public.sale_refunds r
    join public.sales s on s.id=r.sale_id and s.shop_id=r.shop_id
    where r.shop_id=p_shop_id and s.branch_id=p_branch_id and r.refund_method='bank'
      and (r.created_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0),
  coalesce((select sum(e.amount) from public.expenses e
    where e.shop_id=p_shop_id and e.branch_id=p_branch_id and e.payment_method='cash'
      and e.expense_date=p_business_date),0),
  coalesce((select sum(e.amount) from public.expenses e
    where e.shop_id=p_shop_id and e.branch_id=p_branch_id and e.payment_method<>'cash'
      and e.expense_date=p_business_date),0),
  coalesce((select sum(e.amount) from public.expenses e
    where e.shop_id=p_shop_id and e.branch_id=p_branch_id and e.expense_date=p_business_date),0);
$$;
revoke all on function public.calculate_branch_daily_totals(uuid,uuid,date) from public,anon,authenticated;

create or replace function public.create_branch_expense(
 p_shop_id uuid,p_branch_id uuid,p_description text,p_category text,p_amount numeric,
 p_payment_method text default 'cash',p_note text default null,p_expense_date date default null
)
returns uuid
language plpgsql security definer
set search_path=public,pg_temp
as $$
declare v_user uuid:=auth.uid();v_date date:=(now() at time zone 'Africa/Dar_es_Salaam')::date;v_id uuid;
begin
 if v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if p_amount is null or p_amount<=0 or p_amount>1000000000 then raise exception 'Invalid expense amount'; end if;
 if p_description is null or length(trim(p_description))<2 or length(trim(p_description))>180 then raise exception 'Expense description is required'; end if;
 if p_payment_method not in ('cash','mobile_money','bank') then raise exception 'Unsupported expense payment method'; end if;
 if p_expense_date is not null and p_expense_date<>v_date then raise exception 'Only current business-day expenses can be added; historical corrections require audited support'; end if;
 if not (public.has_shop_role(p_shop_id,array['owner']::text[]) or public.has_shop_permission(p_shop_id,'expenses.manage')) then
  raise exception 'Expense permission required' using errcode='42501';
 end if;
 perform 1 from public.branches b where b.shop_id=p_shop_id and b.id=p_branch_id and b.active for update;
 if not found then raise exception 'Branch not found or inactive'; end if;
 if not public.has_branch_access(p_shop_id,p_branch_id) then raise exception 'Not assigned to this branch' using errcode='42501'; end if;
 if exists(select 1 from public.branch_daily_closings c where c.shop_id=p_shop_id and c.branch_id=p_branch_id and c.business_date=v_date) then
  raise exception 'BRANCH_DAY_CLOSED: expenses cannot be added after daily close';
 end if;
 insert into public.expenses(shop_id,branch_id,description,category,amount,payment_method,expense_date,note,created_by)
 values(p_shop_id,p_branch_id,trim(p_description),coalesce(nullif(trim(p_category),''),'General'),p_amount,p_payment_method,v_date,left(nullif(trim(p_note),''),500),v_user)
 returning id into v_id;
 return v_id;
end;
$$;
revoke all on function public.create_branch_expense(uuid,uuid,text,text,numeric,text,text,date) from public,anon;
grant execute on function public.create_branch_expense(uuid,uuid,text,text,numeric,text,text,date) to authenticated;

create or replace function public.close_branch_day(
 p_shop_id uuid,p_branch_id uuid,p_opening_cash numeric,p_counted_cash numeric,p_idempotency_key uuid
)
returns uuid
language plpgsql security definer
set search_path=public,pg_temp
as $$
declare
 v_user uuid:=auth.uid();v_date date:=(now() at time zone 'Africa/Dar_es_Salaam')::date;
 v_existing uuid;v_existing_key uuid;v_existing_opening numeric(14,2);v_existing_counted numeric(14,2);v_totals record;v_expected numeric(14,2);v_id uuid;
begin
 if v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if p_opening_cash is null or p_opening_cash<0 or p_counted_cash is null or p_counted_cash<0 then raise exception 'Opening and counted cash must be non-negative'; end if;
 if p_idempotency_key is null then raise exception 'Idempotency key required'; end if;
 if not (public.has_shop_role(p_shop_id,array['owner']::text[]) or public.has_shop_permission(p_shop_id,'reports.view')) then
  raise exception 'Daily close permission required' using errcode='42501';
 end if;
 perform 1 from public.branches b where b.shop_id=p_shop_id and b.id=p_branch_id and b.active for update;
 if not found then raise exception 'Branch not found or inactive'; end if;
 if not public.has_branch_access(p_shop_id,p_branch_id) then raise exception 'Not assigned to this branch' using errcode='42501'; end if;
 select id,idempotency_key,opening_cash,counted_cash into v_existing,v_existing_key,v_existing_opening,v_existing_counted from public.branch_daily_closings
 where shop_id=p_shop_id and branch_id=p_branch_id and business_date=v_date for update;
 if v_existing is not null then
  if v_existing_key=p_idempotency_key then
   if v_existing_opening=p_opening_cash and v_existing_counted=p_counted_cash then return v_existing; end if;
   raise exception 'Idempotency key was reused with different cash counts';
  end if;
  raise exception 'BRANCH_DAY_ALREADY_CLOSED: this branch has already been closed for today';
 end if;
 select * into v_totals from public.calculate_branch_daily_totals(p_shop_id,p_branch_id,v_date);
 v_expected:=p_opening_cash+v_totals.cash_received-v_totals.cash_refunds-v_totals.cash_expenses;
 insert into public.branch_daily_closings(
  shop_id,branch_id,business_date,idempotency_key,opening_cash,counted_cash,expected_cash,cash_difference,
  gross_sales,refund_total,net_sales,cash_received,mobile_money_received,bank_received,credit_outstanding,
  cash_refunds,mobile_money_refunds,bank_refunds,cash_expenses,other_expenses,expense_total,sale_count,closed_by
 ) values(
  p_shop_id,p_branch_id,v_date,p_idempotency_key,p_opening_cash,p_counted_cash,v_expected,p_counted_cash-v_expected,
  v_totals.gross_sales,v_totals.refund_total,v_totals.gross_sales-v_totals.refund_total,
  v_totals.cash_received,v_totals.mobile_money_received,v_totals.bank_received,v_totals.credit_outstanding,
  v_totals.cash_refunds,v_totals.mobile_money_refunds,v_totals.bank_refunds,
  v_totals.cash_expenses,v_totals.other_expenses,v_totals.expense_total,v_totals.sale_count,v_user
 ) returning id into v_id;
 return v_id;
end;
$$;
revoke all on function public.close_branch_day(uuid,uuid,numeric,numeric,uuid) from public,anon;
grant execute on function public.close_branch_day(uuid,uuid,numeric,numeric,uuid) to authenticated;

create or replace function public.get_branch_daily_summary(p_shop_id uuid,p_branch_id uuid,p_business_date date default null)
returns jsonb
language plpgsql security definer
set search_path=public,pg_temp
as $$
declare v_date date:=coalesce(p_business_date,(now() at time zone 'Africa/Dar_es_Salaam')::date);v_totals record;v_close public.branch_daily_closings%rowtype;
begin
 if auth.uid() is null or not public.has_branch_access(p_shop_id,p_branch_id)
   or not (public.has_shop_role(p_shop_id,array['owner']::text[]) or public.has_shop_permission(p_shop_id,'reports.view')) then
  raise exception 'Not authorized for this branch report' using errcode='42501';
 end if;
 select * into v_close from public.branch_daily_closings
 where shop_id=p_shop_id and branch_id=p_branch_id and business_date=v_date;
 if found then
  return jsonb_build_object('is_closed',true,'business_date',v_close.business_date,'gross_sales',v_close.gross_sales,
   'refund_total',v_close.refund_total,'net_sales',v_close.net_sales,'cash_received',v_close.cash_received,
   'mobile_money_received',v_close.mobile_money_received,'bank_received',v_close.bank_received,
   'credit_outstanding',v_close.credit_outstanding,'cash_expenses',v_close.cash_expenses,
   'other_expenses',v_close.other_expenses,'expense_total',v_close.expense_total,
   'opening_cash',v_close.opening_cash,'expected_cash',v_close.expected_cash,
   'counted_cash',v_close.counted_cash,'cash_difference',v_close.cash_difference,'sale_count',v_close.sale_count,
   'closed_at',v_close.closed_at);
 end if;
 select * into v_totals from public.calculate_branch_daily_totals(p_shop_id,p_branch_id,v_date);
 return jsonb_build_object('is_closed',false,'business_date',v_date,'gross_sales',v_totals.gross_sales,
  'refund_total',v_totals.refund_total,'net_sales',v_totals.gross_sales-v_totals.refund_total,
  'cash_received',v_totals.cash_received,'mobile_money_received',v_totals.mobile_money_received,
  'bank_received',v_totals.bank_received,'credit_outstanding',v_totals.credit_outstanding,
  'cash_refunds',v_totals.cash_refunds,'cash_expenses',v_totals.cash_expenses,
  'other_expenses',v_totals.other_expenses,'expense_total',v_totals.expense_total,
  'sale_count',v_totals.sale_count);
end;
$$;
revoke all on function public.get_branch_daily_summary(uuid,uuid,date) from public,anon;
grant execute on function public.get_branch_daily_summary(uuid,uuid,date) to authenticated;

-- Prevent branch-wide expense writes that omit branch attribution or bypass a close.
drop policy if exists expenses_role_select on public.expenses;
create policy expenses_role_select on public.expenses for select to authenticated
using(public.has_shop_role(shop_id,array['owner']::text[])
 or (branch_id is not null and public.has_branch_access(shop_id,branch_id) and public.has_shop_permission(shop_id,'expenses.manage')));
drop policy if exists expenses_role_insert on public.expenses;
revoke insert on public.expenses from anon,authenticated;
drop policy if exists expenses_role_update on public.expenses;
create policy expenses_role_update on public.expenses for update to authenticated
using(public.has_shop_role(shop_id,array['owner']::text[])
 or (branch_id is not null and public.has_branch_access(shop_id,branch_id) and public.has_shop_permission(shop_id,'expenses.manage')))
with check(public.has_shop_role(shop_id,array['owner']::text[])
 or (branch_id is not null and public.has_branch_access(shop_id,branch_id) and public.has_shop_permission(shop_id,'expenses.manage')));
drop policy if exists expenses_role_delete on public.expenses;
create policy expenses_role_delete on public.expenses for delete to authenticated
using(public.has_shop_role(shop_id,array['owner']::text[]));

-- Refund history and item details follow the branch of their parent sale.
drop policy if exists sale_refunds_role_select on public.sale_refunds;
create policy sale_refunds_role_select on public.sale_refunds for select to authenticated
using(exists(select 1 from public.sales s where s.id=sale_refunds.sale_id and s.shop_id=sale_refunds.shop_id
 and (public.has_shop_role(s.shop_id,array['owner']::text[])
  or (s.branch_id is not null and public.has_branch_access(s.shop_id,s.branch_id) and public.has_shop_permission(s.shop_id,'refunds.manage')))));
drop policy if exists sale_refund_items_role_select on public.sale_refund_items;
create policy sale_refund_items_role_select on public.sale_refund_items for select to authenticated
using(exists(select 1 from public.sale_refunds r join public.sales s on s.id=r.sale_id and s.shop_id=r.shop_id
 where r.id=sale_refund_items.refund_id
 and (public.has_shop_role(s.shop_id,array['owner']::text[])
  or (s.branch_id is not null and public.has_branch_access(s.shop_id,s.branch_id) and public.has_shop_permission(s.shop_id,'refunds.manage')))));

-- Serialize close against checkout using the same branch row lock.
do $checkout_close_guard$
declare v_def text;
begin
 v_def:=pg_get_functiondef('public.checkout_sale_in_branch(uuid,uuid,uuid,jsonb,text,numeric,uuid,numeric)'::regprocedure);
 v_def:=replace(v_def,'v_branch_qty numeric(14,3); v_existing_branch uuid; v_business_mode text;',
   'v_branch_qty numeric(14,3); v_existing_branch uuid; v_business_mode text; v_business_date date;');
 v_def:=regexp_replace(v_def,
  $pattern$if not public\.has_branch_access\(p_shop_id,p_branch_id\) then$pattern$,
  $replacement$v_business_date:=(now() at time zone 'Africa/Dar_es_Salaam')::date;
    perform 1 from public.branches b where b.shop_id=p_shop_id and b.id=p_branch_id for update;
    if exists(select 1 from public.branch_daily_closings c where c.shop_id=p_shop_id and c.branch_id=p_branch_id and c.business_date=v_business_date) then
      raise exception 'BRANCH_DAY_CLOSED: checkout is disabled after daily close';
    end if;
    if not public.has_branch_access(p_shop_id,p_branch_id) then$replacement$,
  's');
 if position('BRANCH_DAY_CLOSED: checkout is disabled' in v_def)=0 then raise exception 'Could not serialize checkout with branch daily close'; end if;
 execute v_def;
end;
$checkout_close_guard$;

comment on table public.branch_daily_closings is 'Immutable end-of-day cash and sales snapshot per branch and Tanzania business date.';
comment on function public.close_branch_day(uuid,uuid,numeric,numeric,uuid) is 'Closes one branch business day once, serializing against POS checkout and storing a branch-scoped financial snapshot.';
