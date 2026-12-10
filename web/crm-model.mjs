/**
 * CRM — OMNI LEGACY. BLOCKED until its own homologation.
 *
 * This module only prepares the structure: unique identifiers and record
 * validation, pure functions, no DOM, no network, no storage. It is NOT
 * wired into web/index.html, NOT wired into the Worker, and it creates,
 * reads, updates or deletes nothing. Do not activate the CRM by importing
 * this module from a page — activation requires the homologation plan in
 * ~/workspace/omni-legacy/homologacao-crm.md to be approved and executed.
 */
export const CRM_BLOCKED = true;
export const CRM_STATUS = {
  blocked: true,
  reason: 'CRM bloqueado até homologação própria (plano em homologacao-crm.md).',
};

const KINDS = { CLI: 'Contato', CON: 'Conta', EVT: 'Evento', NEG: 'Negociação', DOC: 'Documento' };

/** Unique identifier, e.g. CLI-000001. Returns null for any invalid input. */
export function crmId(kind, n) {
  if (!Object.hasOwn(KINDS, kind)) return null;
  if (!Number.isSafeInteger(n) || n < 1 || n > 999999) return null;
  return kind + '-' + String(n).padStart(6, '0');
}

/** True only for identifiers produced by crmId. */
export function validCrmId(id) {
  if (typeof id !== 'string') return false;
  const m = /^([A-Z]{3})-(\d{6})$/.exec(id);
  return !!m && Object.hasOwn(KINDS, m[1]) && Number(m[2]) >= 1;
}

const isText = (v, max) => typeof v === 'string' && v.length <= max;
const isEmail = (v) => v === '' || /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(v);

/**
 * Minimal contact record. Personal data (núcleo 03, CPF) is NEVER a CRM
 * record: the commercial CRM holds only business contacts, per governance.
 */
export function validCrmContact(c) {
  if (!c || typeof c !== 'object' || Array.isArray(c)) return false;
  if (!validCrmId(c.id) || !c.id.startsWith('CLI-')) return false;
  if (!isText(c.name, 200) || !c.name.trim()) return false;
  if (c.phone !== undefined && !isText(c.phone, 40)) return false;
  if (c.email !== undefined && (!isText(c.email, 200) || !isEmail(c.email))) return false;
  if (c.org !== undefined && !isText(c.org, 200)) return false;
  if (
    c.kind !== undefined &&
    !['Contratante', 'Cliente', 'Artista', 'Fornecedor', 'Instituição'].includes(c.kind)
  )
    return false;
  return true;
}
