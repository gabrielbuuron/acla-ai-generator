import { automationAccess, numberEnv } from "@/lib/automation";
import { aiConfigured, resolveModel } from "@/lib/factory/ai";
import { runDailyBatch } from "@/lib/factory/daily";

// Chamado pelo n8n ("ACLA · Lote diário"). Gera um lote por produto e coloca
// as melhores variações na fila do worker. Idempotente por dia, salvo ?force=1.
export const maxDuration = 300;

export async function POST(request: Request) {
  const access = automationAccess(request);
  if (access instanceof Response) return access;
  try {
    const products = await runDailyBatch(access.db, access.ownerId, {
      perProduct: numberEnv("ACLA_DAILY_VARIANTS", 6, 1, 20),
      maxRenders: numberEnv("ACLA_DAILY_RENDERS", 3, 0, 10),
      model: aiConfigured() ? resolveModel() : null,
      force: new URL(request.url).searchParams.get("force") === "1",
    });
    return Response.json({
      products,
      generated: products.reduce((n, p) => n + p.generated, 0),
      queued: products.reduce((n, p) => n + p.queued, 0),
    });
  } catch (error) {
    console.error("daily-batch", error);
    return Response.json({ error: "Falha ao gerar o lote diário." }, { status: 500 });
  }
}
