-- GUNX SMART BUSINESS: Pharmacy catalogue metadata, batch ledger and atomic FEFO checkout.
create table if not exists public.pharmacy_staff_permissions(
 shop_id uuid not null,
 user_id uuid not null,
 permission text not null check(permission in (
  'pharmacy.catalogue.manage','pharmacy.batch.receive','pharmacy.stock.adjust',
  'pharmacy.expiry.view','pharmacy.dispense'
 )),
 granted_by uuid not null references auth.users(id),
 granted_at timestamptz not null default now(),
 primary key(shop_id,user_id,permission),
 foreign key(shop_id,user_id) references public.shop_members(shop_id,user_id) on delete cascade
);
alter table public.pharmacy_staff_permissions enable row level security;
create policy pharmacy_staff_permissions_owner_or_self_read on public.pharmacy_staff_permissions
for select to authenticated using(
 public.has_shop_role(shop_id,array['owner']::text[])
 or (user_id=auth.uid() and public.is_shop_member(shop_id))
);
revoke all on public.pharmacy_staff_permissions from anon,authenticated;
grant select on public.pharmacy_staff_permissions to authenticated;

create table if not exists public.pharmacy_product_details(
 id uuid primary key default gen_random_uuid(),
 shop_id uuid not null,
 product_id uuid not null,
 generic_name text not null,
 brand_name text,
 strength text,
 dosage_form text not null,
 base_unit text not null,
 pack_unit text,
 units_per_pack numeric(14,3) not null default 1 check(units_per_pack>0),
 requires_prescription boolean not null default false,
 notes text,
 created_by uuid not null references auth.users(id),
 updated_at timestamptz not null default now(),
 constraint pharmacy_product_details_product_unique unique(shop_id,product_id),
 foreign key(shop_id,product_id) references public.products(shop_id,id) on delete cascade
);

create table if not exists public.pharmacy_batch_receipts(
 id uuid primary key default gen_random_uuid(),
 shop_id uuid not null references public.shops(id) on delete cascade,
 branch_id uuid not null,
 receipt_type text not null check(receipt_type in ('supplier_receive','opening_balance')),
 idempotency_key uuid not null,
 request_hash text not null,
 note text,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 constraint pharmacy_batch_receipts_idempotency_unique unique(shop_id,idempotency_key),
 constraint pharmacy_batch_receipts_shop_id_unique unique(shop_id,id),
 foreign key(shop_id,branch_id) references public.branches(shop_id,id) on delete restrict
);

create table if not exists public.pharmacy_batches(
 id uuid primary key default gen_random_uuid(),
 shop_id uuid not null,
 branch_id uuid not null,
 product_id uuid not null,
 receipt_id uuid not null,
 batch_number text not null,
 expiry_date date not null,
 quantity_received numeric(14,3) not null check(quantity_received>0),
 quantity_remaining numeric(14,3) not null check(quantity_remaining>=0 and quantity_remaining<=quantity_received),
 unit_cost numeric(14,2) not null check(unit_cost>=0),
 supplier_name text,
 received_by uuid not null references auth.users(id),
 received_at timestamptz not null default now(),
 created_at timestamptz not null default now(),
 constraint pharmacy_batches_unique unique(shop_id,branch_id,product_id,batch_number),
 constraint pharmacy_batches_shop_branch_id_unique unique(shop_id,branch_id,product_id,id),
 foreign key(shop_id,branch_id) references public.branches(shop_id,id) on delete restrict,
 foreign key(shop_id,product_id) references public.products(shop_id,id) on delete restrict,
 foreign key(shop_id,receipt_id) references public.pharmacy_batch_receipts(shop_id,id) on delete restrict
);
alter table public.pharmacy_batches add column if not exists quantity_adjustment numeric(14,3) not null default 0;
alter table public.pharmacy_batches drop constraint if exists pharmacy_batches_quantity_remaining_check;
alter table public.pharmacy_batches add constraint pharmacy_batches_quantity_remaining_check
 check(quantity_remaining>=0 and quantity_remaining<=quantity_received+quantity_adjustment
   and quantity_received+quantity_adjustment>=0);

alter table public.pharmacy_batch_receipts drop constraint if exists pharmacy_batch_receipts_receipt_type_check;
alter table public.pharmacy_batch_receipts add constraint pharmacy_batch_receipts_receipt_type_check
 check(receipt_type in ('supplier_receive','opening_balance','adjustment'));

alter table public.branch_stock_movements drop constraint if exists branch_stock_movements_movement_type_check;
alter table public.branch_stock_movements add constraint branch_stock_movements_movement_type_check
 check(movement_type in ('transfer_out','transfer_in','receive_in','sale_out','pharmacy_receive_in','pharmacy_opening_in','pharmacy_dispense_out','pharmacy_adjust_in','pharmacy_adjust_out'));
alter table public.branch_stock_movements drop constraint if exists branch_stock_movements_sign_check;
alter table public.branch_stock_movements add constraint branch_stock_movements_sign_check check(
 (movement_type='transfer_out' and quantity_change<0)
 or (movement_type in ('transfer_in','receive_in','pharmacy_receive_in','pharmacy_opening_in','pharmacy_adjust_in') and quantity_change>0)
 or (movement_type in ('sale_out','pharmacy_dispense_out','pharmacy_adjust_out') and quantity_change<0)
);

create index if not exists pharmacy_batches_fefo_idx
 on public.pharmacy_batches(shop_id,branch_id,product_id,expiry_date,received_at,id)
 where quantity_remaining>0;
create index if not exists pharmacy_batches_expiry_idx
 on public.pharmacy_batches(shop_id,branch_id,expiry_date) where quantity_remaining>0;

