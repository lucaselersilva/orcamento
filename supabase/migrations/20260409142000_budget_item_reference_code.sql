alter table public.budget_items
  add column if not exists reference_code text;
