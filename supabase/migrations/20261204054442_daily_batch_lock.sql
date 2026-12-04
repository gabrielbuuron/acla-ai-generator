-- ACLA · Trava do lote diário
-- Garante um lote por produto por dia (horário de São Paulo), inclusive quando
-- duas chamadas chegam ao mesmo tempo. Só a automação (service_role) usa.

create table public.daily_batch_runs (
  user_id uuid not null references auth.users(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  run_day date not null,
  batch_id uuid not null,
  claimed_at timestamptz not null default now(),
  primary key (user_id, product_id, run_day)
);

alter table public.daily_batch_runs enable row level security;
revoke all on public.daily_batch_runs from public, anon, authenticated;
grant select, insert, update, delete on public.daily_batch_runs to service_role;

-- Reserva o lote do dia. Devolve true só para quem ficou com a reserva.
-- Uma reserva antiga (mais de 15 min) cujo lote não gravou nenhuma variação é
-- considerada abandonada e pode ser retomada. `force` refaz o lote de propósito.
create function public.acla_claim_daily_batch(owner uuid, product uuid, day date, batch uuid, force boolean default false)
returns boolean
language plpgsql security invoker set search_path = ''
as $$
declare
  claimed uuid;
begin
  insert into public.daily_batch_runs as r (user_id, product_id, run_day, batch_id)
  values (owner, product, day, batch)
  on conflict (user_id, product_id, run_day) do update
    set batch_id = excluded.batch_id, claimed_at = now()
    where force
      or (
        r.claimed_at < now() - interval '15 minutes'
        and not exists (select 1 from public.creative_variants v where v.batch_id = r.batch_id)
      )
  returning batch_id into claimed;
  return claimed is not null;
end;
$$;

revoke execute on function public.acla_claim_daily_batch(uuid, uuid, date, uuid, boolean) from public, anon, authenticated;
grant execute on function public.acla_claim_daily_batch(uuid, uuid, date, uuid, boolean) to service_role;
