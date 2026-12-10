import {mkdirSync,writeFileSync,copyFileSync,rmSync} from 'node:fs';
import {loginPage} from '../worker/index.mjs';
const context=process.env.CONTEXT;
const production=context==='production';
const PROD_WORKER_URL='https://painel-ferdynan-omni-231026.goldenwhale131.chatgpt.site';
// Staging is opt-in and fail-closed: only a deploy/branch preview whose
// STAGING_WORKER_URL env var (Netlify, scope "Deploy Previews") points at
// the dedicated staging Worker gets proxied. The value must match exactly
// https://painel-ferdynan-staging.<subdomínio>.workers.dev — one single
// label between "painel-ferdynan-staging." and ".workers.dev", with no
// path, query, port or extra subdomain. Any other value keeps the block.
const stagingUrl=(process.env.STAGING_WORKER_URL||'').trim().replace(/\/$/,'');
const STAGING_WORKER_URL_PATTERN=/^https:\/\/painel-ferdynan-staging\.[A-Za-z0-9-]+\.workers\.dev$/;
const staging=(context==='deploy-preview'||context==='branch-deploy')&&STAGING_WORKER_URL_PATTERN.test(stagingUrl);
mkdirSync('netlify-public',{recursive:true});
rmSync('netlify-public/_redirects',{force:true});
if(production){
 writeFileSync('netlify-public/index.html',loginPage());
 writeFileSync('netlify-public/_redirects','/aline /aline/index.html 200!\n/aline/ /aline/index.html 200!\n/Aline /aline 301!\n/Aline/ /aline 301!\n/* '+PROD_WORKER_URL+'/:splat 200!\n');
 mkdirSync('netlify-public/aline',{recursive:true});
 for(const file of ['index.html','preview.svg','aline-compartilhar.jpg'])copyFileSync('Aline/'+file,'netlify-public/aline/'+file);
}else if(staging){
 // Homologação: mesmas rotas da produção, mas para o Worker de staging.
 // A prévia continua com no-store e noindex; nada de produção é servido.
 writeFileSync('netlify-public/index.html',loginPage());
 writeFileSync('netlify-public/_redirects','/aline /aline/index.html 200!\n/aline/ /aline/index.html 200!\n/Aline /aline 301!\n/Aline/ /aline 301!\n/* '+stagingUrl+'/:splat 200!\n');
 mkdirSync('netlify-public/aline',{recursive:true});
 for(const file of ['index.html','preview.svg','aline-compartilhar.jpg'])copyFileSync('Aline/'+file,'netlify-public/aline/'+file);
 writeFileSync('netlify-public/_headers','/*\n  Cache-Control: no-store\n  X-Robots-Tag: noindex, nofollow\n');
}else{
 // No production proxy, credentials, application assets or login in non-production builds.
 const blocked='<!doctype html><html lang="pt-BR"><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Homologação bloqueada</title><h1>Homologação indisponível</h1><p>O servidor independente ainda não foi autorizado e verificado. Nenhum dado de produção pode ser acessado por esta prévia.</p></html>';
 rmSync('netlify-public/aline',{recursive:true,force:true});
 writeFileSync('netlify-public/index.html',blocked);
 writeFileSync('netlify-public/_redirects','/* /index.html 503!\n');
 writeFileSync('netlify-public/_headers','/*\n  Cache-Control: no-store\n  X-Robots-Tag: noindex, nofollow\n  Content-Security-Policy: default-src \'none\'; frame-ancestors \'none\'; form-action \'none\'\n');
}
if(production)rmSync('netlify-public/_headers',{force:true});
console.log(production?'Production routing generated.':staging?'Staging routing generated.':'Non-production build blocked: no upstream.');
