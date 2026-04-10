create extension if not exists pgcrypto;

create type public.work_status as enum ('em_analise', 'em_orcamento', 'proposta_final', 'arquivada');

create or replace function public.handle_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = timezone('utc', now());
  return new;
end;
$$;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  email text,
  created_at timestamptz not null default timezone('utc', now())
);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email)
  values (new.id, new.raw_user_meta_data ->> 'full_name', new.email)
  on conflict (id) do update
    set full_name = excluded.full_name,
        email = excluded.email;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute procedure public.handle_new_user();

create table if not exists public.works (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  name text not null,
  client_agency text,
  bid_number text,
  description text,
  status public.work_status not null default 'em_analise',
  base_date date,
  indirect_cost_pct numeric(10,2) not null default 0,
  risk_pct numeric(10,2) not null default 0,
  taxes_pct numeric(10,2) not null default 0,
  profit_pct numeric(10,2) not null default 0,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.cost_compositions (
  id uuid primary key default gen_random_uuid(),
  work_id uuid not null references public.works(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  code text,
  name text not null,
  unit text,
  notes text,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.composition_inputs (
  id uuid primary key default gen_random_uuid(),
  composition_id uuid not null references public.cost_compositions(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  description text not null,
  unit text,
  quantity numeric(14,4) not null default 0,
  unit_cost numeric(14,4) not null default 0,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.budget_items (
  id uuid primary key default gen_random_uuid(),
  work_id uuid not null references public.works(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  parent_id uuid references public.budget_items(id) on delete set null,
  code text,
  description text not null,
  unit text,
  quantity numeric(14,4) not null default 0,
  unit_price numeric(14,4) not null default 0,
  composition_id uuid references public.cost_compositions(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.suppliers (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  work_id uuid references public.works(id) on delete cascade,
  name text not null,
  contact_name text,
  email text,
  phone text,
  notes text,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.supplier_quotes (
  id uuid primary key default gen_random_uuid(),
  work_id uuid not null references public.works(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  budget_item_id uuid references public.budget_items(id) on delete set null,
  supplier_id uuid references public.suppliers(id) on delete set null,
  description text not null,
  unit_price numeric(14,4) not null default 0,
  lead_time_days integer,
  created_at timestamptz not null default timezone('utc', now())
);

create table if not exists public.bid_documents (
  id uuid primary key default gen_random_uuid(),
  work_id uuid not null references public.works(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  file_name text not null,
  storage_path text not null,
  file_size bigint,
  mime_type text,
  extracted_summary text,
  created_at timestamptz not null default timezone('utc', now())
);

create trigger handle_updated_at_works before update on public.works
  for each row execute procedure public.handle_updated_at();

create trigger handle_updated_at_cost_compositions before update on public.cost_compositions
  for each row execute procedure public.handle_updated_at();

create trigger handle_updated_at_budget_items before update on public.budget_items
  for each row execute procedure public.handle_updated_at();

alter table public.profiles enable row level security;
alter table public.works enable row level security;
alter table public.cost_compositions enable row level security;
alter table public.composition_inputs enable row level security;
alter table public.budget_items enable row level security;
alter table public.suppliers enable row level security;
alter table public.supplier_quotes enable row level security;
alter table public.bid_documents enable row level security;

create policy "profiles_select_own" on public.profiles for select using (auth.uid() = id);
create policy "profiles_update_own" on public.profiles for update using (auth.uid() = id);

create policy "works_owner_all" on public.works for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "cost_compositions_owner_all" on public.cost_compositions for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "composition_inputs_owner_all" on public.composition_inputs for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "budget_items_owner_all" on public.budget_items for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "suppliers_owner_all" on public.suppliers for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "supplier_quotes_owner_all" on public.supplier_quotes for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);
create policy "bid_documents_owner_all" on public.bid_documents for all using (auth.uid() = owner_id) with check (auth.uid() = owner_id);

insert into storage.buckets (id, name, public)
values ('bid-documents', 'bid-documents', false)
on conflict (id) do nothing;

create policy "storage_bid_documents_select"
on storage.objects for select
using (bucket_id = 'bid-documents' and auth.role() = 'authenticated');

create policy "storage_bid_documents_insert"
on storage.objects for insert
with check (bucket_id = 'bid-documents' and auth.role() = 'authenticated');

create policy "storage_bid_documents_update"
on storage.objects for update
using (bucket_id = 'bid-documents' and auth.role() = 'authenticated');

create policy "storage_bid_documents_delete"
on storage.objects for delete
using (bucket_id = 'bid-documents' and auth.role() = 'authenticated');
