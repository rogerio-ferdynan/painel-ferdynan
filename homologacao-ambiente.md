# OMNI LEGACY — Ambiente de homologação independente

**Data:** 10/12/2026
**Escopo:** somente leitura do código + preparação de arquivos. Nada foi executado,
alterado, publicado ou mergeado. Nenhuma credencial foi criada, lida ou tocada.
**Repo:** `rogerio-ferdynan/painel-ferdynan`, branch `omni/governance-foundation`,
PR nº 2, HEAD `1be4055` (clone de leitura em `~/workspace/omni-legacy/painel-clone/`).
**Produção (intocada):** https://painel.rogerioferdynan.com — Netlify (domínio + proxy)
→ Worker `https://painel-ferdynan-omni-231026.goldenwhale131.chatgpt.site` → D1 de produção.
**Prévia atual:** `deploy-preview-2--painel-ferdynan.netlify.app` mostra
"Homologação indisponível" — comportamento correto do fail-closed do PR nº 2.

## 1. O que o código real mostra (levantamento)

### 1.1 Onde a decisão produção vs. prévia acontece

**Só no build da Netlify — não dentro do Worker.**

- `netlify.toml`: só define `command = "node scripts/build-netlify.mjs"` e
  `publish = "netlify-public"`. Nenhuma regra de redirect fixa.
  ("All routing is generated for the explicit build context; no global proxy.")
- `scripts/build-netlify.mjs` lê `process.env.CONTEXT` (variável que a própria
  Netlify define: `production`, `deploy-preview` ou `branch-deploy`):
  - `CONTEXT === 'production'` → gera `index.html` (login real), `_redirects`
    com `/* → https://painel-ferdynan-omni-231026.goldenwhale131.chatgpt.site/:splat 200!`
    e publica `/aline` (página pública).
  - Qualquer outro valor → gera página estática "Homologação indisponível",
    `_redirects` com `/* /index.html 503!`, `_headers` com `no-store`,
    `noindex, nofollow` e CSP `default-src 'none'`, e apaga `/aline`.
    Nenhum asset do painel, nenhum login, nenhum segredo vai para o preview.
- `worker/index.mjs` **distingue produção de homologação** desde o patch
  v3 (aplicado ao código da branch). A função `isStaging(env)` é verdadeira
  quando `ALLOW_NETLIFY_PREVIEWS === 'true'` ou `STAGING_ORIGINS` está
  definido. Em staging, as duas origens de produção são **rejeitadas
  explicitamente antes de qualquer outra regra**, mesmo que apareçam em
  `STAGING_ORIGINS`; só passam a origem do próprio Worker, as prévias
  `deploy-preview-<n>--painel-ferdynan.netlify.app` e origens de staging
  listadas. Em produção o comportamento não mudou.
- `sameOrigin()` no Worker: em produção aceita a origem da própria URL,
  `https://painel.rogerioferdynan.com` e `https://painel-ferdynan.netlify.app`;
  em staging segue a regra acima. A origem de um deploy preview é aceita
  **somente** no Worker de staging (ver §3.3).

### 1.2 Como o Worker de produção é publicado hoje

- **Não há `wrangler.toml` / `wrangler.jsonc` no repositório.** O deploy do
  Worker é feito pela hospedagem Sites (OpenAI): `.openai/hosting.json`
  (`project_id: appgprj_6adb0e2baa8c8191ac6962f2ebe68a9f`, `d1: "DB"`).
  `scripts/build-cloud.mjs` empacota `web/` + `worker/` em
  `dist/server/index.js` (assets embutidos, `ASSETS` inline) — esse bundle é
  o que roda no servidor.
- README: "mudar apenas o GitHub não publica automaticamente um novo Worker
  no Sites" — ou seja, publicar Worker novo é ação fora do repo, na conta do dono.
- Segredos do servidor de produção (nomes apenas, valores nunca vistos):
  `PANEL_PASSWORD_HASH`, `PANEL_PASSWORD_SALT`, `GCAL_TOKEN_KEY`,
  `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` (estes dois últimos opcionais,
  podem vir do formulário do painel). Binding D1: `DB`.
