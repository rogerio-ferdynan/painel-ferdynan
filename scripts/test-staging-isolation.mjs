// Staging origin isolation + Google Calendar disabled in staging.
// Same harness as scripts/test-cloud.mjs: dist/server/index.js via a data URL,
// an in-memory node:sqlite DB, no network. Run after the build:
//   node scripts/build-cloud.mjs && node scripts/test-staging-isolation.mjs
import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {pbkdf2Sync} from 'node:crypto';
import assert from 'node:assert/strict';
const {default:worker}=await import('data:text/javascript;base64,'+Buffer.from(readFileSync('dist/server/index.js','utf8')).toString('base64'));
const salt='test-only-salt';
const hash=pbkdf2Sync('test-pass',salt,100000,32,'sha256').toString('hex');
const PROD_ORIGIN='https://painel.rogerioferdynan.com';
const NETLIFY_ORIGIN='https://painel-ferdynan.netlify.app';
const PREVIEW_ORIGIN='https://deploy-preview-2--painel-ferdynan.netlify.app';
const STAGING_WORKER_ORIGIN='https://painel-ferdynan-staging.exemplo.workers.dev';
const SELF_ORIGIN='https://panel.test';
const CAL_DISABLED='Google Agenda desativado no ambiente de homologação.';
const payload={state:{stats:{shows:1,faturamento:'R$ 500',propostas:0},inbox:{aProcessar:[{id:'t1',text:'teste',done:false}],alta:[],media:[],delegar:[]}},fields:{0:'42'},pricing2026:{'shows-pequenos':'1'}};
function makeEnv(extra={}){
  const sqlite=new DatabaseSync(':memory:');
  sqlite.exec(readFileSync('drizzle/0000_panel_cloud.sql','utf8'));
  sqlite.exec(readFileSync('drizzle/0001_google_calendar.sql','utf8'));
  sqlite.exec(readFileSync('drizzle/0003_daily.sql','utf8'));
  const DB={prepare(sql){let args=[];return {bind(...values){args=values;return this},async first(){return sqlite.prepare(sql).get(...args)||null},async all(){return {results:sqlite.prepare(sql).all(...args)}},async run(){return {meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}}}}},async batch(items){sqlite.exec('BEGIN');try{const out=[];for(const stmt of items)out.push(await stmt.run());sqlite.exec('COMMIT');return out}catch(e){sqlite.exec('ROLLBACK');throw e}}};
  return {DB,PANEL_PASSWORD_SALT:salt,PANEL_PASSWORD_HASH:hash,...extra};
}
function client(env,requestOrigin){
  return (path,options={})=>worker.fetch(new Request(requestOrigin+path,options),env,{});
}
let ipCounter=0;
async function login(fetch,origin){
  const ip='test-ip-'+(++ipCounter);
  return fetch('/api/login',{method:'POST',headers:{Origin:origin,'CF-Connecting-IP':ip},body:new URLSearchParams({password:'test-pass'})});
}
function cookieOf(response){
  const setCookie=response.headers.get('set-cookie');
  assert.ok(setCookie,'login sem Set-Cookie');
  return setCookie.split(';')[0];
}

// ---- (i) Staging via ALLOW_NETLIFY_PREVIEWS=true ---------------------------
const stagingEnv=makeEnv({ALLOW_NETLIFY_PREVIEWS:'true'});
const staging=client(stagingEnv,STAGING_WORKER_ORIGIN);
assert.equal((await login(staging,PROD_ORIGIN)).status,403,'staging: login com Origin de produção deve ser 403');
assert.equal((await login(staging,NETLIFY_ORIGIN)).status,403,'staging: login com Origin painel-ferdynan.netlify.app deve ser 403');
assert.equal((await login(staging,'https://attacker.test')).status,403,'staging: login com Origin de atacante deve ser 403');
const previewLogin=await login(staging,PREVIEW_ORIGIN);
assert.equal(previewLogin.status,303,'staging: login com Origin deploy-preview-2 deve ser 303');
const stagingCookie=cookieOf(previewLogin);
const selfLogin=await login(staging,STAGING_WORKER_ORIGIN);
assert.equal(selfLogin.status,303,'staging: login com Origin igual à origem do Worker deve ser 303');

