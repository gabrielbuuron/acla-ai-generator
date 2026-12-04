# ACLA AI Generator

Workspace para TikTok Shop com Next.js App Router, TypeScript, Tailwind CSS e Supabase. O Brasil é o mercado padrão das novas campanhas. Os demais mercados disponíveis vêm do catálogo ativo no Supabase.

## Executar localmente

Use Node.js 24 e instale com `npm ci`. Copie `.env.example` para `.env.local` e preencha:

| Variável | Valor |
| --- | --- |
| `NEXT_PUBLIC_SUPABASE_URL` | URL do projeto Supabase `bvgqinuxwwoczluyngoe` |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Chave publicável do mesmo projeto |
| `NEXT_PUBLIC_SITE_URL` | Origem do app, como `http://localhost:3000` |

Em Supabase Auth, permita a URL de confirmação `<origem>/auth/confirm`. Para confirmação de e-mail no servidor, configure o template de cadastro para apontar a `{{ .RedirectTo }}?token_hash={{ .TokenHash }}`. O callback também aceita um código PKCE quando o navegador tem o verificador. Em produção, configure a URL do ambiente Vercel no Supabase e as mesmas três variáveis no projeto Vercel.

```bash
npm run dev
npm test
npm run typecheck
npm run build
```

## Banco e integrações

A migration `20261123015923_acla_workspace.sql` foi aplicada ao projeto existente. Ela depende das três migrations já registradas no projeto e reutiliza `products`, `campaigns`, `markets` e `video_jobs`. Produtos são arquivados de forma reversível para preservar os registros relacionados.

- **TikTok Shop** — Um serviço autorizado precisa importar métricas diárias reais para `tiktok_shop_daily_metrics` por usuário, mercado, moeda e dia. O painel consolida os últimos 30 dias de Brasil/BRL e mantém os estados vazios até receber registros. A credencial da integração deve ficar no servidor.
- **Publicação** — O calendário guarda planejamento, edição e cancelamento em horário de Brasília. A publicação é manual até existir integração de publicação aprovada.
- **Vídeos** — O estúdio grava pedidos em `video_jobs`. Um worker com provedor de geração precisa consumir a fila, registrar o progresso, o artefato ou a falha e manter `updated_at` atualizado. A central de notificações mostra os jobs do usuário que chegaram a um estado final. A entrega e o download de arquivos gerados dependem do worker e da configuração do armazenamento.
- **PWA** — O manifesto e os ícones permitem instalação em navegadores compatíveis. O service worker em produção oferece uma página offline sem armazenar dados autenticados.

O dashboard pode ser visitado sem autenticação e exibe os estados vazios de uma sessão sem dados. Catálogo, campanhas, calendário, notificações e estúdio exigem sessão.

### Formatos de roteiro

No Estúdio, selecione um produto, a campanha opcional, o formato (Unboxing, Problema → solução ou POV) e a duração. Preencha os campos vazios com o roteiro base e personalize as duas aberturas, as cenas e o CTA. O item pode ser salvo como rascunho ou marcado como em revisão. A migration `20261123161222_creative_drafts.sql` guarda os roteiros por usuário. O fluxo de renderização continua na fila de jobs.

Abra um item em revisão para escolher a abertura e aprovar a versão salva. Em seguida, use **Planejar post**. A migration `20261123162201_creative_publication.sql` registra na agenda uma cópia do roteiro aprovado. Depois da publicação manual, registre no calendário o endereço completo do vídeo TikTok.

A migration `20261123165800_creative_formats.sql` registra o formato nos roteiros e nas novas cópias enviadas ao calendário.

### Piloto de cena por IA

O Estúdio conecta uma foto a uma cena Kling 2.6 Pro de 5 segundos, sem áudio, na fila da fal. Para ativar, configure no servidor `FAL_KEY`, `SUPABASE_SECRET_KEY` do projeto existente e `AI_VIDEO_ENABLED_EMAILS` (e-mails confirmados, separados por vírgula). Na Vercel, preencha as três no ambiente Preview e gere novo deploy. A migration `20261123172801_fal_video_jobs.sql` controla as escritas dos jobs do provedor, e os jobs manuais usam o fluxo anterior.

A ação de gerar envia a foto à fal e pode consumir créditos. Use uma foto JPG, PNG ou WebP, em orientação vertical, de até 2 MB. Use **Consultar provedor** na fila para buscar o estado e o resultado. Os arquivos são acessíveis pelo link emitido pela fal, sujeito à retenção do provedor. A geração cria uma cena de apoio para revisão, sem publicar no TikTok. Se o pedido ficar sem confirmação, confira a fila da fal antes de enviá-lo novamente.

