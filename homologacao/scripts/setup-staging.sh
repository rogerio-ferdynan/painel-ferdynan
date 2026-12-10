#!/usr/bin/env bash
# setup-staging.sh — roteiro guiado de criação do ambiente de homologação.
# NÃO roda sozinho: cada etapa pede confirmação e mostra o que vai fazer.
# Pré-requisitos: Node.js 24+, wrangler instalado e logado
# (wrangler login), branch omni/governance-foundation com staging.patch
# aplicado. Os arquivos de homologação ficam em homologacao/ na branch;
# o passo 3 abaixo copia wrangler.staging.jsonc para a raiz, porque o
# wrangler espera o config na raiz. Os scripts rodam de homologacao/scripts/
# (o seed importa web/daily-model.mjs da raiz: ../../web/daily-model.mjs).
# Nenhum segredo é escrito em arquivo: senhas/hashes são colados na hora.
#
# Pré-checagens (antes de qualquer escrita, remota ou local):
#   0. conta Cloudflare logada tem que ser rogerioferdynan@outlook.com
#   1. o patch de staging tem que estar aplicado (ALLOW_NETLIFY_PREVIEWS
#      em worker/index.mjs)
#   2. o D1 painel-ferdynan-staging-db é REUTILIZADO se já existir
#      (wrangler d1 list --json); wrangler d1 create só roda se ele
#      não existir — rodar duas vezes não cria D1 duplicado.
#   3. o database_id é preenchido em wrangler.staging.jsonc
#      automaticamente (nada de cópia manual) e o script aborta se o
#      placeholder COLOCAR_DATABASE_ID_AQUI continuar no arquivo.
# Modo não-interativo (para testes): OMNI_STAGING_NONINTERACTIVE=1
# pula as pausas. Sem ele, o modo é guiado, com pausas.
set -euo pipefail

CONFIG="wrangler.staging.jsonc"
DB="painel-ferdynan-staging-db"
EXPECTED_ACCOUNT="rogerioferdynan@outlook.com"
PLACEHOLDER="COLOCAR_DATABASE_ID_AQUI"

fail() { echo "ERRO: $*" >&2; exit 1; }

pause() {
  if [ "${OMNI_STAGING_NONINTERACTIVE:-}" = "1" ]; then
    echo "(modo não-interativo: pausa pulada — $1)"
    return 0
  fi
  read -r -p "$1 [Enter para continuar, Ctrl+C para parar] " _
}

echo "== OMNI LEGACY — setup do ambiente de homologação =="
echo "Nada aqui toca produção. O D1 e o Worker criados têm '-staging' no nome."

echo "--- 0) Pré-checagens: ferramentas, raiz do repo e conta Cloudflare ---"
command -v wrangler >/dev/null 2>&1 || fail "wrangler não encontrado no PATH (instale com: npm install -g wrangler@4.168.0)"
command -v node >/dev/null 2>&1 || fail "node não encontrado no PATH (precisa de Node.js 24+)"
[ -f worker/index.mjs ] && [ -f homologacao/wrangler.staging.jsonc ] \
  || fail "rode a partir da raiz do repo (branch omni/governance-foundation): não achei worker/index.mjs nem homologacao/wrangler.staging.jsonc aqui"

WHOAMI_OUT="$(wrangler whoami 2>&1)" \
  || fail "wrangler whoami falhou — faça login primeiro (wrangler login) e rode de novo. Saída: $WHOAMI_OUT"
case "$WHOAMI_OUT" in
  *"$EXPECTED_ACCOUNT"*)
    echo "Conta Cloudflare confirmada: $EXPECTED_ACCOUNT"
    ;;
  *)
    fail "a conta logada no wrangler NÃO é $EXPECTED_ACCOUNT — nada foi criado nem alterado. Saída do whoami: $WHOAMI_OUT"
    ;;
esac

echo "--- 1) Pré-checagem: patch de staging aplicado? ---"
grep -q "ALLOW_NETLIFY_PREVIEWS" worker/index.mjs \
  || fail "o patch de staging NÃO está aplicado (não achei ALLOW_NETLIFY_PREVIEWS em worker/index.mjs). Aplique homologacao/staging.patch na branch omni/governance-foundation antes de continuar. Nada foi criado nem alterado."

echo "--- 2) D1 de staging: reutilizar se já existir, criar só se não existir ---"
D1_LIST="$(wrangler d1 list --json)" \
  || fail "wrangler d1 list --json falhou — confira o login e as permissões do token (D1: Edit). Nada foi criado nem alterado."
DATABASE_ID="$(printf '%s' "$D1_LIST" | node -e "const d=JSON.parse(require('fs').readFileSync(0,'utf8'));const f=(Array.isArray(d)?d:[]).find((x)=>x&&x.name===process.argv[1]);console.log(f?(f.uuid||f.database_id||''):'' );" "$DB")" \
  || fail "não consegui ler a lista de D1 (saída de wrangler d1 list --json não é JSON válido). Nada foi criado nem alterado."
