import type { SupabaseClient } from "@supabase/supabase-js";
import {
  creatorProfile,
  needsRefresh,
  openToken,
  refreshGrant,
  sealToken,
  TikTokError,
  type CreatorProfile,
  type TikTokConfig,
  type TokenGrant,
} from "./tiktok-shop.ts";

// Guarda e usa a conexão do criador (tabela tiktok_connections, só service_role escreve).

const short = (error: unknown) => (error instanceof Error ? error.message : String(error)).slice(0, 500);

export async function saveConnection(
  admin: SupabaseClient,
  config: TikTokConfig,
  userId: string,
  grant: TokenGrant,
  profile: CreatorProfile | null,
  profileError: string | null,
) {
  const now = new Date().toISOString();
  const { error } = await admin.from("tiktok_connections").upsert(
    {
      user_id: userId,
      account_type: "creator",
      open_id: grant.openId,
      username: profile?.username ?? null,
      display_name: profile?.displayName ?? (grant.name || null),
      granted_scopes: grant.scopes,
      access_token_enc: sealToken(config.tokenKey, grant.accessToken),
      access_expires_at: grant.accessExpiresAt.toISOString(),
      refresh_token_enc: sealToken(config.tokenKey, grant.refreshToken),
      refresh_expires_at: grant.refreshExpiresAt.toISOString(),
      last_checked_at: profile ? now : null,
      last_error: profileError,
      connected_at: now,
      updated_at: now,
    },
    { onConflict: "user_id" },
  );
  return error;
}

type Stored = {
  access_token_enc: string;
  access_expires_at: string;
  refresh_token_enc: string;
  refresh_expires_at: string;
};

/** Token de acesso válido do criador, renovando antes de vencer. */
export async function creatorAccessToken(admin: SupabaseClient, config: TikTokConfig, userId: string) {
  const { data, error } = await admin
    .from("tiktok_connections")
    .select("access_token_enc,access_expires_at,refresh_token_enc,refresh_expires_at")
    .eq("user_id", userId)
    .maybeSingle();
  if (error) throw new TikTokError("Falha ao ler a conexão: " + error.message);
  if (!data) throw new TikTokError("Nenhuma conta TikTok Shop conectada.", "sem-conexao");
  const row = data as Stored;
  if (!needsRefresh(new Date(row.access_expires_at))) return openToken(config.tokenKey, row.access_token_enc);
  if (new Date(row.refresh_expires_at).getTime() <= Date.now()) {
    throw new TikTokError("A autorização venceu. Conecte a conta de novo.", "autorizacao-vencida");
  }
  const grant = await refreshGrant(config, openToken(config.tokenKey, row.refresh_token_enc));
  const update = await admin
    .from("tiktok_connections")
    .update({
      access_token_enc: sealToken(config.tokenKey, grant.accessToken),
      access_expires_at: grant.accessExpiresAt.toISOString(),
      refresh_token_enc: sealToken(config.tokenKey, grant.refreshToken),
      refresh_expires_at: grant.refreshExpiresAt.toISOString(),
      ...(grant.scopes.length ? { granted_scopes: grant.scopes } : {}),
      updated_at: new Date().toISOString(),
    })
    .eq("user_id", userId);
  if (update.error) throw new TikTokError("Falha ao guardar o token renovado: " + update.error.message);
  return grant.accessToken;
}

/** Prova de vida: lê o perfil do criador pela API oficial e registra o resultado. */
export async function checkConnection(admin: SupabaseClient, config: TikTokConfig, userId: string) {
  const now = new Date().toISOString();
  try {
    const token = await creatorAccessToken(admin, config, userId);
    const profile = await creatorProfile(config, token);
    await admin
      .from("tiktok_connections")
      .update({ username: profile.username, display_name: profile.displayName, last_checked_at: now, last_error: null, updated_at: now })
      .eq("user_id", userId);
    return { ok: true as const, profile };
  } catch (error) {
    await admin.from("tiktok_connections").update({ last_checked_at: now, last_error: short(error), updated_at: now }).eq("user_id", userId);
    return { ok: false as const, error: short(error), code: error instanceof TikTokError ? error.code : undefined };
  }
}

export { short as errorText };
