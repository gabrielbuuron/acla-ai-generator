import { randomUUID } from "node:crypto";
import { aiVideoAvailable, safeVideoOutput } from "@/lib/ai-video";
import { refreshAiVideo, submitAiVideo } from "./ai-video-actions";
import { PhotoPreview } from "./photo-preview";
import { tiktokVideoUrl, type CreativeSnapshot } from "@/lib/publication";
import { CreativeForm, CreativeProductFields } from "./creative-form";
import { creativeFormats, type CreativeDraft } from "@/lib/creative-scripts";
import { SubmitButton } from "./submit-button";
import { authDestination, loginHref } from "@/lib/auth-navigation";
import Link from "next/link";
import {
  Activity,
  ArrowUpRight,
  Bell,
  CalendarDays,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CircleDollarSign,
  Clapperboard,
  Eye,
  Globe2,
  LayoutDashboard,
  LogIn,
  LogOut,
  Package,
  Plus,
  ShoppingBag,
  Sparkles,
  Target,
  Video,
  Wallet,
  WandSparkles,
} from "lucide-react";
import { database } from "@/lib/supabase";
import {
  campaignStatuses,
  dateTimeFormat,
  dayFormat,
  jobStatuses,
  monthBounds,
  safeHttpUrl,
} from "@/lib/domain";
import { authenticate, save, signOut } from "./actions";
import { Factory } from "./factory";
import { TikTokPanel } from "./tiktok-panel";

export const sections = {
  dashboard: { label: "Visão geral", href: "/", icon: LayoutDashboard },
  produtos: { label: "Produtos", href: "/produtos", icon: Package },
  campanhas: { label: "Campanhas", href: "/campanhas", icon: Target },
  criativos: { label: "Fábrica de criativos", href: "/criativos", icon: WandSparkles },
  videos: { label: "Estúdio de vídeo", href: "/videos", icon: Clapperboard },
  calendario: { label: "Calendário", href: "/calendario", icon: CalendarDays },
  notificacoes: { label: "Notificações", href: "/notificacoes", icon: Bell },
  entrar: { label: "Acessar conta", href: "/entrar", icon: LogIn },
};

export type Section = keyof typeof sections;
type Query = Record<string, string | undefined>;
const navigation = Object.entries(sections).filter(([key]) => key !== "entrar");

function Empty({
  icon: Icon,
  title,
  children,
}: {
  icon: typeof Video;
  title: string;
  children: React.ReactNode;
}) {
  return (
    <div className="empty">
      <span className="empty-icon">
        <Icon size={22} />
      </span>
      <strong>{title}</strong>
      <p>{children}</p>
    </div>
  );
}

function Panel({
  icon: Icon,
  title,
  link,
  children,
}: {
  icon: typeof Video;
  title: string;
  link?: string;
  children: React.ReactNode;
}) {
  return (
    <section className="panel">
      <header className="panel-head">
        <h2>
          <Icon size={18} />
          {title}
        </h2>
        {link && (
          <Link href={link}>
            Ver tudo <ChevronRight size={15} />
          </Link>
        )}
      </header>
      {children}
    </section>
  );
}

function Login({
  configured,
  destination,
}: {
  configured: boolean;
  destination: string;
}) {
  return (
    <section className="panel login">
      <span className="empty-icon">
        <Sparkles size={22} />
      </span>
      <h1>Acesse seu workspace</h1>
      <p>Gerencie seus produtos e crie conteúdo para TikTok Shop.</p>
      {!configured && (
        <p className="notice">Configure o Supabase para habilitar o acesso.</p>
      )}
      <form action={authenticate} className="form-grid">
        <input type="hidden" name="voltar" value={destination} />
        <label>
          E-mail
          <input required name="email" type="email" autoComplete="email" />
        </label>
        <label>
          Senha
          <input
            required
            name="password"
            type="password"
            minLength={8}
            autoComplete="current-password"
          />
        </label>
        <div className="form-actions">
          <SubmitButton
            className="primary"
            name="mode"
            value="login"
            pendingText="Entrando…"
            disabled={!configured}
          >
            Entrar
          </SubmitButton>
          {process.env.ACLA_ALLOW_SIGNUP === "true" && (
            <SubmitButton
              className="secondary"
              name="mode"
              value="signup"
              pendingText="Criando conta…"
              disabled={!configured}
            >
              Criar conta
            </SubmitButton>
          )}
        </div>
      </form>
    </section>
  );
}

const errors: Record<string, string> = {
  dados: "Confira os campos e tente novamente.",
  configuracao: "Configure a conexão com o Supabase.",
  cadastro: "Não foi possível criar a conta. Confira o e-mail e a senha.",
  "cadastro-fechado": "Este workspace é de uso pessoal. O cadastro de novas contas está fechado.",
  login:
    "Não foi possível entrar. Confira suas credenciais e a confirmação do e-mail.",
  confirmacao: "O link de confirmação é inválido ou expirou.",
  sessao: "Não foi possível encerrar a sessão. Tente novamente.",
  "link-tiktok":
    "Informe o link completo do vídeo publicado no TikTok, no formato tiktok.com/@perfil/video/123.",
  versao:
    "A aprovação não foi concluída. Confira a versão atual do roteiro e tente novamente.",
  "ia-indisponivel":
    "A geração por IA está disponível para contas autorizadas no piloto.",
  "ia-entrada":
    "Selecione um produto, uma foto JPG, PNG ou WebP de até 2 MB e uma instrução.",
  "ia-envio":
    "Não foi possível confirmar o envio. Veja o estado do pedido na fila.",
  "ia-status":
    "Não foi possível atualizar o pedido. Tente novamente mais tarde.",
  gravacao: "Não foi possível salvar. Atualize a página e tente novamente.",
  "ficha-incompleta": "Preencha dor, benefício principal e prova na ficha de venda para gerar o lote.",
  preco: "Informe o preço em reais, por exemplo 49,90.",
  variacao: "Não foi possível mudar esta variação. Atualize a página e tente de novo.",
  nota: "Só variações com nota 8 ou mais podem virar vídeo.",
  etiqueta: "Marque pelo menos uma etiqueta para o clipe.",
  planilha: "Não consegui ler a planilha. Envie um CSV com a coluna do vídeo (ID ou link) e as colunas de visualizações ou pedidos.",
  "video-repetido": "Este vídeo do TikTok já está registrado em outra variação.",
};