create table if not exists public.pharmacy_batch_movements(
 id uuid primary key default gen_random_uuid(),
 shop_id uuid not null,
 branch_id uuid not null,
 product_id uuid not null,
 batch_id uuid not null,
 receipt_id uuid,
 sale_id uuid,
 movement_type text not null check(movement_type in ('receive','opening','dispense')),
 quantity_change numeric(14,3) not null check(quantity_change<>0),
 unit_cost_snapshot numeric(14,2) not null default 0,
 note text,
 created_by uuid not null references auth.users(id),
 created_at timestamptz not null default now(),
 constraint pharmacy_batch_movements_reference_check check(num_nonnulls(receipt_id,sale_id)=1),
 constraint pharmacy_batch_movements_sign_check check(
  (movement_type in ('receive','opening') and quantity_change>0)
  or (movement_type='dispense' and quantity_change<0)
 ),
 foreign key(shop_id,branch_id) references public.branches(shop_id,id) on delete restrict,
 foreign key(shop_id,branch_id,product_id,batch_id)
  references public.pharmacy_batches(shop_id,branch_id,product_id,id) on delete restrict,
 foreign key(shop_id,receipt_id) references public.pharmacy_batch_receipts(shop_id,id) on delete restrict,
 foreign key(shop_id,sale_id) references public.sales(shop_id,id) on delete restrict
);
create unique index if not exists pharmacy_batch_movements_receipt_once
 on public.pharmacy_batch_movements(receipt_id,batch_id,movement_type) where receipt_id is not null;
create unique index if not exists pharmacy_batch_movements_sale_once
 on public.pharmacy_batch_movements(sale_id,batch_id,movement_type) where sale_id is not null;
create index if not exists pharmacy_batch_movements_branch_created_idx
 on public.pharmacy_batch_movements(shop_id,branch_id,created_at desc);
alter table public.pharmacy_batch_movements drop constraint if exists pharmacy_batch_movements_movement_type_check;
alter table public.pharmacy_batch_movements add constraint pharmacy_batch_movements_movement_type_check
 check(movement_type in ('receive','opening','dispense','adjust_in','adjust_out'));
alter table public.pharmacy_batch_movements drop constraint if exists pharmacy_batch_movements_sign_check;
alter table public.pharmacy_batch_movements add constraint pharmacy_batch_movements_sign_check check(
 (movement_type in ('receive','opening','adjust_in') and quantity_change>0)
 or (movement_type in ('dispense','adjust_out') and quantity_change<0)
);


create table if not exists public.pharmacy_sale_batch_allocations(
 id uuid primary key default gen_random_uuid(),
 shop_id uuid not null,
 branch_id uuid not null,
 sale_id uuid not null references public.sales(id) on delete restrict,
 sale_item_id uuid not null references public.sale_items(id) on delete restrict,
 product_id uuid not null,
 batch_id uuid not null references public.pharmacy_batches(id) on delete restrict,
 batch_number text not null,
 expiry_date date not null,
 quantity numeric(14,3) not null check(quantity>0),
 unit_cost_snapshot numeric(14,2) not null check(unit_cost_snapshot>=0),
 created_at timestamptz not null default now(),
 constraint pharmacy_sale_batch_allocation_unique unique(sale_item_id,batch_id),
 foreign key(shop_id,branch_id) references public.branches(shop_id,id) on delete restrict,
 foreign key(shop_id,product_id) references public.products(shop_id,id) on delete restrict
);

create or replace function public.has_pharmacy_permission(p_shop_id uuid,p_permission text)
returns boolean
language sql stable security definer
set search_path=public,pg_temp
as $pharmacy_permission$
 select public.has_shop_role(p_shop_id,array['owner']::text[])
   or (public.is_shop_member(p_shop_id) and exists(
     select 1 from public.pharmacy_staff_permissions p
     where p.shop_id=p_shop_id and p.user_id=auth.uid() and p.permission=p_permission
   ));
$pharmacy_permission$;
revoke all on function public.has_pharmacy_permission(uuid,text) from public,anon;
grant execute on function public.has_pharmacy_permission(uuid,text) to authenticated;

create or replace function public.get_pharmacy_member_permissions(p_shop_id uuid,p_user_id uuid)
returns text[]
language plpgsql security definer set search_path=public,pg_temp
as $pharmacy_get_permissions$
declare v_permissions text[];
begin
 if auth.uid() is null or not public.has_shop_role(p_shop_id,array['owner']::text[]) then
  raise exception 'Only the business owner can view Pharmacy staff permissions' using errcode='42501';
 end if;
 if not exists(select 1 from public.shop_members m where m.shop_id=p_shop_id and m.user_id=p_user_id and m.role<>'owner') then
  raise exception 'Pharmacy permission target must be a non-owner member';
 end if;
 select coalesce(array_agg(permission order by permission),array[]::text[]) into v_permissions
 from public.pharmacy_staff_permissions where shop_id=p_shop_id and user_id=p_user_id;
 return v_permissions;
end;
$pharmacy_get_permissions$;
revoke all on function public.get_pharmacy_member_permissions(uuid,uuid) from public,anon;
grant execute on function public.get_pharmacy_member_permissions(uuid,uuid) to authenticated;

