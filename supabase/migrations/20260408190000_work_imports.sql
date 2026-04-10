create type public.work_import_status as enum ('pending_review', 'approved', 'discarded');

create table if not exists public.work_imports (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  source_file_name text not null,
  source_file_size bigint,
  extracted_name text,
  extracted_client_agency text,
  extracted_bid_number text,
  extracted_description text,
  extracted_base_date date,
  extracted_reference text,
  detected_files jsonb not null default '[]'::jsonb,
  extracted_summary text,
  status public.work_import_status not null default 'pending_review',
  created_at timestamptz not null default timezone('utc', now()),
  updated_at timestamptz not null default timezone('utc', now())
);

create trigger handle_updated_at_work_imports before update on public.work_imports
  for each row execute procedure public.handle_updated_at();

alter table public.work_imports enable row level security;

create policy "work_imports_owner_all"
on public.work_imports for all
using (auth.uid() = owner_id)
with check (auth.uid() = owner_id);
