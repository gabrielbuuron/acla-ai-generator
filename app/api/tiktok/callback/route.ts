import { timingSafeEqual } from "node:crypto";
import { seeOther } from "@/lib/redirect";
import type { NextRequest } from "next/server";
import { loginHref } from "@/lib/auth-navigation";
import { database } from "@/lib/supabase";
import { serviceDatabase } from "@/lib/supabase-admin";
import { errorText, saveConnection } from "@/lib/tiktok-connection";
import { CREATOR_USER_TYPE, creatorProfile, exchangeCode, tiktokConfig, type CreatorProfile } from "@/lib/tiktok-shop";

// Retorno da autorização: confere o state, troca o código por tokens, lê o
// perfil do criador e guarda a conexão com os tokens cifrados.
const stateCookie = "acla_tiktok_state";

function back(request: NextRequest, query: string) {
  const response = seeOther(`/criativos?tiktok=${query}#tiktok`);
  response.cookies.set(stateCookie, "", { path: "/api/tiktok", maxAge: 0 });
  return response;
}

const same = (a: string, b: string) => {
  const x = Buffer.from(a);
  const y = Buffer.from(b);
  return x.length === y.length && x.length > 0 && timingSafeEqual(x, y);
};

export async function GET(request: NextRequest) {
  const params = request.nextUrl.searchParams;
  const db = await database();
  const { data } = db ? await db.auth.getClaims() : { data: null };
  const userId = data?.claims.sub;
  if (!userId) return seeOther(loginHref("/criativos"));
  if (!same(params.get("state") ?? "", request.cookies.get(stateCookie)?.value ?? "")) return back(request, "estado");
  const code = params.get("code") ?? params.get("auth_code");
  if (!code) return back(request, "negado");
  const config = tiktokConfig();
  const admin = serviceDatabase();
  if (!config || !admin) return back(request, "configuracao");

  let grant;
  try {
    grant = await exchangeCode(config, code);
  } catch (error) {
    console.error("tiktok token", errorText(error));
    return back(request, "troca");
  }
  if (grant.userType !== CREATOR_USER_TYPE) return back(request, "tipo");

  let profile: CreatorProfile | null = null;
  let profileError: string | null = null;
  try {
    profile = await creatorProfile(config, grant.accessToken);
  } catch (error) {
    profileError = errorText(error);
  }
  const error = await saveConnection(admin, config, userId, grant, profile, profileError);
  if (error) {
    console.error("tiktok save", error.code, error.message);
    return back(request, error.code === "23505" ? "outra-conta" : "gravar");
  }
  return back(request, profile ? "conectado" : "conectado-sem-perfil");
}
