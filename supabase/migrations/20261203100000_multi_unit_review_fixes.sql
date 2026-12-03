-- Corrective hardening for the Multi-Unit review findings.
-- This migration is additive and safe to apply after the original Multi-Unit migrations.

-- Preserve the full supported product selling-price range while retaining
-- six decimal places for package-to-base-unit allocations.
alter table public.sale_items
  alter column unit_price type numeric(20,6)
  using unit_price::numeric(20,6);

-- Extend both sale readers so branch reloads retain package snapshots.
do $multi_unit_readers$
declare
  v_signature regprocedure;
  v_def text;
  v_signatures regprocedure[] := array[
    'public.get_shop_sales(uuid,uuid)'::regprocedure,
    'public.get_branch_sales(uuid,uuid,uuid)'::regprocedure
  ];
begin
  foreach v_signature in array v_signatures loop
    v_def:=pg_get_functiondef(v_signature);
    v_def:=regexp_replace(
      v_def,
      $pattern$'quantity'\s*,\s*si\.quantity\s*,\s*'unit_price'\s*,\s*si\.unit_price$pattern$,
      $replacement$'quantity',si.quantity,'unit_price',si.unit_price,
        'sale_unit_name',si.sale_unit_name,
        'sale_unit_quantity',si.sale_unit_quantity,
        'unit_conversion_factor',si.unit_conversion_factor,
        'sale_unit_price',si.sale_unit_price$replacement$,
      'g'
    );
    if position('sale_unit_name' in v_def)=0
       or position('sale_unit_quantity' in v_def)=0 then
      raise exception 'Could not extend % with Multi-Unit sale snapshots',v_signature;
    end if;
    execute v_def;
  end loop;
end;
$multi_unit_readers$;

-- Hide acquisition-cost columns from direct branch-wide table reads.
-- Authorized stock roles can retrieve them through the gated RPC below.
revoke all on public.branch_stock_receipt_items from public,anon,authenticated;
grant select (
  shop_id,receipt_id,product_id,quantity,
  received_quantity,received_unit_name,conversion_factor
) on public.branch_stock_receipt_items to authenticated;
revoke select (purchase_unit_cost,base_unit_cost_snapshot)
  on public.branch_stock_receipt_items from public,anon,authenticated;

create or replace function public.get_branch_stock_receipt_costs(
  p_shop_id uuid,
  p_branch_id uuid,
  p_receipt_id uuid
)
returns table(
  product_id uuid,
  purchase_unit_cost numeric,
  base_unit_cost_snapshot numeric
)
language plpgsql
security definer
set search_path=public,pg_temp
as $receipt_costs$
begin
  if auth.uid() is null or not public.has_branch_access(p_shop_id,p_branch_id) then
    raise exception 'Not authorized for this branch' using errcode='42501';
  end if;
  if not (
    public.has_shop_role(p_shop_id,array['owner','stockkeeper']::text[])
    or public.has_shop_permission(p_shop_id,'stock.manage')
  ) then
    raise exception 'Stock cost visibility permission required' using errcode='42501';
  end if;
  return query
    select i.product_id,i.purchase_unit_cost::numeric,i.base_unit_cost_snapshot::numeric
    from public.branch_stock_receipt_items i
    join public.branch_stock_receipts r
      on r.shop_id=i.shop_id and r.id=i.receipt_id
    where r.shop_id=p_shop_id and r.branch_id=p_branch_id and r.id=p_receipt_id
    order by i.product_id;
end;
$receipt_costs$;
revoke all on function public.get_branch_stock_receipt_costs(uuid,uuid,uuid) from public,anon;
grant execute on function public.get_branch_stock_receipt_costs(uuid,uuid,uuid) to authenticated;

comment on function public.get_branch_stock_receipt_costs(uuid,uuid,uuid) is
  'Returns receipt acquisition costs only to the owner, stockkeeper, or a member with stock.manage permission for the assigned branch.';
