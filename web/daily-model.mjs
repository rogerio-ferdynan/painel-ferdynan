/**
 * Daily snapshot model — OMNI LEGACY, núcleo 08.
 *
 * Pure functions, no DOM, no network, no secrets.
 *
 * The snapshot is AGGREGATED data only (totals and counts, already computed
 * outside the panel by the official Asaas / Zoho Mail connectors). It never
 * contains API keys, tokens, passwords, CPFs, full e-mail bodies or any
 * credential. Values are in integer cents, exactly like agenda-model.mjs.
 *
 * The "5 coisas" list (topFive) is derived from ONE queue only: the daily
 * decision queue of the PR nº 2 (dailyOperations in tour-model.mjs) plus the
 * manual notes of the snapshot. There is no second, parallel daily queue.
 */
export function money(n) {
  return (n / 100).toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' });
}

const isInt = (v, min, max) => Number.isSafeInteger(v) && v >= min && v <= max;
const isText = (v, max) => typeof v === 'string' && v.length <= max;
const isDate = (v) => typeof v === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(v) && Number.isFinite(Date.parse(v));

function validOverdue(list) {
  if (!Array.isArray(list) || list.length > 20) return false;
  return list.every(
    (o) =>
      !!o &&
      typeof o === 'object' &&
      isText(o.label, 200) &&
      o.label.trim() &&
      isInt(o.amountCents, 0, 1000000000000) &&
      isDate(o.due)
  );
}

function validCounts(m) {
  if (!m || typeof m !== 'object') return false;
  return ['inbox', 'payments', 'contracts', 'shows', 'govJustice', 'trash'].every((k) =>
    isInt(m[k], 0, 1000000)
  );
}

/** Strict contract for a daily snapshot. Returns true only if every field is valid. */
export function validDailySnapshot(s) {
  if (!s || typeof s !== 'object' || Array.isArray(s)) return false;
  if (s.version !== 1) return false;
  if (!isDate(s.date)) return false;
  if (typeof s.updatedAt !== 'string' || !Number.isFinite(Date.parse(s.updatedAt))) return false;
  const f = s.finance;
  if (!f || typeof f !== 'object') return false;
  if (!isInt(f.balanceCents, -1000000000000, 1000000000000)) return false;
  if (!isInt(f.inCents, 0, 1000000000000) || !isInt(f.outCents, 0, 1000000000000)) return false;
  if (!isInt(f.periodDays, 1, 366)) return false;
  if (!validOverdue(f.overdue)) return false;
  if (!validCounts(s.mail)) return false;
  const man = s.manual;
  if (!man || typeof man !== 'object') return false;
  if (!isText(man.instagram, 500)) return false;
  if (!Array.isArray(man.notes) || man.notes.length > 10) return false;
  if (!man.notes.every((n) => isText(n, 500) && n.trim())) return false;
  return true;
}

/** Empty snapshot template — every field present, every value neutral. No real data. */
export function emptyDailySnapshot(date) {
  return {
    version: 1,
    date,
    updatedAt: new Date().toISOString(),
    finance: { balanceCents: 0, inCents: 0, outCents: 0, periodDays: 30, overdue: [] },
    mail: { inbox: 0, payments: 0, contracts: 0, shows: 0, govJustice: 0, trash: 0 },
    manual: { instagram: '', notes: [] },
  };
}

const dateShort = (iso) =>
  new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    dateStyle: 'short',
    timeStyle: 'short',
  }).format(new Date(iso));

/**
 * The 5 things that deserve attention today, from a single queue.
 * Priority order (fixed, same as the Central de Controle):
 *  1. manual notes (explicit human flags, e.g. Instagram pause) — at most 2
 *  2. today's / in-progress commitments
 *  3. agenda conflicts (trying now would collide)
 *  4. confirmed, ended commitments with money to receive
 *  5. high-priority pending tasks
 *  6. unconfirmed negotiations (including past dates)
 * Never repeats the same event twice; never more than 5 items.
 */
export function topFive(daily, snapshot) {
  const out = [];
  const seen = new Set();
  const push = (kind, title, detail, source, key) => {
    if (out.length >= 5 || !title) return;
    const dedupe = key || kind + '|' + title;
    if (seen.has(dedupe)) return;
    seen.add(dedupe);
    out.push({ kind, title, detail: detail || '', source });
  };
  const snap = snapshot && validDailySnapshot(snapshot) ? snapshot : null;
  if (snap) {
    for (const note of snap.manual.notes) push('manual', note, '', 'Anotação manual');
    if (snap.manual.instagram) push('manual', 'Instagram / Meta: ' + snap.manual.instagram, '', 'Anotação manual');
  }
  const d = daily || {};
  for (const e of d.todayEvents || [])
    push('today', e.title, dateShort(e.start), 'Agenda do painel', 'event|' + e.id);
  for (const e of d.conflicts || [])
    push('conflict', 'Conflito: ' + e.title, dateShort(e.start), 'Agenda do painel', 'event|' + e.id);
  for (const e of d.payments || [])
    push('payment', 'Receber: ' + e.title, money(e.fee - e.received) + ' a receber', 'Agenda do painel', 'event|' + e.id);
  for (const t of d.urgent || []) push('task', t.text, '', 'Tarefas do painel');
  for (const e of d.negotiations || [])
    push('negotiation', 'Negociação aberta: ' + e.title, dateShort(e.start), 'Agenda do painel', 'event|' + e.id);
  return out;
}
