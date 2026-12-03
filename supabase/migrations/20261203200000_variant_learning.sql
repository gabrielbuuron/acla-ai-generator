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