create or replace function public.set_pharmacy_member_permissions(
 p_shop_id uuid,p_user_id uuid,p_permissions text[]
)
returns void
language plpgsql security definer set search_path=public,pg_temp
as $pharmacy_set_permissions$
declare v_allowed text[]:=array[
 'pharmacy.catalogue.manage','pharmacy.batch.receive','pharmacy.stock.adjust',
 'pharmacy.expiry.view','pharmacy.dispense'
]::text[];
begin
 if auth.uid() is null or not public.has_shop_role(p_shop_id,array['owner']::text[]) then
  raise exception 'Only the business owner can assign Pharmacy permissions' using errcode='42501';
 end if;
 if not exists(select 1 from public.shop_members m where m.shop_id=p_shop_id and m.user_id=p_user_id and m.role<>'owner') then
  raise exception 'Pharmacy permission target must be a non-owner member';
 end if;
 if exists(select 1 from unnest(coalesce(p_permissions,array[]::text[])) x(permission)
   where not (x.permission=any(v_allowed))) then
  raise exception 'Unsupported Pharmacy permission';
 end if;
 delete from public.pharmacy_staff_permissions where shop_id=p_shop_id and user_id=p_user_id;
 insert into public.pharmacy_staff_permissions(shop_id,user_id,permission,granted_by)
 select p_shop_id,p_user_id,x.permission,auth.uid()
 from (select distinct unnest(coalesce(p_permissions,array[]::text[])) as permission) x;
end;
$pharmacy_set_permissions$;
revoke all on function public.set_pharmacy_member_permissions(uuid,uuid,text[]) from public,anon;
grant execute on function public.set_pharmacy_member_permissions(uuid,uuid,text[]) to authenticated;

alter table public.pharmacy_product_details enable row level security;
alter table public.pharmacy_batch_receipts enable row level security;
alter table public.pharmacy_batches enable row level security;
alter table public.pharmacy_batch_movements enable row level security;
alter table public.pharmacy_sale_batch_allocations enable row level security;

create policy pharmacy_product_details_branch_read on public.pharmacy_product_details
for select to authenticated using(exists(
 select 1 from public.branches b where b.shop_id=pharmacy_product_details.shop_id
 and public.has_branch_access(b.shop_id,b.id)
));
create policy pharmacy_batch_receipts_branch_read on public.pharmacy_batch_receipts
for select to authenticated using(public.has_branch_access(shop_id,branch_id));
create policy pharmacy_batches_branch_read on public.pharmacy_batches
for select to authenticated using(public.has_branch_access(shop_id,branch_id));
create policy pharmacy_batch_movements_branch_read on public.pharmacy_batch_movements
for select to authenticated using(public.has_branch_access(shop_id,branch_id));
create policy pharmacy_sale_batch_allocations_branch_read on public.pharmacy_sale_batch_allocations
for select to authenticated using(public.has_branch_access(shop_id,branch_id));

revoke all on public.pharmacy_product_details,public.pharmacy_batch_receipts,public.pharmacy_batches,
 public.pharmacy_batch_movements,public.pharmacy_sale_batch_allocations from anon,authenticated;
grant select on public.pharmacy_product_details,public.pharmacy_batch_receipts,public.pharmacy_batches,
 public.pharmacy_batch_movements,public.pharmacy_sale_batch_allocations to authenticated;

-- Extend the immutable branch stock ledger with pharmacy receipt references.
alter table public.branch_stock_movements add column if not exists pharmacy_receipt_id uuid;
alter table public.branch_stock_movements
 drop constraint if exists branch_stock_movements_movement_type_check;
alter table public.branch_stock_movements
 add constraint branch_stock_movements_movement_type_check
 check(movement_type in ('transfer_out','transfer_in','receive_in','sale_out','pharmacy_receive_in','pharmacy_opening_in','pharmacy_dispense_out','pharmacy_adjust_in','pharmacy_adjust_out'));
alter table public.branch_stock_movements
 drop constraint if exists branch_stock_movements_reference_check;
alter table public.branch_stock_movements
 add constraint branch_stock_movements_reference_check
 check(num_nonnulls(transfer_id,receipt_id,sale_id,pharmacy_receipt_id)=1);
alter table public.branch_stock_movements
 add constraint branch_stock_movements_pharmacy_receipt_fk
 foreign key(shop_id,pharmacy_receipt_id)
 references public.pharmacy_batch_receipts(shop_id,id) on delete restrict;
alter table public.branch_stock_movements
 drop constraint if exists branch_stock_movements_sign_check;
alter table public.branch_stock_movements
 add constraint branch_stock_movements_sign_check check(
  (movement_type='transfer_out' and quantity_change<0)
  or (movement_type in ('transfer_in','receive_in','pharmacy_receive_in','pharmacy_opening_in','pharmacy_adjust_in') and quantity_change>0)
  or (movement_type in ('sale_out','pharmacy_dispense_out','pharmacy_adjust_out') and quantity_change<0)
 );
create unique index if not exists branch_stock_movements_pharmacy_receipt_once
 on public.branch_stock_movements(pharmacy_receipt_id,product_id,movement_type)
 where pharmacy_receipt_id is not null;

