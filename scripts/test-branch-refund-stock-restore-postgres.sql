\set ON_ERROR_STOP on
-- Reuse the disposable branch checkout fixture so this test exercises a real
-- branch-attributed sale and its existing branch_stock balance.
\ir test-branch-aware-checkout-postgres.sql

create table public.sale_refunds (
  id uuid primary key,
  shop_id uuid not null,
  sale_id uuid not null,
  idempotency_key uuid not null,
  reason text not null,
  refund_method text not null,
  refund_total numeric(14,2) not null,
  created_by uuid,
  created_at timestamptz not null default now(),
  unique(shop_id,id),
  unique(shop_id,idempotency_key)
);
create table public.sale_refund_items (
  id uuid primary key default gen_random_uuid(),
  refund_id uuid not null references public.sale_refunds(id),
  sale_item_id uuid not null references public.sale_items(id),
  quantity numeric(14,3) not null,
  unit_price numeric(14,2) not null,
  refund_amount numeric(14,2) not null
);

-- Minimal RPC fixture with the exact reviewed function's injection anchors.
-- Refund allocation and idempotency are covered by the separate refund suite.
create or replace function public.refund_sale(
  p_shop_id uuid,p_sale_id uuid,p_idempotency_key uuid,p_items jsonb,
  p_reason text,p_refund_method text default 'cash'
)
returns table(refund_id uuid,refund_total numeric)
language plpgsql security definer set search_path=public,pg_temp
as $function$
declare
  v_sale public.sales%rowtype;
  v_refund_lines jsonb := '[]'::jsonb;
  v_refund_id uuid;
begin
  select * into v_sale from public.sales
  where id=p_sale_id and shop_id=p_shop_id;
  if not found then raise exception 'Sale not found'; end if;

  select r.id into v_refund_id from public.sale_refunds r
  where r.shop_id=p_shop_id and r.idempotency_key=p_idempotency_key;
  if not found then raise exception 'Refund not found'; end if;

  IF NOT EXISTS (
    SELECT 1
    FROM public.sale_items si
    WHERE si.sale_id=p_sale_id
      AND si.quantity > coalesce((
        SELECT sum(ri.quantity) FROM public.sale_refund_items ri
        WHERE ri.sale_item_id=si.id
      ),0)
  ) THEN
    UPDATE public.sales SET status='refunded' WHERE id=p_sale_id;
  END IF;

  RETURN QUERY SELECT r.id,r.refund_total
  FROM public.sale_refunds r WHERE r.id=v_refund_id;
end;
$function$;

-- Use the completed owner sale from the branch checkout fixture.
insert into public.sale_refunds(
  id,shop_id,sale_id,idempotency_key,reason,refund_method,refund_total,created_by
)
select
  '50000000-0000-0000-0000-000000000001',
  s.shop_id,s.id,'55555555-5555-4555-8555-555555555556',
  'Customer returned one item','cash',1000,
  '10000000-0000-0000-0000-000000000001'
from public.sales s
where s.shop_id='00000000-0000-0000-0000-000000000001'
  and s.created_by='10000000-0000-0000-0000-000000000001'
  and s.branch_id=(select b.id from public.branches b
    where b.shop_id=s.shop_id and b.is_primary)
order by s.created_at desc limit 1;

insert into public.sale_refund_items(refund_id,sale_item_id,quantity,unit_price,refund_amount)
select '50000000-0000-0000-0000-000000000001',si.id,1,si.unit_price,si.unit_price
from public.sale_items si
join public.sales s on s.id=si.sale_id
where s.shop_id='00000000-0000-0000-0000-000000000001'
  and s.created_by='10000000-0000-0000-0000-000000000001'
  and s.branch_id=(select b.id from public.branches b
    where b.shop_id=s.shop_id and b.is_primary)
order by s.created_at desc,si.id limit 1;

\ir ../supabase/migrations/20261206200000_branch_refund_stock_restore.sql

select set_config('request.jwt.claim.sub','10000000-0000-0000-0000-000000000001',false);
set role authenticated;
do $assert_branch_refund$
declare
  v_sale_id uuid;
  v_branch_id uuid;
  v_product_id uuid;
  v_before numeric;
  v_after numeric;
  v_refund_id uuid := '50000000-0000-0000-0000-000000000001';
  v_movements integer;
begin
  select s.id,s.branch_id into v_sale_id,v_branch_id
  from public.sales s
  where s.shop_id='00000000-0000-0000-0000-000000000001'
    and s.created_by='10000000-0000-0000-0000-000000000001'
    and s.branch_id=(select b.id from public.branches b
      where b.shop_id=s.shop_id and b.is_primary)
  order by s.created_at desc limit 1;

  select si.product_id into v_product_id
  from public.sale_items si where si.sale_id=v_sale_id
  order by si.id limit 1;

  select bs.quantity into v_before from public.branch_stock bs
  where bs.shop_id='00000000-0000-0000-0000-000000000001'
    and bs.branch_id=v_branch_id and bs.product_id=v_product_id;

  perform * from public.refund_sale(
    '00000000-0000-0000-0000-000000000001',v_sale_id,
    '55555555-5555-4555-8555-555555555556',
    '[{"sale_item_id":"40000000-0000-0000-0000-000000000001","quantity":1}]'::jsonb,
    'Customer returned one item','cash'
  );

  select bs.quantity into v_after from public.branch_stock bs
  where bs.shop_id='00000000-0000-0000-0000-000000000001'
    and bs.branch_id=v_branch_id and bs.product_id=v_product_id;

  select count(*) into v_movements
  from public.branch_stock_movements
  where refund_id=v_refund_id and branch_id=v_branch_id
    and product_id=v_product_id and movement_type='return_in'
    and quantity_change=1;

  if v_after-v_before<>1 then
    raise exception 'Branch refund did not restore exactly one unit: before %, after %',v_before,v_after;
  end if;
  if v_movements<>1 then
    raise exception 'Expected one audited return_in branch movement, got %',v_movements;
  end if;
end;
$assert_branch_refund$;
reset role;

select 'Branch refund stock restoration and audited return_in ledger passed.' as result;
