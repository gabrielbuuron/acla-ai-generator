import { randomBytes } from "node:crypto";
import { seeOther } from "@/lib/redirect";
import { NextResponse } from "next/server";
import { loginHref } from "@/lib/auth-navigation";
import { database } from "@/lib/supabase";
import { creatorAuthorizeUrl, tiktokConfig } from "@/lib/tiktok-shop";

// Começa a autorização da conta de criador na TikTok Shop.
const stateCookie = "acla_tiktok_state";
const back = (request: Request, query: string) => seeOther(`/criativos?tiktok=${query}#tiktok`);

export async function GET(request: Request) {
  const db = await database();
  const { data } = db ? await db.auth.getClaims() : { data: null };
  if (!data?.claims.sub) return seeOther(loginHref("/criativos"));
  const config = tiktokConfig();
  if (!config) return back(request, "configuracao");
  // O state volta no retorno da TikTok e precisa bater com este cookie (proteção contra CSRF).
  const state = randomBytes(24).toString("base64url");
  const response = NextResponse.redirect(creatorAuthorizeUrl(config, state), 303);
  response.cookies.set(stateCookie, state, {
    httpOnly: true,
    secure: new URL(request.url).protocol === "https:",
    sameSite: "lax",
    path: "/api/tiktok",
    maxAge: 600,
  });
  return response;
}
