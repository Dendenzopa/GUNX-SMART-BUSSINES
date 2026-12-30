-- GUNX SMART BUSINESS: auditable branch stock adjustments and branch-scoped alerts.
-- Built for the current branch_stock_movements ledger; no legacy stock_movements.branch_id assumption.

create table if not exists public.branch_stock_adjustments (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  branch_id uuid not null,
  product_id uuid not null,
  adjustment_type text not null check (adjustment_type in ('count','damage','loss','correction')),
  quantity_before numeric(14,3) not null check (quantity_before >= 0),
  quantity_after numeric(14,3) not null check (quantity_after >= 0),
  quantity_change numeric(14,3) not null,
  reason text not null check (length(trim(reason)) between 3 and 500),
  idempotency_key uuid not null,
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  unique (shop_id,id),
  unique (shop_id,idempotency_key),
  constraint branch_stock_adjustments_branch_fk
    foreign key (shop_id,branch_id) references public.branches(shop_id,id) on delete cascade,
  constraint branch_stock_adjustments_product_fk
    foreign key (shop_id,product_id) references public.products(shop_id,id) on delete restrict,
  constraint branch_stock_adjustments_quantity_math
    check (quantity_after - quantity_before = quantity_change)
);

create index if not exists branch_stock_adjustments_branch_date_idx
  on public.branch_stock_adjustments(shop_id,branch_id,created_at desc);
create index if not exists branch_stock_adjustments_product_date_idx
  on public.branch_stock_adjustments(shop_id,product_id,created_at desc);

alter table public.branch_stock_movements
  add column if not exists adjustment_id uuid;
alter table public.branch_stock_movements
  add column if not exists pharmacy_receipt_id uuid;

alter table public.branch_stock_movements
  drop constraint if exists branch_stock_movements_movement_type_check;
alter table public.branch_stock_movements
  add constraint branch_stock_movements_movement_type_check
  check (movement_type = any(array[
    'transfer_out','transfer_in','receive_in','sale_out',
    'pharmacy_receive_in','pharmacy_opening_in','pharmacy_dispense_out',
    'pharmacy_adjust_in','pharmacy_adjust_out','adjustment_in','adjustment_out'
  ]::text[]));

alter table public.branch_stock_movements
  drop constraint if exists branch_stock_movements_sign_check;
alter table public.branch_stock_movements
  add constraint branch_stock_movements_sign_check check (
    (movement_type in ('transfer_out','sale_out','pharmacy_dispense_out','pharmacy_adjust_out','adjustment_out') and quantity_change < 0)
    or
    (movement_type in ('transfer_in','receive_in','pharmacy_receive_in','pharmacy_opening_in','pharmacy_adjust_in','adjustment_in') and quantity_change > 0)
  );

alter table public.branch_stock_movements
  drop constraint if exists branch_stock_movements_reference_check;
alter table public.branch_stock_movements
  add constraint branch_stock_movements_reference_check
  check (num_nonnulls(transfer_id,receipt_id,sale_id,pharmacy_receipt_id,adjustment_id)=1);

alter table public.branch_stock_movements
  drop constraint if exists branch_stock_movements_adjustment_fk;
alter table public.branch_stock_movements
  add constraint branch_stock_movements_adjustment_fk
  foreign key (shop_id,adjustment_id)
  references public.branch_stock_adjustments(shop_id,id) on delete restrict;

alter table public.branch_stock_adjustments enable row level security;
drop policy if exists branch_stock_adjustments_select on public.branch_stock_adjustments;
create policy branch_stock_adjustments_select on public.branch_stock_adjustments
for select to authenticated
using (
  public.has_branch_access(shop_id,branch_id)
  and (
    public.has_shop_role(shop_id,array['owner','manager','stockkeeper']::text[])
    or public.has_shop_permission(shop_id,'stock.manage')
  )
);
revoke all on public.branch_stock_adjustments from public,anon,authenticated;
grant select on public.branch_stock_adjustments to authenticated;

create or replace function public.adjust_branch_stock(
  p_shop_id uuid,
  p_branch_id uuid,
  p_product_id uuid,
  p_adjustment_type text,
  p_quantity numeric,
  p_reason text,
  p_idempotency_key uuid
)
returns table(adjustment_id uuid,quantity_before numeric,quantity_after numeric,quantity_change numeric)
language plpgsql
security definer
set search_path=public,pg_temp
as $adjust_branch_stock$
declare
  v_user uuid := auth.uid();
  v_before numeric(14,3);
  v_after numeric(14,3);
  v_delta numeric(14,3);
  v_existing public.branch_stock_adjustments%rowtype;
  v_adjustment_id uuid;
  v_reason text := trim(coalesce(p_reason,''));
  v_allowed boolean;
