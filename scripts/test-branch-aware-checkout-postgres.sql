\set ON_ERROR_STOP on
\if :{?SKIP_MULTI_UNIT_CHECKOUT}
  \set RUN_MULTI_UNIT_CHECKOUT false
\else
  \set RUN_MULTI_UNIT_CHECKOUT true
\endif
CREATE SCHEMA auth;
CREATE TABLE auth.users(id uuid PRIMARY KEY);
DO $roles$ BEGIN
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='anon') THEN CREATE ROLE anon NOLOGIN; END IF;
 IF NOT EXISTS(SELECT 1 FROM pg_roles WHERE rolname='authenticated') THEN CREATE ROLE authenticated NOLOGIN; END IF;
END $roles$;
CREATE OR REPLACE FUNCTION auth.uid() RETURNS uuid LANGUAGE sql STABLE AS $$
 SELECT nullif(current_setting('request.jwt.claim.sub',true),'')::uuid;
$$;
CREATE TABLE public.shops(id uuid PRIMARY KEY,owner_id uuid NOT NULL REFERENCES auth.users(id),name text NOT NULL,business_mode text NOT NULL DEFAULT 'general_business');
CREATE TABLE public.shop_members(shop_id uuid NOT NULL REFERENCES public.shops(id),user_id uuid NOT NULL REFERENCES auth.users(id),role text NOT NULL,PRIMARY KEY(shop_id,user_id));
CREATE TABLE public.shop_member_permissions(shop_id uuid NOT NULL,user_id uuid NOT NULL,permission text NOT NULL,PRIMARY KEY(shop_id,user_id,permission));
CREATE TABLE public.products(
 id uuid PRIMARY KEY,shop_id uuid NOT NULL REFERENCES public.shops(id),name text NOT NULL,active boolean NOT NULL DEFAULT true,
 stock_quantity numeric(14,3) NOT NULL DEFAULT 0,reorder_level numeric(14,3) NOT NULL DEFAULT 0,
 unit text NOT NULL DEFAULT 'piece',selling_price numeric(14,2) NOT NULL DEFAULT 1000,cost_price numeric(14,2) NOT NULL DEFAULT 500,UNIQUE(shop_id,id)
);
CREATE TABLE public.customers(id uuid PRIMARY KEY,shop_id uuid NOT NULL REFERENCES public.shops(id),name text NOT NULL);
CREATE TABLE public.sales(
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),shop_id uuid NOT NULL REFERENCES public.shops(id),receipt_number text NOT NULL,
 customer_id uuid,status text NOT NULL,subtotal numeric(14,2) NOT NULL,discount numeric(14,2) NOT NULL DEFAULT 0,
 total numeric(14,2) NOT NULL,amount_paid numeric(14,2) NOT NULL DEFAULT 0,created_by uuid,created_at timestamptz NOT NULL DEFAULT now(),
 UNIQUE(shop_id,receipt_number)
);
CREATE TABLE public.sale_items(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),sale_id uuid NOT NULL REFERENCES public.sales(id),
 product_id uuid,product_name_snapshot text NOT NULL,quantity numeric(14,3) NOT NULL,unit_price numeric(14,2) NOT NULL,
 unit_cost_snapshot numeric(14,2) NOT NULL,line_total numeric(14,2) NOT NULL);
CREATE TABLE public.payments(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),shop_id uuid NOT NULL,sale_id uuid,customer_id uuid,
 method text NOT NULL,amount numeric(14,2) NOT NULL,received_at timestamptz NOT NULL DEFAULT now());
CREATE TABLE public.stock_movements(id uuid PRIMARY KEY DEFAULT gen_random_uuid(),shop_id uuid NOT NULL,product_id uuid NOT NULL,
 movement_type text NOT NULL,quantity_change numeric(14,3) NOT NULL,reference_id uuid,created_by uuid,created_at timestamptz DEFAULT now());
CREATE TABLE public.checkout_requests(shop_id uuid NOT NULL,idempotency_key uuid NOT NULL,sale_id uuid,created_at timestamptz DEFAULT now(),
 PRIMARY KEY(shop_id,idempotency_key));
CREATE TABLE public.shop_subscriptions(shop_id uuid,plan_code text,status text,expires_at timestamptz);
CREATE TABLE public.debts(shop_id uuid,customer_id uuid,balance numeric);
CREATE OR REPLACE FUNCTION public.is_shop_member(p_shop_id uuid) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ SELECT EXISTS(SELECT 1 FROM public.shop_members WHERE shop_id=p_shop_id AND user_id=auth.uid()); $$;
CREATE OR REPLACE FUNCTION public.has_shop_role(p_shop_id uuid,p_roles text[]) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ SELECT EXISTS(SELECT 1 FROM public.shop_members WHERE shop_id=p_shop_id AND user_id=auth.uid() AND role=ANY(p_roles)); $$;
CREATE OR REPLACE FUNCTION public.has_shop_permission(p_shop_id uuid,p_permission text) RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$ SELECT EXISTS(SELECT 1 FROM public.shop_member_permissions WHERE shop_id=p_shop_id AND user_id=auth.uid() AND permission=p_permission) AND public.has_shop_role(p_shop_id,ARRAY['manager']::text[]); $$;
INSERT INTO auth.users(id) VALUES
 ('10000000-0000-0000-0000-000000000001'),('10000000-0000-0000-0000-000000000002'),('10000000-0000-0000-0000-000000000003'),('10000000-0000-0000-0000-000000000004');
