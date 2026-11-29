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
