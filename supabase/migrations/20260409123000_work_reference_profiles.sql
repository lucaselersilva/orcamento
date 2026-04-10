create type public.work_reference_profile_role as enum ('primary', 'auxiliary');

alter table public.official_reference_bases
  add column if not exists state_code text,
  add column if not exists is_desonerated boolean not null default false;

create table if not exists public.work_reference_profiles (
  id uuid primary key default gen_random_uuid(),
  work_id uuid not null references public.works(id) on delete cascade,
  owner_id uuid not null references auth.users(id) on delete cascade,
  role public.work_reference_profile_role not null,
  base_id uuid references public.official_reference_bases(id) on delete cascade,
  family_key text not null,
  source_system text not null,
  state_code text,
  is_desonerated boolean not null default false,
  base_date date,
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create trigger handle_updated_at_work_reference_profiles before update on public.work_reference_profiles
  for each row execute procedure public.handle_updated_at();

alter table public.work_reference_profiles enable row level security;

create policy "work_reference_profiles_owner_all" on public.work_reference_profiles for all
using (auth.uid() = owner_id)
with check (auth.uid() = owner_id);

create unique index if not exists work_reference_profiles_primary_unique_idx
  on public.work_reference_profiles(work_id, role)
  where role = 'primary';

create unique index if not exists work_reference_profiles_auxiliary_unique_idx
  on public.work_reference_profiles(work_id, base_id, role)
  where role = 'auxiliary';

create index if not exists work_reference_profiles_work_id_idx
  on public.work_reference_profiles(work_id);

insert into public.work_reference_profiles (
  work_id,
  owner_id,
  role,
  base_id,
  family_key,
  source_system,
  state_code,
  is_desonerated,
  base_date
)
select
  work.id,
  work.owner_id,
  'primary'::public.work_reference_profile_role,
  base.id,
  coalesce(base.family_key, 'custom'),
  base.source_system,
  base.state_code,
  coalesce(base.is_desonerated, false),
  base.base_date
from public.works work
join public.official_reference_bases base on base.id = work.primary_reference_base_id
where not exists (
  select 1
  from public.work_reference_profiles profile
  where profile.work_id = work.id
    and profile.role = 'primary'
);
