-- GUNX SMART BUSINESS: branch-scoped low-stock alert events.
-- Apply after 0024-0031 on a tested branch-aware database.
-- This migration stores alert events and per-user recipients; it does not
-- claim native push delivery or POS sound until the client listener is shipped.

create table if not exists public.branch_stock_alerts (
  id uuid primary key default gen_random_uuid(),
  shop_id uuid not null references public.shops(id) on delete cascade,
  branch_id uuid not null,
  product_id uuid not null,
  quantity_at_alert numeric(14,3) not null check (quantity_at_alert >= 0),
  reorder_level_at_alert numeric(14,3) not null check (reorder_level_at_alert > 0),
  status text not null default 'active' check (status in ('active','resolved')),
  triggered_at timestamptz not null default now(),
  resolved_at timestamptz,
  constraint branch_stock_alerts_branch_fk
    foreign key (shop_id, branch_id) references public.branches(shop_id,id) on delete cascade,
  constraint branch_stock_alerts_product_fk
    foreign key (shop_id, product_id) references public.products(shop_id,id) on delete cascade,
  constraint branch_stock_alerts_resolution_check
    check ((status = 'active' and resolved_at is null) or (status = 'resolved' and resolved_at is not null))
);

create unique index if not exists branch_stock_alerts_one_active_product_location
  on public.branch_stock_alerts(shop_id, branch_id, product_id)
  where status = 'active';
create index if not exists branch_stock_alerts_branch_time_idx
  on public.branch_stock_alerts(shop_id, branch_id, triggered_at desc);

create table if not exists public.branch_stock_alert_recipients (
  alert_id uuid not null references public.branch_stock_alerts(id) on delete cascade,
  shop_id uuid not null references public.shops(id) on delete cascade,
  branch_id uuid not null,
  user_id uuid not null references auth.users(id) on delete cascade,
  delivered_at timestamptz,
  read_at timestamptz,
  primary key (alert_id, user_id),
  constraint branch_stock_alert_recipient_branch_fk
    foreign key (shop_id, branch_id) references public.branches(shop_id,id) on delete cascade
);

create index if not exists branch_stock_alert_recipients_user_unread_idx
  on public.branch_stock_alert_recipients(user_id, read_at)
  where read_at is null;

alter table public.branch_stock_alerts enable row level security;
alter table public.branch_stock_alert_recipients enable row level security;

drop policy if exists branch_stock_alerts_branch_read on public.branch_stock_alerts;
create policy branch_stock_alerts_branch_read on public.branch_stock_alerts
for select to authenticated
using (
  public.has_branch_access(shop_id, branch_id)
  and public.has_shop_role(shop_id, array['owner','manager','stockkeeper'])
);

drop policy if exists branch_stock_alert_recipients_self_read on public.branch_stock_alert_recipients;
create policy branch_stock_alert_recipients_self_read on public.branch_stock_alert_recipients
for select to authenticated
using (
  user_id = (select auth.uid())
  or public.has_shop_role(shop_id, array['owner'])
);

revoke all on public.branch_stock_alerts from public, anon, authenticated;
grant select on public.branch_stock_alerts to authenticated;
revoke all on public.branch_stock_alert_recipients from public, anon, authenticated;
grant select on public.branch_stock_alert_recipients to authenticated;

create or replace function public.emit_branch_low_stock_alert()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_alert_id uuid;
begin
  -- Resolve an active alert after replenishment or when the threshold is disabled.
  if new.reorder_level <= 0 or new.quantity > new.reorder_level then
    update public.branch_stock_alerts
    set status = 'resolved', resolved_at = now()
    where shop_id = new.shop_id
      and branch_id = new.branch_id
      and product_id = new.product_id
      and status = 'active';
    return new;
  end if;

  if tg_op = 'UPDATE' then
    -- Only a downward crossing, or enabling a positive threshold for an
    -- already-low item, creates an event. Repeated writes while low do not.
    if not (
      old.quantity > old.reorder_level
      or (old.reorder_level <= 0 and new.reorder_level > 0)
    ) then
      return new;
    end if;
  end if;
  -- On INSERT, a seeded zero-balance branch item is immediately eligible.

  insert into public.branch_stock_alerts(
    shop_id, branch_id, product_id, quantity_at_alert, reorder_level_at_alert
  ) values (
    new.shop_id, new.branch_id, new.product_id, new.quantity, new.reorder_level
  )
  on conflict (shop_id, branch_id, product_id) where status = 'active'
  do nothing
  returning id into v_alert_id;

  if v_alert_id is not null then
    -- Always notify the Boss; notify managers and stockkeepers only when
    -- explicitly assigned to this branch. No other branch receives the event.
    insert into public.branch_stock_alert_recipients(alert_id, shop_id, branch_id, user_id)
    select v_alert_id, new.shop_id, new.branch_id, sm.user_id
    from public.shop_members sm
    where sm.shop_id = new.shop_id
      and sm.role = 'owner'
    union
    select v_alert_id, new.shop_id, new.branch_id, smb.user_id
    from public.shop_member_branches smb
    join public.shop_members sm
      on sm.shop_id = smb.shop_id and sm.user_id = smb.user_id
    where smb.shop_id = new.shop_id
      and smb.branch_id = new.branch_id
      and sm.role in ('manager','stockkeeper')
    on conflict (alert_id, user_id) do nothing;
  end if;
  return new;