### Teste automatizado da fila de vídeo

Instale o Chromium de teste com `npx playwright install chromium` e rode `npm run test:e2e`. Em Linux, você também pode indicar um Chromium existente pela variável `ACLA_E2E_CHROMIUM`. O teste usa uma foto de exemplo, um Supabase local simulado e respostas simuladas da fal. Ele verifica login, upload, fila e link do resultado. Não precisa de chaves, não envia fotos a terceiros e não consome créditos.

### Montagem de criativos

No Estúdio, **Montar criativo de 15 segundos** combina três fotos ou clipes locais. A abertura ocupa 0–3 s, a demonstração 3–10 s e o fechamento 10–15 s. A narração é opcional e vem de um arquivo de áudio enviado pelo operador. O navegador faz os cortes e a exportação, sem transferir os arquivos para a fal. A saída da montagem é MP4 com H.264 e, se houver narração, AAC. Quando o navegador grava em WebM ou usa Opus para a narração, o Estúdio carrega o FFmpeg WebAssembly da própria aplicação e converte o arquivo localmente. O primeiro uso do conversor baixa cerca de 31 MB. Se o dispositivo falhar na conversão, a gravação original continua disponível para download.

O núcleo FFmpeg WebAssembly é disponibilizado separadamente no navegador sob GPL-2.0-or-later. O [código-fonte e as instruções de compilação](https://github.com/ffmpegwasm/ffmpeg.wasm/tree/v0.12.10) estão no projeto upstream.

## Fábrica de criativos

Em **Fábrica de criativos** (`/criativos`), cada produto tem três etapas:

1. **Ficha de venda.** Dor, benefício principal e prova são obrigatórios. Os roteiros usam só o que está na ficha.
2. **Biblioteca de clipes.** Os vídeos e fotos do produto vão direto para o bucket privado `acla-media`, com etiquetas (produto, unboxing, uso, resultado etc.). O worker escolhe os clipes pelas etiquetas de cada cena. O gancho precisa de vídeo.
3. **Lote.** Gera de 6 a 20 variações cobrindo ângulos (dor, resultado, curiosidade, prova, oferta, objeção), formatos (unboxing, problema → solução, review pessoal, tutorial) e durações (15 s, 30 s).

Cada variação passa por um revisor automático (`lib/factory/review.ts`) que dá nota de 0 a 10. Ele confere:

- gancho específico e curto;
- produto visível nos primeiros 3 s;
- benefício concreto;
- prova;
- chamada para o carrinho;
- textos curtos e completos;
- ritmo de cortes;
- ausência de promessas proibidas. Uma promessa proibida bloqueia a variação.

Só variações com nota 8 ou mais podem ir para renderização. O banco também impõe essa regra (`supabase/migrations/20261203191446_creative_factory.sql`).

Com `AI_GATEWAY_API_KEY` configurada, os roteiros são escritos por IA pelo Vercel AI Gateway (modelo em `ACLA_AI_MODEL`, padrão `anthropic/claude-sonnet-5.5`). Se a nota ficar abaixo de 8, o roteiro é reescrito uma vez com as correções do revisor. Sem a chave, o ACLA usa os modelos de roteiro próprios, que passam pelo mesmo revisor.

### Worker de renderização

`worker/` consome a fila (`acla_claim_render`), monta o vídeo com ffmpeg e passa o resultado pelo portão de qualidade antes de liberar o download. A montagem inclui:

- corte por cena;
- zoom lento nas fotos;
- legenda centralizada, uma caixa por linha;
- chamada final em destaque.

O portão confere H.264, AAC, formato 720×1280, duração, 30 fps, movimento nos 3 primeiros segundos e gancho filmado em vídeo. O arquivo aprovado vai para o bucket privado `acla-renders`.

```bash
npm run worker                                       # local, com SUPABASE_URL e SUPABASE_SECRET_KEY
docker build -f worker/Dockerfile -t acla-render-worker .
```

Um vídeo de 15 s leva cerca de 5 s para renderizar. O worker recupera renderizações abandonadas há mais de 20 minutos (até 3 tentativas) e, ao receber SIGTERM, termina o vídeo atual antes de sair.

### Automação

Veja `n8n/README.md`: um lote diário às 6h e o aviso de vídeos prontos às 8h no Telegram. Os fluxos rodam numa instância própria do n8n (`deploy/docker-compose.acla.yml`), separada de outros projetos.

### Uso pessoal

O cadastro de contas novas fica fechado, a menos que `ACLA_ALLOW_SIGNUP=true`. As campanhas são sempre do Brasil, em reais.

## Conta TikTok Shop (criador afiliado)

O painel **Conta TikTok Shop**, no topo da Fábrica, liga a conta de criador afiliado ao ACLA pela API oficial da TikTok Shop. Por enquanto ele só lê o perfil, como prova de que a conexão funciona. A publicação continua manual, e as métricas por vídeo continuam vindo do CSV.

Como funciona:

- "Conectar conta de criador" abre a autorização de criador da TikTok (`shop.tiktok.com/alliance/creator/auth`). O `state` fica num cookie de 10 minutos e precisa voltar igual no retorno.
- O retorno (`/api/tiktok/callback`) troca o código por tokens (`auth.tiktok-shops.com/api/v2/token/get`), recusa conta que não seja de criador (`user_type` 1) e lê o perfil (`GET /affiliate_creator/202508/profiles`, escopo `creator.affiliate.info`), com chamada assinada em HMAC-SHA256.
- Os tokens ficam em `tiktok_connections`, cifrados com AES-256-GCM pela chave `ACLA_TOKEN_KEY`, que fica fora do banco. O navegador e o próprio usuário só leem o status da conexão.
- "Testar conexão" renova o token quando falta menos de um dia para vencer e lê o perfil de novo. "Desconectar" apaga a conexão e os tokens do ACLA.

Para ativar:

1. No Partner Center, crie ou abra o app do ACLA do tipo criador/afiliado e habilite o escopo de informações de afiliado. A TikTok precisa liberar o app para autorização de criador.
2. Cadastre a URL de retorno `https://<endereço do app>/api/tiktok/callback`.
3. Na Vercel, defina `TIKTOK_SHOP_APP_KEY`, `TIKTOK_SHOP_APP_SECRET` e `ACLA_TOKEN_KEY` (gerada com `openssl rand -hex 32`), além de `SUPABASE_SECRET_KEY`.
4. Aplique a migration `supabase/migrations/20261203202000_tiktok_connection.sql`.

## Aprendizado por variação

Em **Fábrica de criativos**, o ciclo "posta, mede, aprende" tem quatro passos:

1. **Registrar a publicação.** Cada vídeo pronto tem um campo para colar o link do TikTok. O link fica preso à variação, e o banco guarda o ID do vídeo (`tiktok_video_id`), que não pode se repetir.
2. **Importar métricas.** Em **Resultados e aprendizado**, envie o CSV exportado do Seller Center ou do TikTok Studio. O importador (`lib/factory/metrics.ts`):
   - reconhece colunas em português ou inglês: ID ou link do vídeo, data, visualizações, cliques no produto, pedidos e GMV;
   - detecta o separador (vírgula, ponto e vírgula ou tab) pela linha de cabeçalho, não pela primeira linha, então títulos antes do cabeçalho não atrapalham;
   - aceita números no formato brasileiro ou americano;
   - trata linhas com data como valores diários (somam). Sem coluna de data, considera o total acumulado do vídeo, e vale o mais recente;
   - grava pela função `acla_import_variant_metrics`, que mescla os dados: coluna ausente ou célula vazia preserva o que já estava gravado, e um zero escrito na planilha grava 0. Assim, importar visualizações numa planilha e pedidos em outra não zera nada.
3. **Painel.** Mostra views, pedidos, pedidos por mil views e GMV por ângulo e por formato. Cada vídeo publicado mostra os próprios números.
4. **Próximo lote** (`lib/factory/learning.ts`). Quando alguma combinação de ângulo e formato já vendeu:
   - cerca de 70% das vagas repetem as combinações que venderam, escolhidas por amostragem de Thompson sobre a taxa de pedidos por mil views, com no máximo 3 por lote;
   - o restante testa as combinações com menos dados;
   - o lote manual e o lote diário do n8n usam a mesma regra. Combinação com visualizações e nenhum pedido não volta.

A migration `supabase/migrations/20261203193536_variant_learning.sql` cria os campos de publicação e a tabela `variant_metrics`, com RLS por dono. Só aceita métricas de variações publicadas.

A migration `supabase/migrations/20261203201000_daily_batch_lock.sql` cria a trava do lote diário (`daily_batch_runs` e `acla_claim_daily_batch`), usada só pela automação: um lote por produto por dia, mesmo com chamadas simultâneas. O código da rota depende dela; aplique a migration antes de usar o lote diário.

### CI

`.github/workflows/ci.yml` roda a cada PR e a cada push em `claude/**` e `codex/**`:

- typecheck;
- testes, incluindo a renderização real com ffmpeg;
- build;
- testes ponta a ponta com Chromium;
- `docker build` do worker, com conferência de ffmpeg/drawtext e da fonte.