create or replace function public.upsert_pharmacy_product_details(
 p_shop_id uuid,p_product_id uuid,p_generic_name text,p_brand_name text,p_strength text,
 p_dosage_form text,p_base_unit text,p_pack_unit text default null,
 p_units_per_pack numeric default 1,p_requires_prescription boolean default false,p_notes text default null
)
returns uuid
language plpgsql security definer set search_path=public,pg_temp
as $pharmacy_catalogue$
declare v_id uuid;v_mode text;
begin
 if auth.uid() is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select business_mode into v_mode from public.shops where id=p_shop_id;
 if v_mode is distinct from 'pharmacy' then raise exception 'Pharmacy Mode is required'; end if;
 if not public.has_pharmacy_permission(p_shop_id,'pharmacy.catalogue.manage') then
  raise exception 'Pharmacy catalogue permission required' using errcode='42501';
 end if;
 if not exists(select 1 from public.products p where p.shop_id=p_shop_id and p.id=p_product_id and p.active) then
  raise exception 'Active product not found in this business';
 end if;
 if p_generic_name is null or length(trim(p_generic_name))<2 or p_dosage_form is null or length(trim(p_dosage_form))<2
  or p_base_unit is null or length(trim(p_base_unit))<1 or p_units_per_pack is null or p_units_per_pack<=0 then
  raise exception 'Generic name, dosage form, base unit and valid pack conversion are required';
 end if;
 insert into public.pharmacy_product_details(
  shop_id,product_id,generic_name,brand_name,strength,dosage_form,base_unit,pack_unit,units_per_pack,requires_prescription,notes,created_by
 ) values(
  p_shop_id,p_product_id,trim(p_generic_name),nullif(trim(p_brand_name),''),nullif(trim(p_strength),''),
  trim(p_dosage_form),trim(p_base_unit),nullif(trim(p_pack_unit),''),p_units_per_pack,coalesce(p_requires_prescription,false),
  left(nullif(trim(p_notes),''),500),auth.uid()
 )
 on conflict(shop_id,product_id) do update set
  generic_name=excluded.generic_name,brand_name=excluded.brand_name,strength=excluded.strength,
  dosage_form=excluded.dosage_form,base_unit=excluded.base_unit,pack_unit=excluded.pack_unit,
  units_per_pack=excluded.units_per_pack,requires_prescription=excluded.requires_prescription,
  notes=excluded.notes,updated_at=now()
 returning id into v_id;
 update public.products set unit=trim(p_base_unit) where shop_id=p_shop_id and id=p_product_id;
 return v_id;
end;
$pharmacy_catalogue$;
revoke all on function public.upsert_pharmacy_product_details(uuid,uuid,text,text,text,text,text,text,numeric,boolean,text) from public,anon;
grant execute on function public.upsert_pharmacy_product_details(uuid,uuid,text,text,text,text,text,text,numeric,boolean,text) to authenticated;

create or replace function public.receive_pharmacy_batch(
 p_shop_id uuid,p_branch_id uuid,p_product_id uuid,p_batch_number text,p_expiry_date date,
 p_quantity numeric,p_unit_cost numeric,p_supplier_name text,p_idempotency_key uuid,p_note text default null
)
returns uuid
language plpgsql security definer set search_path=public,pg_temp
as $pharmacy_receive$
declare v_user uuid:=auth.uid();v_mode text;v_receipt uuid;v_old_hash text;v_hash text;v_batch uuid;
begin
 if v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select business_mode into v_mode from public.shops where id=p_shop_id;
 if v_mode is distinct from 'pharmacy' then raise exception 'Pharmacy Mode is required'; end if;
 if not public.has_pharmacy_permission(p_shop_id,'pharmacy.batch.receive') then
  raise exception 'Pharmacy batch receiving permission required' using errcode='42501';
 end if;
 if not public.has_branch_access(p_shop_id,p_branch_id) then raise exception 'Not assigned to this branch' using errcode='42501'; end if;
 perform 1 from public.branches b where b.shop_id=p_shop_id and b.id=p_branch_id and b.active for update;
 if not found then raise exception 'Branch not found or inactive'; end if;
 if not exists(select 1 from public.products p join public.pharmacy_product_details d on d.shop_id=p.shop_id and d.product_id=p.id
   where p.shop_id=p_shop_id and p.id=p_product_id and p.active) then
  raise exception 'Create pharmacy product details before receiving medicine batches';
 end if;
 if p_batch_number is null or length(trim(p_batch_number))<1 or length(trim(p_batch_number))>80
   or p_expiry_date is null or p_expiry_date<(now() at time zone 'Africa/Dar_es_Salaam')::date
   or p_quantity is null or p_quantity<=0 or p_quantity>100000000
   or p_unit_cost is null or p_unit_cost<0 then
  raise exception 'Invalid batch number, expiry, quantity or unit cost';
 end if;
 if p_idempotency_key is null then raise exception 'Idempotency key required'; end if;
 v_hash:=md5(jsonb_build_object('branch',p_branch_id,'product',p_product_id,'batch',trim(p_batch_number),
  'expiry',p_expiry_date,'quantity',p_quantity,'unit_cost',p_unit_cost,'supplier',p_supplier_name)::text);
 insert into public.pharmacy_batch_receipts(shop_id,branch_id,receipt_type,idempotency_key,request_hash,note,created_by)
 values(p_shop_id,p_branch_id,'supplier_receive',p_idempotency_key,v_hash,left(nullif(trim(p_note),''),500),v_user)
 on conflict(shop_id,idempotency_key) do nothing returning id into v_receipt;
 if v_receipt is null then
  select id,request_hash into v_receipt,v_old_hash from public.pharmacy_batch_receipts
  where shop_id=p_shop_id and idempotency_key=p_idempotency_key for update;
  if v_old_hash is distinct from v_hash then raise exception 'Idempotency key reused with different pharmacy batch data'; end if;
  return v_receipt;
 end if;
 insert into public.pharmacy_batches(shop_id,branch_id,product_id,receipt_id,batch_number,expiry_date,
  quantity_received,quantity_remaining,unit_cost,supplier_name,received_by)
 values(p_shop_id,p_branch_id,p_product_id,v_receipt,trim(p_batch_number),p_expiry_date,
  p_quantity,p_quantity,p_unit_cost,nullif(trim(p_supplier_name),''),v_user)
 returning id into v_batch;
 insert into public.branch_stock(shop_id,branch_id,product_id,quantity,reorder_level)
 select p_shop_id,p_branch_id,p.id,0,p.reorder_level from public.products p
 where p.shop_id=p_shop_id and p.id=p_product_id
 on conflict(branch_id,product_id) do nothing;
 perform 1 from public.branch_stock bs where bs.shop_id=p_shop_id and bs.branch_id=p_branch_id and bs.product_id=p_product_id for update;
 update public.branch_stock set quantity=quantity+p_quantity,updated_at=now()
 where shop_id=p_shop_id and branch_id=p_branch_id and product_id=p_product_id;
 update public.products set stock_quantity=stock_quantity+p_quantity where shop_id=p_shop_id and id=p_product_id;
 insert into public.pharmacy_batch_movements(shop_id,branch_id,product_id,batch_id,receipt_id,movement_type,quantity_change,unit_cost_snapshot,note,created_by)
 values(p_shop_id,p_branch_id,p_product_id,v_batch,v_receipt,'receive',p_quantity,p_unit_cost,left(nullif(trim(p_note),''),500),v_user);
 insert into public.branch_stock_movements(shop_id,branch_id,product_id,pharmacy_receipt_id,movement_type,quantity_change,created_by)
 values(p_shop_id,p_branch_id,p_product_id,v_receipt,'pharmacy_receive_in',p_quantity,v_user);
 return v_receipt;