function successMessage(params: Query) {
  const factory: Record<string, string> = {
    ficha: "Ficha de venda salva.",
    lote:
      (params.fonte === "ia" ? "Lote gerado com IA e revisado." : "Lote gerado com os modelos de roteiro e revisado.") +
      (params.aprendizado ? " Cerca de 70% repete o que mais vende e 30% testa novidades." : "") +
      (params.falhas ? ` A IA falhou em ${params.falhas} roteiro(s); usei o modelo nesses casos.` : ""),
    fila: "Variação na fila de renderização. O vídeo aparece em Prontos para postar quando o worker terminar.",
    removido: "Item removido.",
    metricas: `Métricas importadas: ${params.linhas ?? 0} linha(s) ligadas a variações.${
      Number(params.sem_variacao) ? ` ${params.sem_variacao} vídeo(s) da planilha não têm variação registrada; registre o link no vídeo correspondente.` : ""
    }${Number(params.ignoradas) ? ` ${params.ignoradas} linha(s) sem vídeo válido foram ignoradas.` : ""}`,
  };
  return params.sucesso ? factory[params.sucesso] : undefined;
}

export async function Workspace({
  section,
  params,
}: {
  section: Section;
  params: Query;
}) {
  const db = await database();
  const claims = db ? (await db.auth.getClaims()).data?.claims : undefined;
  const email = typeof claims?.email === "string" ? claims.email : "";
  const signedIn = Boolean(claims?.sub);

  return (
    <div className="workspace">
      <aside className="sidebar">
        <Link href="/" className="brand">
          <span className="brand-icon">
            <Sparkles size={23} />
          </span>
          <span>
            ACLA<span className="brand-ai"> AI</span>
            <small>GENERATOR</small>
          </span>
        </Link>
        <div className="workspace-switch">
          <span className="shop-icon">
            <ShoppingBag size={18} />
          </span>
          <span>
            <strong>TikTok Shop</strong>
            <small>Workspace</small>
          </span>
        </div>
        <nav aria-label="Menu principal">
          {navigation.map(([key, item]) => (
            <Link
              key={key}
              href={item.href}
              aria-current={section === key ? "page" : undefined}
            >
              <item.icon size={19} />
              <span>{item.label}</span>
            </Link>
          ))}
        </nav>
        <div className="sidebar-footer">
          <span className="avatar">
            {email ? email.slice(0, 2).toUpperCase() : "AC"}
          </span>
          <span>
            <strong>{signedIn ? "Minha conta" : "ACLA Studio"}</strong>
            <small>{email || "TikTok Shop"}</small>
          </span>
          {signedIn && (
            <form action={signOut}>
              <SubmitButton className="icon-button" aria-label="Sair">
                <LogOut size={17} />
              </SubmitButton>
            </form>
          )}
        </div>
      </aside>
      <main className="main">
        <header className="topbar">
          <div className="breadcrumb">
            <LayoutDashboard size={17} />
            <span>Workspace</span>
            <ChevronRight size={15} />
            <strong>{sections[section].label}</strong>
          </div>
          <div className="top-actions">
            <span className="market-pill">
              <Globe2 size={16} /> Brasil <span>· BRL</span>
            </span>
            <Link
              href="/notificacoes"
              className="icon-button notification-button"
              aria-label="Notificações"
            >
              <Bell size={19} />
            </Link>
            {signedIn ? (
              <Link
                href="/entrar"
                className="icon-button account-button"
                aria-label="Minha conta"
              >
                {email.slice(0, 2).toUpperCase() || "AC"}
              </Link>
            ) : (
              <Link
                href={loginHref(sections[section].href)}
                className="secondary top-login"
              >
                <LogIn size={16} /> Entrar
              </Link>
            )}
          </div>
        </header>
        <div className="content">
          {params.erro && (
            <p role="alert" className="notice error">
              {Object.hasOwn(errors, params.erro)
                ? errors[params.erro]
                : errors.dados}
            </p>
          )}
          {params.sucesso && (
            <p role="status" className="notice">
              {successMessage(params) ?? (params.sucesso === "email"
                ? "Verifique seu e-mail para confirmar a conta."
                : params.sucesso === "revisao"
                  ? "Roteiro enviado para revisão."
                  : params.sucesso === "roteiro"
                    ? "Rascunho de roteiro salvo."
                    : params.sucesso === "aprovado"
                      ? "Roteiro aprovado."
                      : params.sucesso === "publicado"
                        ? "Publicação registrada."
                        : params.sucesso === "ia-fila"
                          ? "Pedido de cena por IA registrado."
                          : "Alteração salva.")}
            </p>
          )}
          {section === "entrar" ? (
            signedIn ? (
              <section className="panel login">
                <h1>Minha conta</h1>
                <p>{email}</p>
                <form action={signOut}>
                  <SubmitButton className="secondary">
                    Sair da conta
                  </SubmitButton>
                </form>
              </section>
            ) : (
              <Login
                configured={!!db}
                destination={authDestination(params.voltar)}
              />
            )
          ) : (
            <SectionContent
              section={section}
              params={params}
              db={signedIn ? db : null}
              aiEnabled={aiVideoAvailable(email)}
            />
          )}
        </div>
      </main>
    </div>
  );
}

type Database = NonNullable<Awaited<ReturnType<typeof database>>>;
type Product = {
  id: string;
  name: string;
  description: string | null;
  product_url: string | null;
  archived_at: string | null;
};
type Campaign = {
  id: string;
  title: string;
  product_id: string;
  status: keyof typeof campaignStatuses;
  country_code: string;
  locale: string;
  currency_code: string;
  price_amount: number | null;
};
type Market = {
  country_code: string;
  name: string;
  default_locale: string;
  default_currency: string;
};
type Job = {
  id: string;
  product_id: string;
  status: string;
  hook: string | null;
  error_message: string | null;
  updated_at: string;
  created_at: string;
  output_path: string | null;
  provider: "fal" | null;
  provider_request_id: string | null;
};
type Post = {
  id: string;
  title: string;
  caption: string | null;
  campaign_id: string | null;
  scheduled_at: string;
  status: "planned" | "cancelled" | "published";
  creative_snapshot: CreativeSnapshot | null;
  publication_url: string | null;
  published_at: string | null;
};
type ActivityPoint = { day: string; views: number };
type Metrics = {
  sales_amount: number;
  commission_amount: number;
  view_count: number;
  order_count: number;
  days: number;
  activity: ActivityPoint[];
};

