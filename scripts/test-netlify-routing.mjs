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

  const build=context=>execFileSync(process.execPath,[join(root,'scripts/build-netlify.mjs')],{
    cwd:root,encoding:'utf8',env:{...process.env,CONTEXT:context}
  });
  const output=join(root,'netlify-public');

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

  build('production');
  const production=readFileSync(join(output,'index.html'),'utf8');
  const productionRoutes=readFileSync(join(output,'_redirects'),'utf8');
  assert.match(production,/Senha de acesso/);
  assert.match(productionRoutes,/painel-ferdynan-omni-231026\.goldenwhale131\.chatgpt\.site/);
  assert.equal(existsSync(join(output,'aline','index.html')),true);
  assert.equal(existsSync(join(output,'_headers')),false);

  console.log('Netlify routing verified: preview fails closed; production proxy and public Aline route are generated only for production.');
} finally {
  rmSync(root,{recursive:true,force:true});
}