begin
  if v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if p_shop_id is null or p_branch_id is null or p_product_id is null then
    raise exception 'Business, branch and product are required' using errcode='22023';
  end if;
  if p_idempotency_key is null then raise exception 'Idempotency key is required' using errcode='22023'; end if;
  if p_adjustment_type not in ('count','damage','loss','correction') then
    raise exception 'Invalid stock adjustment type' using errcode='22023';
  end if;
  if p_quantity is null or abs(p_quantity)>100000000 then raise exception 'Invalid stock quantity' using errcode='22023'; end if;
  if length(v_reason)<3 or length(v_reason)>500 then
    raise exception 'Reason must contain between 3 and 500 characters' using errcode='22023';
  end if;
  if p_adjustment_type in ('damage','loss') and p_quantity<=0 then
    raise exception 'Damage/loss quantity must be greater than zero' using errcode='22023';
  end if;
  if p_adjustment_type='count' and p_quantity<0 then
    raise exception 'Counted stock cannot be negative' using errcode='22023';
  end if;
  if p_adjustment_type='correction' and p_quantity=0 then
    raise exception 'Correction quantity cannot be zero' using errcode='22023';
  end if;
  if not public.has_branch_access(p_shop_id,p_branch_id) then
    raise exception 'Not assigned to this branch' using errcode='42501';
  end if;
  v_allowed := public.has_shop_role(p_shop_id,array['owner','stockkeeper']::text[])
    or public.has_shop_permission(p_shop_id,'stock.manage');
  if not v_allowed then raise exception 'Stock adjustment permission required' using errcode='42501'; end if;

  perform pg_advisory_xact_lock(hashtextextended(
    p_shop_id::text||':branch-stock-adjustment:'||p_idempotency_key::text,0
  ));
  select * into v_existing from public.branch_stock_adjustments
  where shop_id=p_shop_id and idempotency_key=p_idempotency_key;
  if found then
    if v_existing.branch_id is distinct from p_branch_id
      or v_existing.product_id is distinct from p_product_id
      or v_existing.adjustment_type is distinct from p_adjustment_type
      or v_existing.reason is distinct from v_reason
      or (p_adjustment_type='count' and v_existing.quantity_after is distinct from round(p_quantity,3))
      or (p_adjustment_type<>'count' and v_existing.quantity_change is distinct from
        case when p_adjustment_type in ('damage','loss') then -round(p_quantity,3) else round(p_quantity,3) end)
    then raise exception 'Idempotency key was reused for a different stock adjustment' using errcode='22023'; end if;
    return query select v_existing.id,v_existing.quantity_before,v_existing.quantity_after,v_existing.quantity_change;
    return;
  end if;

  perform 1 from public.products
  where id=p_product_id and shop_id=p_shop_id and active
  for update;
  if not found then raise exception 'Product not found or inactive in this business'; end if;

  select bs.quantity into v_before from public.branch_stock bs
  where bs.shop_id=p_shop_id and bs.branch_id=p_branch_id and bs.product_id=p_product_id
  for update;
  if not found then raise exception 'Branch stock record not found'; end if;

  if p_adjustment_type='count' then
    v_after:=round(p_quantity,3);
  elsif p_adjustment_type in ('damage','loss') then
    v_after:=v_before-round(p_quantity,3);
  else
    v_after:=v_before+round(p_quantity,3);
  end if;
  if v_after<0 then raise exception 'Adjustment would make branch stock negative' using errcode='23514'; end if;
  v_delta:=v_after-v_before;

  if (select stock_quantity+v_delta from public.products where id=p_product_id and shop_id=p_shop_id)<0 then
    raise exception 'Adjustment would make business stock total negative' using errcode='23514';
  end if;

  update public.branch_stock set quantity=v_after,updated_at=now()
  where shop_id=p_shop_id and branch_id=p_branch_id and product_id=p_product_id;
  update public.products set stock_quantity=stock_quantity+v_delta
  where shop_id=p_shop_id and id=p_product_id;

  insert into public.branch_stock_adjustments(
    shop_id,branch_id,product_id,adjustment_type,quantity_before,quantity_after,
    quantity_change,reason,idempotency_key,created_by
  ) values (
    p_shop_id,p_branch_id,p_product_id,p_adjustment_type,v_before,v_after,
    v_delta,v_reason,p_idempotency_key,v_user
  ) returning id into v_adjustment_id;

  if v_delta<>0 then
    insert into public.branch_stock_movements(
      shop_id,branch_id,product_id,adjustment_id,movement_type,quantity_change,created_by
    ) values (
      p_shop_id,p_branch_id,p_product_id,v_adjustment_id,
      case when v_delta>0 then 'adjustment_in' else 'adjustment_out' end,
      v_delta,v_user
    );
  end if;
  return query select v_adjustment_id,v_before,v_after,v_delta;
