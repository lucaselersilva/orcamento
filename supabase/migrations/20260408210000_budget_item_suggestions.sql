create type public.budget_item_suggestion_status as enum ('pending_review', 'imported', 'discarded');

create table if not exists public.budget_item_suggestions (
  id uuid primary key default gen_random_uuid(),
  work_id uuid not null references public.works(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  source_document_id uuid references public.bid_documents(id) on delete set null,
  code text,
  description text not null,
  unit text,
  quantity numeric(14,4) not null default 0,
  status public.budget_item_suggestion_status not null default 'pending_review',
  raw_line text,
  imported_budget_item_id uuid references public.budget_items(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create trigger handle_updated_at_budget_item_suggestions before update on public.budget_item_suggestions
  for each row execute procedure public.handle_updated_at();

alter table public.budget_item_suggestions enable row level security;

create policy "budget_item_suggestions_owner_all" on public.budget_item_suggestions for all
using (auth.uid() = owner_id)
with check (auth.uid() = owner_id);
