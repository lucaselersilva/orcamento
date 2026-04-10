alter table public.work_imports
  add column if not exists source_storage_path text;
