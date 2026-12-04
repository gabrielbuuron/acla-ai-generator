import Link from "next/link";
import {
  CircleCheck,
  Clapperboard,
  Download,
  FileText,
  Film,
  Library,
  ListChecks,
  RotateCcw,
  Sparkles,
  Trash2,
  TrendingUp,
  TriangleAlert,
  WandSparkles,
} from "lucide-react";
import { aiConfigured } from "@/lib/factory/ai";
import { briefCompleteness } from "@/lib/factory/generator";
import {
  angles,
  emptyBrief,
  passingScore,
  shotTags,
  variantFormats,
  type Angle,
  type Brief,
  type Review,
  type Scene,
  type SceneRole,
  type ShotTag,
  type VariantFormat,
} from "@/lib/factory/types";
import type { database } from "@/lib/supabase";
import {
  armStats,
  breakdown,
  perThousand,
  variantResults,
  type MetricRecord,
  type Totals,
} from "@/lib/factory/learning";
import { ClipUploader } from "./clip-uploader";
import { CopyButton } from "./copy-button";
import {
  deleteAsset,
  generateVariants,
  importMetrics,
  publishVariant,
  saveBrief,
  updateAssetTags,
  variantAction,
} from "./factory-actions";
import { SubmitButton } from "./submit-button";

type Database = NonNullable<Awaited<ReturnType<typeof database>>>;
type Query = Record<string, string | undefined>;
type Product = { id: string; name: string; description: string | null };
type Asset = { id: string; path: string; kind: "video" | "image" | "voice"; tags: ShotTag[]; duration_seconds: number | null };
type Variant = {
  id: string;
  code: string;
  angle: Angle;
  format: VariantFormat;
  duration_seconds: 15 | 30;
  hook: string;
  scenes: Scene[];
  caption: string;
  source: "template" | "ai";
  review: Review;
  score: number;
  status: "draft" | "approved" | "rejected" | "render_queued" | "rendering" | "rendered" | "render_failed";
  render_path: string | null;
  render_report: { passed: boolean; checks: { id: string; label: string; passed: boolean; detail: string }[] } | null;
  render_error: string | null;
  published_url: string | null;
  updated_at: string;
};

const integer = new Intl.NumberFormat("pt-BR");
const money = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });
const rate = new Intl.NumberFormat("pt-BR", { maximumFractionDigits: 2 });

const roles: Record<SceneRole, string> = {
  gancho: "Gancho",
  problema: "Problema",
  demonstracao: "Demonstração",
  passo: "Passo",
  prova: "Prova",
  resultado: "Resultado",
  oferta: "Oferta",
  cta: "Chamada",
};

const briefFields: { name: keyof Omit<Brief, "price_brl">; label: string; hint: string; required?: boolean }[] = [
  { name: "pain", label: "Dor do cliente", hint: "Como o cliente fala do problema. Ex.: gaveta de talheres sempre bagunçada", required: true },
  { name: "main_benefit", label: "Benefício principal", hint: "Resultado concreto, de preferência com número. Ex.: acha qualquer talher em 2 segundos", required: true },
  { name: "proof", label: "Prova real", hint: "Algo que você testou e consegue filmar. Ex.: coube 32 talheres na minha gaveta", required: true },
  { name: "audience", label: "Para quem é", hint: "Ex.: quem tem cozinha pequena e gaveta lotada" },
  { name: "main_objection", label: "Principal dúvida de quem não compra", hint: "Ex.: será que serve na minha gaveta?" },
  { name: "objection_answer", label: "Resposta para essa dúvida", hint: "Ex.: as divisórias se ajustam de 30 a 50 cm" },
  { name: "offer", label: "Oferta", hint: "Ex.: kit com 6 divisórias, frete grátis acima de R$ 39" },
];

function Score({ value }: { value: number }) {
  const ok = value >= passingScore;
  return (
    <span className={ok ? "score ok" : "score low"} aria-label={`Nota ${value} de 10`}>
      {value.toFixed(1)}
    </span>
  );
}

