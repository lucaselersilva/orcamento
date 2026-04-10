create type public.official_reference_scope as enum ('system', 'custom');
create type public.official_reference_sync_status as enum ('success', 'failed');

alter table public.official_reference_bases
  alter column owner_id drop not null;

alter table public.official_reference_bases
  add column if not exists scope public.official_reference_scope not null default 'custom',
  add column if not exists family_key text not null default 'custom',
  add column if not exists is_published boolean not null default false,
  add column if not exists is_active boolean not null default false,
  add column if not exists published_at timestamptz,
  add column if not exists latest_synced_at timestamptz;

alter table public.works
  add column if not exists primary_reference_base_id uuid references public.official_reference_bases(id) on delete set null;

create table if not exists public.official_reference_sync_runs (
  id uuid primary key default gen_random_uuid(),
  source_system text not null,
  family_key text not null,
  version_label text,
  base_date date,
  status public.official_reference_sync_status not null,
  summary text,
  base_id uuid references public.official_reference_bases(id) on delete set null,
  created_at timestamptz not null default timezone('utc', now())
);

alter table public.official_reference_sync_runs enable row level security;

create policy "official_reference_sync_runs_select_authenticated" on public.official_reference_sync_runs for select
using (auth.role() = 'authenticated');

drop policy if exists "official_reference_bases_owner_all" on public.official_reference_bases;
create policy "official_reference_bases_select_visible" on public.official_reference_bases for select
using (scope = 'system' or auth.uid() = owner_id);

create policy "official_reference_bases_custom_owner_all" on public.official_reference_bases for all
using (scope = 'custom' and auth.uid() = owner_id)
with check (scope = 'custom' and auth.uid() = owner_id);

drop policy if exists "official_reference_compositions_owner_all" on public.official_reference_compositions;
create policy "official_reference_compositions_select_visible" on public.official_reference_compositions for select
using (
  auth.uid() = owner_id or exists (
    select 1
    from public.official_reference_bases base
    where base.id = official_reference_compositions.base_id
      and (base.scope = 'system' or base.owner_id = auth.uid())
  )
);

create policy "official_reference_compositions_custom_owner_all" on public.official_reference_compositions for all
using (
  auth.uid() = owner_id and exists (
    select 1
    from public.official_reference_bases base
    where base.id = official_reference_compositions.base_id
      and base.scope = 'custom'
      and base.owner_id = auth.uid()
  )
)
with check (
  auth.uid() = owner_id and exists (
    select 1
    from public.official_reference_bases base
    where base.id = official_reference_compositions.base_id
      and base.scope = 'custom'
      and base.owner_id = auth.uid()
  )
);

create index if not exists official_reference_bases_family_key_idx
  on public.official_reference_bases(family_key);

create index if not exists official_reference_bases_scope_idx
  on public.official_reference_bases(scope);

create index if not exists official_reference_sync_runs_family_key_idx
  on public.official_reference_sync_runs(family_key, created_at desc);
