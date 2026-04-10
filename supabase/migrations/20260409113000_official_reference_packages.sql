alter table public.official_reference_bases
  add column if not exists competence text,
  add column if not exists revision_label text,
  add column if not exists source_format text,
  add column if not exists source_url text,
  add column if not exists package_file_name text,
  add column if not exists package_metadata jsonb not null default '{}'::jsonb;

create index if not exists official_reference_bases_competence_idx
  on public.official_reference_bases(competence);
