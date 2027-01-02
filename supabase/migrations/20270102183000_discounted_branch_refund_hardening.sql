-- Forward correction: discounted refund allocation, branch-safe replay,
-- original-branch stock restoration and daily-close serialization.
BEGIN;

CREATE UNIQUE INDEX IF NOT EXISTS sale_refunds_shop_id_unique
  ON public.sale_refunds(shop_id,id);

ALTER TABLE public.branch_stock_movements
  ADD COLUMN IF NOT EXISTS refund_id uuid;

DO $reference_check$
DECLARE v_reference_columns text;
BEGIN
  SELECT string_agg(quote_ident(column_name), ', ' ORDER BY array_position(
    ARRAY['transfer_id','receipt_id','sale_id','pharmacy_receipt_id','adjustment_id','main_transfer_id','refund_id']::text[],
    column_name
  ))
  INTO v_reference_columns
  FROM information_schema.columns
  WHERE table_schema='public' AND table_name='branch_stock_movements'
    AND column_name=ANY(ARRAY['transfer_id','receipt_id','sale_id','pharmacy_receipt_id','adjustment_id','main_transfer_id','refund_id']::text[]);
  IF v_reference_columns IS NULL THEN
    RAISE EXCEPTION 'Branch stock movement reference columns are missing';
  END IF;
  ALTER TABLE public.branch_stock_movements DROP CONSTRAINT IF EXISTS branch_stock_movements_reference_check;
  EXECUTE format(
    'ALTER TABLE public.branch_stock_movements ADD CONSTRAINT branch_stock_movements_reference_check CHECK (num_nonnulls(%s)=1)',
    v_reference_columns
  );
END;
$reference_check$;

ALTER TABLE public.branch_stock_movements DROP CONSTRAINT IF EXISTS branch_stock_movements_movement_type_check;
ALTER TABLE public.branch_stock_movements ADD CONSTRAINT branch_stock_movements_movement_type_check
CHECK (movement_type IN (
 'transfer_out','transfer_in','receive_in','sale_out','main_transfer_in',
 'pharmacy_receive_in','pharmacy_opening_in','pharmacy_dispense_out',
 'pharmacy_adjust_in','pharmacy_adjust_out','adjustment_in','adjustment_out','return_in'
));

ALTER TABLE public.branch_stock_movements DROP CONSTRAINT IF EXISTS branch_stock_movements_sign_check;
ALTER TABLE public.branch_stock_movements ADD CONSTRAINT branch_stock_movements_sign_check CHECK (
 (movement_type IN ('transfer_out','sale_out','pharmacy_dispense_out','pharmacy_adjust_out','adjustment_out') AND quantity_change<0)
 OR
 (movement_type IN ('transfer_in','receive_in','main_transfer_in','pharmacy_receive_in','pharmacy_opening_in','pharmacy_adjust_in','adjustment_in','return_in') AND quantity_change>0)
);

ALTER TABLE public.branch_stock_movements DROP CONSTRAINT IF EXISTS branch_stock_movements_refund_fk;
ALTER TABLE public.branch_stock_movements ADD CONSTRAINT branch_stock_movements_refund_fk
 FOREIGN KEY(shop_id,refund_id) REFERENCES public.sale_refunds(shop_id,id) ON DELETE RESTRICT;

CREATE UNIQUE INDEX IF NOT EXISTS branch_stock_movements_refund_once
 ON public.branch_stock_movements(refund_id,product_id) WHERE refund_id IS NOT NULL;

