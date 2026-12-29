-- GUNX SMART BUSINESS: restore returned quantities to the sale's original branch.
-- Extend the reviewed refund RPC without replacing its validation, discount allocation,
-- legacy stock update or idempotency behavior.

begin;

create unique index if not exists sale_refunds_shop_id_unique
  on public.sale_refunds(shop_id,id);

alter table public.branch_stock_movements
  add column if not exists refund_id uuid;

-- Keep compatibility with ledgers at different migration stages while retaining
-- every reference column that exists in the current schema.
do $reference_check$
declare
  v_reference_columns text;
begin
  select string_agg(quote_ident(column_name), ', ' order by array_position(
    array['transfer_id','receipt_id','sale_id','pharmacy_receipt_id',
          'adjustment_id','main_transfer_id','refund_id']::text[],
    column_name
  ))
  into v_reference_columns
  from information_schema.columns
  where table_schema='public'
    and table_name='branch_stock_movements'
    and column_name=any(array[
      'transfer_id','receipt_id','sale_id','pharmacy_receipt_id',
      'adjustment_id','main_transfer_id','refund_id'
    ]::text[]);

  if v_reference_columns is null then
    raise exception 'Branch stock movement reference columns are missing';
  end if;

  alter table public.branch_stock_movements
    drop constraint if exists branch_stock_movements_reference_check;
  execute format(
    'alter table public.branch_stock_movements add constraint branch_stock_movements_reference_check check (num_nonnulls(%s)=1)',
    v_reference_columns
  );
end;
$reference_check$;

alter table public.branch_stock_movements
  drop constraint if exists branch_stock_movements_movement_type_check;
alter table public.branch_stock_movements
  add constraint branch_stock_movements_movement_type_check
  check (movement_type in (
    'transfer_out','transfer_in','receive_in','sale_out','main_transfer_in',
    'pharmacy_receive_in','pharmacy_opening_in','pharmacy_dispense_out',
    'pharmacy_adjust_in','pharmacy_adjust_out','adjustment_in','adjustment_out',
    'return_in'
  ));

alter table public.branch_stock_movements
  drop constraint if exists branch_stock_movements_sign_check;
alter table public.branch_stock_movements
  add constraint branch_stock_movements_sign_check check (
    (movement_type in (
      'transfer_out','sale_out','pharmacy_dispense_out',
      'pharmacy_adjust_out','adjustment_out'
    ) and quantity_change < 0)
    or
    (movement_type in (
      'transfer_in','receive_in','main_transfer_in',
      'pharmacy_receive_in','pharmacy_opening_in','pharmacy_adjust_in',
      'adjustment_in','return_in'
    ) and quantity_change > 0)
  );

alter table public.branch_stock_movements
  drop constraint if exists branch_stock_movements_refund_fk;
alter table public.branch_stock_movements
  add constraint branch_stock_movements_refund_fk
  foreign key(shop_id,refund_id)
  references public.sale_refunds(shop_id,id) on delete restrict;

create unique index if not exists branch_stock_movements_refund_once
  on public.branch_stock_movements(refund_id,product_id)
  where refund_id is not null;

-- Inject the branch ledger write into the existing refund transaction. The RPC's
-- successful idempotency replay returns before this block, so stock is restored once.
do $branch_refund_restore$
declare
  v_def text;
  v_old text;
  v_new text;
begin
  v_def := pg_get_functiondef(
    'public.refund_sale(uuid,uuid,uuid,jsonb,text,text)'::regprocedure
  );

  v_old := '  v_refund_lines jsonb := ''[]''::jsonb;';
  if position(v_old in v_def) = 0 then
    raise exception 'refund_sale declaration contract drifted; branch refund restore not installed';
  end if;
  v_def := replace(v_def, v_old, v_old || E'\n  v_branch_return record;');

  v_old := '  IF NOT EXISTS (' || E'\n    SELECT 1' || E'\n    FROM public.sale_items si';
  if position(v_old in v_def) = 0 then
    raise exception 'refund_sale completion contract drifted; branch refund restore not installed';
  end if;

  v_new := $restore$
  -- Return only accepted quantities to the branch that made the original sale.
  -- Aggregate by product so duplicate sale lines create one ledger movement.
  IF v_sale.branch_id IS NOT NULL THEN
    FOR v_branch_return IN
      SELECT si.product_id, sum(ri.quantity)::numeric(14,3) AS quantity
      FROM public.sale_refund_items ri
      JOIN public.sale_items si ON si.id=ri.sale_item_id
      WHERE ri.refund_id=v_refund_id
        AND si.sale_id=p_sale_id
        AND si.product_id IS NOT NULL
      GROUP BY si.product_id
      ORDER BY si.product_id
    LOOP
      INSERT INTO public.branch_stock(
        shop_id,branch_id,product_id,quantity,reorder_level
      )
      SELECT p_shop_id,v_sale.branch_id,p.id,0,p.reorder_level
      FROM public.products p
      WHERE p.shop_id=p_shop_id AND p.id=v_branch_return.product_id
      ON CONFLICT(branch_id,product_id) DO NOTHING;

      UPDATE public.branch_stock
      SET quantity=quantity+v_branch_return.quantity,updated_at=now()
      WHERE shop_id=p_shop_id
        AND branch_id=v_sale.branch_id
        AND product_id=v_branch_return.product_id;

      IF NOT FOUND THEN
        RAISE EXCEPTION 'Could not restore returned stock to the original branch';
      END IF;

      INSERT INTO public.branch_stock_movements(
        shop_id,branch_id,product_id,refund_id,movement_type,quantity_change,created_by
      )
      VALUES(
        p_shop_id,v_sale.branch_id,v_branch_return.product_id,v_refund_id,
        'return_in',v_branch_return.quantity,auth.uid()
      );
    END LOOP;
  END IF;

$restore$;
  v_def := replace(v_def, v_old, v_new || v_old);

  if position('return_in' in v_def) = 0
     or position('v_sale.branch_id' in v_def) = 0
     or position('branch_stock_movements' in v_def) = 0 then
    raise exception 'Branch refund restoration injection failed';
  end if;

  execute v_def;
end;
$branch_refund_restore$;

comment on column public.branch_stock_movements.refund_id is
  'Refund reference for returned stock restored atomically to the original sale branch.';

commit;