function VariantActions({ variant, productId }: { variant: Variant; productId: string }) {
  const action = (op: string, label: string, className = "secondary", icon?: React.ReactNode) => (
    <form action={variantAction}>
      <input type="hidden" name="id" value={variant.id} />
      <input type="hidden" name="product_id" value={productId} />
      <input type="hidden" name="op" value={op} />
      <SubmitButton className={className} pendingText="Salvando…">
        {icon} {label}
      </SubmitButton>
    </form>
  );
  const canRender = variant.score >= passingScore;
  switch (variant.status) {
    case "draft":
    case "approved":
      return (
        <div className="form-actions">
          {canRender
            ? action("render", "Aprovar e renderizar", "primary", <Film size={16} />)
            : <span className="creative-help">Nota abaixo de {passingScore}: não renderiza. Gere outro lote ou ajuste a ficha.</span>}
          {action("reject", "Descartar")}
        </div>
      );
    case "render_queued":
      return <div className="form-actions"><span className="pill">Na fila do worker</span>{action("cancel", "Tirar da fila")}</div>;
    case "rendering":
      return <span className="pill">Renderizando…</span>;
    case "render_failed":
      return (
        <div className="form-actions">
          {action("render", "Tentar de novo", "primary", <RotateCcw size={16} />)}
          {action("delete", "Excluir", "secondary", <Trash2 size={16} />)}
        </div>
      );
    case "rejected":
      return <div className="form-actions">{action("restore", "Recuperar")}{action("delete", "Excluir", "secondary", <Trash2 size={16} />)}</div>;
    case "rendered":
      return <div className="form-actions">{action("render", "Renderizar de novo", "secondary", <RotateCcw size={16} />)}</div>;
  }
}

function VariantItem({
  variant,
  productId,
  videoUrl,
  result,
}: {
  variant: Variant;
  productId: string;
  videoUrl?: string;
  result?: Totals;
}) {
  const failed = variant.review.checks.filter((check) => !check.passed);
  return (
    <li id={"variacao-" + variant.id}>
      <div className="record-line">
        <strong>{variant.hook}</strong>
        <Score value={variant.score} />
      </div>
      <small>
        {variant.code} · {angles[variant.angle].label} · {variantFormats[variant.format].label} · {variant.duration_seconds}s ·{" "}
        {variant.source === "ai" ? "escrito com IA" : "modelo de roteiro"}
      </small>
      {variant.status === "rendered" && videoUrl && (
        <div className="variant-result">
          <video src={videoUrl} controls playsInline preload="metadata" aria-label={"Vídeo " + variant.code} />
          <div className="form-actions">
            <a className="primary" href={videoUrl} download={`acla-${variant.code}.mp4`}>
              <Download size={16} /> Baixar MP4
            </a>
            <CopyButton text={variant.caption} />
          </div>
        </div>
      )}
      {variant.status === "rendered" && !variant.published_url && (
        <form action={publishVariant} className="form-grid publish-form">
          <input type="hidden" name="id" value={variant.id} />
          <input type="hidden" name="product_id" value={productId} />
          <label>
            Postou? Cole o link do vídeo no TikTok
            <input name="published_url" type="url" required maxLength={2048} placeholder="https://www.tiktok.com/@perfil/video/123" />
          </label>
          <SubmitButton className="secondary" pendingText="Registrando…">Registrar publicação</SubmitButton>
        </form>
      )}
      {variant.published_url && (
        <p className="variant-metrics">
          <a className="text-link" href={variant.published_url} target="_blank" rel="noreferrer">
            Ver no TikTok
          </a>
          {result && result.views > 0
            ? ` · ${integer.format(result.views)} views · ${integer.format(result.orders)} pedidos · ${rate.format(perThousand(result.orders, result.views))} por mil views · ${money.format(result.gmv)}`
            : " · aguardando métricas (importe a planilha em Resultados)"}
        </p>
      )}
      {variant.status === "render_failed" && variant.render_error && (
        <p className="notice error">
          <TriangleAlert size={15} /> {variant.render_error}
        </p>
      )}
      <details className="edit">
        <summary>Roteiro, revisão e legenda</summary>
        <ol className="scene-list">
          {variant.scenes.map((scene, i) => (
            <li key={i}>
              <strong>
                {scene.start}–{scene.end}s · {roles[scene.role]}
              </strong>
              <span>Tela: {scene.text}</span>
              <span>Fala: {scene.voice}</span>
              <small>
                Grave: {scene.shot} ({scene.tags.map((tag) => shotTags[tag]).join(" ou ")})
              </small>
            </li>
          ))}
        </ol>
        {failed.length > 0 ? (
          <ul className="review-list">
            {failed.map((check) => (
              <li key={check.id}>
                <TriangleAlert size={14} /> <strong>{check.label}:</strong> {check.fix}
              </li>
            ))}
          </ul>
        ) : (
          <p className="creative-help">
            <CircleCheck size={14} /> Passou em todos os critérios do revisor.
          </p>
        )}
        {variant.render_report && (
          <ul className="review-list">
            {variant.render_report.checks.map((check) => (
              <li key={check.id}>
                {check.passed ? <CircleCheck size={14} /> : <TriangleAlert size={14} />} {check.label}: {check.detail}
              </li>
            ))}
          </ul>
        )}
        <pre className="creative-script">{variant.caption}</pre>
        <CopyButton text={variant.caption} />
      </details>
      <VariantActions variant={variant} productId={productId} />
    </li>
  );
}