CREATE OR REPLACE FUNCTION public.refund_sale(
  p_shop_id uuid,
  p_sale_id uuid,
  p_idempotency_key uuid,
  p_items jsonb,
  p_reason text,
  p_refund_method text DEFAULT 'cash'
)
RETURNS TABLE(refund_id uuid, refund_total numeric)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, pg_temp
AS $$
DECLARE
  v_sale public.sales%rowtype;
  v_branch_id uuid;
  v_branch_return record;
  v_existing public.sale_refunds%rowtype;
  v_requested_items jsonb;
  v_existing_items jsonb;
  v_item record;
  v_sale_item public.sale_items%rowtype;
  v_product public.products%rowtype;
  v_returned numeric(14,3);
  v_previous_refund_cents bigint;
  v_allocated_cents bigint;
  v_target_cents bigint;
  v_amount_cents bigint;
  v_total_cents bigint := 0;
  v_refund_id uuid;
  v_refund_lines jsonb := '[]'::jsonb;
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required';
  END IF;

  IF NOT (
    public.has_shop_role(p_shop_id, ARRAY['owner']::text[])
    OR public.has_shop_permission(p_shop_id, 'refunds.manage')
  ) THEN
    RAISE EXCEPTION 'Only owner or manager can refund sales';
  END IF;

  IF p_idempotency_key IS NULL THEN
    RAISE EXCEPTION 'Idempotency key required';
  END IF;
  IF p_reason IS NULL OR length(trim(p_reason)) < 3 OR length(trim(p_reason)) > 300 THEN
    RAISE EXCEPTION 'Refund reason must be 3-300 characters';
  END IF;
  IF p_refund_method IS NULL OR p_refund_method NOT IN ('cash','mobile_money','bank') THEN
    RAISE EXCEPTION 'Unsupported refund method';
  END IF;
  IF jsonb_typeof(p_items) IS DISTINCT FROM 'array' THEN
    RAISE EXCEPTION 'Return items must be a JSON array';
  END IF;
  IF jsonb_array_length(p_items) = 0 THEN
    RAISE EXCEPTION 'At least one return item is required';
  END IF;

  -- Resolve and authorize the original sale branch before returning any replay.
  SELECT s.branch_id INTO v_branch_id
  FROM public.sales s
  WHERE s.id=p_sale_id AND s.shop_id=p_shop_id;
  IF NOT FOUND OR v_branch_id IS NULL THEN
    RAISE EXCEPTION 'Sale not found or has no branch';
  END IF;
  IF NOT public.has_branch_access(p_shop_id,v_branch_id) THEN
    RAISE EXCEPTION 'Not assigned to the sale branch' USING errcode='42501';
  END IF;

  -- Serialize retries for the same shop/idempotency key.
  PERFORM pg_advisory_xact_lock(hashtextextended(p_shop_id::text || p_idempotency_key::text, 0));

  SELECT * INTO v_existing
  FROM public.sale_refunds
  WHERE shop_id = p_shop_id AND idempotency_key = p_idempotency_key;
  IF FOUND THEN
    IF v_existing.sale_id <> p_sale_id
       OR v_existing.reason <> trim(p_reason)
       OR v_existing.refund_method <> p_refund_method THEN
      RAISE EXCEPTION 'Idempotency key was already used for a different refund request';
    END IF;

    SELECT coalesce(
      jsonb_agg(jsonb_build_object('sale_item_id', x.sale_item_id, 'quantity', x.quantity)
                ORDER BY x.sale_item_id),
      '[]'::jsonb
    )
    INTO v_requested_items
    FROM jsonb_to_recordset(p_items) AS x(sale_item_id uuid, quantity numeric);

    SELECT coalesce(
      jsonb_agg(jsonb_build_object('sale_item_id', ri.sale_item_id, 'quantity', ri.quantity)
                ORDER BY ri.sale_item_id),
      '[]'::jsonb
    )
    INTO v_existing_items
    FROM public.sale_refund_items ri
    WHERE ri.refund_id = v_existing.id;

    IF v_requested_items IS DISTINCT FROM v_existing_items THEN
      RAISE EXCEPTION 'Idempotency key was already used with different return items or quantities';
    END IF;

    RETURN QUERY SELECT v_existing.id, v_existing.refund_total;
    RETURN;
  END IF;

  SELECT * INTO v_sale
  FROM public.sales
  WHERE id = p_sale_id AND shop_id = p_shop_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Sale not found';
  END IF;
  IF v_sale.branch_id IS DISTINCT FROM v_branch_id THEN
    RAISE EXCEPTION 'Sale branch changed during refund request';
  END IF;
  PERFORM public.lock_open_branch_day(p_shop_id,v_sale.branch_id);
  IF v_sale.status NOT IN ('completed','refunded') OR v_sale.amount_paid < v_sale.total THEN
    RAISE EXCEPTION 'Only fully paid completed sales can be refunded';
  END IF;

  -- Fail closed for inconsistent historical sale totals or line snapshots.
  IF v_sale.subtotal IS NULL OR v_sale.subtotal <= 0
     OR v_sale.total IS NULL OR v_sale.total <= 0
     OR v_sale.total > v_sale.subtotal
     OR round((v_sale.subtotal - coalesce(v_sale.discount, 0)) * 100) <> round(v_sale.total * 100)
     OR round(coalesce((SELECT sum(si.line_total) FROM public.sale_items si WHERE si.sale_id = p_sale_id), 0) * 100)
        <> round(v_sale.subtotal * 100) THEN
    RAISE EXCEPTION 'Sale totals cannot be reconciled; manual review required';
  END IF;

  IF EXISTS (
    SELECT 1
    FROM jsonb_to_recordset(p_items) AS x(sale_item_id uuid, quantity numeric)
    GROUP BY x.sale_item_id
    HAVING count(*) > 1
  ) THEN
    RAISE EXCEPTION 'Duplicate return lines are not allowed';
  END IF;

  FOR v_item IN
    SELECT x.sale_item_id, x.quantity
    FROM jsonb_to_recordset(p_items) AS x(sale_item_id uuid, quantity numeric)
    ORDER BY x.sale_item_id
  LOOP
    IF v_item.sale_item_id IS NULL OR v_item.quantity IS NULL OR v_item.quantity <= 0 THEN
      RAISE EXCEPTION 'Invalid return item or quantity';
    END IF;

    SELECT * INTO v_sale_item
    FROM public.sale_items
    WHERE id = v_item.sale_item_id AND sale_id = p_sale_id
    FOR UPDATE;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Sale item does not belong to this sale';
    END IF;

    SELECT coalesce(sum(ri.quantity), 0)
    INTO v_returned
    FROM public.sale_refund_items ri
    WHERE ri.sale_item_id = v_sale_item.id;

    IF v_returned + v_item.quantity > v_sale_item.quantity THEN
      RAISE EXCEPTION 'Return quantity exceeds sold quantity for %', v_sale_item.product_name_snapshot;
    END IF;

    -- Allocate the net sale value to every line using largest remainder.
    -- All arithmetic is in integer cents; sale_item.id breaks ties deterministically.
    WITH line_values AS (
      SELECT
        si.id,
        round(si.line_total * 100)::bigint AS gross_cents,
        round(v_sale.total * 100)::bigint AS net_cents,
        round(v_sale.subtotal * 100)::bigint AS subtotal_cents
      FROM public.sale_items si
      WHERE si.sale_id = p_sale_id
    ),
    base_shares AS (
      SELECT
        id,
        floor(net_cents::numeric * gross_cents::numeric / subtotal_cents::numeric)::bigint AS base_cents,
        mod(net_cents::numeric * gross_cents::numeric, subtotal_cents::numeric) AS remainder,
        net_cents
      FROM line_values
    ),
    ranked_shares AS (
      SELECT
        id,
        base_cents,
        (net_cents - sum(base_cents) OVER ())::bigint AS extra_cents,
        row_number() OVER (ORDER BY remainder DESC, id ASC) AS remainder_rank
      FROM base_shares
    )
    SELECT base_cents + CASE WHEN remainder_rank <= extra_cents THEN 1 ELSE 0 END
    INTO v_allocated_cents
    FROM ranked_shares
    WHERE id = v_sale_item.id;

    IF v_allocated_cents IS NULL OR v_allocated_cents < 0 THEN
      RAISE EXCEPTION 'Sale line allocation failed; manual review required';
    END IF;

    SELECT round(coalesce(sum(ri.refund_amount), 0) * 100)::bigint
    INTO v_previous_refund_cents
    FROM public.sale_refund_items ri
    WHERE ri.sale_item_id = v_sale_item.id;

    v_target_cents := round(
      v_allocated_cents::numeric * (v_returned + v_item.quantity) / v_sale_item.quantity,
      0
    )::bigint;

    IF v_previous_refund_cents > v_target_cents THEN
      RAISE EXCEPTION 'Historical refunds exceed corrected discounted allocation for item %; manual reconciliation required',
        v_sale_item.id;
    END IF;

    v_amount_cents := v_target_cents - v_previous_refund_cents;
    v_total_cents := v_total_cents + v_amount_cents;
    v_refund_lines := v_refund_lines || jsonb_build_array(jsonb_build_object(
      'sale_item_id', v_sale_item.id,
      'quantity', v_item.quantity,
      'unit_price', v_sale_item.unit_price,
      'amount_cents', v_amount_cents
    ));
  END LOOP;

  IF v_total_cents <= 0 THEN
    RAISE EXCEPTION 'Refund amount must be positive';
  END IF;

  INSERT INTO public.sale_refunds(
    shop_id, sale_id, idempotency_key, reason, refund_method, refund_total, created_by
  )
  VALUES (
    p_shop_id, p_sale_id, p_idempotency_key, trim(p_reason), p_refund_method,
    v_total_cents::numeric / 100, auth.uid()
  )
  RETURNING id INTO v_refund_id;

  FOR v_item IN
    SELECT x.sale_item_id, x.quantity, x.unit_price, x.amount_cents
    FROM jsonb_to_recordset(v_refund_lines)
      AS x(sale_item_id uuid, quantity numeric, unit_price numeric, amount_cents bigint)
    ORDER BY x.sale_item_id
  LOOP
    INSERT INTO public.sale_refund_items(
      refund_id, sale_item_id, quantity, unit_price, refund_amount
    )
    VALUES (
      v_refund_id, v_item.sale_item_id, v_item.quantity, v_item.unit_price,
      v_item.amount_cents::numeric / 100
    );

    SELECT * INTO v_sale_item
    FROM public.sale_items
    WHERE id = v_item.sale_item_id AND sale_id = p_sale_id
    FOR UPDATE;

    IF v_sale_item.product_id IS NOT NULL THEN
      SELECT * INTO v_product
      FROM public.products
      WHERE id = v_sale_item.product_id AND shop_id = p_shop_id
      FOR UPDATE;

      IF FOUND THEN
        UPDATE public.products
        SET stock_quantity = stock_quantity + v_item.quantity
        WHERE id = v_product.id;

        INSERT INTO public.stock_movements(
          shop_id, product_id, movement_type, quantity_change,
          reference_id, note, created_by
        )
        VALUES (
          p_shop_id, v_product.id, 'return', v_item.quantity, v_refund_id,
          'Customer return: ' || trim(p_reason), auth.uid()
        );
      END IF;
    END IF;
  END LOOP;

  -- Restore accepted quantities to the original branch and write one audit row per product.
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

  IF NOT EXISTS (
    SELECT 1
    FROM public.sale_items si
    WHERE si.sale_id = p_sale_id
      AND si.quantity > coalesce((
        SELECT sum(ri.quantity)
        FROM public.sale_refund_items ri
        WHERE ri.sale_item_id = si.id
      ), 0)
  ) THEN
    UPDATE public.sales SET status = 'refunded' WHERE id = p_sale_id;
  END IF;

  RETURN QUERY SELECT v_refund_id, v_total_cents::numeric / 100;
END;
$$;

REVOKE ALL ON FUNCTION public.refund_sale(uuid,uuid,uuid,jsonb,text,text) FROM PUBLIC,anon;
GRANT EXECUTE ON FUNCTION public.refund_sale(uuid,uuid,uuid,jsonb,text,text) TO authenticated;

COMMENT ON COLUMN public.branch_stock_movements.refund_id IS
 'Refund reference for returned stock restored atomically to the original sale branch.';

COMMIT;
