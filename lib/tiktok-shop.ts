import { createCipheriv, createDecipheriv, createHmac, randomBytes } from "node:crypto";

// Integração oficial com a TikTok Shop (Partner Center), lado do criador afiliado.
// Autorização: https://shop.tiktok.com/alliance/creator/auth?app_key=…&state=…
// Tokens: https://auth.tiktok-shops.com/api/v2/token/get e /token/refresh
// Chamadas: https://open-api.tiktokglobalshop.com, assinadas com HMAC-SHA256.
// Tudo aqui roda só no servidor: a chave do app e os tokens nunca vão ao navegador.

export const CREATOR_USER_TYPE = 1;
export const creatorProfilePath = "/affiliate_creator/202508/profiles";

const bases = () => ({
  authorize: process.env.TIKTOK_SHOP_AUTHORIZE_BASE || "https://shop.tiktok.com",
  auth: process.env.TIKTOK_SHOP_AUTH_BASE || "https://auth.tiktok-shops.com",
  api: process.env.TIKTOK_SHOP_API_BASE || "https://open-api.tiktokglobalshop.com",
});

export type TikTokConfig = { appKey: string; appSecret: string; tokenKey: Buffer };

/** Lê a configuração; null se faltar algo (o painel explica o que configurar). */
export function tiktokConfig(): TikTokConfig | null {
  const appKey = process.env.TIKTOK_SHOP_APP_KEY ?? "";
  const appSecret = process.env.TIKTOK_SHOP_APP_SECRET ?? "";
  const tokenKey = process.env.ACLA_TOKEN_KEY ?? "";
  if (!appKey || !appSecret || !/^[0-9a-f]{64}$/i.test(tokenKey)) return null;
  return { appKey, appSecret, tokenKey: Buffer.from(tokenKey, "hex") };
}

export function creatorAuthorizeUrl(config: TikTokConfig, state: string) {
  const url = new URL("/alliance/creator/auth", bases().authorize);
  url.searchParams.set("app_key", config.appKey);
  url.searchParams.set("state", state);
  return url.toString();
}

/**
 * Assinatura das chamadas à API: parâmetros de query (menos sign e access_token)
 * em ordem alfabética, concatenados como chave+valor, depois do caminho; corpo
 * no fim; tudo entre dois app_secret; HMAC-SHA256 com o app_secret, em hex.
 */
export function signRequest(secret: string, path: string, query: Record<string, string>, body = "") {
  const params = Object.keys(query)
    .filter((key) => key !== "sign" && key !== "access_token")
    .sort()
    .map((key) => key + query[key])
    .join("");
  return createHmac("sha256", secret).update(secret + path + params + body + secret).digest("hex");
}

