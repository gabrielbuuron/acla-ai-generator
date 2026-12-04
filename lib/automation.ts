import { timingSafeEqual } from "node:crypto";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";

// Acesso das automações (n8n) às rotas /api/automation/*. Cada chamada leva
// `Authorization: Bearer <ACLA_AUTOMATION_SECRET>` e age só em nome do dono
// do workspace (ACLA_OWNER_USER_ID), com a chave secreta do Supabase.

const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

export type AutomationContext = { ownerId: string; db: SupabaseClient };

export function automationAccess(request: Request): AutomationContext | Response {
  const secret = process.env.ACLA_AUTOMATION_SECRET ?? "";
  const ownerId = process.env.ACLA_OWNER_USER_ID ?? "";
  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.SUPABASE_SECRET_KEY;
  if (secret.length < 32 || !uuid.test(ownerId) || !url || !key) {
    return Response.json({ error: "Automação não configurada." }, { status: 503 });
  }
  const given = Buffer.from(request.headers.get("authorization")?.replace(/^Bearer\s+/i, "") ?? "");
  const expected = Buffer.from(secret);
  if (given.length !== expected.length || !timingSafeEqual(given, expected)) {
    return Response.json({ error: "Não autorizado." }, { status: 401 });
  }
  return {
    ownerId,
    db: createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false } }),
  };
}

export function numberEnv(name: string, fallback: number, min: number, max: number) {
  const value = Number(process.env[name]);
  return Number.isInteger(value) && value >= min && value <= max ? value : fallback;
}
