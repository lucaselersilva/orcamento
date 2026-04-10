alter table public.official_reference_bases
  add column if not exists processing_status text not null default 'idle',
  add column if not exists processing_message text,
  add column if not exists processing_started_at timestamptz,
  add column if not exists processed_at timestamptz;

create index if not exists official_reference_bases_processing_status_idx
  on public.official_reference_bases(processing_status);