function Chart({
  activity,
  from,
}: {
  activity: ActivityPoint[];
  from: string;
}) {
  const views = new Map(activity.map((point) => [point.day, point.views]));
  const peak = Math.max(1, ...views.values());
  const label = new Intl.DateTimeFormat("pt-BR", {
    timeZone: "UTC",
    day: "2-digit",
    month: "2-digit",
  });
  const dates = Array.from(
    { length: 30 },
    (_, index) => new Date(Date.parse(from) + index * 86400000),
  );
  return (
    <div className="chart" aria-hidden={!activity.length}>
      <div className="chart-grid">
        <i />
        <i />
        <i />
        <i />
      </div>
      {activity.length > 0 && (
        <div className="chart-bars" aria-label="Visualizações por dia">
          {dates.map((date) => {
            const day = date.toISOString().slice(0, 10);
            const count = views.get(day);
            return (
              <span
                key={day}
                aria-hidden={count === undefined}
                title={
                  count === undefined
                    ? undefined
                    : label.format(date) + " · " + count + " visualizações"
                }
                style={{
                  height:
                    count === undefined
                      ? 0
                      : Math.max(2, (count / peak) * 100) + "%",
                }}
              />
            );
          })}
        </div>
      )}
      <div className="chart-labels">
        {dates
          .filter((_, index) => [0, 5, 10, 15, 20, 25, 29].includes(index))
          .map((date) => (
            <span key={date.toISOString()}>{label.format(date)}</span>
          ))}
      </div>
    </div>
  );
}

function Dashboard({
  metrics,
  posts,
  jobs,
  error,
  from,
}: {
  metrics: Metrics | null;
  posts: Post[];
  jobs: Job[];
  error: boolean;
  from: string;
}) {
  const money = new Intl.NumberFormat("pt-BR", {
    style: "currency",
    currency: "BRL",
  });
  const number = new Intl.NumberFormat("pt-BR");
  const cards = [
    {
      label: "Vendas",
      value: metrics && money.format(metrics.sales_amount),
      icon: CircleDollarSign,
      color: "purple",
    },
    {
      label: "Visualizações",
      value: metrics && number.format(metrics.view_count),
      icon: Eye,
      color: "blue",
    },
    {
      label: "Pedidos",
      value: metrics && number.format(metrics.order_count),
      icon: ShoppingBag,
      color: "pink",
    },
    {
      label: "Comissões",
      value: metrics && money.format(metrics.commission_amount),
      icon: Wallet,
      color: "green",
    },
  ];
  return (
    <>
      <section className="hero">
        <div className="hero-art" aria-hidden="true">
          <div className="orbit orbit-one" />
          <div className="orbit orbit-two" />
          <div className="orbit orbit-three" />
          <div className="hero-tile">
            <Clapperboard />
            <span />
          </div>
          <Sparkles className="art-spark art-spark-one" />
          <Sparkles className="art-spark art-spark-two" />
        </div>
        <div className="hero-copy">
          <span className="hero-kicker">
            <Sparkles size={15} /> ESTÚDIO TIKTOK SHOP
          </span>
          <h1>Visão geral</h1>
          <p>
            Gerencie produtos, planeje campanhas e crie seus próximos vídeos
            para o TikTok Shop.
          </p>
          <Link className="primary" href="/videos">
            <Plus size={18} /> Criar vídeo
          </Link>
        </div>
      </section>
      <section className="performance" aria-labelledby="performance-title">
        <div className="section-head">
          <h2 id="performance-title">Desempenho da loja</h2>
          <span className="period">
            <CalendarDays size={16} /> Últimos 30 dias
          </span>
        </div>
        <div className="metrics">
          {cards.map(({ label, value, icon: Icon, color }) => (
            <article className="metric panel" key={label}>
              <span className={"stat-icon " + color}>
                <Icon size={21} />
              </span>
              <span className="metric-label">{label}</span>
              <strong>{value ?? "—"}</strong>
              <span className="metric-note">
                {value ? "TikTok Shop · Brasil" : "Sem dados no período"}
              </span>
            </article>
          ))}
        </div>
      </section>
      {error && (
        <p className="notice error" role="alert">
          Alguns dados não puderam ser carregados. Atualize a página para tentar
          novamente.
        </p>
      )}
      <div className="dashboard-grid">
        <Panel icon={Activity} title="Atividade da loja">
          <div className="chart-wrap">
            <Chart activity={metrics?.activity || []} from={from} />
            {!metrics && (
              <div className="chart-message">
                <span className="empty-icon">
                  <Activity size={22} />
                </span>
                <strong>Nenhuma atividade registrada</strong>
                <p>
                  Os indicadores ficarão disponíveis após a integração com o
                  TikTok Shop.
                </p>
              </div>
            )}
          </div>
          {metrics && (
            <details className="chart-data">
              <summary>Visualizações por dia</summary>
              <ul className="record-list">
                {metrics.activity.map((point) => (
                  <li key={point.day} className="record-line">
                    <time dateTime={point.day}>
                      {point.day.split("-").reverse().join("/")}
                    </time>
                    <strong>{number.format(point.views)}</strong>
                  </li>
                ))}
              </ul>
            </details>
          )}
        </Panel>
        <Panel icon={CalendarDays} title="Próximos posts" link="/calendario">
          {posts.length ? (
            <ul className="record-list">
              {posts.map((post) => (
                <li key={post.id}>
                  <strong>{post.title}</strong>
                  <small>
                    {dateTimeFormat.format(new Date(post.scheduled_at))} ·
                    Planejado
                  </small>
                </li>
              ))}
            </ul>
          ) : (
            <Empty icon={CalendarDays} title="Agenda livre">
              Nenhuma publicação planejada.
            </Empty>
          )}
        </Panel>
      </div>
      <Panel icon={Video} title="Jobs recentes" link="/videos">
        {jobs.length ? (
          <JobList jobs={jobs} />
        ) : (
          <Empty icon={Video} title="Nenhum job de vídeo">
            Seus pedidos de geração aparecerão aqui.
          </Empty>
        )}
      </Panel>
    </>
  );
}