- Google Agenda: o OAuth tem a URI de retorno fixa
  `https://painel.rogerioferdynan.com/api/calendar/oauth/callback` (README).
  Homologação **não deve** conectar a conta Google real — ver §3.5.

### 1.3 Banco (D1) — migrações existentes

`drizzle/` (ordem do `_journal.json`):

| Arquivo | Tabelas |
|---|---|
| `0000_panel_cloud.sql` | `panel_state`, `panel_sessions`, `panel_login_attempts` |
| `0001_google_calendar.sql` | `panel_google_config`, `panel_google_tokens`, `panel_google_oauth` |
| `0002_catalog.sql` | `panel_catalog_snapshots`, `panel_catalog_active`, `panel_catalog_nodes`, `panel_catalog_links` |
| `0003_daily.sql` | `panel_daily_snapshots` |

Total: 11 tabelas `panel_*` (confirmado por `scripts/test-d1-recovery.mjs`,
que já usa Wrangler local com `--local` e dados fictícios).
`/api/daily` (núcleo 08, `worker/daily.mjs`) lê/escreve `panel_daily_snapshots`
(id `latest`); `scripts/sync-daily.mjs` envia o instantâneo com o cookie de
sessão (`PANEL_SESSION`) e aceita `--url` — funciona contra homologação sem
mudança de código.

**Lacuna encontrada e corrigida:** `scripts/preview.mjs` (prévia local isolada, SQLite em
memória, senha `preview-only`) carregava só `0000`–`0002` — **faltava o
`0003_daily.sql`**, então `/api/daily` falhava na prévia local. O código da
branch já inclui a correção (patch v3 aplicado).

### 1.4 CI atual

`.github/workflows/omni-validation.yml`, job `validate`: roda
`build-cloud.mjs`, todos os `test-*.mjs` (inclui `test-daily.mjs`,
`test-netlify-routing.mjs`) e `build-netlify.mjs`. Job
`isolated-recovery-and-browser`: instala `wrangler@4.168.0` + Playwright e
roda `test-d1-recovery.mjs` e `test-dashboard-browser.mjs`. Job
`staging-patch-validation`: comprova com `git apply --check --reverse`
que o patch v3 está incorporado ao código da branch e roda a suíte
completa, incluindo `test-staging-isolation.mjs` e
`test-setup-staging.mjs`. Nenhum job toca
produção nem precisa de credencial.

### 1.5 O que foi verificado que NÃO existe neste ambiente

- CLIs `wrangler` e `netlify`: **não instaladas** (`which` não retorna nada;
  só `gh` existe).
- Variáveis de ambiente `CLOUDFLARE_*`, `NETLIFY_*`, `WRANGLER_*`: **nenhuma**.
- Arquivos `~/.wrangler/`, `~/.netlify/`, `~/.config/gh`: **inexistentes**.
- Nenhum token, API key ou senha foi encontrado, lido ou exposto em lugar algum.
  (Verificação feita só por nome/caminho, nunca por valor.)

## 2. Desenho da homologação independente

```
┌─ GitHub ─────────────────────────────┐
│ branch omni/governance-foundation    │
│ PR nº 2 (+ patch de homologação)     │
└──────┬───────────────────┬───────────┘
       │                   │
       ▼                   ▼
┌─ Netlify ─────────┐  ┌─ Cloudflare (conta do Rogério) ───────┐
│ CONTEXT=production│  │ Worker PROD (Sites, já existe)        │
│  /* → Worker PROD │  │  D1 PROD · segredos PROD              │
│                   │  └───────────────────────────────────────┘
│ CONTEXT=deploy-   │  ┌─ Worker STAGING (novo) ───────────────┐
│ preview           │  │ painel-ferdynan-staging.<sub>.workers.dev
│  /* → Worker      │  │  D1 STAGING (novo, vazio + seed fictício)
│  STAGING *        │  │  segredos STAGING (senha própria)     │
│  (só se          │  │  ALLOW_NETLIFY_PREVIEWS=true          │
│  STAGING_WORKER_  │  │  sem Google Agenda conectado          │
│  URL estiver      │  └───────────────────────────────────────┘
│  definida; senão  │
│  continua 503)    │
└───────────────────┘
* STAGING_WORKER_URL é variável de ambiente da Netlify com escopo
  "Deploy Previews" (nunca produção).
```

