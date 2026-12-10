#!/usr/bin/env bash
# setup-staging.sh — roteiro guiado de criação do ambiente de homologação.
# NÃO roda sozinho: cada etapa pede confirmação e mostra o que vai fazer.
# Pré-requisitos: Node.js 24+, wrangler instalado e logado
# (wrangler login), branch omni/governance-foundation com staging.patch
# aplicado. Os arquivos de homologação ficam em homologacao/ na branch;
# o passo 0 abaixo os copia para a raiz (wrangler.staging.jsonc e
# scripts/), porque o wrangler e os scripts esperam os caminhos da raiz.
# Nenhum segredo é escrito em arquivo: senhas/hashes são colados na hora.
set -euo pipefail

CONFIG="wrangler.staging.jsonc"
DB="painel-ferdynan-staging-db"

pause() { read -r -p "$1 [Enter para continuar, Ctrl+C para parar] " _; }

echo "== OMNI LEGACY — setup do ambiente de homologação =="
echo "Nada aqui toca produção. O D1 e o Worker criados têm '-staging' no nome."
echo "--- 0) Copiar os artefatos de homologacao/ para a raiz ---"
mkdir -p scripts
cp homologacao/wrangler.staging.jsonc ./wrangler.staging.jsonc
cp homologacao/scripts/gen-staging-password.mjs homologacao/scripts/seed-staging.mjs ./scripts/
cp homologacao/scripts/setup-staging.sh ./scripts/setup-staging.sh 2>/dev/null || true
pause "Confira que wrangler.staging.jsonc e scripts/ estão na raiz do repo"

echo "--- 2) Criar o D1 de staging ---"
wrangler d1 create "$DB"
pause "Copie o database_id acima para wrangler.staging.jsonc (no lugar de COLOCAR_DATABASE_ID_AQUI) e confirme"

echo "--- 3) Gerar a senha de staging (nova, diferente da de produção) ---"
node scripts/gen-staging-password.mjs
pause "Guarde a senha no gerenciador de senhas e anote salt e hash impressos"

echo "--- 4) Build do Worker e deploy de staging ---"
node scripts/build-cloud.mjs
wrangler deploy --config "$CONFIG"
pause "Anote a URL https://painel-ferdynan-staging.<subdomínio>.workers.dev impressa acima"

echo "--- 5) Aplicar as migrações 0000-0003 no D1 de staging ---"
wrangler d1 migrations apply "$DB" --config "$CONFIG"
echo "--- Conferência: devem aparecer as 11 tabelas panel_* ---"
wrangler d1 execute "$DB" --config "$CONFIG" \
  --command "SELECT name FROM sqlite_schema WHERE type='table' AND name LIKE 'panel_%' ORDER BY name;"
pause "Confira as 11 tabelas antes de continuar"

echo "--- 6) Definir os segredos no Worker de staging ---"
echo "Cole o salt gerado no passo 3:"
wrangler secret put PANEL_PASSWORD_SALT --config "$CONFIG"
echo "Cole o hash gerado no passo 3:"
wrangler secret put PANEL_PASSWORD_HASH --config "$CONFIG"

echo "--- 7) Seed fictício ---"
node scripts/seed-staging.mjs > seed-staging.sql
wrangler d1 execute "$DB" --config "$CONFIG" --file seed-staging.sql
wrangler d1 execute "$DB" --config "$CONFIG" \
  --command "SELECT id, substr(payload, 1, 60) FROM panel_state;"
pause "Confira que o estado contém só o dado fictício marcado [FICTÍCIO]"

echo "--- 8) Redeploy para ativar os segredos ---"
wrangler deploy --config "$CONFIG"

echo "== Pronto no lado Cloudflare. Falta só a Netlify: =="
echo "   app.netlify.com → site painel-ferdynan → Site settings →"
echo "   Environment variables → Add a variable:"
echo "   nome: STAGING_WORKER_URL"
echo "   valor: a URL https://painel-ferdynan-staging.<subdomínio>.workers.dev do passo 4"
echo "   Scope: Deploy Previews (NUNCA Production)"
echo "Depois, abra a prévia do PR e entre com a senha de staging."
echo "Produção: https://painel.rogerioferdynan.com (conferir que não mudou)."
