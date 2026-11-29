alter table public.creative_drafts
  add column format text not null default 'unboxing'
  check (format in ('unboxing', 'problem_solution', 'pov'));

grant insert (format), update (format) on public.creative_drafts to authenticated;

create or replace function public.acla_validate_creative_approval()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if new.status = 'approved' and old.status <> 'approved' and (
    old.status <> 'in_review'
    or row(new.format, new.product_id, new.campaign_id, new.duration_seconds, new.hook_a, new.hook_b, new.script, new.reference_url)
      is distinct from row(old.format, old.product_id, old.campaign_id, old.duration_seconds, old.hook_a, old.hook_b, old.script, old.reference_url)
  ) then
    raise exception 'Review the saved version before approval' using errcode = '23514';
  end if;
  return new;
end;
$$;

create or replace function public.acla_set_post_workflow_fields()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if tg_op = 'INSERT' and new.creative_id is not null then
    select d.campaign_id, jsonb_build_object(
      'format', d.format,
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
