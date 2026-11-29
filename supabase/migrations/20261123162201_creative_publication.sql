alter table public.creative_drafts
  add column approved_hook text,
  drop constraint creative_drafts_status_check,
  add constraint creative_drafts_status_check check (status in ('draft', 'in_review', 'approved')),
  add constraint creative_drafts_approved_hook_check check (
    (status = 'approved' and approved_hook is not null and approved_hook in ('A', 'B'))
    or (status <> 'approved' and approved_hook is null)
  );

grant update (approved_hook) on public.creative_drafts to authenticated;
drop policy creative_drafts_owner on public.creative_drafts;
create policy creative_drafts_read on public.creative_drafts for select to authenticated
  using (user_id = (select auth.uid()));

create policy creative_drafts_insert on public.creative_drafts for insert to authenticated
  with check (
    user_id = (select auth.uid()) and status in ('draft', 'in_review')
    and exists (select 1 from public.products p where p.id = product_id and p.user_id = creative_drafts.user_id)
    and (campaign_id is null or exists (
      select 1 from public.campaigns c
      where c.id = campaign_id and c.user_id = creative_drafts.user_id
        and c.product_id = creative_drafts.product_id
    ))
  );

create policy creative_drafts_update on public.creative_drafts for update to authenticated
  using (user_id = (select auth.uid()) and status in ('draft', 'in_review'))
  with check (
    user_id = (select auth.uid())
    and exists (select 1 from public.products p where p.id = product_id and p.user_id = creative_drafts.user_id)
    and (campaign_id is null or exists (
      select 1 from public.campaigns c
      where c.id = campaign_id and c.user_id = creative_drafts.user_id
        and c.product_id = creative_drafts.product_id
    ))
  );

create function public.acla_validate_creative_approval()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if new.status = 'approved' and old.status <> 'approved' and (
    old.status <> 'in_review'
    or row(new.product_id, new.campaign_id, new.duration_seconds, new.hook_a, new.hook_b, new.script, new.reference_url)
      is distinct from row(old.product_id, old.campaign_id, old.duration_seconds, old.hook_a, old.hook_b, old.script, old.reference_url)
  ) then
    raise exception 'Review the saved version before approval' using errcode = '23514';
  end if;
  return new;
end;
$$;

revoke execute on function public.acla_validate_creative_approval() from public, anon, authenticated;

create trigger creative_approval_transition
  before update on public.creative_drafts
  for each row execute function public.acla_validate_creative_approval();

alter table public.scheduled_posts
  add column creative_id uuid references public.creative_drafts(id) on delete set null,
  add column creative_snapshot jsonb,
  add column publication_url text,
  add column published_at timestamptz,
  drop constraint scheduled_posts_status_check,
  add constraint scheduled_posts_status_check check (status in ('planned', 'cancelled', 'published')),
  add constraint scheduled_posts_publication_check check (
    (status = 'published' and published_at is not null and publication_url is not null
      and char_length(publication_url) <= 2048
      and publication_url ~ '^https://www[.]tiktok[.]com/@[a-zA-Z0-9_.]+/video/[0-9]+$')
    or (status <> 'published' and published_at is null and publication_url is null)
  );

create index scheduled_posts_creative_idx on public.scheduled_posts(creative_id) where creative_id is not null;
grant insert (creative_id), update (publication_url) on public.scheduled_posts to authenticated;

drop policy scheduled_posts_change on public.scheduled_posts;
create policy scheduled_posts_change on public.scheduled_posts for update to authenticated
  using (user_id = (select auth.uid()) and status = 'planned')
  with check (user_id = (select auth.uid()) and (status in ('cancelled', 'published') or scheduled_at > now()));

create function public.acla_set_post_workflow_fields()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if tg_op = 'INSERT' and new.creative_id is not null then
    select d.campaign_id, jsonb_build_object(
      'product_name', p.name,
      'campaign_title', c.title,
      'duration_seconds', d.duration_seconds,
      'opening', d.approved_hook,
      'hook', case when d.approved_hook = 'A' then d.hook_a else d.hook_b end,
      'script', d.script
    )
      into new.campaign_id, new.creative_snapshot
      from public.creative_drafts d
      join public.products p on p.id = d.product_id and p.user_id = d.user_id
      left join public.campaigns c on c.id = d.campaign_id and c.user_id = d.user_id
      where d.id = new.creative_id and d.user_id = new.user_id and d.status = 'approved';
    if not found then
      raise exception 'Approved draft required' using errcode = '23514';
    end if;
  end if;
  if tg_op = 'UPDATE' then
    if old.creative_snapshot is not null then
      new.campaign_id := old.campaign_id;
    end if;
    if new.status = 'published' and old.status = 'planned' then
      new.published_at := now();
    end if;
  end if;
  return new;
end;
$$;

revoke execute on function public.acla_set_post_workflow_fields() from public, anon, authenticated;

create trigger scheduled_posts_workflow
  before insert or update on public.scheduled_posts
  for each row execute function public.acla_set_post_workflow_fields();
