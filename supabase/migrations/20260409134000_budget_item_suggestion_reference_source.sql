alter table public.budget_item_suggestions
  add column if not exists reference_source text;