end;
$adjust_branch_stock$;

revoke all on function public.adjust_branch_stock(uuid,uuid,uuid,text,numeric,text,uuid) from public,anon;
grant execute on function public.adjust_branch_stock(uuid,uuid,uuid,text,numeric,text,uuid) to authenticated;

create table if not exists public.branch_stock_alerts (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  branch_id uuid not null,
  product_id uuid not null,
  quantity_at_alert numeric(14,3) not null check(quantity_at_alert>=0),
  reorder_level_at_alert numeric(14,3) not null check(reorder_level_at_alert>0),
  status text not null default 'active' check(status in ('active','resolved')),
  triggered_at timestamptz not null default now(),
  resolved_at timestamptz,
  unique(shop_id,id),
  constraint branch_stock_alerts_branch_fk foreign key(shop_id,branch_id)
    references public.branches(shop_id,id) on delete cascade,
  constraint branch_stock_alerts_product_fk foreign key(shop_id,product_id)
    references public.products(shop_id,id) on delete cascade,
  constraint branch_stock_alerts_resolution_check
    check((status='active' and resolved_at is null) or (status='resolved' and resolved_at is not null))
);
create unique index if not exists branch_stock_alerts_one_active_product_location
  on public.branch_stock_alerts(shop_id,branch_id,product_id) where status='active';
create index if not exists branch_stock_alerts_branch_time_idx
  on public.branch_stock_alerts(shop_id,branch_id,triggered_at desc);

create table if not exists public.branch_stock_alert_recipients (
  alert_id uuid not null,
  shop_id uuid not null,
  branch_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  delivered_at timestamptz,
  read_at timestamptz,
  primary key(alert_id,user_id),
  foreign key(shop_id,alert_id) references public.branch_stock_alerts(shop_id,id) on delete cascade,
  foreign key(shop_id,branch_id) references public.branches(shop_id,id) on delete cascade
);
create index if not exists branch_stock_alert_recipients_user_unread_idx
  on public.branch_stock_alert_recipients(user_id,read_at) where read_at is null;

alter table public.branch_stock_alerts enable row level security;
alter table public.branch_stock_alert_recipients enable row level security;
drop policy if exists branch_stock_alert_recipients_self_read on public.branch_stock_alert_recipients;
create policy branch_stock_alert_recipients_self_read on public.branch_stock_alert_recipients
for select to authenticated using(user_id=(select auth.uid()));
revoke all on public.branch_stock_alerts from public,anon,authenticated;
revoke all on public.branch_stock_alert_recipients from public,anon,authenticated;
grant select on public.branch_stock_alert_recipients to authenticated;

create or replace function public.emit_branch_low_stock_alert()
returns trigger
language plpgsql
security definer
set search_path=public,pg_temp
as $emit_low_stock_alert$
declare v_alert_id uuid;
begin
  if new.reorder_level<=0 or new.quantity>new.reorder_level then
    update public.branch_stock_alerts set status='resolved',resolved_at=now()
    where shop_id=new.shop_id and branch_id=new.branch_id and product_id=new.product_id and status='active';
    return new;
  end if;

  if tg_op='UPDATE' and not (
    old.quantity>old.reorder_level
    or (old.reorder_level<=0 and new.reorder_level>0)
  ) then return new; end if;

  insert into public.branch_stock_alerts(shop_id,branch_id,product_id,quantity_at_alert,reorder_level_at_alert)
  values(new.shop_id,new.branch_id,new.product_id,new.quantity,new.reorder_level)
  on conflict(shop_id,branch_id,product_id) where status='active' do nothing
  returning id into v_alert_id;

  if v_alert_id is not null then
    insert into public.branch_stock_alert_recipients(alert_id,shop_id,branch_id,user_id)
    select v_alert_id,new.shop_id,new.branch_id,sm.user_id
    from public.shop_members sm
    where sm.shop_id=new.shop_id and sm.role='owner'
    union
    select v_alert_id,new.shop_id,new.branch_id,smb.user_id
    from public.shop_member_branches smb
    join public.shop_members sm on sm.shop_id=smb.shop_id and sm.user_id=smb.user_id
    where smb.shop_id=new.shop_id and smb.branch_id=new.branch_id
      and sm.role in ('manager','stockkeeper')
    on conflict(alert_id,user_id) do nothing;
  end if;
  return new;