### Princípios (não negociáveis)

1. **Separação total:** outro Worker, outro D1, outra senha, outros segredos.
   Nada de produção é copiado, exportado ou restaurado em homologação.
2. **Fail-closed preservado:** sem `STAGING_WORKER_URL` a prévia continua
   exibindo "Homologação indisponível" (503). O build rejeita a URL de
   produção como valor de staging (trava no código do patch).
3. **Produção intocada:** o caminho `CONTEXT === 'production'` não muda
   (mesmas 5 regras, mesmo destino). A variável de staging tem escopo só de
   preview na Netlify, então não pode vazar para produção.
4. **Dados fictícios apenas:** seed gerado por `scripts/seed-staging.mjs`
   (nomes, valores e datas inventados, marcados como fictícios). Nenhum dado
   real, nenhum CPF, nenhum e-mail real, nenhum token.
5. **Sessões independentes:** o cookie `__Host-ferdynan_session` é por host;
   a sessão da prévia vive só no D1 de staging e expira em 12 h como em produção.
6. **Google Agenda bloqueado em staging por desenho:** toda rota
   `/api/calendar/*` devolve 503 explícito **antes** de qualquer
   autenticação, OAuth ou redirecionamento — o código nunca alcança
   `worker/calendar.mjs` em staging, e isso independe de segredos
   configurados ou não. A agenda própria (sem Google) funciona
   normalmente para testes.

## 3. O que precisa ser criado (e onde)

### 3.1 Cloudflare — conta do Rogério (painel dash.cloudflare.com)

| # | O quê | Como | Observação |
|---|---|---|---|
| 1 | Banco D1 `painel-ferdynan-staging-db` | `wrangler d1 create painel-ferdynan-staging-db` ou Dashboard → Workers & Pages → D1 → Create | Anotar o `database_id` gerado (UUID) e colar em `wrangler.staging.jsonc` no lugar de `COLOCAR_DATABASE_ID_AQUI` |
| 2 | Worker `painel-ferdynan-staging` | `wrangler deploy --config wrangler.staging.jsonc` (após o patch aplicado e o build) ou criado no Dashboard e depois deploy via CLI | Nome exato `painel-ferdynan-staging`; URL final `https://painel-ferdynan-staging.<subdomínio>.workers.dev` |
| 3 | Migrações 0000–0003 no D1 de staging | `wrangler d1 migrations apply painel-ferdynan-staging-db --config wrangler.staging.jsonc` (ou `d1 execute --file` por arquivo, na ordem) | Ver §4, passo 5. Só no banco de staging |
| 4 | Seed fictício | `wrangler d1 execute painel-ferdynan-staging-db --config wrangler.staging.jsonc --file seed-staging.sql` (arquivo gerado por `scripts/seed-staging.mjs`) | Nunca rodar contra o D1 de produção |
| 5 | Segredo `PANEL_PASSWORD_SALT` (staging) | `wrangler secret put PANEL_PASSWORD_SALT --config wrangler.staging.jsonc` (ou Dashboard → Worker → Settings → Variables and Secrets) | Valor novo, gerado na hora — ver §4, passo 6. **Diferente do de produção** |
| 6 | Segredo `PANEL_PASSWORD_HASH` (staging) | Idem, com o hash PBKDF2 da senha de staging | Gerado por `scripts/gen-staging-password.mjs`; a senha em si só existe na cabeça/gerenciador do Rogério |
| 7 | Variável `ALLOW_NETLIFY_PREVIEWS` = `true` | Dashboard do Worker staging ou `wrangler.jsonc` (`vars`) | **Só no Worker de staging.** Nunca em produção |

