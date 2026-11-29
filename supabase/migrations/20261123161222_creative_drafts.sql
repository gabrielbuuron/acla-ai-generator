create table public.creative_drafts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  campaign_id uuid,
  duration_seconds smallint not null check (duration_seconds in (15, 30)),
  hook_a text not null check (char_length(trim(hook_a)) between 1 and 280),
  hook_b text not null check (char_length(trim(hook_b)) between 1 and 280),
  script text not null check (char_length(trim(script)) between 1 and 6000),
  reference_url text check (char_length(reference_url) <= 2048 and reference_url ~* '^https?://'),
  status text not null default 'draft' check (status in ('draft', 'in_review')),
  updated_at timestamptz not null default now(),
  foreign key (campaign_id, user_id) references public.campaigns(id, user_id)
    on delete set null (campaign_id)
);

create index creative_drafts_user_updated_idx on public.creative_drafts (user_id, updated_at desc);
create index creative_drafts_product_idx on public.creative_drafts (product_id);
create index creative_drafts_campaign_owner_idx on public.creative_drafts (campaign_id, user_id)
  where campaign_id is not null;

alter table public.creative_drafts enable row level security;
revoke all on public.creative_drafts from public, anon, authenticated;
grant select on public.creative_drafts to authenticated;
grant insert (user_id, product_id, campaign_id, duration_seconds, hook_a, hook_b, script, reference_url, status, updated_at)
  on public.creative_drafts to authenticated;
grant update (product_id, campaign_id, duration_seconds, hook_a, hook_b, script, reference_url, status, updated_at)
  on public.creative_drafts to authenticated;

create policy creative_drafts_owner on public.creative_drafts
  for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.products p
      where p.id = creative_drafts.product_id and p.user_id = creative_drafts.user_id
    )
    and (
      campaign_id is null or exists (
        select 1 from public.campaigns c
        where c.id = creative_drafts.campaign_id
          and c.user_id = creative_drafts.user_id
          and c.product_id = creative_drafts.product_id
      )
    )
  );