end;
$pharmacy_receive$;
revoke all on function public.receive_pharmacy_batch(uuid,uuid,uuid,text,date,numeric,numeric,text,uuid,text) from public,anon;
grant execute on function public.receive_pharmacy_batch(uuid,uuid,uuid,text,date,numeric,numeric,text,uuid,text) to authenticated;

-- Classify pre-existing pharmacy branch stock into batches without double-counting it.
create or replace function public.record_pharmacy_opening_batch(
 p_shop_id uuid,p_branch_id uuid,p_product_id uuid,p_batch_number text,p_expiry_date date,
 p_quantity numeric,p_unit_cost numeric,p_idempotency_key uuid,p_note text default null
)
returns uuid
language plpgsql security definer set search_path=public,pg_temp
as $pharmacy_opening$
declare v_user uuid:=auth.uid();v_mode text;v_receipt uuid;v_old_hash text;v_hash text;v_batch uuid;v_branch_qty numeric;v_allocated numeric;
begin
 if v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select business_mode into v_mode from public.shops where id=p_shop_id;
 if v_mode is distinct from 'pharmacy' then raise exception 'Pharmacy Mode is required'; end if;
 if not public.has_pharmacy_permission(p_shop_id,'pharmacy.batch.receive') then raise exception 'Pharmacy batch permission required' using errcode='42501'; end if;
 if not public.has_branch_access(p_shop_id,p_branch_id) then raise exception 'Not assigned to this branch' using errcode='42501'; end if;
 perform 1 from public.branches b where b.shop_id=p_shop_id and b.id=p_branch_id and b.active for update;
 if not found then raise exception 'Branch not found or inactive'; end if;
 if not exists(select 1 from public.products p join public.pharmacy_product_details d on d.shop_id=p.shop_id and d.product_id=p.id
   where p.shop_id=p_shop_id and p.id=p_product_id and p.active) then
  raise exception 'Create pharmacy product details before recording opening batches';
 end if;
 if p_batch_number is null or length(trim(p_batch_number))<1 or p_expiry_date is null
   or p_quantity is null or p_quantity<=0 or p_unit_cost is null or p_unit_cost<0 or p_idempotency_key is null then
  raise exception 'Invalid opening batch details';
 end if;
 v_hash:=md5(jsonb_build_object('branch',p_branch_id,'product',p_product_id,'batch',trim(p_batch_number),
  'expiry',p_expiry_date,'quantity',p_quantity,'unit_cost',p_unit_cost)::text);
 insert into public.pharmacy_batch_receipts(shop_id,branch_id,receipt_type,idempotency_key,request_hash,note,created_by)
 values(p_shop_id,p_branch_id,'opening_balance',p_idempotency_key,v_hash,left(nullif(trim(p_note),''),500),v_user)
 on conflict(shop_id,idempotency_key) do nothing returning id into v_receipt;
 if v_receipt is null then
  select id,request_hash into v_receipt,v_old_hash from public.pharmacy_batch_receipts
  where shop_id=p_shop_id and idempotency_key=p_idempotency_key for update;
  if v_old_hash is distinct from v_hash then raise exception 'Idempotency key reused with different opening batch data'; end if;
  return v_receipt;
 end if;
 perform 1 from public.branch_stock bs where bs.shop_id=p_shop_id and bs.branch_id=p_branch_id and bs.product_id=p_product_id for update;
 select quantity into v_branch_qty from public.branch_stock
 where shop_id=p_shop_id and branch_id=p_branch_id and product_id=p_product_id;
 if not found then raise exception 'No branch stock balance exists for opening batch'; end if;
 select coalesce(sum(quantity_remaining),0) into v_allocated from public.pharmacy_batches
 where shop_id=p_shop_id and branch_id=p_branch_id and product_id=p_product_id;
 if p_quantity>v_branch_qty-v_allocated then raise exception 'Opening batch quantity exceeds unallocated existing branch stock'; end if;
 insert into public.pharmacy_batches(shop_id,branch_id,product_id,receipt_id,batch_number,expiry_date,
  quantity_received,quantity_remaining,unit_cost,supplier_name,received_by)
 values(p_shop_id,p_branch_id,p_product_id,v_receipt,trim(p_batch_number),p_expiry_date,
  p_quantity,p_quantity,p_unit_cost,'Opening balance',v_user) returning id into v_batch;
 insert into public.pharmacy_batch_movements(shop_id,branch_id,product_id,batch_id,receipt_id,movement_type,quantity_change,unit_cost_snapshot,note,created_by)
 values(p_shop_id,p_branch_id,p_product_id,v_batch,v_receipt,'opening',p_quantity,p_unit_cost,left(nullif(trim(p_note),''),500),v_user);
 -- This classifies existing branch stock; it is not a new stock movement.
 return v_receipt;
