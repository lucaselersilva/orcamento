create table if not exists public.official_reference_bases (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  source_system text not null,
  name text not null,
  version_label text,
  base_date date,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.official_reference_compositions (
  id uuid primary key default gen_random_uuid(),
  base_id uuid not null references public.official_reference_bases(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  code text not null,
  name text not null,
  unit text,
  unit_price numeric(14,4) not null default 0,
  source_sheet text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

alter table public.cost_compositions
  add column if not exists official_reference_composition_id uuid references public.official_reference_compositions(id) on delete set null;

alter table public.budget_items
  add column if not exists official_reference_composition_id uuid references public.official_reference_compositions(id) on delete set null;

create trigger handle_updated_at_official_reference_bases before update on public.official_reference_bases
  for each row execute procedure public.handle_updated_at();

create trigger handle_updated_at_official_reference_compositions before update on public.official_reference_compositions
  for each row execute procedure public.handle_updated_at();

alter table public.official_reference_bases enable row level security;
alter table public.official_reference_compositions enable row level security;

create policy "official_reference_bases_owner_all" on public.official_reference_bases for all
using (auth.uid() = owner_id)
with check (auth.uid() = owner_id);

create policy "official_reference_compositions_owner_all" on public.official_reference_compositions for all
using (auth.uid() = owner_id)
with check (auth.uid() = owner_id);

create index if not exists official_reference_compositions_base_id_idx
  on public.official_reference_compositions(base_id);

create index if not exists official_reference_compositions_code_idx
  on public.official_reference_compositions(code);