function JobList({
  jobs,
  aiEnabled = false,
}: {
  jobs: Job[];
  aiEnabled?: boolean;
}) {
  return (
    <ul className="record-list">
      {jobs.map((job) => {
        const aiVideo =
          job.provider === "fal" &&
          job.status === "completed" &&
          safeVideoOutput(job.output_path);
        return (
          <li key={job.id}>
            <div className="record-line">
              <strong>{job.hook || "Vídeo " + job.id.slice(0, 8)}</strong>
              <span className="pill">
                {jobStatuses[job.status] || job.status}
              </span>
            </div>
            <small>{dateTimeFormat.format(new Date(job.updated_at))}</small>
            {job.error_message && <p>{job.error_message}</p>}
            {aiVideo && (
              <a
                className="text-link"
                href={aiVideo}
                target="_blank"
                rel="noreferrer"
              >
                Abrir vídeo gerado
              </a>
            )}
            {!job.provider && job.status === "completed" && job.output_path && (
              <p>Arquivo gerado disponível no armazenamento do projeto.</p>
            )}
            {aiEnabled &&
              job.provider === "fal" &&
              job.provider_request_id &&
              ["queued", "processing"].includes(job.status) && (
                <form className="edit" action={refreshAiVideo}>
                  <input type="hidden" name="job_id" value={job.id} />
                  <SubmitButton
                    className="secondary"
                    pendingText="Consultando…"
                  >
                    Consultar provedor
                  </SubmitButton>
                </form>
              )}
          </li>
        );
      })}
    </ul>
  );
}

function ProductForm({ product }: { product?: Product }) {
  return (
    <form action={save.bind(null, "products")} className="form-grid">
      {product && <input type="hidden" name="id" value={product.id} />}
      <label>
        Nome
        <input
          name="name"
          maxLength={140}
          required
          defaultValue={product?.name}
        />
      </label>
      <label>
        Link do produto
        <input
          name="product_url"
          type="url"
          maxLength={2048}
          defaultValue={product?.product_url || ""}
          placeholder="https://"
        />
      </label>
      <label>
        Descrição
        <textarea
          name="description"
          maxLength={3000}
          defaultValue={product?.description || ""}
          rows={3}
        />
      </label>
      <div className="form-actions">
        <SubmitButton className="primary">
          {product ? "Salvar alterações" : "Cadastrar produto"}
        </SubmitButton>
        {product && (
          <SubmitButton
            className="secondary"
            name="operation"
            value={product.archived_at ? "restore" : "archive"}
          >
            {product.archived_at ? "Restaurar" : "Arquivar"}
          </SubmitButton>
        )}
      </div>
    </form>
  );
}

function ProductOptions({ products }: { products: Product[] }) {
  return products.map((product) => (
    <option key={product.id} value={product.id}>
      {product.name}
      {product.archived_at ? " (arquivado)" : ""}
    </option>
  ));
}

function CampaignOptions({ campaigns }: { campaigns: Campaign[] }) {
  return (
    <>
      <option value="">Selecione se desejar</option>
      {campaigns.map((campaign) => (
        <option key={campaign.id} value={campaign.id}>
          {campaign.title} · {campaign.country_code}
        </option>
      ))}
    </>
  );
}

function CampaignForm({
  campaign,
  products,
  markets,
}: {
  campaign?: Campaign;
  products: Product[];
  markets: Market[];
}) {
  const countries = new Intl.DisplayNames("pt-BR", {
    type: "region",
    fallback: "none",
  });
  return (
    <form action={save.bind(null, "campaigns")} className="form-grid">
      {campaign && <input type="hidden" name="id" value={campaign.id} />}
      <label>
        Nome da campanha
        <input
          name="title"
          required
          maxLength={140}
          defaultValue={campaign?.title}
        />
      </label>
      <label>
        Produto
        <select
          name="product_id"
          required
          defaultValue={campaign?.product_id || ""}
        >
          <option value="" disabled>
            Selecione um produto
          </option>
          <ProductOptions products={products} />
        </select>
      </label>
      <label>
        Mercado
        <select
          name="country_code"
          defaultValue={campaign?.country_code || "BR"}
          required
        >
          {markets.map((market) => (
            <option key={market.country_code} value={market.country_code}>
              {countries.of(market.country_code) || market.name} ·{" "}
              {market.default_locale} · {market.default_currency}
            </option>
          ))}
        </select>
      </label>
      <label>
        Preço (R$)
        <input
          name="price_amount"
          type="number"
          min={0}
          max={9999999999.99}
          step="0.01"
          defaultValue={campaign?.price_amount ?? ""}
        />
      </label>
      <label>
        Status
        <select name="status" defaultValue={campaign?.status || "draft"}>
          {Object.entries(campaignStatuses).map(([key, label]) => (
            <option key={key} value={key}>
              {label}
            </option>
          ))}
        </select>
      </label>
      <div>
        <SubmitButton
          className="primary"
          disabled={!products.length || !markets.length}
        >
          {campaign ? "Salvar alterações" : "Criar campanha"}
        </SubmitButton>
      </div>
    </form>
  );
}

const postStatuses = {
  planned: "Planejado",
  cancelled: "Cancelado",
  published: "Publicado",
};

type PlanningCreative = {
  id: string;
  title: string;
  snapshot: CreativeSnapshot;
};

