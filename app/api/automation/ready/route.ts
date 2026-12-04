import { automationAccess } from "@/lib/automation";

// Chamado pelo n8n ("ACLA · Vídeos prontos"). GET lista os vídeos renderizados
// ainda não avisados, com link temporário de 24 h. POST { ids } marca como avisados.
const uuid = /^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i;

type Row = { id: string; code: string; hook: string; caption: string; render_path: string; products: { name: string } | null };

export async function GET(request: Request) {
  const access = automationAccess(request);
  if (access instanceof Response) return access;
  const { data, error } = await access.db
    .from("creative_variants")
    .select("id,code,hook,caption,render_path,products(name)")
    .eq("user_id", access.ownerId)
    .eq("status", "rendered")
    .is("notified_at", null)
    .order("rendered_at", { ascending: true })
    .limit(20);
  if (error) return Response.json({ error: "Falha ao ler os vídeos." }, { status: 500 });
  const rows = (data ?? []) as unknown as Row[];
  const signed = rows.length
    ? (await access.db.storage.from("acla-renders").createSignedUrls(rows.map((r) => r.render_path), 86400)).data ?? []
    : [];
  const urls = new Map(signed.map((s) => [s.path, s.signedUrl]));
  // Sem link assinado não há o que mandar: o vídeo fica para a próxima rodada
  // em vez de ser marcado como avisado sem link.
  return Response.json({
    items: rows
      .filter((r) => urls.get(r.render_path))
      .map((r) => ({
        id: r.id,
        code: r.code,
        product: r.products?.name ?? "",
        hook: r.hook,
        caption: r.caption,
        url: urls.get(r.render_path),
      })),
  });
}

export async function POST(request: Request) {
  const access = automationAccess(request);
  if (access instanceof Response) return access;
  const body = await request.json().catch(() => null);
  const ids: string[] = Array.isArray(body?.ids) ? body.ids.filter((id: unknown) => typeof id === "string" && uuid.test(id)) : [];
  if (!ids.length || ids.length > 50) return Response.json({ error: "Informe de 1 a 50 ids." }, { status: 400 });
  const { data, error } = await access.db
    .from("creative_variants")
    .update({ notified_at: new Date().toISOString() })
    .eq("user_id", access.ownerId)
    .eq("status", "rendered")
    .in("id", ids)
    .select("id");
  if (error) return Response.json({ error: "Falha ao marcar os vídeos." }, { status: 500 });
  return Response.json({ marked: data?.length ?? 0 });
}
