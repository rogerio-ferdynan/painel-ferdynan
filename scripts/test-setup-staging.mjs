// test-setup-staging.mjs — teste do instalador de staging (setup-staging.sh).
// Roda com: node scripts/test-setup-staging.mjs  (a partir da raiz de um checkout)
// Não toca rede nem Cloudflare: usa um `wrangler` falso em PATH que registra
// as chamadas e devolve saídas fixas, e roda o setup-staging.sh real num
// diretório temporário com os arquivos mínimos.
// Casos:
//   (a) D1 já existe -> `d1 create` NÃO é chamado; o database_id existente
//       é escrito no wrangler.staging.jsonc.
//   (b) D1 não existe -> `d1 create` é chamado exatamente 1 vez e o id
//       retornado é escrito no config.
//   (c) conta errada no whoami -> aborta antes de qualquer escrita
//       (d1 create e d1 list não chamados; wrangler.staging.jsonc nem é copiado).
//   (d) patch não aplicado (worker/index.mjs sem ALLOW_NETLIFY_PREVIEWS)
//       -> aborta antes de qualquer escrita.
import assert from 'node:assert/strict';
import {chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {dirname, join, resolve} from 'node:path';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const repoRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const realSetup = join(repoRoot, 'homologacao', 'scripts', 'setup-staging.sh');
assert.ok(
  existsSync(realSetup),
  `não achei o instalador real em ${realSetup} — rode a partir da raiz de um checkout (node scripts/test-setup-staging.mjs)`,
);

const EXPECTED_ACCOUNT = 'rogerioferdynan@outlook.com';
const DB = 'painel-ferdynan-staging-db';
const PLACEHOLDER = 'COLOCAR_DATABASE_ID_AQUI';
const EXISTING_ID = '11111111-2222-3333-4444-555555555555';
const CREATED_ID = '99999999-8888-7777-6666-555555555555';

const FAKE_WRANGLER = `#!/usr/bin/env bash
# wrangler falso: registra a chamada e devolve saídas fixas (sem rede).
echo "wrangler $*" >> "$FAKE_CALL_LOG"
case "$1" in
  whoami)
    echo "👋 You are logged in with an API Token, associated with the email '$FAKE_WHOAMI_EMAIL'!"
    ;;
  d1)
    case "$2" in
      list)
        printf '%s\\n' "$FAKE_D1_LIST_JSON"
        ;;
      create)
        printf '%s\\n' "✅ Successfully created DB '$3' in region WEUR"
        printf '%s\\n' "Created your database using D1's new storage backend."
        printf '%s\\n' ""
        printf '%s\\n' "[[d1_databases]]"
        printf '%s\\n' "binding = \\"DB\\""
        printf '%s\\n' "database_name = \\"$3\\""
        printf '%s\\n' "database_id = \\"$FAKE_CREATE_ID\\""
        ;;
      migrations|execute)
        echo "ok (falso)"
        ;;
      *)
        echo "fake wrangler: subcomando d1 não esperado: $*" >&2; exit 1;;
    esac
    ;;
  deploy)
    echo "https://painel-ferdynan-staging.falso.workers.dev"
    ;;
  secret)
    cat >/dev/null
    echo "ok (falso)"
    ;;
  *)
    echo "fake wrangler: comando não esperado: $*" >&2; exit 1;;
esac
`;

const CONFIG_STUB = `{
  // Worker de HOMOLOGAÇÃO — stub mínimo para o teste.
  "$schema": "https://developers.cloudflare.com/schemas/wrangler.jsonschema.json",
  "name": "painel-ferdynan-staging",
  "main": "dist/server/index.js",
  "compatibility_date": "2026-01-01",
  "workers_dev": true,
  "d1_databases": [
    {
      "binding": "DB",
      "database_name": "${DB}",
      "database_id": "${PLACEHOLDER}"
    }
  ],
  "vars": {
    "ALLOW_NETLIFY_PREVIEWS": "true"
  }
}
`;

const GEN_PASSWORD_STUB = `console.log('PANEL_PASSWORD_SALT=falso-salt');\nconsole.log('PANEL_PASSWORD_HASH=falso-hash');\n`;
const SEED_STUB = `console.log("INSERT INTO panel_state VALUES ('main','{\\"ficticio\\":true}',1,'2026-01-01');");\n`;
const BUILD_STUB = `// stub — nada a construir no teste.\n`;

function mountCase({patchApplied}) {
  const dir = mkdtempSync(join(tmpdir(), 'omni-setup-test-'));
  const bin = join(dir, 'bin');
  mkdirSync(join(dir, 'worker'), {recursive: true});
  mkdirSync(join(dir, 'homologacao', 'scripts'), {recursive: true});
  mkdirSync(join(dir, 'scripts'), {recursive: true});
  mkdirSync(bin, {recursive: true});
  writeFileSync(
    join(dir, 'worker', 'index.mjs'),
    patchApplied ? "// stub com patch\nconst FLAG = 'ALLOW_NETLIFY_PREVIEWS';\n" : '// stub SEM patch\n',
  );
  writeFileSync(join(dir, 'homologacao', 'wrangler.staging.jsonc'), CONFIG_STUB);
  cpSync(realSetup, join(dir, 'homologacao', 'scripts', 'setup-staging.sh'));
  writeFileSync(join(dir, 'homologacao', 'scripts', 'gen-staging-password.mjs'), GEN_PASSWORD_STUB);
  writeFileSync(join(dir, 'homologacao', 'scripts', 'seed-staging.mjs'), SEED_STUB);
  writeFileSync(join(dir, 'scripts', 'build-cloud.mjs'), BUILD_STUB);
  const fakeWrangler = join(bin, 'wrangler');
  writeFileSync(fakeWrangler, FAKE_WRANGLER);
  chmodSync(fakeWrangler, 0o755);
  const log = join(dir, 'calls.log');
  writeFileSync(log, '');
  return {dir, bin, log};
}

function runSetup({dir, bin, log, whoamiEmail, d1List}) {
  const env = {
    ...process.env,
    PATH: `${bin}:${process.env.PATH}`,
    OMNI_STAGING_NONINTERACTIVE: '1',
    FAKE_CALL_LOG: log,
    FAKE_WHOAMI_EMAIL: whoamiEmail,
    FAKE_D1_LIST_JSON: d1List,
    FAKE_CREATE_ID: CREATED_ID,
  };
  return spawnSync('bash', ['homologacao/scripts/setup-staging.sh'], {cwd: dir, env, input: '', encoding: 'utf8'});
}

function calls(log) {
  return readFileSync(log, 'utf8').split('\n').filter(Boolean);
}
function countCalls(log, needle) {
  return calls(log).filter((l) => l.includes(needle)).length;
}
function failOutput(r) {
  return `\nstdout:\n${r.stdout}\nstderr:\n${r.stderr}`;
}

function caseA() {
  const t = mountCase({patchApplied: true});
  try {
    const r = runSetup({
      ...t,
      whoamiEmail: EXPECTED_ACCOUNT,
      d1List: JSON.stringify([{uuid: EXISTING_ID, name: DB}]),
    });
    assert.equal(r.status, 0, `(a) esperava saída 0, saiu ${r.status}${failOutput(r)}`);
    assert.equal(countCalls(t.log, 'd1 create'), 0, `(a) d1 create não deveria ter sido chamado. Chamadas:\n${calls(t.log).join('\n')}`);
    const cfg = readFileSync(join(t.dir, 'wrangler.staging.jsonc'), 'utf8');
    assert.ok(cfg.includes(EXISTING_ID), '(a) database_id existente não foi escrito no config');
    assert.ok(!cfg.includes(PLACEHOLDER), '(a) placeholder continua no config');
    console.log('(a) OK — D1 existente reutilizado, sem d1 create, id existente escrito no config');
  } finally {
    rmSync(t.dir, {recursive: true, force: true});
  }
}

function caseB() {
  const t = mountCase({patchApplied: true});
  try {
    const r = runSetup({...t, whoamiEmail: EXPECTED_ACCOUNT, d1List: '[]'});
    assert.equal(r.status, 0, `(b) esperava saída 0, saiu ${r.status}${failOutput(r)}`);
    assert.equal(countCalls(t.log, 'd1 create'), 1, `(b) d1 create deveria ter sido chamado exatamente 1 vez. Chamadas:\n${calls(t.log).join('\n')}`);
    const cfg = readFileSync(join(t.dir, 'wrangler.staging.jsonc'), 'utf8');
    assert.ok(cfg.includes(CREATED_ID), '(b) database_id retornado pelo create não foi escrito no config');
    assert.ok(!cfg.includes(PLACEHOLDER), '(b) placeholder continua no config');
    console.log('(b) OK — D1 inexistente criado 1 vez, id retornado escrito no config');
  } finally {
    rmSync(t.dir, {recursive: true, force: true});
  }
}

function caseC() {
  const t = mountCase({patchApplied: true});
  try {
    const r = runSetup({...t, whoamiEmail: 'outra-conta@exemplo.com', d1List: '[]'});
    assert.notEqual(r.status, 0, `(c) esperava saída diferente de 0 com conta errada${failOutput(r)}`);
    assert.equal(countCalls(t.log, 'd1 create'), 0, '(c) d1 create não deveria ter sido chamado');
    assert.equal(countCalls(t.log, 'd1 list'), 0, '(c) d1 list não deveria ter sido chamado');
    assert.ok(!existsSync(join(t.dir, 'wrangler.staging.jsonc')), '(c) wrangler.staging.jsonc não deveria nem ter sido copiado');
    assert.ok(r.stderr.includes(EXPECTED_ACCOUNT), '(c) a mensagem de erro deveria citar a conta esperada');
    console.log('(c) OK — conta errada aborta antes de qualquer escrita');
  } finally {
    rmSync(t.dir, {recursive: true, force: true});
  }
}

function caseD() {
  const t = mountCase({patchApplied: false});
  try {
    const r = runSetup({...t, whoamiEmail: EXPECTED_ACCOUNT, d1List: '[]'});
    assert.notEqual(r.status, 0, `(d) esperava saída diferente de 0 sem o patch${failOutput(r)}`);
    assert.equal(countCalls(t.log, 'd1 create'), 0, '(d) d1 create não deveria ter sido chamado');
    assert.equal(countCalls(t.log, 'd1 list'), 0, '(d) d1 list não deveria ter sido chamado');
    assert.ok(!existsSync(join(t.dir, 'wrangler.staging.jsonc')), '(d) wrangler.staging.jsonc não deveria nem ter sido copiado');
    assert.ok(r.stderr.includes('ALLOW_NETLIFY_PREVIEWS'), '(d) a mensagem de erro deveria citar o patch');
    console.log('(d) OK — patch não aplicado aborta antes de qualquer escrita');
  } finally {
    rmSync(t.dir, {recursive: true, force: true});
  }
}

caseA();
caseB();
caseC();
caseD();
console.log('test-setup-staging: 4/4 casos passaram.');