end;
$emit_low_stock_alert$;

drop trigger if exists branch_stock_low_alert_trigger on public.branch_stock;
create trigger branch_stock_low_alert_trigger
after insert or update of quantity,reorder_level on public.branch_stock
for each row execute function public.emit_branch_low_stock_alert();

create or replace function public.get_my_branch_stock_alerts(p_shop_id uuid,p_branch_id uuid)
returns table(
  alert_id uuid,branch_id uuid,branch_name text,product_id uuid,product_name text,
  quantity_at_alert numeric,reorder_level numeric,status text,triggered_at timestamptz,read_at timestamptz
)
language plpgsql stable security definer set search_path=public,pg_temp
as $get_my_stock_alerts$
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
  return query
  select a.id,a.branch_id,b.name,a.product_id,p.name,a.quantity_at_alert,
    a.reorder_level_at_alert,a.status,a.triggered_at,r.read_at
  from public.branch_stock_alert_recipients r
  join public.branch_stock_alerts a on a.shop_id=r.shop_id and a.id=r.alert_id
  join public.branches b on b.shop_id=a.shop_id and b.id=a.branch_id
  join public.products p on p.shop_id=a.shop_id and p.id=a.product_id
  where r.user_id=auth.uid() and a.shop_id=p_shop_id and a.branch_id=p_branch_id
  order by a.triggered_at desc limit 100;
end;
$get_my_stock_alerts$;

create or replace function public.mark_branch_stock_alert_read(p_alert_id uuid)
returns void language plpgsql security definer set search_path=public,pg_temp
as $mark_stock_alert_read$
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
  update public.branch_stock_alert_recipients set read_at=coalesce(read_at,now())
  where alert_id=p_alert_id and user_id=auth.uid();
  if not found then raise exception 'Alert not found or not assigned to this user' using errcode='42501'; end if;
end;
$mark_stock_alert_read$;

create or replace function public.set_branch_stock_reorder_level(
  p_shop_id uuid,p_branch_id uuid,p_product_id uuid,p_reorder_level numeric
)
returns numeric language plpgsql security definer set search_path=public,pg_temp
as $set_branch_reorder$
declare v_level numeric(14,3);
begin
  if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
  if p_reorder_level is null or p_reorder_level<0 or p_reorder_level>100000000 then
    raise exception 'Invalid reorder threshold' using errcode='22023';
  end if;
  if not public.has_branch_access(p_shop_id,p_branch_id)
    or not (public.has_shop_role(p_shop_id,array['owner','manager']::text[])
      or public.has_shop_permission(p_shop_id,'stock.manage')) then
    raise exception 'Stock threshold management permission required' using errcode='42501';
  end if;
  update public.branch_stock set reorder_level=round(p_reorder_level,3),updated_at=now()
  where shop_id=p_shop_id and branch_id=p_branch_id and product_id=p_product_id
  returning reorder_level into v_level;
  if not found then raise exception 'Branch stock record not found'; end if;
  return v_level;
end;
$set_branch_reorder$;

revoke all on function public.emit_branch_low_stock_alert() from public,anon,authenticated;
revoke all on function public.get_my_branch_stock_alerts(uuid,uuid) from public,anon;
grant execute on function public.get_my_branch_stock_alerts(uuid,uuid) to authenticated;
revoke all on function public.mark_branch_stock_alert_read(uuid) from public,anon;
grant execute on function public.mark_branch_stock_alert_read(uuid) to authenticated;
revoke all on function public.set_branch_stock_reorder_level(uuid,uuid,uuid,numeric) from public,anon;
grant execute on function public.set_branch_stock_reorder_level(uuid,uuid,uuid,numeric) to authenticated;

comment on table public.branch_stock_adjustments is
  'Append-only audit ledger for branch stock counts, damage, loss and corrections.';
comment on table public.branch_stock_alerts is
  'Deduplicated low-stock events per product and branch, resolved when stock is replenished or threshold disabled.';
