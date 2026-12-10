import assert from 'node:assert/strict';
import { dailyOperations } from '../web/tour-model.mjs';
import { money, validDailySnapshot, emptyDailySnapshot, topFive } from '../web/daily-model.mjs';
import { dailyRequest } from '../worker/daily.mjs';

const snap = () => ({
  version: 1,
  date: '2026-12-09',
  updatedAt: '2026-12-09T20:00:00-03:00',
  finance: {
    balanceCents: 43,
    inCents: 757907,
    outCents: 826785,
    periodDays: 60,
    overdue: [{ label: 'Show Lagoa da Prata', amountCents: 75000, due: '2026-12-04' }],
  },
  mail: { inbox: 153, payments: 75, contracts: 6, shows: 6, govJustice: 32, trash: 0 },
  manual: { instagram: 'Pausa de 24h até 10/12.', notes: ['Renovar certificado digital.'] },
});

assert.ok(validDailySnapshot(snap()));
assert.ok(!validDailySnapshot({ ...snap(), version: 2 }));
assert.ok(!validDailySnapshot({ ...snap(), finance: { ...snap().finance, balanceCents: 1.5 } }));
assert.ok(!validDailySnapshot({ ...snap(), mail: { ...snap().mail, inbox: -1 } }));
assert.ok(!validDailySnapshot({ ...snap(), manual: { instagram: '', notes: ['ok', 'x'.repeat(501)] } }));
assert.ok(!validDailySnapshot({ ...snap(), finance: { ...snap().finance, overdue: [{ label: 'x', amountCents: 1, due: 'ontem' }] } }));
assert.ok(validDailySnapshot(emptyDailySnapshot('2026-12-09')));
assert.equal(money(206591), 'R$\u00A02.065,91');

// topFive: one queue only, max 5, no duplicates, manual notes first.
const now = Date.parse('2026-12-09T10:00:00-03:00');
const base = { status: 'confirmed', client: 'Cliente', location: 'Local', fee: 10000, received: 0 };
const ev = (id, start, end, extra = {}) => ({ ...base, id, title: id, start, end, ...extra });
const rows = [
  ev('hoje', '2026-12-09T11:00:00-03:00', '2026-12-09T13:00:00-03:00'),
  ev('conflito', '2026-12-09T12:00:00-03:00', '2026-12-09T14:00:00-03:00', { status: 'planned' }),
  ev('vencido', '2026-12-08T12:00:00-03:00', '2026-12-08T14:00:00-03:00', { received: 3000 }),
];
const daily = dailyOperations(rows, { alta: [{ id: '1', text: 'Urgente', done: false }] }, now);
const five = topFive(daily, snap());
assert.equal(five.length, 5);
assert.equal(five[0].kind, 'manual');
assert.ok(new Set(five.map((i) => i.title)).size === five.length, 'nenhum compromisso repetido nas 5 coisas');
assert.deepEqual(topFive(daily, null).map((i) => i.kind), ['today', 'today', 'payment', 'task']);
assert.deepEqual(topFive(dailyOperations([], {}, now), emptyDailySnapshot('2026-12-09')), []);

// Worker handler with a stub D1: GET empty, PUT valid, GET stored, PUT invalid rejected.
function stubDb() {
  let stored = null;
  return {
    prepare(sql) {
      return {
        bind(...args) {
          return {
            first: async () => (stored ? { payload: stored } : null),
            run: async () => {
              stored = args[1];
              return { meta: { changes: 1 } };
            },
          };
        },
      };
    },
  };
}
const env = { DB: stubDb() };
const sameOrigin = () => true;
const get = await dailyRequest(new Request('https://painel.test/api/daily'), env, { sameOrigin });
assert.equal(get.status, 200);
assert.deepEqual((await get.json()).snapshot, null);
const bad = await dailyRequest(
  new Request('https://painel.test/api/daily', { method: 'PUT', body: JSON.stringify({ version: 9 }) }),
  env,
  { sameOrigin }
);
assert.equal(bad.status, 400);
const put = await dailyRequest(
  new Request('https://painel.test/api/daily', { method: 'PUT', body: JSON.stringify(snap()) }),
  env,
  { sameOrigin }
);
assert.equal(put.status, 200);
const get2 = await dailyRequest(new Request('https://painel.test/api/daily'), env, { sameOrigin });
assert.deepEqual((await get2.json()).snapshot, snap());
const wrongOrigin = await dailyRequest(
  new Request('https://painel.test/api/daily', { method: 'PUT', body: JSON.stringify(snap()) }),
  env,
  { sameOrigin: () => false }
);
assert.equal(wrongOrigin.status, 403);
console.log('Daily snapshot verified: contract, top five from one queue, Worker GET/PUT with stub D1.');
