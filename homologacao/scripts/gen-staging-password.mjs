#!/usr/bin/env node
/**
 * gen-staging-password.mjs — gera salt + hash PBKDF2 para a senha de
 * HOMOLOGAÇÃO do painel. Mesmo formato do Worker (worker/index.mjs):
 * PBKDF2, 100 000 iterações, SHA-256, 32 bytes, saída em hexadecimal.
 *
 * Uso: node scripts/gen-staging-password.mjs
 * A senha é lida do stdin (digite e pressione Enter; não aparece em
 * histórico de shell nem em arquivo). O script imprime salt e hash para
 * colar como segredos PANEL_PASSWORD_SALT e PANEL_PASSWORD_HASH no Worker
 * de staging (wrangler secret put ou Dashboard). Nada é gravado em disco.
 * Use uma senha NOVA, diferente da senha de produção.
 */
import { pbkdf2Sync, randomBytes } from 'node:crypto';
import { createInterface } from 'node:readline';

const rl = createInterface({ input: process.stdin, output: process.stdout });
rl.question('Senha de HOMOLOGAÇÃO (nova, diferente da de produção): ', (password) => {
  rl.close();
  if (!password || password.length < 8) {
    console.error('Senha muito curta (mínimo 8 caracteres). Nada foi gerado.');
    process.exit(1);
  }
  const salt = randomBytes(16).toString('hex');
  const hash = pbkdf2Sync(password, salt, 100000, 32, 'sha256').toString('hex');
  console.log('PANEL_PASSWORD_SALT=' + salt);
  console.log('PANEL_PASSWORD_HASH=' + hash);
  console.log('Guarde a senha no seu gerenciador de senhas. Estes valores vão para o Worker de staging com `wrangler secret put`.');
});
