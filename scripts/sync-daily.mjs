#!/usr/bin/env node
/**
 * sync-daily.mjs — send ONE aggregated daily snapshot to the panel.
 *
 * Usage:
 *   node scripts/sync-daily.mjs --file snapshot.json [--dry-run]
 *   node scripts/sync-daily.mjs --file snapshot.json --url https://painel.rogerioferdynan.com
 *
 * The snapshot JSON must match the contract in web/daily-model.mjs
 * (validDailySnapshot): aggregated numbers only — Asaas balance, in/out
 * totals, overdue charges; Zoho Mail folder counts; manual notes.
 * It must NEVER contain API keys, tokens, passwords or credentials.
 *
 * How the JSON is produced (outside the panel, with the official connectors):
 *   Asaas:  ~/workspace/custom-connectors/custom.asaas/bin/asaas.py balance
 *           + statement --start/--end + payments --status OVERDUE
 *   Zoho:   ~/workspace/custom-connectors/custom.zoho-mail/bin/zoho_mail.py folders
 *   Manual: Instagram / Meta status is always typed by hand, never inferred.
 *
 * Auth: the panel session cookie, from the environment only —
 *   PANEL_SESSION=<value of the __Host-ferdynan_session cookie>
 *   PANEL_URL=<panel origin, default https://painel.rogerioferdynan.com>
 * Nothing is written to the repo, to disk, or to any log.
 */
import { readFileSync } from 'node:fs';
import { validDailySnapshot } from '../web/daily-model.mjs';

const args = process.argv.slice(2);
const file = args[args.indexOf('--file') + 1];
const dryRun = args.includes('--dry-run');
const url = args[args.indexOf('--url') + 1] || process.env.PANEL_URL || 'https://painel.rogerioferdynan.com';
if (!file) {
  console.error('Uso: node scripts/sync-daily.mjs --file snapshot.json [--dry-run] [--url <origem>]');
  process.exit(2);
}
let snapshot;
try {
  snapshot = JSON.parse(readFileSync(file, 'utf8'));
} catch {
  console.error('Não foi possível ler o arquivo do instantâneo.');
  process.exit(2);
}
if (!validDailySnapshot(snapshot)) {
  console.error('Instantâneo inválido: confira o contrato em web/daily-model.mjs.');
  process.exit(1);
}
if (dryRun) {
  console.log('Instantâneo válido (dry-run, nada enviado). Data: ' + snapshot.date);
  process.exit(0);
}
const session = process.env.PANEL_SESSION;
if (!session) {
  console.error('Defina PANEL_SESSION com o cookie de sessão do painel (nunca cole em arquivos).');
  process.exit(2);
}
const response = await fetch(url.replace(/\/$/, '') + '/api/daily', {
  method: 'PUT',
  headers: { 'Content-Type': 'application/json', Cookie: '__Host-ferdynan_session=' + session },
  body: JSON.stringify(snapshot),
  signal: AbortSignal.timeout(15000),
});
if (!response.ok) {
  console.error('Falha ao enviar o instantâneo: HTTP ' + response.status);
  process.exit(1);
}
console.log('Instantâneo enviado. Atualizado em: ' + (await response.json()).updatedAt);
