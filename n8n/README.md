# Automações do ACLA no n8n

Dois fluxos, ambos com o prefixo **ACLA ·**:

| Fluxo | Quando | O que faz |
| --- | --- | --- |
| `ACLA · Lote diário (6h)` | Todo dia às 6h (São Paulo) | Chama `POST /api/automation/daily-batch`: gera um lote por produto com ficha pronta e põe as melhores variações (nota 8 ou mais) na fila do worker |
| `ACLA · Vídeos prontos (8h)` | Todo dia às 8h | Chama `GET /api/automation/ready`, manda cada vídeo pronto no Telegram (link de 24 h + legenda) e marca como avisado |

O n8n só agenda e avisa. Roteiro, revisão e regras de qualidade ficam no código do ACLA, onde têm teste automatizado.

## O que cada fluxo avisa no Telegram

- **Lote diário (6h):** um resumo por produto (quantas variações, quantas na fila, se usou IA e aprendizado, ou por que pulou). Se a chamada falhar depois de 2 tentativas, chega um alerta "⚠️ ACLA · Lote diário falhou" com o motivo.
- **Vídeos prontos (8h):** uma mensagem por vídeo, com link do MP4 válido por 24 h e a legenda. Se a busca falhar depois de 3 tentativas, chega o alerta. Vídeo cujo link não pôde ser gerado não é marcado como avisado e volta na próxima rodada.

O n8n limita a espera entre tentativas a 5 segundos.

## Isolamento dos seus outros projetos

- **Instância própria.** Use `deploy/docker-compose.acla.yml`. Ele sobe um n8n separado (projeto `acla`, volume `acla_n8n_data`, rede `acla`, porta `5679`), com banco e chave de criptografia próprios. Os fluxos de outros projetos nunca aparecem nem rodam ali.
- **Credenciais com nome próprio.** `ACLA · Automação` (Header Auth) e `ACLA · Telegram`. Não reutilize credenciais de outros projetos.
- **Segredo exclusivo.** As rotas `/api/automation/*` exigem `Authorization: Bearer <ACLA_AUTOMATION_SECRET>` e agem só na conta de `ACLA_OWNER_USER_ID`.
- **Se usar um n8n que já existe** em vez da instância própria: crie um projeto ou pasta "ACLA", importe só estes dois arquivos e mantenha o prefixo `ACLA ·` nos nomes.

## Configurar

1. Na Vercel (ambiente do app), defina:
   - `ACLA_AUTOMATION_SECRET`: gere com `openssl rand -hex 32` (mínimo de 32 caracteres);
   - `ACLA_OWNER_USER_ID`: o id do seu usuário no Supabase Auth;
   - `SUPABASE_SECRET_KEY`;
   - opcionais: `ACLA_DAILY_VARIANTS` (padrão 6), `ACLA_DAILY_RENDERS` (padrão 3) e `AI_GATEWAY_API_KEY`.
2. No servidor: `cd deploy && cp acla.env.example acla.env`, preencha e rode `docker compose --env-file acla.env -f docker-compose.acla.yml up -d --build`.
3. Abra o n8n do ACLA (`http://localhost:5679` por túnel SSH) e crie as credenciais:
   - **ACLA · Automação** (tipo *Header Auth*): nome `Authorization`, valor `Bearer <ACLA_AUTOMATION_SECRET>`;
   - **ACLA · Telegram** (tipo *Telegram API*): token do bot criado no @BotFather.
4. Importe `n8n/workflows/acla-lote-diario.json` e `n8n/workflows/acla-videos-prontos.json` e selecione as credenciais em cada nó HTTP e em cada nó do Telegram (o lote diário também usa o Telegram). Deixe o agendamento do lote diário desligado até aplicar a trava do banco.
5. Teste manualmente o `ACLA · Lote diário`. A resposta lista quantas variações foram geradas e quantas entraram na fila. Uma segunda execução no mesmo dia responde "lote de hoje já existe". A trava fica no banco (`daily_batch_runs`, migration `20261203201000_daily_batch_lock.sql`): mesmo com duas chamadas ao mesmo tempo, só uma gera o lote de cada produto. Se a geração falhar, a reserva é liberada; se a chamada morrer no meio, a reserva sem variações expira em 15 minutos.

Para gerar de novo no mesmo dia, chame a rota com `?force=1`.

## Testar contra um preview da Vercel

Os previews têm Vercel Authentication ligada: sem liberação, o n8n recebe 401 da Vercel antes de chegar ao app.

1. Na Vercel, em Settings > Deployment Protection, crie um segredo em **Protection Bypass for Automation**.
2. Ponha esse valor em `ACLA_VERCEL_BYPASS` no `acla.env` e `ACLA_BASE_URL` com a URL do preview; reinicie o n8n. Os nós HTTP mandam esse valor no cabeçalho `x-vercel-protection-bypass`; vazio, ele não tem efeito.
3. `ACLA_AUTOMATION_SECRET` precisa estar no ambiente **Preview** da Vercel, e o preview precisa ser recriado depois de adicioná-la: variáveis novas só valem para deploys feitos depois delas.
4. Rode o `ACLA · Lote diário` pelo "Rodar agora" duas vezes, e depois dispare duas chamadas ao mesmo tempo num dia sem lote. Em cada caso só uma chamada gera; a outra responde "lote de hoje já existe" e o total continua em 6 variações por produto. Só então ative o agendamento.
5. Para voltar à produção, troque `ACLA_BASE_URL` e esvazie `ACLA_VERCEL_BYPASS`.
