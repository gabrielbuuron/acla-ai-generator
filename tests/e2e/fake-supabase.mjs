import { createServer } from "node:http";

export const account = {
  id: "39d4669a-784a-42c8-985f-d8f60f7d0413",
  email: "teste@example.invalid",
  email_confirmed_at: new Date().toISOString(),
  app_metadata: {},
  user_metadata: {},
};
export const productId = "39d4669a-784a-42c8-985f-d8f60f7d0411";

/** PostgREST mínimo em memória: filtros eq/is/in, insert, upsert, update e delete. */
export function fakeSupabase() {
  const tables = {
    products: [{ id: productId, user_id: account.id, name: "Organizador de gaveta", description: null, archived_at: null, created_at: "2026-12-01" }],
    product_briefs: [],
    media_assets: [
      { id: "a1", user_id: account.id, product_id: productId, path: `${account.id}/${productId}/a.mp4`, kind: "video", tags: ["produto", "unboxing"], duration_seconds: 5, created_at: "2026-12-01" },
    ],
    creative_variants: [],
    variant_metrics: [],
    daily_batch_runs: [],
    tiktok_connections: [],
  };
  const keyOf = { product_briefs: ["product_id"], tiktok_connections: ["user_id"], variant_metrics: ["variant_id", "metric_day", "cumulative"] };
  const match = (row, params) => {
    for (const [column, raw] of params) {
      if (["select", "order", "limit", "on_conflict", "columns"].includes(column)) continue;
      const [op, ...rest] = raw.split(".");
      const value = rest.join(".");
      const cell = row[column];
      if (op === "eq" && String(cell) !== value) return false;
      if (op === "is" && value === "null" && cell != null) return false;
      if (op === "in" && !value.slice(1, -1).split(",").includes(String(cell))) return false;
      if (op === "gte" && !(String(cell) >= value)) return false;
      if (op === "not" && value === "is.null" && cell == null) return false;
    }
    return true;
  };
  const server = createServer(async (request, response) => {
    const url = new URL(request.url, "http://127.0.0.1");
    const chunks = [];
    for await (const chunk of request) chunks.push(chunk);
    const body = chunks.length ? JSON.parse(Buffer.concat(chunks).toString() || "null") : null;
    const send = (json, status = 200) => {
      response.writeHead(status, { "Content-Type": "application/json" });
      response.end(json === undefined ? "" : JSON.stringify(json));
    };
    const token = [
      Buffer.from(JSON.stringify({ alg: "HS256" })).toString("base64url"),
      Buffer.from(JSON.stringify({ sub: account.id, email: account.email, exp: Math.floor(Date.now() / 1000) + 600 })).toString("base64url"),
      "dGVzdA",
    ].join(".");
    if (url.pathname === "/auth/v1/token") return send({ user: account, access_token: token, refresh_token: "t", expires_in: 600, token_type: "bearer" });
    if (url.pathname === "/auth/v1/user") return send(account);
    if (url.pathname === "/storage/v1/object/sign/acla-renders") {
      // tables.unsignable simula arquivo que o Storage não consegue assinar.
      return send(
        body.paths.map((path) =>
          (tables.unsignable ?? []).includes(path)
            ? { error: "Object not found", path, signedURL: null }
            : { error: null, path, signedURL: `/object/sign/acla-renders/${path}?token=test` },
        ),
      );
    }
    if (url.pathname === "/rest/v1/rpc/acla_claim_daily_batch") {
      // Mesma regra da função no banco (aqui o handler é atômico por natureza).
      const run = tables.daily_batch_runs.find(
        (r) => r.user_id === body.owner && r.product_id === body.product && r.run_day === body.day,
      );
      if (!run) {
        tables.daily_batch_runs.push({ user_id: body.owner, product_id: body.product, run_day: body.day, batch_id: body.batch, claimed_at: Date.now() });
        return send(true);
      }
      const abandoned = Date.now() - run.claimed_at > 15 * 60_000 && !tables.creative_variants.some((v) => v.batch_id === run.batch_id);
      if (body.force || abandoned) {
        Object.assign(run, { batch_id: body.batch, claimed_at: Date.now() });
        return send(true);
      }
      return send(false);
    }
    if (url.pathname === "/rest/v1/rpc/acla_import_variant_metrics") {
      // Mesma regra da função no banco: métrica ausente preserva o valor gravado.
      const fields = ["views", "likes", "comments", "shares", "product_clicks", "orders", "gmv_brl"];
      for (const entry of body.entries) {
        const cumulative = entry.cumulative ?? false;
        let row = tables.variant_metrics.find(
          (m) => m.variant_id === entry.variant_id && m.metric_day === entry.metric_day && m.cumulative === cumulative,
        );
        if (!row) {
          row = { variant_id: entry.variant_id, user_id: account.id, metric_day: entry.metric_day, cumulative, ...Object.fromEntries(fields.map((f) => [f, 0])) };
          tables.variant_metrics.push(row);
        }
        for (const f of fields) if (entry[f] !== undefined) row[f] = entry[f];
      }
      return send(body.entries.length);
    }
    const table = url.pathname.match(/^\/rest\/v1\/(\w+)$/)?.[1];
    if (!table || !tables[table]) return send([]);
    const rows = tables[table];
    const params = [...url.searchParams.entries()];
    const single = (request.headers.accept || "").includes("vnd.pgrst.object");
    const prefer = request.headers.prefer || "";
    const reply = (result) => {
      if (single) return result.length === 1 ? send(result[0]) : send({ code: "PGRST116", details: "0 rows", message: "no rows" }, 406);
      return prefer.includes("return=representation") || request.method === "GET" ? send(result) : send(undefined, 201);
    };
    const withProduct = (row) =>
      table === "creative_variants" ? { ...row, products: { name: tables.products.find((p) => p.id === row.product_id)?.name } } : row;
    if (request.method === "GET") return reply(rows.filter((row) => match(row, params)).map(withProduct));
    if (request.method === "POST") {
      if (tables.failNextInsert === table) {
        delete tables.failNextInsert;
        return send({ code: "XX000", message: "falha simulada" }, 500);
      }
      const items = (Array.isArray(body) ? body : [body]).map((item) => ({
        id: item.id ?? crypto.randomUUID(),
        status: table === "creative_variants" ? "draft" : undefined,
        created_at: new Date().toISOString(),
        updated_at: new Date().toISOString(),
        ...item,
      }));
      for (const item of items) {
        const key = keyOf[table];
        const existing =
          key && prefer.includes("merge-duplicates") ? rows.find((row) => key.every((k) => String(row[k]) === String(item[k]))) : null;
        if (existing) Object.assign(existing, item);
        else rows.push(item);
      }
      return reply(items);
    }
    if (request.method === "PATCH") {
      const changed = rows.filter((row) => match(row, params));
      changed.forEach((row) => {
        Object.assign(row, body, { updated_at: new Date().toISOString() });
        // Coluna gerada no banco real.
        if (table === "creative_variants" && "published_url" in body) {
          row.tiktok_video_id = row.published_url?.match(/\/video\/(\d+)$/)?.[1] ?? null;
        }
      });
      return reply(changed);
    }
    if (request.method === "DELETE") {
      const keep = rows.filter((row) => !match(row, params));
      const removed = rows.length - keep.length;
      tables[table] = keep;
      return reply(new Array(removed).fill({}));
    }
    send([]);
  });
  return { server, tables };
}