INSERT INTO public.shops(id,owner_id,name,business_mode) VALUES
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','General','general_business'),
 ('00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000003','Pharmacy','pharmacy');
INSERT INTO public.shop_members(shop_id,user_id,role) VALUES
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000001','owner'),
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','manager'),
 ('00000000-0000-0000-0000-000000000002','10000000-0000-0000-0000-000000000003','owner'),
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000004','cashier');
INSERT INTO public.shop_member_permissions(shop_id,user_id,permission) VALUES
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','stock.manage'),
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','pos.use'),
 ('00000000-0000-0000-0000-000000000001','10000000-0000-0000-0000-000000000002','sales.view');
INSERT INTO public.products(id,shop_id,name,unit,active,stock_quantity,reorder_level,selling_price,cost_price) VALUES
 ('20000000-0000-0000-0000-000000000001','00000000-0000-0000-0000-000000000001','General product','piece',true,20,2,1000,500),
 ('20000000-0000-0000-0000-000000000002','00000000-0000-0000-0000-000000000002','Medicine','tablet',true,0,1,1500,700),
 ('20000000-0000-0000-0000-000000000003','00000000-0000-0000-0000-000000000001','Soda','bottle',true,48,0,1000,500),
 ('20000000-0000-0000-0000-000000000004','00000000-0000-0000-0000-000000000001','PIN SOFA','piece',true,0,0,2000,1000);

GRANT USAGE ON SCHEMA public,auth TO authenticated;
GRANT EXECUTE ON FUNCTION auth.uid() TO authenticated;
GRANT EXECUTE ON FUNCTION public.is_shop_member(uuid) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_shop_role(uuid,text[]) TO authenticated;
GRANT EXECUTE ON FUNCTION public.has_shop_permission(uuid,text) TO authenticated;
GRANT SELECT ON public.shops,public.shop_members,public.products,auth.users TO authenticated;
GRANT SELECT ON public.sales,public.sale_items,public.payments,public.checkout_requests,public.stock_movements TO authenticated;

-- The fixture deliberately matches the deployed checkout's function contract.
CREATE OR REPLACE FUNCTION public.checkout_sale(
 p_shop_id uuid,p_idempotency_key uuid,p_items jsonb,p_payment_method text DEFAULT 'cash',
 p_amount_paid numeric DEFAULT NULL,p_customer_id uuid DEFAULT NULL,p_expected_total numeric DEFAULT NULL
)
RETURNS TABLE(sale_id uuid,receipt_number text,sale_total numeric)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $function$
declare
 v_sale_id uuid; v_receipt text; v_total numeric(14,2):=0; v_paid numeric(14,2);
 v_item record; v_product public.products%rowtype; v_line numeric(14,2); v_status text;
begin
 if auth.uid() is null then raise exception 'Authentication required'; end if;
 if not (public.has_shop_role(p_shop_id, array['owner','cashier']) or public.has_shop_permission(p_shop_id,'pos.use')) then
   raise exception 'Not permitted to make sales for this shop';
 end if;
 if p_idempotency_key is null then raise exception 'Idempotency key required'; end if;
 if jsonb_typeof(p_items)<>'array' or jsonb_array_length(p_items)=0 then raise exception 'At least one item is required'; end if;
 if p_payment_method not in ('cash','mobile_money','bank','credit') then raise exception 'Unsupported payment method'; end if;
 perform pg_advisory_xact_lock(hashtextextended(p_shop_id::text||p_idempotency_key::text,0));
 select cr.sale_id into v_sale_id from public.checkout_requests cr
 where cr.shop_id=p_shop_id and cr.idempotency_key=p_idempotency_key;
 if v_sale_id is not null then
   return query select s.id,s.receipt_number,s.total from public.sales s where s.id=v_sale_id;
   return;
 end if;
 if p_customer_id is not null and not exists(select 1 from public.customers c where c.id=p_customer_id and c.shop_id=p_shop_id) then
   raise exception 'Customer does not belong to this shop';
 end if;
 for v_item in
   select x.product_id, x.quantity
   from jsonb_to_recordset(p_items) as x(product_id uuid, quantity numeric)
   order by x.product_id
 loop
   if v_item.product_id is null or v_item.quantity is null or v_item.quantity<=0 then
     raise exception 'Invalid product or quantity';
   end if;
   select * into v_product
   from public.products p
   where p.id = v_item.product_id and p.shop_id = p_shop_id and p.active
   for update;
   if not found then raise exception 'Product not found or inactive'; end if;
   if v_product.stock_quantity < v_item.quantity then
     raise exception 'Insufficient stock for %',v_product.name;
   end if;
   v_line := round(v_product.selling_price * v_item.quantity, 2);
   v_total := v_total + v_line;
 end loop;
 if p_expected_total is not null and round(p_expected_total,2)<>v_total then raise exception 'PRICE_CHANGED'; end if;
 v_paid:=coalesce(p_amount_paid,case when p_payment_method='credit' then 0 else v_total end);
 if v_paid<0 or v_paid>v_total then raise exception 'Invalid amount paid'; end if;
 v_status:=case when v_paid>=v_total then 'completed' else 'partially_paid' end;
 v_receipt:='GX-TEST-'||replace(gen_random_uuid()::text,'-','');
 insert into public.sales(shop_id, receipt_number, customer_id, status, subtotal, discount, total, amount_paid, created_by)