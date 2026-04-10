create table if not exists public.budget_item_memories (
  id uuid primary key default gen_random_uuid(),
  work_id uuid not null references public.works(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  source_document_id uuid references public.bid_documents(id) on delete set null,
  source_sheet text not null,
  item_code text not null,
  item_description text,
  item_unit text,
  quantity numeric(14,4),
  calculation_summary text,
  raw_rows jsonb not null default '[]'::jsonb,
  linked_budget_item_id uuid references public.budget_items(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create trigger handle_updated_at_budget_item_memories before update on public.budget_item_memories
  for each row execute procedure public.handle_updated_at();

alter table public.budget_item_memories enable row level security;

create policy "budget_item_memories_owner_all" on public.budget_item_memories for all
using (auth.uid() = owner_id)
with check (auth.uid() = owner_id);
