-- GUNX SMART BUSINESS: allow authenticated members to read the tenant business mode.
-- RLS on public.shops remains the row-level tenant boundary.
-- This is a column-level grant only; it does not grant access to other shop columns.

grant select (business_mode)
on table public.shops
to authenticated;