// Tokens guardados com AES-256-GCM (chave ACLA_TOKEN_KEY, fora do banco).
export function sealToken(key: Buffer, token: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", key, iv);
  const data = Buffer.concat([cipher.update(token, "utf8"), cipher.final()]);
  return ["v1", iv.toString("base64url"), cipher.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

export function openToken(key: Buffer, sealed: string) {
  const [version, iv, tag, data] = sealed.split(".");
  if (version !== "v1" || !iv || !tag || !data) throw new Error("Token guardado em formato desconhecido.");
  const decipher = createDecipheriv("aes-256-gcm", key, Buffer.from(iv, "base64url"));
  decipher.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([decipher.update(Buffer.from(data, "base64url")), decipher.final()]).toString("utf8");
}

export type TokenGrant = {
  accessToken: string;
  accessExpiresAt: Date;
  refreshToken: string;
  refreshExpiresAt: Date;
  openId: string;
  userType: number;
  name: string;
  scopes: string[];
};

export class TikTokError extends Error {
  readonly code?: number | string;
  constructor(message: string, code?: number | string) {
    super(message);
    this.code = code;
  }
}

type Envelope<T> = { code?: number; message?: string; data?: T; request_id?: string };

async function readEnvelope<T>(response: Response): Promise<T> {
  const json = (await response.json().catch(() => null)) as Envelope<T> | null;
  if (!response.ok || !json || json.code !== 0 || json.data == null) {
    const code = json?.code ?? response.status;
    throw new TikTokError(`TikTok Shop respondeu ${code}: ${json?.message ?? response.statusText}`.slice(0, 300), code);
  }
  return json.data;
}

type RawGrant = {
  access_token?: string;
  access_token_expire_in?: number;
  refresh_token?: string;
  refresh_token_expire_in?: number;
  open_id?: string;
  user_type?: number;
  seller_name?: string;
  granted_scopes?: string[];
};

function grantFrom(raw: RawGrant): TokenGrant {
  if (!raw.access_token || !raw.refresh_token || !raw.open_id || !raw.access_token_expire_in || !raw.refresh_token_expire_in) {
    throw new TikTokError("Resposta de token incompleta.");
  }
  return {
    accessToken: raw.access_token,
    // Os prazos vêm como timestamp Unix (segundos), não como duração.
    accessExpiresAt: new Date(raw.access_token_expire_in * 1000),
    refreshToken: raw.refresh_token,
    refreshExpiresAt: new Date(raw.refresh_token_expire_in * 1000),
    openId: raw.open_id,
    userType: Number(raw.user_type ?? -1),
    name: raw.seller_name ?? "",
    scopes: Array.isArray(raw.granted_scopes) ? raw.granted_scopes.map(String) : [],
  };
}

async function tokenCall(config: TikTokConfig, path: string, params: Record<string, string>) {
  const url = new URL(path, bases().auth);
  url.searchParams.set("app_key", config.appKey);
  url.searchParams.set("app_secret", config.appSecret);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetch(url, { cache: "no-store", signal: AbortSignal.timeout(15000) });
  return grantFrom(await readEnvelope<RawGrant>(response));
}

export const exchangeCode = (config: TikTokConfig, authCode: string) =>
  tokenCall(config, "/api/v2/token/get", { auth_code: authCode, grant_type: "authorized_code" });

export const refreshGrant = (config: TikTokConfig, refreshToken: string) =>
  tokenCall(config, "/api/v2/token/refresh", { refresh_token: refreshToken, grant_type: "refresh_token" });

/** Chamada assinada à Open API com o token do usuário. */
export async function callApi<T>(
  config: TikTokConfig,
  accessToken: string,
  path: string,
  { method = "GET", query = {}, body }: { method?: string; query?: Record<string, string>; body?: unknown } = {},
): Promise<T> {
  const payload = body === undefined ? "" : JSON.stringify(body);
  const params: Record<string, string> = { ...query, app_key: config.appKey, timestamp: String(Math.floor(Date.now() / 1000)) };
  params.sign = signRequest(config.appSecret, path, params, payload);
  const url = new URL(path, bases().api);
  for (const [key, value] of Object.entries(params)) url.searchParams.set(key, value);
  const response = await fetch(url, {
    method,
    headers: { "content-type": "application/json", "x-tts-access-token": accessToken },
    body: payload || undefined,
    cache: "no-store",
    signal: AbortSignal.timeout(15000),
  });
  return readEnvelope<T>(response);
}

export type CreatorProfile = { username: string | null; displayName: string | null };

/** Get Creator Profile (escopo creator.affiliate.info). Campos lidos com cautela. */
export async function creatorProfile(config: TikTokConfig, accessToken: string): Promise<CreatorProfile> {
  const data = await callApi<Record<string, unknown>>(config, accessToken, creatorProfilePath);
  const pick = (...keys: string[]) => {
    for (const key of keys) {
      const value = data[key];
      if (typeof value === "string" && value.trim()) return value.trim().slice(0, 100);
    }
    return null;
  };
  return { username: pick("username", "handle"), displayName: pick("nickname", "display_name", "name") };
}

/** Renova antes de faltar um dia para vencer o token de acesso. */
export const needsRefresh = (accessExpiresAt: Date, now = new Date()) =>
  accessExpiresAt.getTime() - now.getTime() < 24 * 60 * 60 * 1000;
