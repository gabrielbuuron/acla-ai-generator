"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { loginHref } from "@/lib/auth-navigation";
import { database } from "@/lib/supabase";
import { serviceDatabase } from "@/lib/supabase-admin";
import { checkConnection } from "@/lib/tiktok-connection";
import { tiktokConfig } from "@/lib/tiktok-shop";

const page = "/criativos";

async function userId() {
  const db = await database();
  if (!db) redirect("/entrar?erro=configuracao");
  const { data } = await db.auth.getClaims();
  const id = data?.claims.sub;
  if (!id) redirect(loginHref(page));
  return { db, id };
}

/** Lê o perfil do criador pela API oficial, renovando o token se precisar. */
export async function testTikTokConnection() {
  const { id } = await userId();
  const config = tiktokConfig();
  const admin = serviceDatabase();
  if (!config || !admin) redirect(`${page}?tiktok=configuracao#tiktok`);
  const result = await checkConnection(admin, config, id);
  revalidatePath(page);
  redirect(`${page}?tiktok=${result.ok ? "ok" : result.code === "autorizacao-vencida" ? "vencida" : "falha"}#tiktok`);
}

/** Remove a conexão e os tokens guardados no ACLA. */
export async function disconnectTikTok() {
  const { db, id } = await userId();
  const { error } = await db.from("tiktok_connections").delete().eq("user_id", id);
  revalidatePath(page);
  redirect(`${page}?tiktok=${error ? "falha-desconectar" : "desconectado"}#tiktok`);
}
