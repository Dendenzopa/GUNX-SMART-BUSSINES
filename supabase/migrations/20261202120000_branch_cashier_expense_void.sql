-- Allow assigned cashiers to record and safely cancel their own branch expenses before close.
-- Cancellation is a reversible audit event, never a hard delete.
alter table public.expenses
  add column if not exists voided_at timestamptz,
  add column if not exists voided_by uuid references auth.users(id),
  add column if not exists void_reason text;

alter table public.expenses drop constraint if exists expenses_void_metadata_check;
alter table public.expenses add constraint expenses_void_metadata_check check (
  (voided_at is null and voided_by is null and void_reason is null)
  or
  (voided_at is not null and voided_by is not null and void_reason is not null and length(trim(void_reason)) between 3 and 300)
);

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
 if not (public.has_shop_role(p_shop_id,array['owner','cashier']::text[]) or public.has_shop_permission(p_shop_id,'expenses.manage')) then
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

create or replace function public.void_branch_expense(
 p_shop_id uuid,p_expense_id uuid,p_reason text
)
returns void
language plpgsql security definer
set search_path=public,pg_temp
as $$
declare v_user uuid:=auth.uid();v_expense public.expenses%rowtype;v_date date:=(now() at time zone 'Africa/Dar_es_Salaam')::date;
begin
 if v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if p_reason is null or length(trim(p_reason))<3 or length(trim(p_reason))>300 then
  raise exception 'A cancellation reason of 3 to 300 characters is required';
 end if;
 select * into v_expense from public.expenses
 where shop_id=p_shop_id and id=p_expense_id for update;
 if not found then raise exception 'Expense not found'; end if;
 if not public.has_branch_access(p_shop_id,v_expense.branch_id) then
  raise exception 'Not assigned to this branch' using errcode='42501';
 end if;
 if not (
  public.has_shop_role(p_shop_id,array['owner']::text[])
  or (public.has_shop_role(p_shop_id,array['cashier']::text[]) and v_expense.created_by=v_user)
 ) then
  raise exception 'Only the owner or the cashier who created this expense may cancel it' using errcode='42501';
 end if;
 if v_expense.voided_at is not null then raise exception 'Expense is already cancelled'; end if;
 if exists(select 1 from public.branch_daily_closings c
  where c.shop_id=p_shop_id and c.branch_id=v_expense.branch_id and c.business_date=v_date) then
  raise exception 'BRANCH_DAY_CLOSED: a closed report cannot be changed';
 end if;
 update public.expenses set voided_at=now(),voided_by=v_user,void_reason=trim(p_reason)
 where shop_id=p_shop_id and id=p_expense_id and voided_at is null;
 if not found then raise exception 'Expense is already cancelled'; end if;
end;
$$;
revoke all on function public.void_branch_expense(uuid,uuid,text) from public,anon;
grant execute on function public.void_branch_expense(uuid,uuid,text) to authenticated;

drop policy if exists expenses_role_select on public.expenses;
create policy expenses_role_select on public.expenses for select to authenticated
using (
 public.has_shop_role(shop_id,array['owner']::text[])
 or (
  branch_id is not null and public.has_branch_access(shop_id,branch_id)
  and (
   (public.has_shop_role(shop_id,array['cashier']::text[]) and created_by=auth.uid())
   or public.has_shop_permission(shop_id,'expenses.manage')
  )
 )
);