end;
$pharmacy_opening$;
revoke all on function public.record_pharmacy_opening_batch(uuid,uuid,uuid,text,date,numeric,numeric,uuid,text) from public,anon;
grant execute on function public.record_pharmacy_opening_batch(uuid,uuid,uuid,text,date,numeric,numeric,uuid,text) to authenticated;

create or replace function public.adjust_pharmacy_batch_stock(
 p_shop_id uuid,p_branch_id uuid,p_batch_id uuid,p_quantity_change numeric,
 p_reason text,p_idempotency_key uuid
)
returns uuid
language plpgsql security definer set search_path=public,pg_temp
as $pharmacy_adjust$
declare
 v_user uuid:=auth.uid();v_mode text;v_receipt uuid;v_old_hash text;v_hash text;
 v_product_id uuid;v_quantity numeric;v_cost numeric;v_new_quantity numeric;
begin
 if v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;
 select business_mode into v_mode from public.shops where id=p_shop_id;
 if v_mode is distinct from 'pharmacy' then raise exception 'Pharmacy Mode is required'; end if;
 if not public.has_pharmacy_permission(p_shop_id,'pharmacy.stock.adjust') then
  raise exception 'Pharmacy stock adjustment permission required' using errcode='42501';
 end if;
 if not public.has_branch_access(p_shop_id,p_branch_id) then raise exception 'Not assigned to this branch' using errcode='42501'; end if;
 if p_quantity_change is null or p_quantity_change=0 or abs(p_quantity_change)>100000000
  or p_reason is null or length(trim(p_reason))<3 or length(trim(p_reason))>300 or p_idempotency_key is null then
  raise exception 'Adjustment quantity, reason and idempotency key are required';
 end if;
 perform 1 from public.branches b where b.shop_id=p_shop_id and b.id=p_branch_id and b.active for update;
 if not found then raise exception 'Branch not found or inactive'; end if;
 select product_id,quantity_remaining,unit_cost into v_product_id,v_quantity,v_cost
 from public.pharmacy_batches where shop_id=p_shop_id and branch_id=p_branch_id and id=p_batch_id for update;
 if not found then raise exception 'Pharmacy batch not found in this branch'; end if;
 v_new_quantity:=v_quantity+p_quantity_change;
 if v_new_quantity<0 then raise exception 'Batch adjustment would create negative quantity'; end if;
 v_hash:=md5(jsonb_build_object('branch',p_branch_id,'batch',p_batch_id,'change',p_quantity_change,'reason',trim(p_reason))::text);
 insert into public.pharmacy_batch_receipts(shop_id,branch_id,receipt_type,idempotency_key,request_hash,note,created_by)
 values(p_shop_id,p_branch_id,'adjustment',p_idempotency_key,v_hash,left(trim(p_reason),500),v_user)
 on conflict(shop_id,idempotency_key) do nothing returning id into v_receipt;
 if v_receipt is null then
  select id,request_hash into v_receipt,v_old_hash from public.pharmacy_batch_receipts
  where shop_id=p_shop_id and idempotency_key=p_idempotency_key for update;
  if v_old_hash is distinct from v_hash then raise exception 'Idempotency key reused with different batch adjustment'; end if;
  return v_receipt;
 end if;
 perform 1 from public.branch_stock bs where bs.shop_id=p_shop_id and bs.branch_id=p_branch_id and bs.product_id=v_product_id for update;
 if not found then raise exception 'Branch stock balance missing for batch product'; end if;
 update public.pharmacy_batches set quantity_remaining=v_new_quantity,
  quantity_adjustment=quantity_adjustment+p_quantity_change
 where id=p_batch_id;
 update public.branch_stock set quantity=quantity+p_quantity_change,updated_at=now()
 where shop_id=p_shop_id and branch_id=p_branch_id and product_id=v_product_id;
 update public.products set stock_quantity=stock_quantity+p_quantity_change
 where shop_id=p_shop_id and id=v_product_id and stock_quantity+p_quantity_change>=0;
 if not found then raise exception 'Adjustment would make aggregate product stock negative'; end if;
 insert into public.pharmacy_batch_movements(shop_id,branch_id,product_id,batch_id,receipt_id,movement_type,quantity_change,unit_cost_snapshot,note,created_by)
 values(p_shop_id,p_branch_id,v_product_id,p_batch_id,v_receipt,
  case when p_quantity_change>0 then 'adjust_in' else 'adjust_out' end,
  p_quantity_change,v_cost,left(trim(p_reason),500),v_user);
 insert into public.branch_stock_movements(shop_id,branch_id,product_id,pharmacy_receipt_id,movement_type,quantity_change,created_by)
 values(p_shop_id,p_branch_id,v_product_id,v_receipt,
  case when p_quantity_change>0 then 'pharmacy_adjust_in' else 'pharmacy_adjust_out' end,
  p_quantity_change,v_user);
 return v_receipt;
end;
$pharmacy_adjust$;
revoke all on function public.adjust_pharmacy_batch_stock(uuid,uuid,uuid,numeric,text,uuid) from public,anon;
grant execute on function public.adjust_pharmacy_batch_stock(uuid,uuid,uuid,numeric,text,uuid) to authenticated;

create or replace function public.get_pharmacy_expiry_alerts(p_shop_id uuid,p_branch_id uuid,p_days integer default 30)
returns table(product_id uuid,product_name text,batch_id uuid,batch_number text,expiry_date date,
 days_to_expiry integer,quantity_remaining numeric,alert_status text)