function Calendar({
  month,
  posts,
  campaigns,
  creative,
}: {
  month: ReturnType<typeof monthBounds>;
  posts: Post[];
  campaigns: Campaign[];
  creative?: PlanningCreative;
}) {
  const monthName = new Intl.DateTimeFormat("pt-BR", {
    month: "long",
    year: "numeric",
    timeZone: "UTC",
  }).format(month.start);
  const dates = new Map<string, Post[]>();
  for (const post of posts) {
    const day = dayFormat.format(new Date(post.scheduled_at));
    dates.set(day, [...(dates.get(day) || []), post]);
  }
  const today = dayFormat.format(new Date());
  return (
    <div className="detail-grid">
      <section className="panel calendar">
        <header className="panel-head">
          <h2>
            <CalendarDays size={18} />
            <span className="capitalize">{monthName}</span>
          </h2>
          <div className="form-actions">
            <Link
              className="icon-button"
              href={
                "?mes=" +
                month.previous +
                (creative ? "&roteiro=" + creative.id : "")
              }
              aria-label="Mês anterior"
            >
              <ChevronLeft size={19} />
            </Link>
            <Link
              className="icon-button"
              href={
                "?mes=" +
                month.next +
                (creative ? "&roteiro=" + creative.id : "")
              }
              aria-label="Próximo mês"
            >
              <ChevronRight size={19} />
            </Link>
          </div>
        </header>
        <div className="calendar-grid">
          {["Seg", "Ter", "Qua", "Qui", "Sex", "Sáb", "Dom"].map((day) => (
            <span className="weekday" key={day}>
              {day}
            </span>
          ))}
          {Array.from({ length: month.offset }, (_, i) => (
            <span key={"empty" + i} />
          ))}
          {Array.from({ length: month.days }, (_, i) => {
            const date = month.month + "-" + String(i + 1).padStart(2, "0");
            return (
              <div
                className={"calendar-day" + (today === date ? " today" : "")}
                key={date}
              >
                <span>{i + 1}</span>
                {dates.get(date)?.map((post) => (
                  <a
                    className={"calendar-post " + post.status}
                    key={post.id}
                    href={"#post-" + post.id}
                    title={postStatuses[post.status] + " · " + post.title}
                  >
                    {post.title}
                  </a>
                ))}
              </div>
            );
          })}
        </div>
      </section>
      <Panel icon={Plus} title="Planejar post">
        {creative && <CreativeSummary snapshot={creative.snapshot} />}
        <p className="form-hint">
          Horário de Brasília. O post fica registrado na agenda para publicação
          manual.
        </p>
        <PostForm
          campaigns={campaigns}
          month={month.month}
          creative={creative}
        />
      </Panel>
      <Panel icon={CalendarDays} title="Posts do mês">
        {posts.length ? (
          <ul className="record-list">
            {posts.map((post) => (
              <li key={post.id} id={"post-" + post.id}>
                <div className="record-line">
                  <strong>{post.title}</strong>
                  <span className="pill">{postStatuses[post.status]}</span>
                </div>
                <small>
                  {dateTimeFormat.format(new Date(post.scheduled_at))}
                </small>
                {post.creative_snapshot && (
                  <CreativeSummary snapshot={post.creative_snapshot} />
                )}
                {post.published_at && (
                  <p>
                    Registro em{" "}
                    {dateTimeFormat.format(new Date(post.published_at))}
                  </p>
                )}
                {post.publication_url &&
                  tiktokVideoUrl(post.publication_url) && (
                    <a
                      className="text-link"
                      href={post.publication_url}
                      target="_blank"
                      rel="noreferrer"
                    >
                      Ver vídeo no TikTok
                    </a>
                  )}
                {post.status === "planned" && (
                  <details className="edit">
                    <summary>
                      Editar planejamento <ChevronDown size={16} />
                    </summary>
                    <PostForm
                      campaigns={campaigns}
                      month={month.month}
                      post={post}
                    />
                  </details>
                )}
                {post.status === "planned" && (
                  <details className="edit">
                    <summary>
                      Registrar publicação <ChevronDown size={16} />
                    </summary>
                    <form
                      className="form-grid"
                      action={save.bind(null, "scheduled_posts")}
                    >
                      <input type="hidden" name="id" value={post.id} />
                      <input type="hidden" name="month" value={month.month} />
                      <label>
                        Link do vídeo no TikTok
                        <input
                          required
                          name="publication_url"
                          type="url"
                          maxLength={2048}
                          placeholder="https://www.tiktok.com/@perfil/video/123"
                        />
                      </label>
                      <p className="creative-help">
                        Abra o vídeo publicado e copie o endereço completo.
                      </p>
                      <SubmitButton
                        className="primary"
                        name="operation"
                        value="publish"
                        pendingText="Registrando…"
                      >
                        Registrar publicação
                      </SubmitButton>
                    </form>
                  </details>
                )}
              </li>
            ))}
          </ul>
        ) : (
          <Empty icon={CalendarDays} title="Nenhum post neste mês">
            Os posts planejados aparecerão aqui.
          </Empty>
        )}
      </Panel>
    </div>
  );
}

function CreativeSummary({ snapshot }: { snapshot: CreativeSnapshot }) {
  return (
    <details className="creative-summary">
      <summary>
        Roteiro aprovado ·{" "}
        {creativeFormats[snapshot.format ?? "unboxing"].label} ·{" "}
        {snapshot.product_name} · Abertura {snapshot.opening}
      </summary>
      <p>
        {snapshot.campaign_title && snapshot.campaign_title + " · "}
        {snapshot.duration_seconds}s
      </p>
      <p>
        <strong>{snapshot.hook}</strong>
      </p>
      <p className="creative-script">{snapshot.script}</p>
    </details>
  );
}

function PostForm({
  campaigns,
  month,
  post,
  creative,
}: {
  campaigns: Campaign[];
  month: string;
  post?: Post;
  creative?: PlanningCreative;
}) {
  const local = post
    ? new Date(new Date(post.scheduled_at).valueOf() - 3 * 3600000)
        .toISOString()
        .slice(0, 16)
    : "";
  return (
    <form className="form-grid" action={save.bind(null, "scheduled_posts")}>
      <input type="hidden" name="month" value={month} />
      {post && <input type="hidden" name="id" value={post.id} />}
      {creative && (
        <input type="hidden" name="creative_id" value={creative.id} />
      )}
      <label>
        Título
        <input
          name="title"
          maxLength={140}
          required
          defaultValue={post?.title ?? creative?.title}
        />
      </label>
      <label>
        Data e hora
        <input
          name="scheduled_at"
          type="datetime-local"
          required
          defaultValue={local}
        />
      </label>
      {!creative && !post?.creative_snapshot && (
        <label>
          Campanha (opcional)
          <select name="campaign_id" defaultValue={post?.campaign_id || ""}>
            <CampaignOptions campaigns={campaigns} />
          </select>
        </label>
      )}
      <label>
        Legenda
        <textarea
          name="caption"
          maxLength={2200}
          rows={3}
          defaultValue={post?.caption || ""}
        />
      </label>
      <div className="form-actions">
        <SubmitButton className="primary">
          {post ? "Salvar post" : "Planejar post"}
        </SubmitButton>
        {post && (
          <SubmitButton
            className="secondary"
            name="operation"
            value="cancel"
            formNoValidate
          >
            Cancelar post
          </SubmitButton>
        )}
      </div>
    </form>
  );
}