export async function Factory({ db, params }: { db: Database; params: Query }) {
  const [{ data: claims }, { data: productRows, error: productError }] = await Promise.all([
    db.auth.getClaims(),
    db.from("products").select("id,name,description").is("archived_at", null).order("created_at", { ascending: false }),
  ]);
  const userId = String(claims?.claims.sub ?? "");
  const products = (productRows ?? []) as Product[];
  if (productError) {
    return <p className="notice error" role="alert">Não foi possível carregar os produtos. Atualize a página.</p>;
  }
  if (!products.length) {
    return (
      <section className="panel guest">
        <div className="empty">
          <span className="empty-icon"><WandSparkles size={22} /></span>
          <strong>Cadastre um produto primeiro</strong>
          <p>A fábrica gera criativos a partir do produto e da ficha de venda dele.</p>
        </div>
        <Link className="primary" href="/produtos">Cadastrar produto</Link>
      </section>
    );
  }
  const product = products.find((p) => p.id === params.produto) ?? products[0];
  const [briefResult, assetResult, variantResult] = await Promise.all([
    db.from("product_briefs").select("*").eq("product_id", product.id).maybeSingle(),
    db.from("media_assets").select("id,path,kind,tags,duration_seconds").eq("product_id", product.id).order("created_at", { ascending: false }),
    db
      .from("creative_variants")
      .select("id,code,angle,format,duration_seconds,hook,scenes,caption,source,review,score,status,render_path,render_report,render_error,published_url,updated_at")
      .eq("product_id", product.id)
      .order("updated_at", { ascending: false })
      .limit(120),
  ]);
  const brief: Brief = { ...emptyBrief };
  for (const field of briefFields) brief[field.name] = briefResult.data?.[field.name] ?? "";
  brief.price_brl = briefResult.data?.price_brl != null ? Number(briefResult.data.price_brl) : null;
  const completeness = briefCompleteness(brief);
  const assets = (assetResult.data ?? []) as Asset[];
  const variants = ((variantResult.data ?? []) as Variant[]).map((v) => ({ ...v, score: Number(v.score) }));
  const rendered = variants.filter((v) => v.status === "rendered" && v.render_path);
  const published = variants.filter((v) => v.published_url);
  const metricResult = published.length
    ? await db
        .from("variant_metrics")
        .select("variant_id,metric_day,cumulative,views,product_clicks,orders,gmv_brl")
        .in("variant_id", published.map((v) => v.id))
    : { data: [], error: null };
  const results = variantResults(published, (metricResult.data ?? []) as MetricRecord[]);
  const resultById = new Map(results.map((r) => [r.id, r]));
  const measured = results.filter((r) => r.views > 0);
  const learning = armStats(measured).length > 0;
  const signed = rendered.length
    ? (await db.storage.from("acla-renders").createSignedUrls(rendered.map((v) => v.render_path!), 3600)).data ?? []
    : [];
  const urls = new Map(signed.map((s) => [s.path, s.signedUrl]));
  const loadError = [briefResult, assetResult, variantResult, metricResult].some((r) => r.error);

  const covered = new Set(assets.flatMap((a) => a.tags));
  const hookVideo = assets.some((a) => a.kind === "video" && (a.tags.includes("produto") || a.tags.includes("unboxing")));
  const missingTags = (Object.keys(shotTags) as ShotTag[]).filter((tag) => !covered.has(tag));
  const groups: { title: string; icon: typeof Film; items: Variant[]; open?: boolean }[] = [
    {
      title: "Publicados",
      icon: TrendingUp,
      items: published.sort((a, b) => (resultById.get(b.id)?.orders ?? 0) - (resultById.get(a.id)?.orders ?? 0)),
      open: true,
    },
    { title: "Prontos para postar", icon: CircleCheck, items: rendered.filter((v) => !v.published_url), open: true },
    { title: "Na fila", icon: Clapperboard, items: variants.filter((v) => v.status === "render_queued" || v.status === "rendering"), open: true },
    { title: "Para revisar", icon: ListChecks, items: variants.filter((v) => v.status === "draft" || v.status === "approved").sort((a, b) => b.score - a.score), open: true },
    { title: "Com problema", icon: TriangleAlert, items: variants.filter((v) => v.status === "render_failed"), open: true },
    { title: "Descartados", icon: Trash2, items: variants.filter((v) => v.status === "rejected") },
  ];

  return (
    <>
      {loadError && (
        <p className="notice error" role="alert">
          Alguns dados não puderam ser carregados. Confira se a migration da fábrica foi aplicada.
        </p>
      )}
      <nav className="chip-row" aria-label="Produto">
        {products.map((p) => (
          <Link key={p.id} href={`/criativos?produto=${p.id}`} className="pill" aria-current={p.id === product.id ? "page" : undefined}>
            {p.name}
          </Link>
        ))}
      </nav>
      <div className="detail-grid factory-grid">
        <section className="panel" id="ficha">
          <header className="panel-head">
            <h2><FileText size={18} /> Ficha de venda</h2>
            <span className={completeness.ready ? "pill ok" : "pill"}>
              {completeness.ready ? "Pronta para gerar" : `Faltam campos obrigatórios`}
            </span>
          </header>
          <p className="form-hint">
            Os roteiros usam só o que está aqui. Escreva como o cliente fala e use fatos que você consegue mostrar em vídeo.
          </p>
          <form action={saveBrief} className="form-grid">
            <input type="hidden" name="product_id" value={product.id} />
            {briefFields.map((field) => (
              <label key={field.name}>
                {field.label}
                {field.required ? " *" : ""}
                <input name={field.name} maxLength={280} defaultValue={brief[field.name]} placeholder={field.hint} />
              </label>
            ))}
            <label>
              Preço (R$)
              <input name="price_brl" inputMode="decimal" defaultValue={brief.price_brl != null ? brief.price_brl.toFixed(2).replace(".", ",") : ""} placeholder="49,90" />
            </label>
            <SubmitButton className="primary" pendingText="Salvando…">Salvar ficha</SubmitButton>
          </form>
        </section>

        <section className="panel" id="biblioteca">
          <header className="panel-head">
            <h2><Library size={18} /> Biblioteca de clipes</h2>
            <span className="pill">{assets.length} arquivo(s)</span>
          </header>
          {(missingTags.length > 0 || !hookVideo) && (
            <div className="form-hint shot-needs">
              <strong>Grave para destravar todos os formatos:</strong>
              <ul>
                {!hookVideo && <li>Um vídeo do produto aparecendo nos primeiros segundos (etiqueta Produto ou Unboxing)</li>}
                {missingTags.map((tag) => <li key={tag}>{shotTags[tag]}</li>)}
              </ul>
            </div>
          )}
          <ClipUploader productId={product.id} userId={userId} />
          {assets.length > 0 && (
            <ul className="record-list">
              {assets.map((asset) => (
                <li key={asset.id}>
                  <div className="record-line">
                    <strong>{asset.kind === "video" ? "Vídeo" : "Foto"}{asset.duration_seconds ? ` · ${asset.duration_seconds.toFixed(1)}s` : ""}</strong>
                    <form action={deleteAsset}>
                      <input type="hidden" name="id" value={asset.id} />
                      <input type="hidden" name="product_id" value={product.id} />
                      <SubmitButton className="icon-button" aria-label="Excluir clipe"><Trash2 size={16} /></SubmitButton>
                    </form>
                  </div>
                  <details className="edit">
                    <summary>{asset.tags.map((tag) => shotTags[tag]).join(" · ")}</summary>
                    <form action={updateAssetTags} className="form-grid">
                      <input type="hidden" name="id" value={asset.id} />
                      <input type="hidden" name="product_id" value={product.id} />
                      <fieldset className="tag-grid">
                        <legend>Etiquetas</legend>
                        {(Object.keys(shotTags) as ShotTag[]).map((tag) => (
                          <label key={tag} className="check">
                            <input type="checkbox" name="tags" value={tag} defaultChecked={asset.tags.includes(tag)} />
                            {shotTags[tag]}
                          </label>
                        ))}
                      </fieldset>
                      <SubmitButton className="secondary" pendingText="Salvando…">Salvar etiquetas</SubmitButton>
                    </form>
                  </details>
                </li>
              ))}
            </ul>
          )}
        </section>

        <section className="panel" id="lote">
          <header className="panel-head">
            <h2><WandSparkles size={18} /> Gerar lote</h2>
            <span className="pill">{aiConfigured() ? "IA ativa" : "Modelos de roteiro"}</span>
            {learning && <span className="pill ok">Aprendizado ativo</span>}
          </header>
          {completeness.ready ? (
            <form action={generateVariants} className="form-grid">
              <input type="hidden" name="product_id" value={product.id} />
              <label>
                Quantas variações
                <select name="count" defaultValue="12">
                  <option value="6">6</option>
                  <option value="12">12</option>
                  <option value="20">20</option>
                </select>
              </label>
              <fieldset className="tag-grid">
                <legend>Duração</legend>
                <label className="check"><input type="checkbox" name="duration" value="15" defaultChecked /> 15 s</label>
                <label className="check"><input type="checkbox" name="duration" value="30" /> 30 s</label>
              </fieldset>
              <p className="creative-help">
                {learning
                  ? "Com as vendas registradas, cerca de 70% do lote repete os ângulos e formatos que mais vendem e 30% testa os que têm menos dados. "
                  : ""}
                O lote cobre ângulos diferentes (dor, resultado, curiosidade, prova, oferta, objeção) nos 4 formatos. Cada roteiro recebe nota de 0 a 10 e só os com nota {passingScore} ou mais podem virar vídeo.
                {!aiConfigured() && " Para roteiros escritos por IA, configure AI_GATEWAY_API_KEY no servidor."}
              </p>
              <SubmitButton className="primary" pendingText="Gerando e revisando…">
                <Sparkles size={16} /> Gerar e revisar
              </SubmitButton>
            </form>
          ) : (
            <p className="form-hint">Preencha dor, benefício e prova na ficha de venda para gerar o lote.</p>
          )}
        </section>
      </div>

      <section className="panel" id="resultados">
        <header className="panel-head">
          <h2><TrendingUp size={18} /> Resultados e aprendizado</h2>
          <span className="pill">{measured.length} vídeo(s) com métricas</span>
        </header>
        <form action={importMetrics} className="form-grid">
          <input type="hidden" name="product_id" value={product.id} />
          <label>
            Planilha de desempenho dos vídeos (CSV)
            <input name="file" type="file" accept=".csv,text/csv" required />
          </label>
          <p className="creative-help">
            Exporte o relatório de vídeos do Seller Center ou do TikTok Studio e salve como CSV. O ACLA reconhece as colunas em português ou
            inglês (ID ou link do vídeo, data, visualizações, cliques no produto, pedidos e GMV) e liga cada linha à variação pelo link registrado.
          </p>
          <SubmitButton className="secondary" pendingText="Importando…">Importar métricas</SubmitButton>
        </form>
        {measured.length > 0 ? (
          <div className="results-grid">
            {(["angle", "format"] as const).map((by) => (
              <table key={by} className="results-table">
                <caption>{by === "angle" ? "Por ângulo" : "Por formato"}</caption>
                <thead>
                  <tr>
                    <th scope="col">{by === "angle" ? "Ângulo" : "Formato"}</th>
                    <th scope="col">Vídeos</th>
                    <th scope="col">Views</th>
                    <th scope="col">Pedidos</th>
                    <th scope="col">Por mil views</th>
                    <th scope="col">GMV</th>
                  </tr>
                </thead>
                <tbody>
                  {breakdown(measured, by).map((row) => (
                    <tr key={row.label}>
                      <th scope="row">{row.label}</th>
                      <td>{row.videos}</td>
                      <td>{integer.format(row.views)}</td>
                      <td>{integer.format(row.orders)}</td>
                      <td>{rate.format(perThousand(row.orders, row.views))}</td>
                      <td>{money.format(row.gmv)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ))}
          </div>
        ) : (
          <p className="form-hint">
            Registre o link de cada vídeo postado e importe a planilha. Com os primeiros números, o próximo lote passa a repetir o que vende.
          </p>
        )}
      </section>

      <section className="panel" id="variacoes">
        <header className="panel-head">
          <h2><Film size={18} /> Variações</h2>
          <span className="pill">{variants.length}</span>
        </header>
        {variants.length === 0 ? (
          <div className="empty">
            <span className="empty-icon"><Film size={22} /></span>
            <strong>Nenhuma variação ainda</strong>
            <p>Complete a ficha, envie seus clipes e gere o primeiro lote.</p>
          </div>
        ) : (
          groups
            .filter((group) => group.items.length)
            .map((group) => (
              <details key={group.title} className="variant-group" open={group.open}>
                <summary>
                  <group.icon size={16} /> {group.title} <span className="pill">{group.items.length}</span>
                </summary>
                <ul className="record-list">
                  {group.items.map((variant) => (
                    <VariantItem
                      key={variant.id}
                      variant={variant}
                      productId={product.id}
                      videoUrl={variant.render_path ? urls.get(variant.render_path) ?? undefined : undefined}
                      result={resultById.get(variant.id)}
                    />
                  ))}
                </ul>
              </details>
            ))
        )}
      </section>
    </>
  );
}