-- Totals and close snapshots must ignore cancelled expenses.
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
  coalesce((select sum(s.total) from public.sales s where s.shop_id=p_shop_id and s.branch_id=p_branch_id and s.status<>'voided' and (s.created_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0),
  coalesce((select count(*) from public.sales s where s.shop_id=p_shop_id and s.branch_id=p_branch_id and s.status<>'voided' and (s.created_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0),
  coalesce((select sum(r.refund_total) from public.sale_refunds r join public.sales s on s.id=r.sale_id and s.shop_id=r.shop_id where r.shop_id=p_shop_id and s.branch_id=p_branch_id and (r.created_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0),
  coalesce((select sum(p.amount) from public.payments p join public.sales s on s.id=p.sale_id and s.shop_id=p.shop_id where p.shop_id=p_shop_id and s.branch_id=p_branch_id and p.method='cash' and (p.received_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0)
   + coalesce((select sum(dp.amount) from public.debt_payments dp join public.debts d on d.id=dp.debt_id and d.shop_id=dp.shop_id where dp.shop_id=p_shop_id and d.branch_id=p_branch_id and dp.method='cash' and (dp.received_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0),
  coalesce((select sum(p.amount) from public.payments p join public.sales s on s.id=p.sale_id and s.shop_id=p.shop_id where p.shop_id=p_shop_id and s.branch_id=p_branch_id and p.method='mobile_money' and (p.received_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0)
   + coalesce((select sum(dp.amount) from public.debt_payments dp join public.debts d on d.id=dp.debt_id and d.shop_id=dp.shop_id where dp.shop_id=p_shop_id and d.branch_id=p_branch_id and dp.method='mobile_money' and (dp.received_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0),
  coalesce((select sum(p.amount) from public.payments p join public.sales s on s.id=p.sale_id and s.shop_id=p.shop_id where p.shop_id=p_shop_id and s.branch_id=p_branch_id and p.method='bank' and (p.received_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0)
   + coalesce((select sum(dp.amount) from public.debt_payments dp join public.debts d on d.id=dp.debt_id and d.shop_id=dp.shop_id where dp.shop_id=p_shop_id and d.branch_id=p_branch_id and dp.method='bank' and (dp.received_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0),
  coalesce((select sum(greatest(s.total-s.amount_paid,0)) from public.sales s where s.shop_id=p_shop_id and s.branch_id=p_branch_id and s.status not in ('voided','refunded') and (s.created_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0)
   + coalesce((select sum(d.balance) from public.debts d where d.shop_id=p_shop_id and d.branch_id=p_branch_id and (d.created_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0),
  coalesce((select sum(r.refund_total) from public.sale_refunds r join public.sales s on s.id=r.sale_id and s.shop_id=r.shop_id where r.shop_id=p_shop_id and s.branch_id=p_branch_id and r.refund_method='cash' and (r.created_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0),
  coalesce((select sum(r.refund_total) from public.sale_refunds r join public.sales s on s.id=r.sale_id and s.shop_id=r.shop_id where r.shop_id=p_shop_id and s.branch_id=p_branch_id and r.refund_method='mobile_money' and (r.created_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0),
  coalesce((select sum(r.refund_total) from public.sale_refunds r join public.sales s on s.id=r.sale_id and s.shop_id=r.shop_id where r.shop_id=p_shop_id and s.branch_id=p_branch_id and r.refund_method='bank' and (r.created_at at time zone 'Africa/Dar_es_Salaam')::date=p_business_date),0),
  coalesce((select sum(e.amount) from public.expenses e where e.shop_id=p_shop_id and e.branch_id=p_branch_id and e.payment_method='cash' and e.expense_date=p_business_date and e.voided_at is null),0),
  coalesce((select sum(e.amount) from public.expenses e where e.shop_id=p_shop_id and e.branch_id=p_branch_id and e.payment_method<>'cash' and e.expense_date=p_business_date and e.voided_at is null),0),
  coalesce((select sum(e.amount) from public.expenses e where e.shop_id=p_shop_id and e.branch_id=p_branch_id and e.expense_date=p_business_date and e.voided_at is null),0);
$$;
revoke all on function public.calculate_branch_daily_totals(uuid,uuid,date) from public,anon,authenticated;

comment on function public.void_branch_expense(uuid,uuid,text) is 'Audit-cancels a branch expense before daily close. Owners may cancel any branch expense; cashiers may cancel only their own.';
