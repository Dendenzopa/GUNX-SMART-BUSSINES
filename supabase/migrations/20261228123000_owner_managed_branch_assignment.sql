-- GUNX SMART BUSINESS: owner-managed branch assignment and read isolation.
-- Feature branch only. Do not apply until the complete branch-aware transaction RPCs
-- and legacy RPC lockdown are reviewed together.
begin;

-- Existing employees are intentionally left NULL (Unassigned).
alter table public.shop_members
  add column if not exists branch_id uuid;

alter table public.shop_members
  add constraint shop_members_branch_shop_fk
  foreign key (branch_id, shop_id)
  references public.shop_branches(id, shop_id)
  on delete set null (branch_id);

create index if not exists shop_members_branch_idx
  on public.shop_members(shop_id, branch_id)
  where branch_id is not null;

-- Owners may administer every branch. Other staff must be assigned to the exact branch.
create or replace function public.has_shop_branch_access(
  p_shop_id uuid,
  p_branch_id uuid
)
returns boolean
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select
    auth.uid() is not null
    and p_shop_id is not null
    and p_branch_id is not null
    and (
      public.has_shop_role(p_shop_id, array['owner']::text[])
      or exists (
        select 1
        from public.shop_members sm
        join public.shop_branches b
          on b.id = sm.branch_id and b.shop_id = sm.shop_id
        where sm.shop_id = p_shop_id
          and sm.user_id = auth.uid()
          and sm.branch_id = p_branch_id
          and b.active
      )
    );
$$;
revoke all on function public.has_shop_branch_access(uuid,uuid) from public, anon;
grant execute on function public.has_shop_branch_access(uuid,uuid) to authenticated;

-- Owner-only assignment. Passing NULL deliberately unassigns a staff member.
create or replace function public.assign_shop_member_branch(
  p_shop_id uuid,
  p_user_id uuid,
  p_branch_id uuid
)
returns boolean
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null
     or not public.has_shop_role(p_shop_id, array['owner']::text[]) then
    raise exception 'Only the shop owner can assign staff branches'
      using errcode = '42501';
  end if;

  if p_user_id is null or p_user_id = auth.uid() then
    raise exception 'Select a staff member to assign';
  end if;

  if not exists (
    select 1 from public.shop_members sm
    where sm.shop_id = p_shop_id
      and sm.user_id = p_user_id
      and sm.role <> 'owner'
  ) then
    raise exception 'Staff member not found in this shop';
  end if;

  if p_branch_id is not null and not exists (
    select 1 from public.shop_branches b
    where b.id = p_branch_id
      and b.shop_id = p_shop_id
      and b.active
  ) then
    raise exception 'Branch does not belong to this shop or is inactive';
  end if;

  update public.shop_members
  set branch_id = p_branch_id
  where shop_id = p_shop_id
    and user_id = p_user_id
    and role <> 'owner';

  return true;
end;
$$;
revoke all on function public.assign_shop_member_branch(uuid,uuid,uuid) from public, anon;
grant execute on function public.assign_shop_member_branch(uuid,uuid,uuid) to authenticated;

-- New operational tables are read-only to clients for now. All writes will be via
-- branch-aware atomic RPCs added in a subsequent migration.
grant select on public.shop_branches,
  public.product_units,
  public.product_unit_prices,
  public.branch_inventory,
  public.stock_transfers,
  public.stock_transfer_items,
  public.stock_purchases,
  public.stock_purchase_items
to authenticated;

drop policy if exists shop_branches_assigned_select on public.shop_branches;
create policy shop_branches_assigned_select
on public.shop_branches for select to authenticated
using (public.has_shop_branch_access(shop_id, id));

drop policy if exists product_units_assigned_select on public.product_units;
create policy product_units_assigned_select
on public.product_units for select to authenticated
using (
  public.has_shop_role(shop_id, array['owner']::text[])
  or exists (
    select 1 from public.shop_members sm
    where sm.shop_id = product_units.shop_id
      and sm.user_id = auth.uid()
      and sm.branch_id is not null
  )
);

drop policy if exists product_unit_prices_assigned_select on public.product_unit_prices;
create policy product_unit_prices_assigned_select
on public.product_unit_prices for select to authenticated
using (
  public.has_shop_role(shop_id, array['owner']::text[])
  or exists (
    select 1 from public.shop_members sm
    where sm.shop_id = product_unit_prices.shop_id
      and sm.user_id = auth.uid()
      and sm.branch_id is not null
  )
);

drop policy if exists branch_inventory_assigned_select on public.branch_inventory;
create policy branch_inventory_assigned_select
on public.branch_inventory for select to authenticated
using (public.has_shop_branch_access(shop_id, branch_id));

drop policy if exists stock_transfers_branch_select on public.stock_transfers;
create policy stock_transfers_branch_select
on public.stock_transfers for select to authenticated
using (
  public.has_shop_role(shop_id, array['owner']::text[])
  or public.has_shop_branch_access(shop_id, from_branch_id)
  or public.has_shop_branch_access(shop_id, to_branch_id)
);

drop policy if exists stock_transfer_items_branch_select on public.stock_transfer_items;
create policy stock_transfer_items_branch_select
on public.stock_transfer_items for select to authenticated
using (
  exists (
    select 1 from public.stock_transfers st
    where st.id = stock_transfer_items.transfer_id
      and (
        public.has_shop_role(st.shop_id, array['owner']::text[])
        or public.has_shop_branch_access(st.shop_id, st.from_branch_id)
        or public.has_shop_branch_access(st.shop_id, st.to_branch_id)
      )
  )
);

drop policy if exists stock_purchases_branch_select on public.stock_purchases;
create policy stock_purchases_branch_select
on public.stock_purchases for select to authenticated
using (public.has_shop_branch_access(shop_id, branch_id));

drop policy if exists stock_purchase_items_branch_select on public.stock_purchase_items;
create policy stock_purchase_items_branch_select
on public.stock_purchase_items for select to authenticated
using (
  exists (
    select 1 from public.stock_purchases sp
    where sp.id = stock_purchase_items.purchase_id
      and public.has_shop_branch_access(sp.shop_id, sp.branch_id)
  )
);

commit;
