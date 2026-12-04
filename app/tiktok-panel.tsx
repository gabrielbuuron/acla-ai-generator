import { Link2, RefreshCw, Unplug } from "lucide-react";
import type { database } from "@/lib/supabase";
import { tiktokConfig } from "@/lib/tiktok-shop";
import { SubmitButton } from "./submit-button";
import { disconnectTikTok, testTikTokConnection } from "./tiktok-actions";

type Database = NonNullable<Awaited<ReturnType<typeof database>>>;
type Connection = {
  username: string | null;
  display_name: string | null;
  granted_scopes: string[];
  access_expires_at: string;
  refresh_expires_at: string;
  last_checked_at: string | null;
  last_error: string | null;
  connected_at: string;
};

const when = new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short", timeZone: "America/Sao_Paulo" });

const messages: Record<string, { text: string; error?: boolean }> = {
  conectado: { text: "Conta de criador conectada. O ACLA leu o perfil pela API oficial da TikTok Shop." },
  "conectado-sem-perfil": {
    text: "Conta conectada, mas a leitura do perfil falhou. Confira se o app tem o escopo de informações de afiliado e use Testar conexão.",
    error: true,
  },
  ok: { text: "Conexão testada: perfil lido pela API oficial." },
  falha: { text: "O teste falhou. O motivo aparece abaixo.", error: true },
  vencida: { text: "A autorização venceu. Conecte a conta de novo.", error: true },
  desconectado: { text: "Conta desconectada. Os tokens foram apagados do ACLA. Para revogar também na TikTok, remova o app nas autorizações da conta." },
  "falha-desconectar": { text: "Não foi possível desconectar. Tente de novo.", error: true },
  configuracao: { text: "A integração ainda não foi configurada no servidor.", error: true },
  estado: { text: "A autorização expirou ou não começou neste navegador. Clique em Conectar de novo.", error: true },
  negado: { text: "A autorização foi cancelada na TikTok.", error: true },
  troca: { text: "A TikTok não aceitou o código de autorização. Tente conectar de novo.", error: true },
  tipo: { text: "A conta autorizada não é de criador. Entre com a conta de criador afiliado.", error: true },
  "outra-conta": { text: "Esta conta do TikTok já está ligada a outro usuário do ACLA.", error: true },
  gravar: { text: "A autorização deu certo, mas não consegui guardar a conexão. Tente de novo.", error: true },
};

export async function TikTokPanel({ db, query }: { db: Database; query?: string }) {
  const configured = Boolean(tiktokConfig());
  const { data, error } = await db
    .from("tiktok_connections")
    .select("username,display_name,granted_scopes,access_expires_at,refresh_expires_at,last_checked_at,last_error,connected_at")
    .maybeSingle();
  const connection = data as Connection | null;
  const message = query ? messages[query] : undefined;

  return (
    <section className="panel" id="tiktok">
      <header className="panel-head">
        <h2>
          <Link2 size={18} /> Conta TikTok Shop
        </h2>
        <span className={connection ? "pill ok" : "pill"}>{connection ? "Conectada" : "Não conectada"}</span>
      </header>
      {message && (
        <p className={message.error ? "notice error" : "notice"} role={message.error ? "alert" : "status"}>
          {message.text}
        </p>
      )}
      {error ? (
        <p className="form-hint">A tabela da conexão ainda não existe no banco. Aplique a migration da conta TikTok Shop.</p>
      ) : connection ? (
        <>
          <dl className="facts">
            <div>
              <dt>Criador</dt>
              <dd>{connection.username ? "@" + connection.username : connection.display_name || "perfil ainda não lido"}</dd>
            </div>
            <div>
              <dt>Acesso renovado até</dt>
              <dd>{when.format(new Date(connection.access_expires_at))}</dd>
            </div>
            <div>
              <dt>Autorização vale até</dt>
              <dd>{when.format(new Date(connection.refresh_expires_at))}</dd>
            </div>
            <div>
              <dt>Último teste</dt>
              <dd>{connection.last_checked_at ? when.format(new Date(connection.last_checked_at)) : "nunca"}</dd>
            </div>
            <div>
              <dt>Permissões</dt>
              <dd>{connection.granted_scopes.length ? connection.granted_scopes.join(", ") : "não informadas"}</dd>
            </div>
          </dl>
          {connection.last_error && <p className="notice error">Último erro: {connection.last_error}</p>}
          <div className="form-actions">
            <form action={testTikTokConnection}>
              <SubmitButton className="primary" pendingText="Testando…">
                <RefreshCw size={16} /> Testar conexão
              </SubmitButton>
            </form>
            <form action={disconnectTikTok}>
              <SubmitButton className="secondary" pendingText="Desconectando…">
                <Unplug size={16} /> Desconectar
              </SubmitButton>
            </form>
          </div>
        </>
      ) : configured ? (
        <>
          <p className="form-hint">
            Conecte a conta de criador afiliado para o ACLA ler os dados dela pela API oficial. Por enquanto a leitura é só do
            perfil; a publicação continua manual.
          </p>
          <a className="primary" href="/api/tiktok/connect">
            Conectar conta de criador
          </a>
        </>
      ) : (
        <p className="form-hint">
          Para conectar, configure no servidor a chave e o segredo do app da TikTok Shop (Partner Center) e a chave que
          cifra os tokens.
        </p>
      )}
    </section>
  );
}
