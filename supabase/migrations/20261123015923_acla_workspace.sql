alter table public.products add column archived_at timestamptz;

create table public.scheduled_posts (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  campaign_id uuid,
  title text not null check (char_length(trim(title)) between 1 and 140),
  caption text check (char_length(caption) <= 2200),
  scheduled_at timestamptz not null,
  status text not null default 'planned' check (status in ('planned', 'cancelled')),
  created_at timestamptz not null default now(),
  foreign key (campaign_id, user_id) references public.campaigns(id, user_id)
);

create index scheduled_posts_user_date_idx on public.scheduled_posts(user_id, scheduled_at);
create index scheduled_posts_campaign_owner_idx on public.scheduled_posts(campaign_id, user_id)
  where campaign_id is not null;
alter table public.scheduled_posts enable row level security;

revoke all on public.scheduled_posts from public, anon, authenticated;
grant select on public.scheduled_posts to authenticated;
grant insert (user_id, campaign_id, title, caption, scheduled_at) on public.scheduled_posts to authenticated;
grant update (campaign_id, title, caption, scheduled_at, status) on public.scheduled_posts to authenticated;

create policy scheduled_posts_read on public.scheduled_posts for select to authenticated
  using (user_id = (select auth.uid()));
create policy scheduled_posts_create on public.scheduled_posts for insert to authenticated
  with check (user_id = (select auth.uid()) and status = 'planned' and scheduled_at > now());
create policy scheduled_posts_change on public.scheduled_posts for update to authenticated
  using (user_id = (select auth.uid()) and status = 'planned')
  with check (user_id = (select auth.uid()) and (status = 'cancelled' or scheduled_at > now()));

create table public.tiktok_shop_daily_metrics (
  user_id uuid not null references auth.users(id) on delete cascade,
  country_code text not null references public.markets(country_code),
  currency_code text not null check (currency_code ~ '^[A-Z]{3}$'),
  metric_day date not null,
  sales_amount numeric(18,2) not null,
  commission_amount numeric(18,2) not null,
  view_count bigint not null check (view_count >= 0),
  order_count bigint not null check (order_count >= 0),
  imported_at timestamptz not null default now(),
  primary key (user_id, country_code, currency_code, metric_day)
);

create index tiktok_shop_daily_metrics_market_idx on public.tiktok_shop_daily_metrics(country_code);
alter table public.tiktok_shop_daily_metrics enable row level security;

revoke all on public.tiktok_shop_daily_metrics from public, anon, authenticated;
grant select on public.tiktok_shop_daily_metrics to authenticated;
grant select, insert, update on public.tiktok_shop_daily_metrics to service_role;

create policy shop_metrics_read on public.tiktok_shop_daily_metrics for select to authenticated
  using (user_id = (select auth.uid()));

create function public.acla_shop_summary(start_day date, end_day date)
returns table (sales_amount numeric, commission_amount numeric, view_count numeric, order_count numeric, days integer, activity jsonb)
language sql
stable
security invoker
set search_path = ''
as $$
  select sum(m.sales_amount), sum(m.commission_amount), sum(m.view_count), sum(m.order_count),
         count(*)::integer, jsonb_agg(jsonb_build_object('day', m.metric_day, 'views', m.view_count) order by m.metric_day)
  from public.tiktok_shop_daily_metrics m
  where m.user_id = (select auth.uid())
    and m.country_code = 'BR' and m.currency_code = 'BRL'
    and m.metric_day between start_day and end_day
    and end_day - start_day between 0 and 29;
$$;

revoke all on function public.acla_shop_summary(date, date) from public, anon, authenticated;
grant execute on function public.acla_shop_summary(date, date) to authenticated;
