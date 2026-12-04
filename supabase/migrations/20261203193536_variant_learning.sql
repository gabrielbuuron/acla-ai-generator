-- ACLA · Aprendizado por variação (fase 2)
-- Liga cada vídeo publicado no TikTok à variação que o gerou e guarda as
-- métricas importadas, para o próximo lote repetir o que vende.

alter table public.creative_variants
  add column published_url text check (
    published_url is null or published_url ~ '^https://www\.tiktok\.com/@[A-Za-z0-9_.]+/video/[0-9]{8,25}$'
  ),
  add column tiktok_video_id text generated always as (substring(published_url from '/video/([0-9]+)$')) stored,
  add column published_at timestamptz;

create unique index creative_variants_tiktok_video_idx on public.creative_variants(user_id, tiktok_video_id)
  where tiktok_video_id is not null;

grant update (published_url, published_at) on public.creative_variants to authenticated;

-- Publicação só depois de renderizada; o link não muda de dono nem de variação.
create or replace function public.acla_creative_variant_publication()
returns trigger language plpgsql security invoker set search_path = ''
as $$
begin
  if new.published_url is distinct from old.published_url then
    if new.published_url is not null and old.status <> 'rendered' then
      raise exception 'Registre a publicação de um vídeo renderizado' using errcode = '23514';
    end if;
    new.published_at := case when new.published_url is null then null else coalesce(new.published_at, now()) end;
  end if;
  return new;
end;
$$;

revoke execute on function public.acla_creative_variant_publication() from public, anon, authenticated;

create trigger creative_variant_publication
  before update on public.creative_variants
  for each row execute function public.acla_creative_variant_publication();

-- Métricas por variação. `cumulative` marca linhas importadas sem data (total
-- do vídeo até o dia da importação); linhas diárias somam, acumuladas não.
create table public.variant_metrics (
  variant_id uuid not null references public.creative_variants(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  metric_day date not null,
  cumulative boolean not null default false,
  views bigint not null default 0 check (views >= 0),
  likes bigint not null default 0 check (likes >= 0),
  comments bigint not null default 0 check (comments >= 0),
  shares bigint not null default 0 check (shares >= 0),
  product_clicks bigint not null default 0 check (product_clicks >= 0),
  orders bigint not null default 0 check (orders >= 0),
  gmv_brl numeric(14,2) not null default 0 check (gmv_brl >= 0),
  imported_at timestamptz not null default now(),
  primary key (variant_id, metric_day, cumulative)
);

create index variant_metrics_user_idx on public.variant_metrics(user_id, metric_day desc);
alter table public.variant_metrics enable row level security;
revoke all on public.variant_metrics from public, anon, authenticated;
grant select, insert, update, delete on public.variant_metrics to authenticated;
grant select, insert, update on public.variant_metrics to service_role;

create policy variant_metrics_owner on public.variant_metrics for all to authenticated
  using (user_id = (select auth.uid()))
  with check (
    user_id = (select auth.uid())
    and exists (
      select 1 from public.creative_variants v
      where v.id = variant_metrics.variant_id and v.user_id = variant_metrics.user_id
        and v.published_url is not null
    )
  );

-- Importação de métricas: cada entrada traz só as colunas presentes na
-- planilha. Métrica ausente preserva o valor gravado; zero explícito grava 0.
-- Roda com as permissões de quem chama (RLS: só variações publicadas do dono).
create function public.acla_import_variant_metrics(entries jsonb)
returns integer
language plpgsql security invoker set search_path = ''
as $$
declare
  entry jsonb;
  owner uuid := (select auth.uid());
  total integer := 0;
begin
  if owner is null then
    raise exception 'Sessão obrigatória' using errcode = '42501';
  end if;
  if jsonb_typeof(entries) <> 'array' or jsonb_array_length(entries) > 5000 then
    raise exception 'Envie de 1 a 5000 linhas' using errcode = '22023';
  end if;
  for entry in select value from jsonb_array_elements(entries) loop
    insert into public.variant_metrics (variant_id, user_id, metric_day, cumulative)
    values ((entry->>'variant_id')::uuid, owner, (entry->>'metric_day')::date, coalesce((entry->>'cumulative')::boolean, false))
    on conflict (variant_id, metric_day, cumulative) do nothing;
    update public.variant_metrics m set
      views = coalesce((entry->>'views')::bigint, m.views),
      likes = coalesce((entry->>'likes')::bigint, m.likes),
      comments = coalesce((entry->>'comments')::bigint, m.comments),
      shares = coalesce((entry->>'shares')::bigint, m.shares),
      product_clicks = coalesce((entry->>'product_clicks')::bigint, m.product_clicks),
      orders = coalesce((entry->>'orders')::bigint, m.orders),
      gmv_brl = coalesce((entry->>'gmv_brl')::numeric, m.gmv_brl),
      imported_at = now()
    where m.variant_id = (entry->>'variant_id')::uuid
      and m.metric_day = (entry->>'metric_day')::date
      and m.cumulative = coalesce((entry->>'cumulative')::boolean, false)
      and m.user_id = owner;
    total := total + 1;
  end loop;
  return total;
end;
$$;

revoke execute on function public.acla_import_variant_metrics(jsonb) from public, anon;
grant execute on function public.acla_import_variant_metrics(jsonb) to authenticated;
