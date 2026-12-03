-- ACLA · Fábrica de criativos (fase 1)
-- Ficha de venda por produto, biblioteca de clipes, variações com nota de
-- qualidade e fila de renderização consumida pelo worker (service_role).

-- Ficha de venda -------------------------------------------------------------

create table public.product_briefs (
  product_id uuid primary key references public.products(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  audience text not null default '' check (char_length(audience) <= 280),
  pain text not null default '' check (char_length(pain) <= 280),
  main_benefit text not null default '' check (char_length(main_benefit) <= 280),
  proof text not null default '' check (char_length(proof) <= 280),
  main_objection text not null default '' check (char_length(main_objection) <= 280),
  objection_answer text not null default '' check (char_length(objection_answer) <= 280),
  offer text not null default '' check (char_length(offer) <= 280),
  price_brl numeric(10,2) check (price_brl is null or price_brl >= 0),
  updated_at timestamptz not null default now()
);

create index product_briefs_user_idx on public.product_briefs(user_id);
alter table public.product_briefs enable row level security;
revoke all on public.product_briefs from public, anon, authenticated;
grant select, insert, update, delete on public.product_briefs to authenticated;
grant select on public.product_briefs to service_role;

create policy product_briefs_owner on public.product_briefs for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.products p
      where p.id = product_briefs.product_id and p.user_id = product_briefs.user_id
    )
  );

-- Biblioteca de clipes ---------------------------------------------------------

create table public.media_assets (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  path text not null unique check (
    path ~ '^[0-9a-f-]{36}/[0-9a-f-]{36}/[0-9a-f-]{36}\.(mp4|mov|webm|jpg|jpeg|png|webp|mp3|m4a|wav)$'
  ),
  kind text not null check (kind in ('video', 'image', 'voice')),
  tags text[] not null default '{}' check (
    tags <@ array['produto', 'abertura', 'uso', 'detalhe', 'resultado', 'unboxing', 'problema', 'prova', 'passo']::text[]
  ),
  duration_seconds numeric(6,2) check (duration_seconds is null or duration_seconds > 0),
  created_at timestamptz not null default now(),
  check (split_part(path, '/', 1) = user_id::text and split_part(path, '/', 2) = product_id::text)
);

create index media_assets_product_idx on public.media_assets(product_id, created_at desc);
alter table public.media_assets enable row level security;
revoke all on public.media_assets from public, anon, authenticated;
grant select, delete on public.media_assets to authenticated;
grant insert (user_id, product_id, path, kind, tags, duration_seconds) on public.media_assets to authenticated;
grant update (tags) on public.media_assets to authenticated;
grant select on public.media_assets to service_role;

create policy media_assets_owner on public.media_assets for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.products p
      where p.id = media_assets.product_id and p.user_id = media_assets.user_id
    )
  );

-- Variações de criativo -------------------------------------------------------

create table public.creative_variants (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  batch_id uuid not null,
  code text not null check (code ~ '^[A-Z0-9-]{6,40}$'),
  angle text not null check (angle in ('dor', 'resultado', 'curiosidade', 'prova', 'oferta', 'objecao')),
  format text not null check (format in ('unboxing', 'problem_solution', 'pov', 'tutorial')),
  duration_seconds smallint not null check (duration_seconds in (15, 30)),
  hook text not null check (char_length(trim(hook)) between 1 and 160),
  scenes jsonb not null check (jsonb_typeof(scenes) = 'array' and jsonb_array_length(scenes) between 3 and 8),
  caption text not null check (char_length(caption) <= 2200),
  source text not null check (source in ('template', 'ai')),
  review jsonb not null check (jsonb_typeof(review) = 'object'),
  score numeric(3,1) not null check (score between 0 and 10),
  status text not null default 'draft' check (
    status in ('draft', 'approved', 'rejected', 'render_queued', 'rendering', 'rendered', 'render_failed')
  ),
  render_path text,
  render_report jsonb,
  render_error text check (char_length(render_error) <= 1000),
  render_attempts smallint not null default 0,
  rendered_at timestamptz,
  notified_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (user_id, code),
  -- Nada abaixo da nota mínima entra na fila ou vira vídeo, nem por inserção direta.
  check (status not in ('render_queued', 'rendering', 'rendered') or score >= 8)
);

create index creative_variants_user_updated_idx on public.creative_variants(user_id, updated_at desc);
create index creative_variants_product_idx on public.creative_variants(product_id);
create index creative_variants_queue_idx on public.creative_variants(updated_at)
  where status in ('render_queued', 'rendering');

