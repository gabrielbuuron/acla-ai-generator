"use server";

import { isCreativeFormat } from "@/lib/creative-scripts";
import { tiktokVideoUrl } from "@/lib/publication";

import { cookies } from "next/headers";
import {
  authDestination,
  authDestinationCookie,
  loginHref,
} from "@/lib/auth-navigation";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { database } from "@/lib/supabase";
import { campaignStatuses, parseSchedule, safeHttpUrl } from "@/lib/domain";

const field = (form: FormData, name: string) =>
  String(form.get(name) ?? "").trim();
const uuid = (value: string) =>
  /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(value);
const fail = (path: string, code = "dados"): never =>
  redirect(path + "?erro=" + code);

export async function authenticate(form: FormData) {
  const destination = authDestination(field(form, "voltar"));
  const db = await database();
  if (!db) redirect(loginHref(destination, "erro", "configuracao"));
  const email = field(form, "email");
  const password = String(form.get("password") ?? "");
  if (!email || password.length < 8)
    redirect(loginHref(destination, "erro", "dados"));
  if (field(form, "mode") === "signup") {
    // Uso pessoal: contas novas só quando ACLA_ALLOW_SIGNUP=true.
    if (process.env.ACLA_ALLOW_SIGNUP !== "true")
      redirect(loginHref(destination, "erro", "cadastro-fechado"));
    const deploymentHost = process.env.VERCEL_URL;
    const site =
      process.env.NEXT_PUBLIC_SITE_URL ||
      (deploymentHost ? `https://${deploymentHost}` : undefined);
    const { data, error } = await db.auth.signUp({
      email,
      password,
      options: site
        ? { emailRedirectTo: new URL("/auth/confirm", site).href }
        : undefined,
    });
    if (error) redirect(loginHref(destination, "erro", "cadastro"));
    const jar = await cookies();
    if (data.session) {
      jar.delete(authDestinationCookie);
      redirect(destination);
    }
    jar.set(authDestinationCookie, destination, {
      httpOnly: true,
      sameSite: "lax",
      secure: process.env.NODE_ENV === "production",
      path: "/",
      maxAge: 3600,
    });
    redirect(loginHref(destination, "sucesso", "email"));
  }
  const { error } = await db.auth.signInWithPassword({ email, password });
  if (error) redirect(loginHref(destination, "erro", "login"));
  (await cookies()).delete(authDestinationCookie);
  redirect(destination);
}

export async function signOut() {
  const db = await database();
  if (db) {
    const { error } = await db.auth.signOut({ scope: "local" });
    if (error) return fail("/entrar", "sessao");
  }
  redirect("/entrar");
}

const routes = {
  products: "/produtos",
  campaigns: "/campanhas",
  video_jobs: "/videos",
  creative_drafts: "/videos",
  scheduled_posts: "/calendario",
} as const;

