-- GUNX SMART BUSINESS: selected-branch seven-day stock dashboard metrics.
-- Read-only summary; stock balances and ledgers are never modified by this function.
create or replace function public.get_branch_stock_dashboard_7d(
  p_shop_id uuid,
  p_branch_id uuid
)
returns table (
  metric_date date,
  sales_total numeric,
  gross_profit numeric,
  stock_in_quantity numeric,
  stock_out_quantity numeric
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
declare
  v_today date := (now() at time zone 'Africa/Dar_es_Salaam')::date;
  v_can_view_sales boolean;
  v_can_view_profit boolean;
begin
  if auth.uid() is null then
    raise exception 'Authentication required' using errcode='42501';
  end if;
  if not public.has_branch_access(p_shop_id,p_branch_id) then
    raise exception 'Not authorized for this branch' using errcode='42501';
  end if;

  v_can_view_sales :=
    public.has_shop_role(p_shop_id,array['owner']::text[])
    or public.has_shop_permission(p_shop_id,'sales.view')
    or public.has_shop_permission(p_shop_id,'reports.view')
    or public.has_shop_permission(p_shop_id,'reports.profit');

  v_can_view_profit :=
    public.has_shop_role(p_shop_id,array['owner']::text[])
    or public.has_shop_permission(p_shop_id,'reports.profit');

  return query
  with days as (
    select (v_today - 6 + g.n)::date as day
    from generate_series(0,6) as g(n)
  )
  select
    d.day,
    case when v_can_view_sales then coalesce((
      select sum(s.total)
      from public.sales s
      where s.shop_id=p_shop_id
        and s.branch_id=p_branch_id
        and s.status <> 'voided'
        and (s.created_at at time zone 'Africa/Dar_es_Salaam')::date=d.day
    ),0)::numeric - coalesce((
      select sum(r.refund_total)
      from public.sale_refunds r
      join public.sales s on s.id=r.sale_id and s.shop_id=r.shop_id
      where r.shop_id=p_shop_id
        and s.branch_id=p_branch_id
        and (r.created_at at time zone 'Africa/Dar_es_Salaam')::date=d.day
    ),0)::numeric else null::numeric end,
    case when v_can_view_profit then coalesce((
      select sum(sale_margin.net_revenue - sale_margin.cost_total)
      from (
        select s.id,
          s.total as net_revenue,
          coalesce(sum(si.quantity * si.unit_cost_snapshot),0) as cost_total
        from public.sales s
        join public.sale_items si on si.sale_id=s.id
        where s.shop_id=p_shop_id
          and s.branch_id=p_branch_id
          and s.status <> 'voided'
          and (s.created_at at time zone 'Africa/Dar_es_Salaam')::date=d.day
        group by s.id,s.total
      ) sale_margin
    ),0)::numeric - coalesce((
      select sum(ri.refund_amount - (ri.quantity * si.unit_cost_snapshot))
      from public.sale_refunds r
      join public.sales s on s.id=r.sale_id and s.shop_id=r.shop_id
      join public.sale_refund_items ri on ri.refund_id=r.id
      join public.sale_items si on si.id=ri.sale_item_id and si.sale_id=s.id
      where r.shop_id=p_shop_id
        and s.branch_id=p_branch_id
        and (r.created_at at time zone 'Africa/Dar_es_Salaam')::date=d.day
    ),0)::numeric else null::numeric end,
    coalesce((
      select sum(sm.quantity_change)
      from public.branch_stock_movements sm
      where sm.shop_id=p_shop_id
        and sm.branch_id=p_branch_id
        and sm.quantity_change>0
        and (sm.created_at at time zone 'Africa/Dar_es_Salaam')::date=d.day
    ),0)::numeric,
    coalesce((
      select sum(abs(sm.quantity_change))
      from public.branch_stock_movements sm
      where sm.shop_id=p_shop_id
        and sm.branch_id=p_branch_id
        and sm.quantity_change<0
        and (sm.created_at at time zone 'Africa/Dar_es_Salaam')::date=d.day
    ),0)::numeric
  from days d
  order by d.day;
end;
$$;

revoke all on function public.get_branch_stock_dashboard_7d(uuid,uuid) from public,anon;
grant execute on function public.get_branch_stock_dashboard_7d(uuid,uuid) to authenticated;

comment on function public.get_branch_stock_dashboard_7d(uuid,uuid) is
'Returns the last seven Tanzania-local calendar days of selected-branch net sales (sales less refunds on refund dates), permission-gated gross profit calculated from discounted sale totals and adjusted for returned quantities, and stock movement quantities. Read-only; does not expose sales or profit to users without the corresponding permissions.';