`GCAL_TOKEN_KEY`, `GOOGLE_CLIENT_ID` e `GOOGLE_CLIENT_SECRET`: **não criar
em staging** (calendário fica desligado por desenho). Se um dia for preciso
testar o OAuth, usar um projeto Google de teste, com URI de retorno da prévia,
nunca a conta `contato@rogerioferdynan.com`.

### 3.2 Netlify — site painel-ferdynan (app.netlify.com)

| # | O quê | Onde | Observação |
|---|---|---|---|
| 1 | Variável `STAGING_WORKER_URL` | Site settings → Environment variables → Add a variable | Valor: a URL `https://...workers.dev` do Worker de staging, **só após o passo 4a** (URL exata fixada no código + CI verde). **Scope: Deploy Previews** (marcar só esse escopo; se houver opção de branch deploy, pode incluir). **Nunca** escopo Production |
| 2 | Conferir branch de produção | Site settings → Build & deploy → Production branch | Deve ser `main`; `CONTEXT` não pode estar sobrescrito nas variáveis do site (o fail-closed derrubaria a produção com 503 se estivesse) |

Nada mais muda na Netlify: o mesmo build (`node scripts/build-netlify.mjs`)
passa a gerar, em preview, o proxy para o Worker de staging quando a variável
existe — e continua bloqueando quando ela não existe.

### 3.3 Código — patch `homologacao/staging.patch` (aplicado ao código da branch)

O patch v3 **já está aplicado ao código da branch** `omni/governance-foundation`
(PR nº 2) — não aplicar de novo. O job `staging-patch-validation` comprova
isso a cada run. O patch faz 4 mudanças:

1. **`scripts/build-netlify.mjs`** — novo ramo `staging`:
   - Condição: `CONTEXT` é `deploy-preview` ou `branch-deploy` **e**
     `STAGING_WORKER_URL` está definida **e não é a URL de produção**.
   - A allowlist aceita hoje qualquer subdomínio de um único rótulo após
     `painel-ferdynan-staging.`; a URL exata do Worker autorizado será
     fixada no código no passo 4a, após o deploy, com CI verde antes de
     configurar a variável na Netlify.
   - Gera `index.html` (login real), `_redirects` com as mesmas regras de
     produção mas apontando para o Worker de staging, publica `/aline`, e
     gera `_headers` com `no-store` + `noindex, nofollow` (prévia não é indexada).
   - Sem a variável, ou com a URL de produção nela, cai no bloqueio atual (503).
   - Produção: zero mudança.
2. **`worker/index.mjs` — `sameOrigin()` separada por ambiente**
   (patch v3, já no código da branch): em staging, as origens de produção
   (`https://painel.rogerioferdynan.com` e `https://painel-ferdynan.netlify.app`)
   são rejeitadas explicitamente antes de qualquer outra regra — mesmo que
   apareçam em `env.STAGING_ORIGINS`. Só passam a origem do próprio Worker,
   as prévias `deploy-preview-<n>--painel-ferdynan.netlify.app` (somente
   quando `env.ALLOW_NETLIFY_PREVIEWS === 'true'`) e origens de staging
   listadas em `env.STAGING_ORIGINS`. Em produção o comportamento é
   idêntico ao anterior — nada muda.
   **Google Agenda em staging:** toda rota `/api/calendar/*` devolve 503
   explícito antes de autenticação, OAuth ou redirecionamento; o código
   nunca alcança `worker/calendar.mjs`. Não basta ausência de segredos.
3. **`scripts/preview.mjs`**: inclui `drizzle/0003_daily.sql` (corrige a lacuna
   do §1.3; prévia local passa a ter `panel_daily_snapshots`).