alter table public.creative_variants enable row level security;
revoke all on public.creative_variants from public, anon, authenticated;
grant select, delete on public.creative_variants to authenticated;
grant insert (id, user_id, product_id, batch_id, code, angle, format, duration_seconds, hook, scenes, caption, source, review, score)
  on public.creative_variants to authenticated;
grant update (status, updated_at) on public.creative_variants to authenticated;
grant select, insert, update on public.creative_variants to service_role;

create policy creative_variants_read on public.creative_variants for select to authenticated
  using (user_id = (select auth.uid()));

create policy creative_variants_insert on public.creative_variants for insert to authenticated
  with check (
    user_id = (select auth.uid())
    and status = 'draft'
    and exists (
      select 1 from public.products p
      where p.id = creative_variants.product_id and p.user_id = creative_variants.user_id
    )
  );

create policy creative_variants_update on public.creative_variants for update to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

create policy creative_variants_delete on public.creative_variants for delete to authenticated
  using (user_id = (select auth.uid()) and status in ('draft', 'rejected', 'render_failed'));

-- Transições de status: a pessoa aprova, descarta e envia para a fila; só o
-- worker (fora do papel authenticated) renderiza e grava o resultado.
create function public.acla_creative_variant_transition()
returns trigger language plpgsql security invoker set search_path = ''
as $$
declare
  by_user boolean := current_user = 'authenticated';
begin
  new.updated_at := now();
  if new.status = old.status then
    return new;
  end if;
  if by_user and not (
    (old.status = 'draft' and new.status in ('approved', 'rejected'))
    or (old.status = 'rejected' and new.status = 'draft')
    or (old.status = 'approved' and new.status in ('render_queued', 'rejected', 'draft'))
    or (old.status = 'render_queued' and new.status = 'approved')
    or (old.status in ('rendered', 'render_failed') and new.status = 'render_queued')
  ) then
    raise exception 'Transição de status não permitida: % -> %', old.status, new.status using errcode = '23514';
  end if;
  if not by_user and not (
    (old.status in ('render_queued', 'rendering') and new.status = 'rendering')
    or (old.status = 'rendering' and new.status in ('rendered', 'render_failed', 'render_queued'))
  ) then
    raise exception 'Transição de status não permitida: % -> %', old.status, new.status using errcode = '23514';
  end if;
  if new.status = 'render_queued' and new.score < 8 then
    raise exception 'A variação precisa de nota 8 para renderizar' using errcode = '23514';
  end if;
  if new.status = 'rendered' and (new.render_path is null or new.render_report is null) then
    raise exception 'Renderização sem arquivo ou relatório' using errcode = '23514';
  end if;
  if new.status = 'render_queued' then
    new.render_error := null;
  end if;
  return new;
end;
$$;

revoke execute on function public.acla_creative_variant_transition() from public, anon, authenticated;

create trigger creative_variant_transition
  before update on public.creative_variants
  for each row execute function public.acla_creative_variant_transition();

-- Fila do worker: pega um item por vez sem disputa entre workers e recupera
-- renderizações abandonadas há mais de 20 minutos (até 3 tentativas).
create function public.acla_claim_render()
returns setof public.creative_variants
language sql security invoker set search_path = ''
as $$
  update public.creative_variants v
     set status = 'rendering', render_attempts = v.render_attempts + 1
   where v.id = (
     select c.id from public.creative_variants c
      where (c.status = 'render_queued' and c.render_attempts < 3)
         or (c.status = 'rendering' and c.updated_at < now() - interval '20 minutes' and c.render_attempts < 3)
      order by c.updated_at
      for update skip locked
      limit 1
   )
  returning v.*;
$$;

revoke execute on function public.acla_claim_render() from public, anon, authenticated;
grant execute on function public.acla_claim_render() to service_role;

-- Armazenamento privado ------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('acla-media', 'acla-media', false, 104857600,
   array['video/mp4', 'video/quicktime', 'video/webm', 'image/jpeg', 'image/png', 'image/webp',
         'audio/mpeg', 'audio/mp4', 'audio/wav', 'audio/x-wav']),
  ('acla-renders', 'acla-renders', false, 209715200, array['video/mp4'])
on conflict (id) do nothing;

create policy acla_media_read on storage.objects for select to authenticated
  using (bucket_id = 'acla-media' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy acla_media_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'acla-media' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy acla_media_delete on storage.objects for delete to authenticated
  using (bucket_id = 'acla-media' and (storage.foldername(name))[1] = (select auth.uid())::text);
create policy acla_renders_read on storage.objects for select to authenticated
  using (bucket_id = 'acla-renders' and (storage.foldername(name))[1] = (select auth.uid())::text);