if [ -n "$DATABASE_ID" ]; then
  echo "D1 $DB JÁ EXISTE — reutilizando (database_id $DATABASE_ID). Nenhum D1 novo foi criado."
else
  echo "D1 $DB não existe — criando..."
  CREATE_OUT="$(wrangler d1 create "$DB")" \
    || fail "wrangler d1 create $DB falhou — confira o login e as permissões do token (D1: Edit). Nada foi alterado."
  DATABASE_ID="$(printf '%s' "$CREATE_OUT" | node -e "const s=require('fs').readFileSync(0,'utf8');let m=s.match(/database_id\\s*=\\s*\"([^\"]+)\"/);if(!m){try{const j=JSON.parse(s);m=[null,j.database_id||j.uuid||j.id];}catch(e){}}if(!m||!m[1]){console.error('database_id não encontrado na saída de wrangler d1 create');process.exit(1);}console.log(m[1]);")" \
    || fail "o D1 pode ter sido criado, mas não consegui extrair o database_id da saída de wrangler d1 create. Confira com: wrangler d1 list --json"
  echo "D1 criado: $DB (database_id $DATABASE_ID)"
fi

echo "--- 3) Copiar wrangler.staging.jsonc para a raiz e preencher o database_id ---"
cp homologacao/wrangler.staging.jsonc "./$CONFIG"
node -e "const fs=require('fs');const p=process.argv[1];const s=fs.readFileSync(p,'utf8');if(!s.includes(process.argv[2])){console.error('placeholder '+process.argv[2]+' não encontrado em '+p);process.exit(1);}fs.writeFileSync(p,s.split(process.argv[2]).join(process.argv[3]));" "$CONFIG" "$PLACEHOLDER" "$DATABASE_ID" \
  || fail "não consegui preencher o database_id em $CONFIG"
grep -q "$PLACEHOLDER" "$CONFIG" \
  && fail "o placeholder $PLACEHOLDER continua em $CONFIG — o deploy NÃO vai acontecer com o config incompleto"
echo "database_id preenchido em $CONFIG (sem cópia manual)."
pause "Confira que wrangler.staging.jsonc está na raiz do repo, com o database_id preenchido"

echo "--- 4) Gerar a senha de staging (nova, diferente da de produção) ---"
node homologacao/scripts/gen-staging-password.mjs
pause "Guarde a senha no gerenciador de senhas e anote salt e hash impressos"

echo "--- 5) Build do Worker e deploy de staging ---"
node scripts/build-cloud.mjs
wrangler deploy --config "$CONFIG"
pause "Anote a URL https://painel-ferdynan-staging.<subdomínio>.workers.dev impressa acima"

echo "--- 6) Aplicar as migrações 0000-0003 no D1 de staging ---"
wrangler d1 migrations apply "$DB" --config "$CONFIG"
echo "--- Conferência: devem aparecer as 11 tabelas panel_* ---"
wrangler d1 execute "$DB" --config "$CONFIG" \
  --command "SELECT name FROM sqlite_schema WHERE type='table' AND name LIKE 'panel_%' ORDER BY name;"
pause "Confira as 11 tabelas antes de continuar"

echo "--- 7) Definir os segredos no Worker de staging ---"
echo "Cole o salt gerado no passo 4:"
wrangler secret put PANEL_PASSWORD_SALT --config "$CONFIG"
echo "Cole o hash gerado no passo 4:"
wrangler secret put PANEL_PASSWORD_HASH --config "$CONFIG"

echo "--- 8) Seed fictício ---"
node homologacao/scripts/seed-staging.mjs > seed-staging.sql
wrangler d1 execute "$DB" --config "$CONFIG" --file seed-staging.sql
wrangler d1 execute "$DB" --config "$CONFIG" \
  --command "SELECT id, substr(payload, 1, 60) FROM panel_state;"
pause "Confira que o estado contém só o dado fictício marcado [FICTÍCIO]"

echo "--- 9) Redeploy para ativar os segredos ---"
wrangler deploy --config "$CONFIG"

echo "== Pronto no lado Cloudflare. Falta só a Netlify: =="
echo "   app.netlify.com → site painel-ferdynan → Site settings →"
echo "   Environment variables → Add a variable:"
echo "   nome: STAGING_WORKER_URL"
echo "   valor: a URL https://painel-ferdynan-staging.<subdomínio>.workers.dev do passo 5"
echo "   Scope: Deploy Previews (NUNCA Production)"
echo "Depois, abra a prévia do PR e entre com a senha de staging."
echo "Produção: https://painel.rogerioferdynan.com (conferir que não mudou)."