4. **`scripts/test-netlify-routing.mjs`**: novos casos — preview com
   `STAGING_WORKER_URL` definida gera proxy para staging e página de login;
   preview sem a variável continua 503; preview com a URL de produção na
   variável continua 503 (trava anti-confusão). A CI roda esse teste no
   job `validate` e no job novo `staging-patch-validation`, que ainda
   comprova com `git apply --check --reverse` que o patch v3 está
   incorporado ao código da branch.

### 3.4 Arquivos novos preparados em `~/workspace/omni-legacy/homologacao/`

| Arquivo | Para quê |
|---|---|
| `staging.patch` | Registro auditado das mudanças de staging do §3.3 (build Netlify com allowlist estrita, `sameOrigin` separada por ambiente + bloqueio de Agenda, prévia local, testes). **Já aplicado ao código da branch** — não aplicar de novo. O job `staging-patch-validation` comprova com `git apply --check --reverse` que o conteúdo está incorporado |
| `wrangler.staging.jsonc` | Config do Worker de staging: `name`, `main: dist/server/index.js`, `compatibility_date`, binding D1 `DB` → `painel-ferdynan-staging-db` (com placeholder de `database_id`), `vars: ALLOW_NETLIFY_PREVIEWS: "true"`. **Não vai para o repo público com o ID real?** Vai — `database_id` não é segredo, mas só preencher depois de criar o D1. Os segredos nunca entram aqui |
| `scripts/seed-staging.mjs` | Gera `seed-staging.sql` com dados 100% fictícios (estado do painel + 1 snapshot diário válido). Roda com Node 24, sem rede, sem credencial |
| `scripts/gen-staging-password.mjs` | Lê a senha de staging do stdin (oculto), gera `salt` + `hash` PBKDF2 (100 000 iterações, SHA-256, 32 bytes — mesmo formato do Worker) e imprime os dois valores para colar como segredos. Não grava nada em disco |
| `scripts/setup-staging.sh` | Roteiro executável (com pausas e conferências) dos comandos `wrangler`: criar D1, build, deploy, migrar, seed, conferir. Todos os valores que só o dono tem são placeholders/argumentos |
| `README.md` | Como usar cada arquivo, ordem de aplicação e o que conferir |

### 3.5 O que fica de fora de propósito

- **Google Agenda em staging:** desligado (§2, princípio 6). Ligar exigiria
  cliente OAuth de teste + URI de retorno da prévia; não é necessário para
  homologar painel, CRM, daily e catálogo.
- **`/aline` em staging:** publicado (conteúdo público e estático, sem dados
  do painel), igual à produção.
- **Domínio próprio para staging:** não previsto nesta fase; a prévia usa a
  URL `deploy-preview-2--painel-ferdynan.netlify.app` (e as dos próximos PRs).
  Um subdomínio próprio (ex.: `homologacao.painel.rogerioferdynan.com`) pode
  ser adicionado depois, bastando incluí-lo em `STAGING_ORIGINS`.

## 4. Passos numerados (ordem de execução)

> Pré-requisitos da máquina de quem executa: Node.js 24+ e Wrangler
> (`npm install -g wrangler` ou `npx wrangler`), login feito
> (`wrangler login` — abre o navegador para autorizar a conta Cloudflare do
> Rogério), e acesso ao site na Netlify. Nada disso existe neste ambiente.

1. **Conferir que o patch v3 já está incorporado ao código da branch**
   `omni/governance-foundation`:
   `git apply --check --reverse --ignore-whitespace homologacao/staging.patch`
   (a partir da raiz do repo) — deve passar sem erro; é a prova de que o
   conteúdo do patch está no código. Depois rodar a suíte local:
   `node scripts/build-cloud.mjs && node scripts/test-cloud.mjs &&
   node scripts/test-daily.mjs && node scripts/test-netlify-routing.mjs &&
   node scripts/build-netlify.mjs`.
   O `test-netlify-routing.mjs` já cobre os casos de staging. **Não aplicar
   o patch de novo** — ele já está no código.
2. **Criar o D1 de staging:** `wrangler d1 create painel-ferdynan-staging-db`
   e copiar o `database_id` para `wrangler.staging.jsonc`
   (copiar o arquivo para a raiz do repo como `wrangler.staging.jsonc`).
