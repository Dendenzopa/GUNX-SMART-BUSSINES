-- GUNX SMART BUSINESS: enforce two-party consent for company-group shop links.
-- A group owner/admin requests a link; the shop owner approves or rejects it.
-- The trigger protects direct PostgREST updates as well as RPC callers.

create table if not exists public.company_group_shop_link_requests (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.company_groups(id) on delete cascade,
  shop_id uuid not null references public.shops(id) on delete cascade,
  requested_by uuid not null references auth.users(id) on delete restrict,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id) on delete restrict,
  reviewed_at timestamptz,
  check ((status = 'pending' and reviewed_by is null and reviewed_at is null)
      or (status in ('approved','rejected') and reviewed_by is not null and reviewed_at is not null))
);

create unique index if not exists company_group_shop_link_one_pending_idx
  on public.company_group_shop_link_requests(shop_id)
  where status = 'pending';
create index if not exists company_group_shop_link_requests_group_idx
  on public.company_group_shop_link_requests(group_id,status,created_at desc);

alter table public.company_group_shop_link_requests enable row level security;
drop policy if exists company_group_shop_link_requests_select on public.company_group_shop_link_requests;
create policy company_group_shop_link_requests_select
on public.company_group_shop_link_requests
for select to authenticated
using (
  public.has_shop_role(shop_id,array['owner'])
  or public.has_company_group_role(group_id,array['group_owner','group_admin'])
);
grant select on public.company_group_shop_link_requests to authenticated;
revoke insert, update, delete on public.company_group_shop_link_requests from anon, authenticated;

-- Keep the existing RPC name so the mobile client requests approval rather
-- than silently linking the shop before its owner has consented.
create or replace function public.add_shop_to_company_group(
  p_group_id uuid,
  p_shop_id uuid
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if not public.has_company_group_role(p_group_id,array['group_owner','group_admin']) then
    raise exception 'Only a company-group owner or admin may request a shop link';
  end if;
  if not exists (select 1 from public.shops where id = p_shop_id and company_group_id is null) then
    raise exception 'Shop not found or already linked to a company group';
  end if;
  if exists (select 1 from public.company_group_shop_link_requests
             where shop_id = p_shop_id and status = 'pending') then
    raise exception 'A shop-link request is already pending for this business';
  end if;
  insert into public.company_group_shop_link_requests(group_id,shop_id,requested_by)
  values (p_group_id,p_shop_id,auth.uid());
end;
$$;
revoke all on function public.add_shop_to_company_group(uuid,uuid) from public, anon;
grant execute on function public.add_shop_to_company_group(uuid,uuid) to authenticated;

create or replace function public.get_pending_company_group_shop_link_requests()
returns table(
  request_id uuid,
  group_id uuid,
  shop_id uuid,
  group_name text,
  shop_name text,
  requested_at timestamptz
)
language sql
stable
security definer
set search_path = public, pg_temp
as $$
  select r.id,r.group_id,r.shop_id,g.name::text,s.name::text,r.created_at
  from public.company_group_shop_link_requests r
  join public.company_groups g on g.id = r.group_id
  join public.shops s on s.id = r.shop_id
  where r.status = 'pending'
    and public.has_shop_role(r.shop_id,array['owner'])
  order by r.created_at asc;
$$;
revoke all on function public.get_pending_company_group_shop_link_requests() from public, anon;
grant execute on function public.get_pending_company_group_shop_link_requests() to authenticated;

create or replace function public.review_company_group_shop_link_request(
  p_request_id uuid,
  p_approve boolean
)
returns void
language plpgsql
security definer
set search_path = public, pg_temp
as $$
declare
  v_request public.company_group_shop_link_requests%rowtype;
begin
  if auth.uid() is null then raise exception 'Authentication required'; end if;
  if p_approve is null then raise exception 'An approval decision is required'; end if;

  select * into v_request
  from public.company_group_shop_link_requests
  where id = p_request_id
  for update;

  if not found or v_request.status <> 'pending' then
    raise exception 'Shop-link request does not exist or is no longer pending';
  end if;
  if not public.has_shop_role(v_request.shop_id,array['owner']) then
    raise exception 'Only the shop owner may approve or reject this request';
  end if;

  update public.company_group_shop_link_requests
  set status = case when p_approve then 'approved' else 'rejected' end,
      reviewed_by = auth.uid(), reviewed_at = now()
  where id = p_request_id;

  if p_approve then
    update public.shops
    set company_group_id = v_request.group_id
    where id = v_request.shop_id and company_group_id is null;
    if not found then
      raise exception 'Shop is already linked to another group or no longer exists';
    end if;
  end if;
end;
$$;
revoke all on function public.review_company_group_shop_link_request(uuid,boolean) from public, anon;
grant execute on function public.review_company_group_shop_link_request(uuid,boolean) to authenticated;

create or replace function public.guard_shop_company_group_change()
returns trigger
language plpgsql
security definer
set search_path = public, pg_temp
as $$
begin
  if new.company_group_id is not distinct from old.company_group_id then
    return new;
  end if;

  if auth.uid() is null then
    raise exception 'Authentication required to change company-group association';
  end if;
  if not public.has_shop_role(old.id,array['owner']) then
    raise exception 'Only the shop owner may change its company-group association';
  end if;

  if old.company_group_id is not null and new.company_group_id is not null then
    raise exception 'Unlink the shop from its current group before linking another group';
  end if;

  if old.company_group_id is null and new.company_group_id is not null then
    if not exists (
      select 1 from public.company_group_shop_link_requests r
      where r.shop_id = old.id
        and r.group_id = new.company_group_id
        and r.status = 'approved'
        and r.reviewed_by = auth.uid()
    ) then
      raise exception 'A pending group request must be approved by the shop owner before linking';
    end if;
  elsif old.company_group_id is not null and new.company_group_id is null then
    if not public.has_company_group_role(old.company_group_id,array['group_owner','group_admin']) then
      raise exception 'A group owner or administrator must authorize shop unlinking';
    end if;
  end if;

  return new;
end;
$$;

revoke all on function public.guard_shop_company_group_change() from public, anon, authenticated;
drop trigger if exists shops_company_group_consent_guard on public.shops;
create trigger shops_company_group_consent_guard
before update of company_group_id on public.shops
for each row execute function public.guard_shop_company_group_change();

comment on table public.company_group_shop_link_requests is
  'Two-party company-group shop-link requests: a group owner/admin requests and the shop owner approves or rejects.';
comment on function public.guard_shop_company_group_change() is
  'Prevents direct company-group association changes without shop-owner approval and group-side authorization.';