language plpgsql stable security definer set search_path=public,pg_temp
as $pharmacy_expiry$
begin
 if auth.uid() is null or not public.has_branch_access(p_shop_id,p_branch_id)
   or not public.has_pharmacy_permission(p_shop_id,'pharmacy.expiry.view') then
  raise exception 'Pharmacy expiry permission required' using errcode='42501';
 end if;
 if p_days is null or p_days<0 or p_days>365 then raise exception 'Expiry alert horizon must be 0 to 365 days'; end if;
 return query
 select b.product_id,p.name,b.id,b.batch_number,b.expiry_date,
  (b.expiry_date-(now() at time zone 'Africa/Dar_es_Salaam')::date)::integer,
  b.quantity_remaining,
  case when b.expiry_date<(now() at time zone 'Africa/Dar_es_Salaam')::date then 'expired' else 'expiring_soon' end
 from public.pharmacy_batches b join public.products p on p.shop_id=b.shop_id and p.id=b.product_id
 where b.shop_id=p_shop_id and b.branch_id=p_branch_id and b.quantity_remaining>0
  and b.expiry_date<=(now() at time zone 'Africa/Dar_es_Salaam')::date+p_days
 order by b.expiry_date,b.product_id,b.batch_number;
end;
$pharmacy_expiry$;
revoke all on function public.get_pharmacy_expiry_alerts(uuid,uuid,integer) from public,anon;
grant execute on function public.get_pharmacy_expiry_alerts(uuid,uuid,integer) to authenticated;

-- Build FEFO dispensing from the existing guarded branch checkout transaction.
do $pharmacy_checkout$
declare v_def text;
begin
 v_def:=pg_get_functiondef('public.checkout_sale_in_branch(uuid,uuid,uuid,jsonb,text,numeric,uuid,numeric)'::regprocedure);
 v_def:=replace(v_def,'CREATE OR REPLACE FUNCTION public.checkout_sale_in_branch(','CREATE OR REPLACE FUNCTION public.checkout_pharmacy_sale_in_branch(');
 v_def:=replace(v_def,'v_business_mode text; v_business_date date;',
  'v_business_mode text; v_business_date date; v_available numeric(14,3); v_remaining numeric(14,3); v_take numeric(14,3); v_batch record; v_sale_item_id uuid; v_batch_cost_total numeric(14,2);');
 v_def:=regexp_replace(v_def,
  $pattern$if not \(public\.has_shop_role\(p_shop_id, array\['owner','cashier'\]\) or public\.has_shop_permission\(p_shop_id,'pos\.use'\)\) then\s+raise exception 'Not permitted to make sales for this shop';\s+end if;$pattern$,
  $replacement$if not public.has_pharmacy_permission(p_shop_id,'pharmacy.dispense') then
    raise exception 'Pharmacy dispensing permission required' using errcode='42501';
  end if;$replacement$,'s');
 v_def:=regexp_replace(v_def,
  $pattern$if v_business_mode is distinct from 'general_business' then\s+raise exception 'PHARMACY_FEFO_REQUIRED: Pharmacy checkout must allocate valid medicine batches';\s+end if;$pattern$,
  $replacement$if v_business_mode is distinct from 'pharmacy' then
    raise exception 'Pharmacy Mode is required for batch dispensing';
  end if;$replacement$,'s');
 if position('Pharmacy dispensing permission required' in v_def)=0 or position('is distinct from ''pharmacy''' in v_def)=0 then
  raise exception 'Could not adapt checkout authorization for Pharmacy';
 end if;

 v_def:=regexp_replace(v_def,
  $pattern$insert into public\.branch_stock\(shop_id,branch_id,product_id,quantity,reorder_level\)\s+values\(p_shop_id,p_branch_id,v_product\.id,0,v_product\.reorder_level\)\s+on conflict\(branch_id,product_id\) do nothing;\s+select bs\.quantity into v_branch_qty from public\.branch_stock bs\s+where bs\.shop_id=p_shop_id and bs\.branch_id=p_branch_id and bs\.product_id=v_product\.id\s+for update;\s+if not found or v_branch_qty < v_item\.quantity then\s+raise exception 'Insufficient branch stock for %',v_product\.name;\s+end if;$pattern$,
  $replacement$insert into public.branch_stock(shop_id,branch_id,product_id,quantity,reorder_level)
      values(p_shop_id,p_branch_id,v_product.id,0,v_product.reorder_level)
      on conflict(branch_id,product_id) do nothing;
    select bs.quantity into v_branch_qty from public.branch_stock bs
      where bs.shop_id=p_shop_id and bs.branch_id=p_branch_id and bs.product_id=v_product.id
      for update;
    if not found or v_branch_qty < v_item.quantity then
      raise exception 'Insufficient pharmacy branch stock for %',v_product.name;
    end if;
    perform b.id from public.pharmacy_batches b
      where b.shop_id=p_shop_id and b.branch_id=p_branch_id and b.product_id=v_product.id
       and b.quantity_remaining>0 and b.expiry_date >= (now() at time zone 'Africa/Dar_es_Salaam')::date
      order by b.expiry_date,b.received_at,b.id for update;
    select coalesce(sum(b.quantity_remaining),0) into v_available
      from public.pharmacy_batches b
      where b.shop_id=p_shop_id and b.branch_id=p_branch_id and b.product_id=v_product.id
       and b.quantity_remaining>0 and b.expiry_date >= (now() at time zone 'Africa/Dar_es_Salaam')::date;
    if v_available < v_item.quantity then
      raise exception 'INSUFFICIENT_NON_EXPIRED_BATCH_STOCK: %',v_product.name;
    end if;$replacement$,'s');
 if position('INSUFFICIENT_NON_EXPIRED_BATCH_STOCK' in v_def)=0 then raise exception 'Could not replace Pharmacy stock validation'; end if;

 -- Convert pack quantities into the product's base dispensing unit before
 -- idempotency hashing, stock validation, pricing and sale item creation.
 v_def:=replace(v_def,
  'select cr.sale_id,cr.branch_id into v_sale_id,v_existing_branch',
  $conversion$if exists(
      select 1
      from jsonb_to_recordset(p_items) as x(product_id uuid,quantity numeric,unit text)
      left join public.pharmacy_product_details d on d.shop_id=p_shop_id and d.product_id=x.product_id
      where d.product_id is null
       or lower(coalesce(x.unit,d.base_unit)) not in (lower(d.base_unit),lower(coalesce(d.pack_unit,'')),'pack')
    ) then
      raise exception 'Invalid medicine unit or missing pharmacy product details';
    end if;
    select jsonb_agg(jsonb_build_object(
      'product_id',(item.value->>'product_id')::uuid,
      'quantity',case when lower(coalesce(item.value->>'unit',d.base_unit))=lower(coalesce(d.pack_unit,'')) or lower(coalesce(item.value->>'unit',''))='pack'
        then (item.value->>'quantity')::numeric*d.units_per_pack else (item.value->>'quantity')::numeric end
    ) order by item.ordinality)
    into p_items
    from jsonb_array_elements(p_items) with ordinality as item(value,ordinality)
    join public.pharmacy_product_details d on d.shop_id=p_shop_id and d.product_id=(item.value->>'product_id')::uuid;
    select cr.sale_id,cr.branch_id into v_sale_id,v_existing_branch$conversion$);
 if position('units_per_pack' in v_def)=0 then raise exception 'Could not add Pharmacy pack conversion'; end if;

 v_def:=regexp_replace(v_def,
  $pattern$values\s*\(\s*v_sale_id\s*,\s*v_product\.id\s*,\s*v_product\.name\s*,\s*v_item\.quantity\s*,\s*v_product\.selling_price\s*,\s*v_product\.cost_price\s*,\s*v_line\s*\);$pattern$,
  $replacement$values(v_sale_id, v_product.id, v_product.name, v_item.quantity, v_product.selling_price, v_product.cost_price, v_line)
   returning id into v_sale_item_id;
   v_remaining:=v_item.quantity;
   v_batch_cost_total:=0;
   for v_batch in
    select b.id,b.batch_number,b.expiry_date,b.quantity_remaining,b.unit_cost
    from public.pharmacy_batches b
    where b.shop_id=p_shop_id and b.branch_id=p_branch_id and b.product_id=v_product.id
     and b.quantity_remaining>0 and b.expiry_date >= (now() at time zone 'Africa/Dar_es_Salaam')::date
    order by b.expiry_date,b.received_at,b.id
    for update
   loop
    v_take:=least(v_remaining,v_batch.quantity_remaining);
    update public.pharmacy_batches set quantity_remaining=quantity_remaining-v_take where id=v_batch.id;
    insert into public.pharmacy_sale_batch_allocations(shop_id,branch_id,sale_id,sale_item_id,product_id,batch_id,batch_number,expiry_date,quantity,unit_cost_snapshot)
    values(p_shop_id,p_branch_id,v_sale_id,v_sale_item_id,v_product.id,v_batch.id,v_batch.batch_number,v_batch.expiry_date,v_take,v_batch.unit_cost);
    insert into public.pharmacy_batch_movements(shop_id,branch_id,product_id,batch_id,sale_id,movement_type,quantity_change,unit_cost_snapshot,created_by)
    values(p_shop_id,p_branch_id,v_product.id,v_batch.id,v_sale_id,'dispense',-v_take,v_batch.unit_cost,auth.uid());
    v_batch_cost_total:=v_batch_cost_total+(v_take*v_batch.unit_cost);
    v_remaining:=v_remaining-v_take;
    exit when v_remaining<=0;
   end loop;
   if v_remaining>0 then raise exception 'INSUFFICIENT_NON_EXPIRED_BATCH_STOCK: %',v_product.name; end if;
   update public.sale_items set unit_cost_snapshot=round(v_batch_cost_total/v_item.quantity,2) where id=v_sale_item_id;$replacement$,'s');
 if position('pharmacy_sale_batch_allocations' in v_def)=0 then raise exception 'Could not add FEFO batch allocation'; end if;
 execute v_def;
