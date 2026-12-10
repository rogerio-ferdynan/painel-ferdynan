import {readFileSync} from 'node:fs';
import {DatabaseSync} from 'node:sqlite';
import {pbkdf2Sync} from 'node:crypto';
import assert from 'node:assert/strict';
const {default:worker}=await import('data:text/javascript;base64,'+Buffer.from(readFileSync('dist/server/index.js','utf8')).toString('base64'));
const sqlite=new DatabaseSync(':memory:');sqlite.exec(readFileSync('drizzle/0000_panel_cloud.sql','utf8'));
sqlite.exec(readFileSync('drizzle/0003_daily.sql','utf8'));
const DB={prepare(sql){let args=[];return {bind(...values){args=values;return this},async first(){return sqlite.prepare(sql).get(...args)||null},async run(){return {meta:{changes:Number(sqlite.prepare(sql).run(...args).changes)}}}}},async batch(items){sqlite.exec('BEGIN');try{const out=[];for(const stmt of items)out.push(await stmt.run());sqlite.exec('COMMIT');return out}catch(e){sqlite.exec('ROLLBACK');throw e}}};
const salt='test-only-salt';const env={DB,PANEL_PASSWORD_SALT:salt,PANEL_PASSWORD_HASH:pbkdf2Sync('test-pass',salt,100000,32,'sha256').toString('hex')};
const origin='https://panel.test';
async function request(path,options={}){return worker.fetch(new Request(origin+path,options),env,{})}
assert.match(await (await request('/')).text(),/Senha de acesso/);
assert.equal((await request('/api/state')).status,401);
assert.match((await request('/')).headers.get('x-robots-tag'),/noindex/);
assert.equal((await request('/api/login',{method:'POST',headers:{Origin:'https://attacker.test'},body:new URLSearchParams({password:'test-pass'})})).status,403);
const login=await request('/api/login',{method:'POST',headers:{Origin:origin,'CF-Connecting-IP':'test-ip'},body:new URLSearchParams({password:'test-pass'})});assert.equal(login.status,303);const cookie=login.headers.get('set-cookie').split(';')[0];assert.match(login.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Strict/);
const initial=await (await request('/api/state',{headers:{Cookie:cookie}})).json();assert.equal(initial.revision,0);
assert.equal((await request('/api/daily')).status,401);
assert.deepEqual((await (await request('/api/daily',{headers:{Cookie:cookie}})).json()).snapshot,null);
const badDaily=await request('/api/daily',{method:'PUT',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({version:9})});
assert.equal(badDaily.status,400);
const dailySnapshot={version:1,date:'2026-12-09',updatedAt:'2026-12-09T20:00:00-03:00',finance:{balanceCents:43,inCents:757907,outCents:826785,periodDays:60,overdue:[]},mail:{inbox:153,payments:75,contracts:6,shows:6,govJustice:32,trash:0},manual:{instagram:'',notes:[]}};
assert.equal((await request('/api/daily',{method:'PUT',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify(dailySnapshot)})).status,200);
assert.deepEqual((await (await request('/api/daily',{headers:{Cookie:cookie}})).json()).snapshot,dailySnapshot);
assert.equal((await request('/api/daily',{method:'PUT',headers:{Cookie:cookie,Origin:'https://attacker.test','Content-Type':'application/json'},body:JSON.stringify(dailySnapshot)})).status,403);
const payload={state:{stats:{shows:1,faturamento:'R$ 500',propostas:0},inbox:{aProcessar:[{id:'t1',text:'</script><img src=x>',done:false}],alta:[],media:[],delegar:[]}},fields:{0:'42'},pricing2026:{'shows-pequenos':'1'}};
async function save(revision,body=payload){return request('/api/state',{method:'PUT',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json'},body:JSON.stringify({revision,payload:body})})}
assert.equal((await save(0)).status,200);assert.equal((await save(0)).status,409);assert.equal((await save(1,{})).status,400);
// Malformed JSON values must return a client error, never a database outage.
for(const body of ['null','[]','true','42','"text"']){
  const response=await request('/api/state',{method:'PUT',headers:{Cookie:cookie,Origin:origin,'Content-Type':'application/json'},body});
  assert.equal(response.status,400,body);
}
assert.equal((await (await request('/api/state',{headers:{Cookie:cookie}})).json()).revision,1);

const login2=await request('/api/login',{method:'POST',headers:{Origin:origin,'CF-Connecting-IP':'other-device'},body:new URLSearchParams({password:'test-pass'})});const cookie2=login2.headers.get('set-cookie').split(';')[0];
const customDomainLogin=await request('/api/login',{method:'POST',headers:{Origin:'https://painel.rogerioferdynan.com','CF-Connecting-IP':'custom-domain-device'},body:new URLSearchParams({password:'test-pass'})});assert.equal(customDomainLogin.status,303);assert.equal(customDomainLogin.headers.get('location'),'/');
const customDomainCookie=customDomainLogin.headers.get('set-cookie').split(';')[0];assert.equal((await request('/api/state',{headers:{Cookie:customDomainCookie}})).status,200);
assert.deepEqual((await (await request('/api/state',{headers:{Cookie:cookie2}})).json()).payload,payload);
const page=await (await request('/',{headers:{Cookie:cookie}})).text();assert.ok(!page.includes('"text":"</script>'));assert.ok(page.includes('\\u003c/script>'));
assert.ok(page.includes('data-src="https://open.spotify.com/embed/'));assert.ok(!page.includes(' src="https://open.spotify.com/embed/'));
assert.ok(page.includes('src="quality.js"'));
const missing=await request('/pagina-inexistente',{headers:{Cookie:cookie,Accept:'text/html'}});assert.equal(missing.status,404);assert.match(missing.headers.get('content-type'),/text\/html/);assert.match(await missing.text(),/Voltar à visão geral/);
const missingApi=await request('/api/inexistente',{headers:{Cookie:cookie,Accept:'text/html'}});assert.equal(missingApi.status,404);assert.match(missingApi.headers.get('content-type'),/application\/json/);
assert.equal((await request('/api/state',{method:'PUT',headers:{Cookie:cookie,Origin:'https://attacker.test'},body:'{}'})).status,403);
for(let i=0;i<5;i++)assert.equal((await request('/api/login',{method:'POST',headers:{Origin:origin,'CF-Connecting-IP':'bad-ip'},body:new URLSearchParams({password:'wrong'})})).status,401);
assert.equal((await request('/api/login',{method:'POST',headers:{Origin:origin,'CF-Connecting-IP':'bad-ip'},body:new URLSearchParams({password:'test-pass'})})).status,429);
const agendaEvent={id:'cross-device-show',title:'Show de teste',status:'confirmed',start:'2026-12-10T19:00:00-03:00',end:'2026-12-10T21:00:00-03:00',client:'Teste',location:'Local',notes:'',fee:350000,cost:190000,received:100000};
const withAgenda={...payload,state:{...payload.state,agenda:[agendaEvent]}};
assert.equal((await save(1,withAgenda)).status,200);
const onOtherDevice=await (await request('/api/state',{headers:{Cookie:cookie2}})).json();assert.deepEqual(onOtherDevice.payload.state.agenda,[agendaEvent]);assert.deepEqual(onOtherDevice.payload.state.stats,payload.state.stats);
assert.equal((await save(2,{...withAgenda,state:{...withAgenda.state,agenda:[{...agendaEvent,received:350001}]}})).status,400);
assert.equal((await save(1,payload)).status,409);
const marketing={smartLink:'https://bnds.us/test-link'};
assert.equal((await save(2,{...withAgenda,state:{...withAgenda.state,marketing}})).status,200);
assert.deepEqual((await (await request('/api/state',{headers:{Cookie:cookie2}})).json()).payload.state.marketing,marketing);
assert.equal((await save(3,{...withAgenda,state:{...withAgenda.state,marketing:{smartLink:'javascript:alert(1)'}}})).status,400);
assert.equal((await request('/bandsintown.html')).headers.get('content-type'),'text/html; charset=utf-8');
const widgetPage=await request('/bandsintown.html',{headers:{Cookie:cookie}});assert.equal(widgetPage.status,200);assert.equal(widgetPage.headers.get('content-type'),'text/html; charset=utf-8');assert.match(await widgetPage.text(),/bit-widget-initializer/);
assert.equal((await request('/agenda-model.mjs',{headers:{Cookie:cookie}})).status,200);

// Isolated recovery through the authenticated state API, with an actual JSON file.
const {mkdtempSync,writeFileSync,rmSync}=await import('node:fs');
const {tmpdir}=await import('node:os');
const {join}=await import('node:path');
const backupDir=mkdtempSync(join(tmpdir(),'omni-recovery-'));
try {
 const before=await (await request('/api/state',{headers:{Cookie:cookie}})).json();
 const backupPath=join(backupDir,'state.json');
 writeFileSync(backupPath,JSON.stringify(before.payload),{mode:0o600});
 const restored=JSON.parse(readFileSync(backupPath,'utf8'));
 const fresh=new DatabaseSync(':memory:');
 try{
 fresh.exec(readFileSync('drizzle/0000_panel_cloud.sql','utf8'));
 const freshDB={prepare(sql){let args=[];return {bind(...values){args=values;return this},async first(){return fresh.prepare(sql).get(...args)||null},async run(){return {meta:{changes:Number(fresh.prepare(sql).run(...args).changes)}}}}},async batch(items){fresh.exec('BEGIN');try{const out=[];for(const stmt of items)out.push(await stmt.run());fresh.exec('COMMIT');return out}catch(e){fresh.exec('ROLLBACK');throw e}}};
 const isolated=(path,options={})=>worker.fetch(new Request(origin+path,options),{...env,DB:freshDB},{});
 const logged=await isolated('/api/login',{method:'POST',headers:{Origin:origin},body:new URLSearchParams({password:'test-pass'})});
 assert.equal(logged.status,303);
 const headers={Cookie:logged.headers.get('set-cookie').split(';')[0],Origin:origin,'Content-Type':'application/json'};
 const put=(revision,payload)=>isolated('/api/state',{method:'PUT',headers,body:JSON.stringify({revision,payload})});
 assert.equal((await put(0,restored)).status,200);
 const result=await (await isolated('/api/state',{headers})).json();
 assert.deepEqual(result.payload,before.payload);
 assert.equal(result.payload.state.agenda[0].id,agendaEvent.id);
 assert.equal(result.payload.state.inbox.aProcessar[0].id,'t1');
 assert.equal((await put(0,restored)).status,409);
 assert.equal((await put(1,{...restored,state:{...restored.state,agenda:[agendaEvent,agendaEvent]}})).status,400);
 assert.deepEqual((await (await isolated('/api/state',{headers})).json()).payload,before.payload);
 const failingDB={...freshDB,prepare(sql){if(sql.startsWith('UPDATE panel_state'))throw Error('Injected DB failure');return freshDB.prepare(sql);}};
 const failure=await worker.fetch(new Request(origin+'/api/state',{method:'PUT',headers,body:JSON.stringify({revision:1,payload:restored})}),{...env,DB:failingDB},{});
 assert.equal(failure.status,503);
 assert.deepEqual((await (await isolated('/api/state',{headers})).json()).payload,before.payload);
 console.log('Isolated state JSON backup/restore, IDs, duplicate rejection and DB failure verified.');
 }finally{fresh.close();}
}finally{rmSync(backupDir,{recursive:true,force:true});}
assert.equal((await request('/api/logout',{method:'POST',headers:{Cookie:cookie,Origin:origin}})).status,303);assert.equal((await request('/api/state',{headers:{Cookie:cookie}})).status,401);
console.log('Verificado: senha, limite de tentativas, sessão, proteção de escrita, banco compartilhado em duas sessões, conflito de edição e logout.');
