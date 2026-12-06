// A background integrity check, run once after the app opens. It is the same
// audit Settings offers, kept here so Office can report it without the user
// having to press anything after an offline crash or a restore.

import { integrityIssues } from './validate.js';

export const health = {
  checkedAt: '',
  busy: false,
  ok: null,
  errors: 0,
  warnings: 0,
  issues: [],
};

export function runHealthCheck(data, { force = false } = {}) {
  if (health.busy) return;
  if (health.checkedAt && !force) return;
  health.busy = true;

  const run = () => {
    try {
      const audit = integrityIssues(data);
      health.ok = Boolean(audit?.ok);
      health.errors = Array.isArray(audit?.errors) ? audit.errors.length : 0;
      health.warnings = Array.isArray(audit?.warnings) ? audit.warnings.length : 0;
      health.issues = Array.isArray(audit?.issues) ? audit.issues : [];
    } catch (err) {
      health.ok = false;
      health.errors = 1;
      health.warnings = 0;
      health.issues = [{ level: 'error', message: err.message }];
    } finally {
      health.checkedAt = new Date().toISOString();
      health.busy = false;
    }
  };

  // Never delay the first paint for a full audit.
  if (typeof requestIdleCallback === 'function') requestIdleCallback(run, { timeout: 3000 });
  else setTimeout(run, 0);
}
