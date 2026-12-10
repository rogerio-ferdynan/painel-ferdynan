import assert from 'node:assert/strict';
import {cpSync,existsSync,mkdtempSync,mkdirSync,readFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {execFileSync} from 'node:child_process';

const root=mkdtempSync(join(tmpdir(),'omni-netlify-routing-'));
try {
  for (const dir of ['worker','web','Aline']) cpSync(dir,join(root,dir),{recursive:true});
  mkdirSync(join(root,'scripts'));
  cpSync('scripts/build-netlify.mjs',join(root,'scripts/build-netlify.mjs'));

  const build=(context,extraEnv={})=>execFileSync(process.execPath,[join(root,'scripts/build-netlify.mjs')],{
    cwd:root,encoding:'utf8',env:{...process.env,CONTEXT:context,...extraEnv}
  });
  const output=join(root,'netlify-public');

  // A fail-closed build must serve the block page with a 503 redirect and
  // must not route to the supplied host nor to the production host.
  const assertFailClosed=(stagingWorkerUrl,forbiddenHostPattern)=>{
    build('deploy-preview',{STAGING_WORKER_URL:stagingWorkerUrl});
    const blocked=readFileSync(join(output,'index.html'),'utf8');
    const routes=readFileSync(join(output,'_redirects'),'utf8');
    assert.match(blocked,/Homologação indisponível/);
    assert.match(routes,/\/\* \/index\.html 503!/);
    assert.doesNotMatch(routes,forbiddenHostPattern);
    assert.doesNotMatch(routes,/goldenwhale131|painel-ferdynan-omni/);
    assert.equal(existsSync(join(output,'aline')),false);
  };

  build('deploy-preview');
  const preview=readFileSync(join(output,'index.html'),'utf8');
  const previewRoutes=readFileSync(join(output,'_redirects'),'utf8');
  const previewHeaders=readFileSync(join(output,'_headers'),'utf8');
  assert.match(preview,/Homologação indisponível/);
  assert.match(previewRoutes,/\/\* \/index\.html 503!/);
  assert.doesNotMatch(previewRoutes,/goldenwhale131|painel-ferdynan-omni/);
  assert.doesNotMatch(preview,/Senha de acesso|Seu painel, protegido/);
  assert.match(previewHeaders,/Cache-Control: no-store/);
  assert.match(previewHeaders,/Content-Security-Policy: default-src 'none'/);
  assert.equal(existsSync(join(output,'aline')),false);

  build('deploy-preview',{STAGING_WORKER_URL:'https://painel-ferdynan-staging.exemplo.workers.dev'});
  const staging=readFileSync(join(output,'index.html'),'utf8');
  const stagingRoutes=readFileSync(join(output,'_redirects'),'utf8');
  const stagingHeaders=readFileSync(join(output,'_headers'),'utf8');
  assert.match(staging,/Senha de acesso/);
  assert.match(stagingRoutes,/painel-ferdynan-staging\.exemplo\.workers\.dev\/:splat 200!/);
  assert.doesNotMatch(stagingRoutes,/goldenwhale131|painel-ferdynan-omni/);
  assert.match(stagingHeaders,/Cache-Control: no-store/);
  assert.match(stagingHeaders,/noindex/);
  assert.equal(existsSync(join(output,'aline','index.html')),true);

  // Guard: a staging variable pointing at the production Worker must still fail closed.
  assertFailClosed('https://painel-ferdynan-omni-231026.goldenwhale131.chatgpt.site',/painel-ferdynan-omni-231026\.goldenwhale131\.chatgpt\.site/);

  // Guard: the strict allowlist rejects anything that is not exactly
  // https://painel-ferdynan-staging.<one-label>.workers.dev.
  assertFailClosed('https://evil.example.com/x',/evil\.example\.com/);
  assertFailClosed('http://painel-ferdynan-staging.algo.workers.dev',/painel-ferdynan-staging\.algo\.workers\.dev/);
  assertFailClosed('https://painel-ferdynan-staging.algo.workers.dev/extra',/painel-ferdynan-staging\.algo\.workers\.dev/);
  assertFailClosed('https://painel-ferdynan-stagingx.workers.dev',/painel-ferdynan-stagingx\.workers\.dev/);
  assertFailClosed('https://painel-ferdynan-staging.algo.workers.dev:8443',/painel-ferdynan-staging\.algo\.workers\.dev/);

  build('production');
  const production=readFileSync(join(output,'index.html'),'utf8');
  const productionRoutes=readFileSync(join(output,'_redirects'),'utf8');
  assert.match(production,/Senha de acesso/);
  assert.match(productionRoutes,/painel-ferdynan-omni-231026\.goldenwhale131\.chatgpt\.site/);
  assert.equal(existsSync(join(output,'aline','index.html')),true);
  assert.equal(existsSync(join(output,'_headers')),false);

  console.log('Netlify routing verified: preview fails closed without staging, proxies to staging when configured, never to production; production proxy and public Aline route are generated only for production.');
} finally {
  rmSync(root,{recursive:true,force:true});
}
