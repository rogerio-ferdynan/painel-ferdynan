#!/usr/bin/env node
/**
 * seed-staging.mjs — gera seed-staging.sql com dados 100% FICTÍCIOS
 * para o D1 de homologação. Sem rede, sem credencial, sem dado real.
 *
 * Uso (na raiz do repo, após aplicar as migrações no D1 de staging):
 *   node homologacao/scripts/seed-staging.mjs > seed-staging.sql
 *   wrangler d1 execute painel-ferdynan-staging-db \
 *     --config wrangler.staging.jsonc --file seed-staging.sql
 * O script roda a partir de homologacao/scripts/ e importa
 * web/daily-model.mjs da raiz (../../web/daily-model.mjs).
 *
 * O payload de panel_state respeita o contrato validPayload de
 * worker/index.mjs; o snapshot respeita validDailySnapshot de
 * web/daily-model.mjs. Tudo marcado como fictício/teste.
 */
import { validDailySnapshot } from '../../web/daily-model.mjs';

const sqlEscape = (s) => s.replace(/'/g, "''");

const statePayload = {
  state: {
    stats: { showsFicticios: 2, tarefasFicticias: 3 },
    inbox: {
      aProcessar: [
        { id: 'seed-1', text: '[FICTÍCIO] Ligar para casa de show de teste', done: false, tag: 'teste' },
      ],
      alta: [
        { id: 'seed-2', text: '[FICTÍCIO] Confirmar data do show de teste', done: false },
      ],
      media: [],
      delegar: [],
    },
    agenda: [],
  },
  fields: { cidadeFicticia: 'Cidade Teste', telefoneFicticio: '(00) 00000-0000' },
  pricing2026: { cachêFicticio: 1000, custoFicticio: 100 },
};

const snapshot = {
  version: 1,
  date: '2026-12-10',
  updatedAt: '2026-12-10T12:00:00.000Z',
  finance: {
    balanceCents: 12345,
    inCents: 100000,
    outCents: 87655,
    periodDays: 30,
    overdue: [{ label: '[FICTÍCIO] Cliente de teste', amountCents: 5000, due: '2026-12-09' }],
  },
  mail: { inbox: 3, payments: 1, contracts: 1, shows: 1, govJustice: 0, trash: 0 },
  manual: {
    instagram: '[FICTÍCIO] Conta de teste pausada',
    notes: ['[FICTÍCIO] Homologação: conferir a Central de Controle'],
  },
};

if (!validDailySnapshot(snapshot)) {
  console.error('Snapshot fictício inválido: confira o contrato em web/daily-model.mjs.');
  process.exit(1);
}

const lines = [
  '-- seed-staging.sql — DADOS FICTÍCIOS DE HOMOLOGAÇÃO. Nunca aplicar no D1 de produção.',
  `INSERT INTO panel_state (id, payload, revision, updated_at) VALUES ('main', '${sqlEscape(JSON.stringify(statePayload))}', 1, '2026-12-10T12:00:00.000Z') ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, revision = 1, updated_at = excluded.updated_at;`,
  `INSERT INTO panel_daily_snapshots (id, payload, updated_at) VALUES ('latest', '${sqlEscape(JSON.stringify(snapshot))}', '2026-12-10T12:00:00.000Z') ON CONFLICT(id) DO UPDATE SET payload = excluded.payload, updated_at = excluded.updated_at;`,
];
console.log(lines.join('\n'));