async function SectionContent({
  section,
  params,
  db,
  aiEnabled,
}: {
  section: Exclude<Section, "entrar">;
  params: Query;
  db: Database | null;
  aiEnabled: boolean;
}) {
  const now = new Date();
  const month = monthBounds(
    typeof params.mes === "string" ? params.mes : undefined,
    now,
  );
  const date = dayFormat.format(now);
  const from = new Date(Date.parse(date + "T00:00:00Z") - 29 * 86400000)
    .toISOString()
    .slice(0, 10);
  const jobFields =
    "id,product_id,status,hook,error_message,updated_at,created_at,output_path,provider,provider_request_id";
  const filteredPosts = db
    ?.from("scheduled_posts")
    .select(
      "id,title,caption,campaign_id,scheduled_at,status,creative_snapshot,publication_url,published_at",
    )
    .order("scheduled_at");
  const [
    productResult,
    campaignResult,
    marketResult,
    jobResult,
    postResult,
    metricsResult,
    creativeResult,
    planningResult,
  ] = await Promise.all([
    ["produtos", "campanhas", "videos"].includes(section)
      ? db
          ?.from("products")
          .select("id,name,description,product_url,archived_at")
          .order("created_at", { ascending: false })
      : undefined,
    ["campanhas", "videos", "calendario"].includes(section)
      ? db
          ?.from("campaigns")
          .select(
            "id,title,product_id,status,country_code,locale,currency_code,price_amount",
          )
          .order("created_at", { ascending: false })
      : undefined,
    section === "campanhas"
      ? db
          ?.from("markets")
          .select("country_code,name,default_locale,default_currency")
          .eq("enabled", true)
          .eq("country_code", "BR")
          .order("name")
      : undefined,
    ["dashboard", "videos", "notificacoes"].includes(section)
      ? db
          ?.from("video_jobs")
          .select(jobFields)
          .in(
            "status",
            section === "notificacoes"
              ? ["completed", "failed"]
              : Object.keys(jobStatuses),
          )
          .order("updated_at", { ascending: false })
          .limit(section === "dashboard" ? 4 : 100)
      : undefined,
    section === "dashboard"
      ? filteredPosts
          ?.eq("status", "planned")
          .gte("scheduled_at", now.toISOString())
          .limit(5)
      : section === "calendario"
        ? filteredPosts
            ?.gte("scheduled_at", month.month + "-01T00:00:00-03:00")
            .lt("scheduled_at", month.next + "-01T00:00:00-03:00")
        : undefined,
    section === "dashboard"
      ? db?.rpc("acla_shop_summary", { start_day: from, end_day: date })
      : undefined,
    section === "videos"
      ? db
          ?.from("creative_drafts")
          .select(
            "id,product_id,campaign_id,format,duration_seconds,hook_a,hook_b,script,reference_url,status,approved_hook,updated_at",
          )
          .order("updated_at", { ascending: false })
          .limit(100)
      : undefined,
    section === "calendario" &&
    typeof params.roteiro === "string" &&
    /^[0-9a-f-]{36}$/i.test(params.roteiro)
      ? db
          ?.from("creative_drafts")
          .select(
            "id,approved_hook,hook_a,hook_b,script,format,duration_seconds,products(name),campaigns(title)",
          )
          .eq("id", params.roteiro)
          .eq("status", "approved")
          .maybeSingle()
      : undefined,
  ]);
  const loadError = [
    productResult,
    campaignResult,
    marketResult,
    jobResult,
    postResult,
    metricsResult,
    creativeResult,
    planningResult,
  ].some((result) => Boolean(result?.error));
  const products = (productResult?.data || []) as Product[];
  const activeProducts = products.filter((product) => !product.archived_at);
  const campaigns = (campaignResult?.data || []) as Campaign[];
  const markets = (marketResult?.data || []) as Market[];
  const jobs = (jobResult?.data || []) as Job[];
  const posts = (postResult?.data || []) as Post[];
  const creatives = (creativeResult?.data || []) as CreativeDraft[];
  const selected = planningResult?.data as unknown as
    | (Pick<
        CreativeDraft,
        | "id"
        | "approved_hook"
        | "hook_a"
        | "hook_b"
        | "script"
        | "duration_seconds"
        | "format"
      > & {
        products: { name: string } | null;
        campaigns: { title: string } | null;
      })
    | undefined;
  const planningCreative =
    selected?.approved_hook && selected.products
      ? {
          id: selected.id,
          title: (
            creativeFormats[selected.format].label +
            " · " +
            selected.products.name
          ).slice(0, 140),
          snapshot: {
            format: selected.format,
            product_name: selected.products.name,
            campaign_title: selected.campaigns?.title ?? null,
            duration_seconds: selected.duration_seconds,
            opening: selected.approved_hook,
            hook:
              selected.approved_hook === "A"
                ? selected.hook_a
                : selected.hook_b,
            script: selected.script,
          },
        }
      : undefined;
  if (section === "dashboard") {
    const metrics = metricsResult?.data?.[0] as Metrics | undefined;
    return (
      <Dashboard
        metrics={metrics?.days ? metrics : null}
        posts={posts}
        jobs={jobs}
        error={loadError}
        from={from}
      />
    );
  }

  const Icon = sections[section].icon;
  const subtitles = {
    produtos: "Organize o catálogo usado nas campanhas e nos vídeos.",
    campanhas: "Defina produtos, preços e mercados para o TikTok Shop.",
    criativos: "Ficha de venda, clipes e lotes de variações revisadas, prontas para renderizar.",
    videos: "Crie roteiros, prepare a revisão e acompanhe os jobs de geração.",
    calendario: "Organize o cronograma editorial do TikTok Shop.",
    notificacoes: "Acompanhe conclusões e falhas de geração de vídeo.",
  };
  return (
    <>
      <header className="page-head">
        <div className="empty-icon">
          <Icon size={23} />
        </div>
        <div>
          <h1>{sections[section].label}</h1>
          <p>{subtitles[section]}</p>
        </div>
      </header>
      {loadError && (
        <p className="notice error" role="alert">
          Alguns dados não puderam ser carregados. Atualize a página para tentar
          novamente.
        </p>
      )}
      {!db ? (
        <section className="panel guest">
          <Empty icon={LogIn} title="Entre para acessar">
            Acesse sua conta para trabalhar neste workspace.
          </Empty>
          <Link className="primary" href={loginHref(sections[section].href)}>
            Acessar conta
          </Link>
        </section>
      ) : section === "criativos" ? (
        <>
          <TikTokPanel db={db} query={params.tiktok} />
          <Factory db={db} params={params} />
        </>
      ) : section === "produtos" ? (
        <div className="detail-grid">
          <Panel icon={Plus} title="Novo produto">
            <ProductForm />
          </Panel>
          <Panel icon={Package} title="Catálogo">
            {products.length ? (
              <ul className="record-list">
                {products.map((product) => {
                  const url =
                    product.product_url && safeHttpUrl(product.product_url);
                  return (
                    <li key={product.id}>
                      <div className="record-line">
                        <strong>{product.name}</strong>
                        {product.archived_at && (
                          <span className="pill">Arquivado</span>
                        )}
                      </div>
                      {product.description && <p>{product.description}</p>}
                      {url && (
                        <a
                          className="text-link"
                          href={url}
                          target="_blank"
                          rel="noreferrer"
                        >
                          Abrir produto <ArrowUpRight size={15} />
                        </a>
                      )}
                      <details className="edit">
                        <summary>
                          Editar produto <ChevronDown size={16} />
                        </summary>
                        <ProductForm product={product} />
                      </details>
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Empty icon={Package} title="Catálogo vazio">
                Cadastre o primeiro produto para criar uma campanha ou um vídeo.
              </Empty>
            )}
          </Panel>
        </div>
      ) : section === "campanhas" ? (
        <div className="detail-grid">
          <Panel icon={Plus} title="Nova campanha">
            {!activeProducts.length && (
              <p className="form-hint">
                <Link className="text-link" href="/produtos">
                  Cadastre um produto
                </Link>{" "}
                para iniciar.
              </p>
            )}
            <CampaignForm products={activeProducts} markets={markets} />
          </Panel>
          <Panel icon={Target} title="Suas campanhas">
            {campaigns.length ? (
              <ul className="record-list">
                {campaigns.map((campaign) => (
                  <li key={campaign.id}>
                    <div className="record-line">
                      <strong>{campaign.title}</strong>
                      <span className="pill">
                        {campaignStatuses[campaign.status]}
                      </span>
                    </div>
                    <small>
                      {campaign.country_code} · {campaign.locale} ·{" "}
                      {campaign.currency_code}
                    </small>
                    <details className="edit">
                      <summary>
                        Editar campanha <ChevronDown size={16} />
                      </summary>
                      <CampaignForm
                        campaign={campaign}
                        products={products.filter(
                          (product) =>
                            !product.archived_at ||
                            product.id === campaign.product_id,
                        )}
                        markets={markets}
                      />
                    </details>
                  </li>
                ))}
              </ul>
            ) : (
              <Empty icon={Target} title="Nenhuma campanha">
                Crie uma campanha para um produto do catálogo.
              </Empty>
            )}
          </Panel>
        </div>
      ) : section === "videos" ? (
        <div className="detail-grid">
          <Panel icon={Sparkles} title="Novo roteiro">
            <p className="form-hint">
              Escolha um formato e monte o roteiro com duas opções de abertura.
            </p>
            {!activeProducts.length && (
              <p className="form-hint">
                <Link className="text-link" href="/produtos">
                  Cadastre um produto
                </Link>{" "}
                para começar.
              </p>
            )}
            <CreativeForm products={activeProducts} campaigns={campaigns} />
          </Panel>
          <Panel icon={Clapperboard} title="Roteiros salvos">
            {creatives.length ? (
              <ul className="record-list">
                {creatives.map((draft) => {
                  const product = products.find(
                    (item) => item.id === draft.product_id,
                  );
                  return (
                    <li id={"roteiro-" + draft.id} key={draft.id}>
                      <div className="record-line">
                        <strong>
                          {creativeFormats[draft.format].label} ·{" "}
                          {product?.name ?? "Produto"} ·{" "}
                          {draft.duration_seconds}s
                        </strong>
                        <span className="pill">
                          {draft.status === "approved"
                            ? "Aprovado"
                            : draft.status === "in_review"
                              ? "Em revisão"
                              : "Rascunho"}
                        </span>
                      </div>
                      {draft.approved_hook ? (
                        <>
                          <CreativeSummary
                            snapshot={{
                              format: draft.format,
                              product_name: product?.name ?? "Produto",
                              campaign_title:
                                campaigns.find(
                                  (item) => item.id === draft.campaign_id,
                                )?.title ?? null,
                              duration_seconds: draft.duration_seconds,
                              opening: draft.approved_hook,
                              hook:
                                draft.approved_hook === "A"
                                  ? draft.hook_a
                                  : draft.hook_b,
                              script: draft.script,
                            }}
                          />
                          <Link
                            className="text-link"
                            href={"/calendario?roteiro=" + draft.id}
                          >
                            Planejar post
                          </Link>
                        </>
                      ) : params.roteiro === draft.id ? (
                        <div className="edit">
                          <Link className="text-link" href="/videos">
                            Fechar roteiro
                          </Link>
                          <CreativeForm
                            draft={draft}
                            products={products.filter(
                              (item) =>
                                !item.archived_at ||
                                item.id === draft.product_id,
                            )}
                            campaigns={campaigns}
                          />
                          {draft.status === "in_review" && (
                            <form
                              className="form-grid"
                              action={save.bind(null, "creative_drafts")}
                            >
                              <input type="hidden" name="id" value={draft.id} />
                              <input
                                type="hidden"
                                name="draft_revision"
                                value={draft.updated_at}
                              />
                              <fieldset>
                                <legend>Qual abertura deve ser gravada?</legend>
                                <label className="creative-choice">
                                  <input
                                    type="radio"
                                    name="approved_hook"
                                    value="A"
                                    required
                                  />{" "}
                                  A · {draft.hook_a}
                                </label>
                                <label className="creative-choice">
                                  <input
                                    type="radio"
                                    name="approved_hook"
                                    value="B"
                                  />{" "}
                                  B · {draft.hook_b}
                                </label>
                              </fieldset>
                              <SubmitButton
                                className="primary"
                                name="operation"
                                value="approve"
                                pendingText="Aprovando…"
                              >
                                Aprovar roteiro
                              </SubmitButton>
                            </form>
                          )}
                        </div>
                      ) : (
                        <Link
                          className="text-link"
                          href={
                            "/videos?roteiro=" +
                            draft.id +
                            "#roteiro-" +
                            draft.id
                          }
                        >
                          Abrir roteiro
                        </Link>
                      )}
                    </li>
                  );
                })}
              </ul>
            ) : (
              <Empty icon={Clapperboard} title="Nenhum roteiro salvo">
                Os rascunhos e roteiros em revisão aparecem aqui.
              </Empty>
            )}
          </Panel>
          <Panel icon={Clapperboard} title="Montar criativo de 15 segundos">
            <p className="form-hint">
              Separe fotos ou clipes reais para gancho, demonstração e
              fechamento. Use clipes com a duração da cena ou mais longos para
              manter o movimento. O áudio dos clipes é silenciado e você pode
              adicionar uma narração própria. Mantenha esta aba visível durante
              a montagem.
            </p>
            <PhotoPreview montage />
          </Panel>
          <Panel icon={Clapperboard} title="Testar com uma imagem">
            <p className="form-hint">
              Use uma foto JPG, PNG ou WebP para montar uma prévia vertical sem
              áudio. A imagem fica no seu navegador.
            </p>
            <PhotoPreview />
          </Panel>
          <Panel icon={Sparkles} title="Gerar cena com IA">
            {!aiEnabled ? (
              <Empty icon={Sparkles} title="Piloto indisponível">
                A geração Kling via fal fica disponível quando a integração e a
                conta de teste estiverem configuradas.
              </Empty>
            ) : (
              <>
                <p className="form-hint">
                  Gere uma cena de 5 segundos sem áudio. O pedido envia a foto à
                  fal, pode consumir créditos e devolve um link do provedor.
                </p>
                <form action={submitAiVideo} className="form-grid">
                  <input type="hidden" name="job_id" value={randomUUID()} />
                  <label>
                    Produto
                    <select name="product_id" required defaultValue="">
                      <option value="" disabled>
                        Selecione um produto
                      </option>
                      <ProductOptions products={activeProducts} />
                    </select>
                  </label>
                  <label>
                    Foto vertical do produto (até 2 MB)
                    <input
                      name="photo"
                      type="file"
                      accept="image/jpeg,image/png,image/webp"
                      required
                    />
                  </label>
                  <label>
                    Movimento da cena
                    <textarea
                      name="prompt"
                      required
                      maxLength={1000}
                      rows={3}
                      placeholder="A câmera se aproxima lentamente da embalagem, mantendo o rótulo em foco."
                    />
                  </label>
                  <SubmitButton
                    className="primary"
                    disabled={!activeProducts.length}
                    pendingText="Enviando à fal…"
                  >
                    Enviar foto e gerar cena
                  </SubmitButton>
                </form>
              </>
            )}
          </Panel>
          <Panel icon={Video} title="Novo job de vídeo">
            <p className="form-hint">
              Os pedidos ficam na fila até que um provedor de geração processe
              os vídeos.
            </p>
            {!activeProducts.length && (
              <p className="form-hint">
                <Link className="text-link" href="/produtos">
                  Cadastre um produto
                </Link>{" "}
                para enviar um pedido.
              </p>
            )}
            <form action={save.bind(null, "video_jobs")} className="form-grid">
              <CreativeProductFields
                products={activeProducts}
                campaigns={campaigns}
              />
              <label>
                Abertura
                <input
                  name="hook"
                  maxLength={280}
                  placeholder="Como o vídeo começa?"
                />
              </label>
              <label>
                Roteiro
                <textarea
                  name="script"
                  required
                  maxLength={6000}
                  rows={5}
                  placeholder="Descreva as cenas e a mensagem do vídeo."
                />
              </label>
              <div>
                <SubmitButton
                  className="primary"
                  disabled={!activeProducts.length}
                >
                  <Plus size={18} /> Adicionar à fila
                </SubmitButton>
              </div>
            </form>
          </Panel>
          <Panel icon={Video} title="Fila de geração">
            {jobs.length ? (
              <>
                <p className="form-hint">
                  <Link
                    className="text-link"
                    href={"/videos?atualizar=" + now.valueOf()}
                  >
                    Atualizar status
                  </Link>
                </p>
                <JobList jobs={jobs} aiEnabled={aiEnabled} />
              </>
            ) : (
              <Empty icon={Video} title="Fila vazia">
                Envie um roteiro para acompanhar o pedido aqui.
              </Empty>
            )}
          </Panel>
        </div>
      ) : section === "calendario" ? (
        <>
          {params.roteiro && !planningCreative && (
            <p role="alert" className="notice error">
              Este roteiro aprovado não está disponível.
            </p>
          )}
          <Calendar
            month={month}
            posts={posts}
            campaigns={campaigns}
            creative={planningCreative}
          />
        </>
      ) : (
        <Panel icon={Bell} title="Atividade recente">
          {jobs.length ? (
            <ul className="record-list">
              {jobs.map((job) => (
                <li key={job.id}>
                  <div className="record-line">
                    <strong>
                      {job.status === "completed"
                        ? "Geração concluída"
                        : "Falha na geração"}
                    </strong>
                    <small>
                      {dateTimeFormat.format(new Date(job.updated_at))}
                    </small>
                  </div>
                  <p>{job.hook || "Vídeo " + job.id.slice(0, 8)}</p>
                  <Link className="text-link" href="/videos">
                    Ver fila de geração
                  </Link>
                </li>
              ))}
            </ul>
          ) : (
            <Empty icon={Bell} title="Tudo em dia">
              As atualizações de conclusão ou falha de vídeo aparecerão aqui.
            </Empty>
          )}
        </Panel>
      )}
    </>
  );
}
