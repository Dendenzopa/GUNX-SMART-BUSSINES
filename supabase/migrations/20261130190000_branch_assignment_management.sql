-- Owner-managed staff-to-branch assignment workflow.
drop policy if exists shop_member_branches_select on public.shop_member_branches;
create policy shop_member_branches_select on public.shop_member_branches
for select to authenticated
using(user_id=auth.uid() or public.has_shop_role(shop_id,array['owner']::text[]));

drop policy if exists shop_member_branches_owner_insert on public.shop_member_branches;
drop policy if exists shop_member_branches_owner_delete on public.shop_member_branches;
revoke insert,update,delete on public.shop_member_branches from anon,authenticated;
grant select on public.shop_member_branches to authenticated;

create or replace function public.get_member_branch_assignments(p_shop_id uuid,p_user_id uuid)
returns uuid[]
language plpgsql security definer set search_path=public,pg_temp
as $get_member_branches$
declare v_ids uuid[];
begin
 if auth.uid() is null or not public.has_shop_role(p_shop_id,array['owner']::text[]) then
  raise exception 'Only the business owner can view staff branch assignments' using errcode='42501';
 end if;
 if not exists(select 1 from public.shop_members where shop_id=p_shop_id and user_id=p_user_id and role<>'owner') then
  raise exception 'Branch assignment target must be a non-owner member';
 end if;
 select coalesce(array_agg(branch_id order by branch_id),array[]::uuid[]) into v_ids
 from public.shop_member_branches where shop_id=p_shop_id and user_id=p_user_id;
 return v_ids;
end;
$get_member_branches$;
revoke all on function public.get_member_branch_assignments(uuid,uuid) from public,anon;
grant execute on function public.get_member_branch_assignments(uuid,uuid) to authenticated;

create or replace function public.get_shop_member_branch_assignments(p_shop_id uuid)
returns table(user_id uuid,branch_id uuid)
language plpgsql security definer set search_path=public,pg_temp
as $get_all_member_branches$
begin
 if auth.uid() is null or not public.has_shop_role(p_shop_id,array['owner']::text[]) then
  raise exception 'Only the business owner can view all branch assignments' using errcode='42501';
 end if;
 return query select smb.user_id,smb.branch_id
 from public.shop_member_branches smb
 join public.shop_members sm on sm.shop_id=smb.shop_id and sm.user_id=smb.user_id and sm.role<>'owner'
 where smb.shop_id=p_shop_id order by smb.user_id,smb.branch_id;
end;
$get_all_member_branches$;
revoke all on function public.get_shop_member_branch_assignments(uuid) from public,anon;
grant execute on function public.get_shop_member_branch_assignments(uuid) to authenticated;

create or replace function public.set_member_branch_assignments(
 p_shop_id uuid,p_user_id uuid,p_branch_ids uuid[]
)
returns void
language plpgsql security definer set search_path=public,pg_temp
as $set_member_branches$
begin
 if auth.uid() is null or not public.has_shop_role(p_shop_id,array['owner']::text[]) then
  raise exception 'Only the business owner can assign staff branches' using errcode='42501';
 end if;
 if not exists(select 1 from public.shop_members where shop_id=p_shop_id and user_id=p_user_id and role<>'owner') then
  raise exception 'Branch assignment target must be a non-owner member';
 end if;
 if exists(
  select 1 from unnest(coalesce(p_branch_ids,array[]::uuid[])) x(branch_id)
  where not exists(select 1 from public.branches b where b.shop_id=p_shop_id and b.id=x.branch_id and b.active)
 ) then raise exception 'One or more selected branches are inactive or belong to another business'; end if;
 delete from public.shop_member_branches where shop_id=p_shop_id and user_id=p_user_id;
 insert into public.shop_member_branches(shop_id,branch_id,user_id,assigned_by)
 select p_shop_id,x.branch_id,p_user_id,auth.uid()
 from (select distinct unnest(coalesce(p_branch_ids,array[]::uuid[])) branch_id) x;
end;
$set_member_branches$;
revoke all on function public.set_member_branch_assignments(uuid,uuid,uuid[]) from public,anon;
grant execute on function public.set_member_branch_assignments(uuid,uuid,uuid[]) to authenticated;

comment on function public.set_member_branch_assignments(uuid,uuid,uuid[]) is
'Owner-only assignment of a non-owner employee to active branches; direct client table writes are revoked.';
