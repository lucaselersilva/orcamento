alter table public.budget_items
  add column if not exists reference_unit_price numeric(14,4) not null default 0,
  add column if not exists real_unit_price numeric(14,4) not null default 0,
  add column if not exists item_bdi_pct numeric(8,4) not null default 0;

update public.budget_items
set
  reference_unit_price = coalesce(reference_unit_price, unit_price, 0),
  real_unit_price = coalesce(nullif(real_unit_price, 0), unit_price, 0)
where true;