3. **Gerar a senha de staging** (senha nova, diferente da de produção):
   `node scripts/gen-staging-password.mjs` — digitar a senha quando pedido;
   guardar a senha no gerenciador de senhas e anotar `salt` e `hash`
   impressos (eles vão para o passo 6; nada é salvo em arquivo).
4. **Build + deploy do Worker de staging:**
   `node scripts/build-cloud.mjs` e depois
   `wrangler deploy --config wrangler.staging.jsonc`.
   Anotar a URL `https://painel-ferdynan-staging.<subdomínio>.workers.dev`.
4a. **Fixar a URL exata do Worker autorizado** (endurecimento): a allowlist
   de `STAGING_WORKER_URL` em `scripts/build-netlify.mjs` aceita hoje
   qualquer subdomínio de um único rótulo após `painel-ferdynan-staging.`.
   Com a URL do passo 4 em mãos, trocar a expressão por uma comparação com
   o endereço exato, commitar na branch e aguardar a CI verde **antes** de
   configurar a variável na Netlify (passo 8). Até lá, nenhum valor é
   aceito como definitivo — a prévia segue bloqueada por desenho.
5. **Aplicar as migrações no D1 de staging, na ordem:**
   `wrangler d1 migrations apply painel-ferdynan-staging-db --config wrangler.staging.jsonc`
   (ou `d1 execute --file drizzle/0000_panel_cloud.sql` … `0003_daily.sql`).
   Conferir: `wrangler d1 execute painel-ferdynan-staging-db --config wrangler.staging.jsonc --command "SELECT name FROM sqlite_schema WHERE type='table' AND name LIKE 'panel_%' ORDER BY name;"`
   — devem aparecer as 11 tabelas.
6. **Definir os segredos no Worker de staging:**
   `wrangler secret put PANEL_PASSWORD_SALT --config wrangler.staging.jsonc`
   e `wrangler secret put PANEL_PASSWORD_HASH --config wrangler.staging.jsonc`,
   colando os valores do passo 3. (Ou no Dashboard do Worker → Settings →
   Variables and Secrets.) Conferir só os **nomes** depois.
7. **Gerar e aplicar o seed fictício:**
   `node scripts/seed-staging.mjs > seed-staging.sql` e
   `wrangler d1 execute painel-ferdynan-staging-db --config wrangler.staging.jsonc --file seed-staging.sql`.
   Conferir que só há dados fictícios (`SELECT id FROM panel_state;` → `main`,
   com texto marcado como fictício).
8. **Ligar a prévia ao staging na Netlify:** criar `STAGING_WORKER_URL`
   (escopo **Deploy Previews**) com a URL do passo 4 — ver §3.2.
9. **Verificar a prévia:** abrir `deploy-preview-2--painel-ferdynan.netlify.app`
   (ou a prévia do PR atual). Esperado: página de login (não mais
   "Homologação indisponível"). Entrar com a **senha de staging**; confirmar
   que aparecem só os dados fictícios do seed; abrir a aba da Central
   (núcleo 08) e confirmar o snapshot fictício; testar logout.
10. **Verificar que produção não mudou:** abrir https://painel.rogerioferdynan.com,
    entrar com a senha de produção, confirmar os dados reais intactos.
    Se a produção mostrar 503, a causa é `CONTEXT` errado na Netlify —
    conferir branch de produção (`main`) e remover qualquer sobrescrita de
    `CONTEXT` nas variáveis do site.
11. **Fumaça de `sync-daily` contra staging (opcional):**
    `node scripts/sync-daily.mjs --file <snapshot-ficticio>.json --url https://deploy-preview-2--painel-ferdynan.netlify.app`
    com `PANEL_SESSION` obtido do login na prévia. Só snapshots fictícios.
12. **Limpeza:** apagar o clone de leitura `~/workspace/omni-legacy/painel-clone/`
    após o patch aplicado, para não deixar cópia solta do repo.

