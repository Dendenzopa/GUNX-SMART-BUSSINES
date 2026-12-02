-- Branch-scoped provider totals for daily reconciliation. Cashiers only see their own sales;
-- owners see the branch and managers require the explicit payments.view permission.
create or replace function public.get_branch_payment_provider_breakdown(
 p_shop_id uuid,p_branch_id uuid,p_business_date date default null
)
returns table(
 method text,
 provider text,
 verification_status text,
 total_amount numeric,
 payment_count bigint
)
language plpgsql
stable
security definer
set search_path=public,pg_temp
as $$
declare v_date date:=coalesce(p_business_date,(now() at time zone 'Africa/Dar_es_Salaam')::date);
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 if not public.has_branch_access(p_shop_id,p_branch_id) then
  raise exception 'Not assigned to this branch' using errcode='42501';
 end if;
 if not (
  public.has_shop_role(p_shop_id,array['owner']::text[])
  or public.has_shop_role(p_shop_id,array['cashier']::text[])
  or public.has_shop_permission(p_shop_id,'payments.view')
 ) then
  raise exception 'Payment report permission required' using errcode='42501';
 end if;
 return query
 select x.method,x.provider,x.verification_status,
        coalesce(sum(x.amount),0)::numeric,count(*)::bigint
 from (
  select p.method,coalesce(p.payment_provider,'') as provider,p.verification_status,p.amount,
         p.received_at,p.shop_id,s.branch_id,s.created_by as actor_id
  from public.payments p
  join public.sales s on s.id=p.sale_id and s.shop_id=p.shop_id
  where s.status not in ('voided','refunded')
  union all
  select dp.method,coalesce(dp.payment_provider,'') as provider,dp.verification_status,dp.amount,
         dp.received_at,dp.shop_id,d.branch_id,dp.received_by as actor_id
  from public.debt_payments dp
  join public.debts d on d.id=dp.debt_id and d.shop_id=dp.shop_id
 ) x
 where x.shop_id=p_shop_id and x.branch_id=p_branch_id
   and (x.received_at at time zone 'Africa/Dar_es_Salaam')::date=v_date
   and (
    public.has_shop_role(p_shop_id,array['owner']::text[])
    or (public.has_shop_role(p_shop_id,array['cashier']::text[]) and x.actor_id=auth.uid())
    or public.has_shop_permission(p_shop_id,'payments.view')
   )
 group by x.method,x.provider,x.verification_status
 order by x.method,x.provider,x.verification_status;
end;
$$;
revoke all on function public.get_branch_payment_provider_breakdown(uuid,uuid,date) from public,anon;
grant execute on function public.get_branch_payment_provider_breakdown(uuid,uuid,date) to authenticated;

comment on function public.get_branch_payment_provider_breakdown(uuid,uuid,date)
is 'Returns branch- and role-scoped payment totals grouped by payment provider and verification state for daily reconciliation.';