// ---- (i) Staging via STAGING_ORIGINS apenas (sem a flag) --------------------
const originsEnv=makeEnv({STAGING_ORIGINS:PROD_ORIGIN+',https://outra.test'});
const origins=client(originsEnv,STAGING_WORKER_ORIGIN);
assert.equal((await login(origins,PROD_ORIGIN)).status,403,'staging: origem de produção listada em STAGING_ORIGINS deve ser ignorada (403)');
assert.equal((await login(origins,PREVIEW_ORIGIN)).status,303,'staging: deploy-preview continua válido quando o modo staging vem de STAGING_ORIGINS');
const otherLogin=await login(origins,'https://outra.test');
assert.equal(otherLogin.status,303,'staging: outra entrada de STAGING_ORIGINS continua válida');
const netlifyOriginsEnv=makeEnv({STAGING_ORIGINS:NETLIFY_ORIGIN});
const netlifyOrigins=client(netlifyOriginsEnv,STAGING_WORKER_ORIGIN);
assert.equal((await login(netlifyOrigins,NETLIFY_ORIGIN)).status,403,'staging: painel-ferdynan.netlify.app listado em STAGING_ORIGINS deve ser ignorado (403)');

// ---- (iii) Calendário em staging: 503 antes de qualquer OAuth/redirect -------
const calStatus=await staging('/api/calendar/status');
assert.equal(calStatus.status,503,'staging: GET /api/calendar/status deve ser 503');
assert.match(await calStatus.text(),new RegExp(CAL_DISABLED.replace(/[.*+?^${}()|[\]\\]/g,'\\$&')),'staging: /api/calendar/status deve trazer a mensagem explícita');
const calCallback=await staging('/api/calendar/oauth/callback?state='+'a'.repeat(64)+'&code=test',{method:'POST'});
assert.equal(calCallback.status,503,'staging: POST /api/calendar/oauth/callback deve ser 503');
assert.notEqual(calCallback.status,303,'staging: callback nunca pode ser 303');
assert.equal(calCallback.headers.get('location'),null,'staging: callback não pode redirecionar para produção');
const calEvents=await staging('/api/calendar/events?from=2026-12-01T00:00:00-03:00&to=2026-12-02T00:00:00-03:00');
assert.equal(calEvents.status,503,'staging: GET /api/calendar/events deve ser 503');
const calConnect=await staging('/api/calendar/connect',{method:'POST',headers:{Cookie:stagingCookie,Origin:PREVIEW_ORIGIN}});
assert.equal(calConnect.status,503,'staging: POST /api/calendar/connect autenticado também deve ser 503');

// ---- (iv) PUT /api/state em staging -----------------------------------------
const stateHeaders={Cookie:stagingCookie,'Content-Type':'application/json'};
const stateBody=JSON.stringify({revision:0,payload});
assert.equal((await staging('/api/state',{method:'PUT',headers:{...stateHeaders,Origin:PROD_ORIGIN},body:stateBody})).status,403,'staging: PUT /api/state com Origin de produção deve ser 403');
assert.equal((await staging('/api/state',{method:'PUT',headers:{...stateHeaders,Origin:PREVIEW_ORIGIN},body:stateBody})).status,200,'staging: PUT /api/state com Origin de preview deve ser 200');

// ---- (ii) Produção: comportamento atual preservado ---------------------------
const prodEnv=makeEnv();
const prod=client(prodEnv,SELF_ORIGIN);
const prodLogin=await login(prod,PROD_ORIGIN);
assert.equal(prodLogin.status,303,'produção: login com Origin de produção deve ser 303');
const prodCookie=cookieOf(prodLogin);
assert.equal((await login(prod,NETLIFY_ORIGIN)).status,303,'produção: login com Origin painel-ferdynan.netlify.app deve ser 303');
assert.equal((await login(prod,PREVIEW_ORIGIN)).status,403,'produção: login com Origin deploy-preview deve ser 403');
assert.equal((await login(prod,SELF_ORIGIN)).status,303,'produção: login com Origin igual à origem do request deve ser 303');
assert.equal((await login(prod,'https://attacker.test')).status,403,'produção: login com Origin de atacante deve ser 403');

// ---- (iii) Calendário em produção: nada muda ---------------------------------
const prodCalStatus=await prod('/api/calendar/status');
assert.equal(prodCalStatus.status,401,'produção: GET /api/calendar/status sem autenticação deve ser 401 (não o 503 de staging)');
const prodCalAuthed=await prod('/api/calendar/status',{headers:{Cookie:prodCookie}});
assert.equal(prodCalAuthed.status,200,'produção: GET /api/calendar/status autenticado deve ser 200');
assert.deepEqual(await prodCalAuthed.json(),{configured:false,connected:false,calendar:'contato@rogerioferdynan.com',redirectUri:PROD_ORIGIN+'/api/calendar/oauth/callback'});

console.log('Verificado: staging rejeita as duas origens de produção (mesmo listadas em STAGING_ORIGINS), aceita deploy-preview e a própria origem do Worker; calendário 503 em staging antes de qualquer OAuth/redirect; produção preserva login nas origens de produção, rejeita preview e mantém o calendário (401 sem auth, 200 com auth).');