## 5. O que é impossível fazer daqui (e a ação exata do dono)

| Impossível daqui | Por quê | Ação exata do Rogério |
|---|---|---|
| Criar o D1 de staging | Sem login Cloudflare / token; `wrangler` nem instalado | No terminal dele: `wrangler login` (autoriza a conta Cloudflare no navegador) e `wrangler d1 create painel-ferdynan-staging-db` |
| Fazer deploy do Worker de staging | Sem conta Cloudflare conectada | Depois do passo acima: `node scripts/build-cloud.mjs` + `wrangler deploy --config wrangler.staging.jsonc` na raiz do repo (branch do PR nº 2, com o patch aplicado) |
| Definir `PANEL_PASSWORD_HASH` / `PANEL_PASSWORD_SALT` de staging | Segredos só podem ser criados por quem tem a senha; não há acesso ao Dashboard Cloudflare | Gerar com `node scripts/gen-staging-password.mjs` (senha nova, só ele sabe) e `wrangler secret put ...` para cada um, ou colar no Dashboard do Worker de staging → Settings → Variables and Secrets |
| Criar `STAGING_WORKER_URL` na Netlify | Sem acesso à conta Netlify | Em app.netlify.com → site painel-ferdynan → Site settings → Environment variables → Add a variable: nome `STAGING_WORKER_URL`, valor = URL `https://...workers.dev` do Worker de staging, **Scope: Deploy Previews** |
| Verificar a prévia ao vivo | Sem os itens acima, a prévia continua no bloqueio (por desenho) | Após os passos: abrir `deploy-preview-2--painel-ferdynan.netlify.app` e entrar com a senha de staging |
| Fazer merge do PR nº 2 | Não autorizado; CI com evidência no HEAD atual e auditoria de segredos ainda pendentes | Revisar o patch + CI verde, e só então aprovar o merge (fluxo já aprovado por ele em 09–10/12) |
| Testar o Worker de staging com Wrangler local | `wrangler` ausente e sem D1 remoto | Rodar `node scripts/preview.mjs` localmente (prévia isolada, sem rede) ou executar o passo 4 no computador dele |

## 6. Riscos e travas

- **Troca de URLs:** se `STAGING_WORKER_URL` receber por engano a URL de
  produção, o patch bloqueia (a prévia continua 503). Se alguém apontar o
  Worker de staging para o D1 de produção (config errada), nada no código
  impede — a conferência é o passo 5 (listar tabelas) e o passo 7 (seed só
  tem dado fictício; se aparecer dado real, parar imediatamente).
- **Senha de staging igual à de produção:** proibido por processo — gerar
  senha nova no passo 3 e nunca reutilizar.
- **Origem de preview liberada demais:** a flag `ALLOW_NETLIFY_PREVIEWS`
  aceita só `deploy-preview-<n>--painel-ferdynan.netlify.app`; qualquer
  outro host continua rejeitado. A flag existe só no Worker de staging.
- **Produção 503 por `CONTEXT`:** risco já documentado em
  `netlify-fail-closed.md`; a mitigação é a conferência do passo 10.
- **Reversão:** remover `STAGING_WORKER_URL` na Netlify devolve a prévia ao
  bloqueio 503 imediatamente; apagar o Worker e o D1 de staging no
  Cloudflare desfaz a homologação sem tocar em produção.

## 7. Arquivos entregues

- Este plano: `~/workspace/omni-legacy/homologacao-ambiente.md`
- Pasta com os artefatos preparáveis:
  `~/workspace/omni-legacy/homologacao/` (`README.md`, `staging.patch`,
  `wrangler.staging.jsonc`, `scripts/seed-staging.mjs`,
  `scripts/gen-staging-password.mjs`, `scripts/setup-staging.sh`)
- Leitura do código: clone em `~/workspace/omni-legacy/painel-clone/`
  (o clone em `/tmp` falhou por erro de lock do git; apagar após o uso, §4 passo 12).
