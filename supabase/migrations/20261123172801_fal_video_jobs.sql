alter table public.video_jobs
  add column provider text check (provider is null or provider = 'fal'),
  add column provider_request_id text,
  add constraint video_jobs_provider_request_check
    check (provider is not null or provider_request_id is null);

create unique index video_jobs_provider_request_idx
  on public.video_jobs(provider, provider_request_id)
  where provider_request_id is not null;

create policy video_jobs_manual_insert on public.video_jobs
  as restrictive for insert to authenticated
  with check (provider is null);

create policy video_jobs_manual_update on public.video_jobs
  as restrictive for update to authenticated
  using (provider is null) with check (provider is null);

create policy video_jobs_manual_delete on public.video_jobs
  as restrictive for delete to authenticated
  using (provider is null);