end;
$$;

drop trigger if exists branch_stock_low_alert_trigger on public.branch_stock;
create trigger branch_stock_low_alert_trigger
after insert or update of quantity, reorder_level on public.branch_stock
for each row
execute function public.emit_branch_low_stock_alert();

-- Notify authorized recipients about stock that was already below threshold
-- before this migration was installed. Existing balances are not modified.
with inserted_alerts as (
  insert into public.branch_stock_alerts(
    shop_id, branch_id, product_id, quantity_at_alert, reorder_level_at_alert
  )
  select shop_id, branch_id, product_id, quantity, reorder_level
  from public.branch_stock
  where reorder_level > 0 and quantity <= reorder_level
  on conflict (shop_id, branch_id, product_id) where status = 'active'
  do nothing
  returning id, shop_id, branch_id
)
insert into public.branch_stock_alert_recipients(alert_id, shop_id, branch_id, user_id)
select ia.id, ia.shop_id, ia.branch_id, sm.user_id
from inserted_alerts ia
join public.shop_members sm on sm.shop_id = ia.shop_id and sm.role = 'owner'
union
select ia.id, ia.shop_id, ia.branch_id, smb.user_id
from inserted_alerts ia
join public.shop_member_branches smb
  on smb.shop_id = ia.shop_id and smb.branch_id = ia.branch_id
join public.shop_members sm
  on sm.shop_id = smb.shop_id and sm.user_id = smb.user_id
where sm.role in ('manager','stockkeeper')
on conflict (alert_id, user_id) do nothing;

create or replace function public.get_my_branch_stock_alerts(p_shop_id uuid)
returns table (
  alert_id uuid,
  branch_id uuid,
  branch_name text,
  product_id uuid,
  product_name text,
  quantity_at_alert numeric,
  reorder_level numeric,
  status text,
  triggered_at timestamptz,
  read_at timestamptz
)
language plpgsql
stable
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;

  return query
  select a.id, a.branch_id, b.name, a.product_id, p.name,
         a.quantity_at_alert, a.reorder_level_at_alert, a.status,
         a.triggered_at, r.read_at
  from public.branch_stock_alert_recipients r
  join public.branch_stock_alerts a on a.id = r.alert_id
  join public.branches b on b.shop_id = a.shop_id and b.id = a.branch_id
  join public.products p on p.shop_id = a.shop_id and p.id = a.product_id
  where r.user_id = auth.uid()
    and a.shop_id = p_shop_id
  order by a.triggered_at desc
  limit 100;
end;
$$;

revoke all on function public.emit_branch_low_stock_alert() from public, anon, authenticated;
revoke all on function public.get_my_branch_stock_alerts(uuid) from public, anon;
grant execute on function public.get_my_branch_stock_alerts(uuid) to authenticated;

create or replace function public.mark_branch_stock_alert_read(p_alert_id uuid)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  update public.branch_stock_alert_recipients
  set read_at = coalesce(read_at, now())
  where alert_id = p_alert_id and user_id = auth.uid();
  if not found then
    raise exception 'Alert not found or not assigned to this user';
  end if;
end;
$$;

revoke all on function public.mark_branch_stock_alert_read(uuid) from public, anon;
grant execute on function public.mark_branch_stock_alert_read(uuid) to authenticated;

create or replace function public.set_branch_stock_reorder_level(
  p_shop_id uuid,
  p_branch_id uuid,
  p_product_id uuid,
  p_reorder_level numeric
)
returns numeric
language plpgsql
security definer
set search_path = public, pg_temp
as $
declare
  v_level numeric(14,3);
begin
  if auth.uid() is null then
    raise exception 'Authentication required';
  end if;
  if p_reorder_level is null or p_reorder_level < 0 or p_reorder_level > 100000000 then
    raise exception 'Invalid reorder threshold';
  end if;
  if not public.has_shop_role(p_shop_id, array['owner','manager'])
     or not public.has_branch_access(p_shop_id, p_branch_id) then
    raise exception 'Only the business owner or authorized manager can configure this branch threshold';
  end if;

  update public.branch_stock
  set reorder_level = round(p_reorder_level, 3), updated_at = now()
  where shop_id = p_shop_id
    and branch_id = p_branch_id
    and product_id = p_product_id
  returning reorder_level into v_level;

  if not found then
    raise exception 'Product stock record not found in this branch';
  end if;
  return v_level;
end;
$;

revoke all on function public.set_branch_stock_reorder_level(uuid,uuid,uuid,numeric) from public, anon;
grant execute on function public.set_branch_stock_reorder_level(uuid,uuid,uuid,numeric) to authenticated;

comment on table public.branch_stock_alerts is
  'One deduplicated low-stock event per product/location threshold crossing; resolved when stock is replenished above threshold.';
comment on table public.branch_stock_alert_recipients is
  'Boss and explicitly assigned managers/stockkeepers eligible to see a branch-specific low-stock event.';
comment on function public.get_my_branch_stock_alerts(uuid) is
  'Returns low-stock alerts addressed to the signed-in user within one of their authorized business tenants.';