end;
$pharmacy_checkout$;
revoke all on function public.checkout_pharmacy_sale_in_branch(uuid,uuid,uuid,jsonb,text,numeric,uuid,numeric) from public,anon;
grant execute on function public.checkout_pharmacy_sale_in_branch(uuid,uuid,uuid,jsonb,text,numeric,uuid,numeric) to authenticated;

-- Generic inter-branch transfer cannot move Pharmacy's batch-free aggregate balance.
do $pharmacy_transfer_guard$
declare v_def text;
begin
 v_def:=pg_get_functiondef('public.transfer_branch_stock(uuid,uuid,uuid,jsonb,text,text)'::regprocedure);
 v_def:=regexp_replace(v_def,
  $pattern$if v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;$pattern$,
  $replacement$if v_user is null then raise exception 'Authentication required' using errcode='42501'; end if;
    if exists(select 1 from public.shops s where s.id=p_shop_id and s.business_mode='pharmacy') then
      raise exception 'PHARMACY_BATCH_TRANSFER_REQUIRED: generic branch transfer is disabled for Pharmacy';
    end if;$replacement$,'s');
 if position('PHARMACY_BATCH_TRANSFER_REQUIRED' in v_def)=0 then raise exception 'Could not block generic Pharmacy stock transfer'; end if;
 execute v_def;
end;
$pharmacy_transfer_guard$;

comment on table public.pharmacy_batches is 'Branch-scoped medicine batches; only non-expired remaining quantities can be dispensed.';
comment on function public.checkout_pharmacy_sale_in_branch(uuid,uuid,uuid,jsonb,text,numeric,uuid,numeric) is
'Atomic Pharmacy checkout: validates non-expired batch availability, allocates FEFO across batches, updates branch/aggregate stock, and records batch and sale ledgers.';
