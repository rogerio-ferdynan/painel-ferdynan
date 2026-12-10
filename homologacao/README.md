# Homologação OMNI LEGACY — artefatos preparáveis

Arquivos prontos para revisão e aplicação. **Nada aqui foi executado contra
nenhum serviço** — não há credencial de Cloudflare ou Netlify neste ambiente.
O plano completo está em `../homologacao-ambiente.md`.

## Arquivos

| Arquivo | O quê |
|---|---|
| `staging.patch` | Diff v3 das mudanças de staging (build Netlify com allowlist estrita, `sameOrigin` separada por ambiente + bloqueio de Agenda, prévia local, testes de roteamento, isolamento e instalador). **Já aplicado ao código da branch** `omni/governance-foundation` — registro auditado; não aplicar de novo. O job `staging-patch-validation` comprova a incorporação com `git apply --check --reverse` |
| `wrangler.staging.jsonc` | Config do Worker de staging (copiar para a raiz do repo). O `database_id` é preenchido automaticamente por `setup-staging.sh` (reutiliza o D1 se já existir) |
| `scripts/seed-staging.mjs` | Gera `seed-staging.sql` com dados 100% fictícios. Node 24, sem rede, sem credencial |
| `scripts/gen-staging-password.mjs` | Gera `salt` + `hash` PBKDF2 da senha de staging (lê a senha do stdin). Não grava nada em disco |
| `scripts/setup-staging.sh` | Roteiro guiado com os comandos `wrangler` (criar D1, deploy, migrar, seed, conferir) |

## Ordem de uso

1. Conferir que o patch v3 já está incorporado ao código da branch
   `omni/governance-foundation`:
   `git apply --check --reverse --ignore-whitespace homologacao/staging.patch`
   — deve passar sem erro. **Não aplicar o patch de novo.** Rodar os testes:
   `node scripts/build-cloud.mjs && node scripts/test-cloud.mjs &&
   node scripts/test-daily.mjs && node scripts/test-staging-isolation.mjs &&
   node scripts/test-setup-staging.mjs && node scripts/test-netlify-routing.mjs`.
2. Copiar `wrangler.staging.jsonc` e os três scripts para o repo
   (`wrangler.staging.jsonc` na raiz; scripts em `scripts/`).
3. Seguir `scripts/setup-staging.sh` (ele pede os valores na hora e confere
   cada etapa). Detalhes e as ações no Dashboard estão no plano, §3–§5.
4. Criar `STAGING_WORKER_URL` na Netlify com escopo **Deploy Previews**.
5. Verificar a prévia com a senha de staging e confirmar que a produção
   não mudou.

## Regras

- Nenhum segredo (senha, hash, salt, token) entra nestes arquivos nem no repo.
- O seed é fictício e marcado como tal; nunca importar dados reais no D1 de staging.
- Só o endereço exato `https://painel-ferdynan-staging.<subdomínio>.workers.dev` pode ser valor de `STAGING_WORKER_URL` — qualquer outro valor (inclusive a URL de produção) mantém a prévia bloqueada (503). A URL exata é fixada no código no passo 4a do plano, após o deploy, com CI verde antes de configurar a variável na Netlify.
