-- Restore returned base-stock units to the exact branch where the sale occurred.
-- This trigger runs in the refund transaction, so branch stock, aggregate stock,
-- refund records and both stock ledgers commit or roll back together.
alter table public.sale_refunds
  add constraint sale_refunds_shop_id_id_unique unique(shop_id,id);

alter table public.branch_stock_movements
  add column if not exists refund_id uuid;

alter table public.branch_stock_movements
  drop constraint if exists branch_stock_movements_movement_type_check;
alter table public.branch_stock_movements
  add constraint branch_stock_movements_movement_type_check
  check(movement_type in ('transfer_out','transfer_in','receive_in','sale_out','sale_return_in'));

alter table public.branch_stock_movements
  drop constraint if exists branch_stock_movements_sign_check;
alter table public.branch_stock_movements
  add constraint branch_stock_movements_sign_check
  check (
    (movement_type='transfer_out' and quantity_change < 0)
    or (movement_type in ('transfer_in','receive_in','sale_return_in') and quantity_change > 0)
    or (movement_type='sale_out' and quantity_change < 0)
  );

alter table public.branch_stock_movements
  drop constraint if exists branch_stock_movements_reference_check;
alter table public.branch_stock_movements
  add constraint branch_stock_movements_reference_check
  check(num_nonnulls(transfer_id,receipt_id,sale_id,refund_id)=1);

alter table public.branch_stock_movements
  add constraint branch_stock_movements_refund_fk
  foreign key(shop_id,refund_id)
  references public.sale_refunds(shop_id,id) on delete restrict;

create unique index if not exists branch_stock_movements_refund_once
  on public.branch_stock_movements(refund_id,product_id,movement_type)
  where refund_id is not null;

create or replace function public.restore_branch_stock_for_refund_item()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $restore_branch_refund$
declare
  v_shop_id uuid;
  v_branch_id uuid;
  v_product_id uuid;
begin
  select r.shop_id,s.branch_id,si.product_id
    into v_shop_id,v_branch_id,v_product_id
  from public.sale_refunds r
  join public.sales s on s.id=r.sale_id and s.shop_id=r.shop_id
  join public.sale_items si on si.id=new.sale_item_id and si.sale_id=s.id
  where r.id=new.refund_id;

  if not found or v_branch_id is null or v_product_id is null then
    raise exception 'Refund cannot restore branch stock: sale branch or product is missing';
  end if;

  update public.branch_stock
  set quantity=quantity+new.quantity,updated_at=now()
  where shop_id=v_shop_id and branch_id=v_branch_id and product_id=v_product_id;
  if not found then
    raise exception 'Branch stock balance is missing for the returned product';
  end if;

  insert into public.branch_stock_movements(
    shop_id,branch_id,product_id,refund_id,movement_type,quantity_change,created_by
  ) values (
    v_shop_id,v_branch_id,v_product_id,new.refund_id,'sale_return_in',new.quantity,auth.uid()
  );

  return new;
end;
$restore_branch_refund$;

revoke all on function public.restore_branch_stock_for_refund_item() from public,anon,authenticated;
drop trigger if exists sale_refund_item_restore_branch_stock on public.sale_refund_items;
create trigger sale_refund_item_restore_branch_stock
after insert on public.sale_refund_items
for each row execute function public.restore_branch_stock_for_refund_item();

comment on function public.restore_branch_stock_for_refund_item() is
'Atomically restores returned base units to the original sale branch and writes one branch stock return ledger entry per refund line.';
