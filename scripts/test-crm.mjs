import assert from 'node:assert/strict';
import { CRM_BLOCKED, CRM_STATUS, crmId, validCrmId, validCrmContact } from '../web/crm-model.mjs';

// The CRM stays blocked: this module only prepares identifiers and validation.
assert.equal(CRM_BLOCKED, true);
assert.equal(CRM_STATUS.blocked, true);
assert.equal(crmId('CLI', 1), 'CLI-000001');
assert.equal(crmId('CON', 42), 'CON-000042');
assert.equal(crmId('EVT', 2026), 'EVT-002026');
assert.equal(crmId('NEG', 7), 'NEG-000007');
assert.equal(crmId('DOC', 999999), 'DOC-999999');
assert.equal(crmId('CLI', 0), null);
assert.equal(crmId('CLI', 1000000), null);
assert.equal(crmId('XXX', 1), null);
assert.equal(crmId('CLI', 1.5), null);
assert.ok(validCrmId('CLI-000001'));
assert.ok(!validCrmId('CLI-000000'));
assert.ok(!validCrmId('CLI-1'));
assert.ok(!validCrmId('XXX-000001'));
assert.ok(validCrmContact({ id: 'CLI-000001', name: 'Contratante Teste', kind: 'Contratante', email: 'a@b.com' }));
assert.ok(!validCrmContact({ id: 'CLI-000001', name: '' }));
assert.ok(!validCrmContact({ id: 'CON-000001', name: 'x' }));
assert.ok(!validCrmContact({ id: 'CLI-000001', name: 'x', email: 'not-an-email' }));
console.log('CRM structure verified (blocked): identifiers CLI/CON/EVT/NEG/DOC and contact validation.');
