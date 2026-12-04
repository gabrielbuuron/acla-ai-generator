-- ACLA · Conta TikTok Shop conectada (criador afiliado)
-- Uma conexão por usuário. Os tokens chegam cifrados pelo servidor do app
-- (AES-256-GCM, chave fora do banco) e nem o próprio usuário lê essas colunas:
-- o navegador só vê o status da conexão.

create table public.tiktok_connections (
  user_id uuid primary key references auth.users(id) on delete cascade,
  account_type text not null check (account_type in ('creator')),
  open_id text not null check (char_length(open_id) between 1 and 200),
  username text check (char_length(username) <= 100),
  display_name text check (char_length(display_name) <= 200),
  granted_scopes text[] not null default '{}',
  access_token_enc text not null,
  access_expires_at timestamptz not null,
  refresh_token_enc text not null,
  refresh_expires_at timestamptz not null,
  last_checked_at timestamptz,
  last_error text check (char_length(last_error) <= 500),
  connected_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

-- A mesma conta do TikTok não fica ligada a dois usuários do ACLA.
create unique index tiktok_connections_open_id_idx on public.tiktok_connections(account_type, open_id);

alter table public.tiktok_connections enable row level security;
revoke all on public.tiktok_connections from public, anon, authenticated;
grant select (user_id, account_type, username, display_name, granted_scopes, access_expires_at, refresh_expires_at,
  last_checked_at, last_error, connected_at, updated_at)
  on public.tiktok_connections to authenticated;
grant delete on public.tiktok_connections to authenticated;
grant select, insert, update, delete on public.tiktok_connections to service_role;

create policy tiktok_connections_owner_read on public.tiktok_connections for select to authenticated
  using (user_id = (select auth.uid()));
create policy tiktok_connections_owner_disconnect on public.tiktok_connections for delete to authenticated
  using (user_id = (select auth.uid()));