export async function save(entity: keyof typeof routes, form: FormData) {
  const path = routes[entity];
  if (!path || !Object.hasOwn(routes, entity)) return fail("/");
  const db = await database();
  if (!db) return fail("/entrar", "configuracao");
  const { data: auth } = await db.auth.getClaims();
  const user_id = auth?.claims.sub;
  if (!user_id) redirect(loginHref(path));

  const id = field(form, "id");
  const operation = field(form, "operation");
  const calendarMonth = field(form, "month");
  const calendarQuery = /^\d{4}-\d{2}$/.test(calendarMonth)
    ? "&mes=" + calendarMonth
    : "";
  const draftRevision = field(form, "draft_revision");
  if (id && !uuid(id)) return fail(path);
  let values: Record<string, string | number | null>;

  switch (entity) {
    case "products": {
      const name = field(form, "name");
      const description = field(form, "description");
      const input = field(form, "product_url");
      const product_url = input ? safeHttpUrl(input) : null;
      if (
        !name ||
        name.length > 140 ||
        description.length > 3000 ||
        input.length > 2048 ||
        (input && !product_url)
      )
        return fail(path);
      values = { name, description: description || null, product_url };
      if (operation === "archive" || operation === "restore") {
        if (!id) return fail(path);
        values = {
          archived_at:
            operation === "archive" ? new Date().toISOString() : null,
        };
      }
      break;
    }
    case "campaigns": {
      const title = field(form, "title");
      const product_id = field(form, "product_id");
      // Uso pessoal: as campanhas vendem só no Brasil, em reais.
      const country_code = "BR";
      const status = field(form, "status") || "draft";
      const price = field(form, "price_amount");
      if (
        !title ||
        title.length > 140 ||
        !Object.hasOwn(campaignStatuses, status) ||
        !uuid(product_id) ||
        (price && !/^\d{1,10}(\.\d{1,2})?$/.test(price))
      )
        return fail(path);
      const { data: market } = await db
        .from("markets")
        .select("default_locale,default_currency")
        .eq("country_code", country_code)
        .eq("enabled", true)
        .maybeSingle();
      if (!market) return fail(path);
      values = {
        title,
        product_id,
        country_code,
        status,
        locale: market.default_locale,
        currency_code: market.default_currency,
        price_amount: price ? Number(price) : null,
      };
      break;
    }
    case "creative_drafts": {
      if (operation === "approve") {
        const opening = field(form, "approved_hook");
        if (!id || !draftRevision || (opening !== "A" && opening !== "B"))
          return fail(path);
        values = {
          status: "approved",
          approved_hook: opening,
          updated_at: new Date().toISOString(),
        };
        break;
      }
      const product_id = field(form, "product_id");
      const campaign = field(form, "campaign_id");
      const duration = field(form, "duration_seconds");
      const format = field(form, "format") || "unboxing";
      const hook_a = field(form, "hook_a");
      const hook_b = field(form, "hook_b");
      const script = field(form, "script");
      const reference = field(form, "reference_url");
      const reference_url = reference ? safeHttpUrl(reference) : null;
      if (
        !uuid(product_id) ||
        (campaign && !uuid(campaign)) ||
        (duration !== "15" && duration !== "30") ||
        !isCreativeFormat(format) ||
        !hook_a ||
        hook_a.length > 280 ||
        !hook_b ||
        hook_b.length > 280 ||
        !script ||
        script.length > 6000 ||
        reference.length > 2048 ||
        (reference && !reference_url)
      )
        return fail(path);
      values = {
        product_id,
        campaign_id: campaign || null,
        duration_seconds: Number(duration),
        format,
        hook_a,
        hook_b,
        script,
        reference_url,
        status: operation === "review" ? "in_review" : "draft",
        updated_at: new Date().toISOString(),
      };
      break;
    }
    case "video_jobs": {
      const product_id = field(form, "product_id");
      const campaign = field(form, "campaign_id");
      const hook = field(form, "hook");
      const script = field(form, "script");
      if (
        id ||
        !uuid(product_id) ||
        (campaign && !uuid(campaign)) ||
        hook.length > 280 ||
        !script ||
        script.length > 6000
      )
        return fail(path);
      if (campaign) {
        const { data } = await db
          .from("campaigns")
          .select("id")
          .eq("id", campaign)
          .eq("user_id", user_id)
          .eq("product_id", product_id)
          .maybeSingle();
        if (!data) return fail(path);
      }
      values = {
        product_id,
        campaign_id: campaign || null,
        hook: hook || null,
        script,
      };
      break;
    }
    case "scheduled_posts": {
      if (operation === "publish") {
        const input = field(form, "publication_url");
        const publication_url =
          input.length <= 2048 ? tiktokVideoUrl(input) : null;
        if (!id || !publication_url)
          redirect(
            path +
              "?erro=link-tiktok" +
              calendarQuery +
              (id ? "#post-" + id : ""),
          );
        values = { status: "published", publication_url };
        break;
      }
      if (operation === "cancel") {
        if (!id) return fail(path);
        values = { status: "cancelled" };
        break;
      }
      const title = field(form, "title");
      const caption = field(form, "caption");
      const campaign = field(form, "campaign_id");
      const creative = field(form, "creative_id");
      if (creative && (id || !uuid(creative))) return fail(path);
      const date = parseSchedule(field(form, "scheduled_at"));
      if (
        !title ||
        title.length > 140 ||
        caption.length > 2200 ||
        (campaign && !uuid(campaign)) ||
        !date ||
        date.valueOf() <= Date.now()
      )
        return fail(path);
      values = {
        title,
        caption: caption || null,
        campaign_id: campaign || null,
        scheduled_at: date.toISOString(),
        ...(creative ? { creative_id: creative } : {}),
      };
      break;
    }
  }

  const table = db.from(entity);
  let mutation = id
    ? table.update(values).eq("id", id).eq("user_id", user_id)
    : table.insert({ ...values, user_id });
  if (id && entity === "scheduled_posts")
    mutation = mutation.eq("status", "planned");
  if (id && entity === "creative_drafts")
    mutation =
      operation === "approve"
        ? mutation.eq("status", "in_review").eq("updated_at", draftRevision)
        : mutation.in("status", ["draft", "in_review"]);
  const { data, error } = await mutation.select("id").single();
  if (error || !data) {
    if (operation === "approve")
      redirect(path + "?erro=versao&roteiro=" + id + "#roteiro-" + id);
    if (operation === "publish")
      redirect(path + "?erro=gravacao" + calendarQuery + "#post-" + id);
    return fail(path, "gravacao");
  }
  revalidatePath("/", "layout");
  if (entity === "creative_drafts")
    redirect(
      path +
        "?sucesso=" +
        (operation === "approve"
          ? "aprovado"
          : operation === "review"
            ? "revisao"
            : "roteiro") +
        "#roteiro-" +
        data.id,
    );
  const month =
    entity === "scheduled_posts" && typeof values.scheduled_at === "string"
      ? field(form, "scheduled_at").slice(0, 7)
      : field(form, "month");
  redirect(
    path +
      "?sucesso=" +
      (operation === "publish" ? "publicado" : "salvo") +
      (entity === "scheduled_posts" && /^\d{4}-\d{2}$/.test(month)
        ? "&mes=" + month
        : "") +
      (entity === "scheduled_posts" ? "#post-" + data.id : ""),
  );
}
