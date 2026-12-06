// Identities: the FROM block printed on every document. You can keep several
// (personal, each company, each location) and every document records which one
// it used. Kept in localStorage: they are yours, they never leave the machine,
// and they are not part of the synced data.

import { uid } from './lib.js';

const IDENTITIES_KEY = 'moneycraft.identities';
const ACTIVE_KEY = 'moneycraft.activeIdentity';
const LEGACY_KEY = 'moneycraft.business';

const DEFAULT_IDENTITY = {
  id: 'default',
  label: 'Default',
  name: 'Your business name',
  email: '',
  phone: '',
  address: '',
  website: '',
  bank: '',
  terms: 'Payment due within 30 days.',
};

function writeIdentities(list) {
  try {
    localStorage.setItem(IDENTITIES_KEY, JSON.stringify(list));
  } catch {
    /* storage full or blocked: identities simply do not persist */
  }
  return list;
}

function readIdentities() {
  try {
    const parsed = JSON.parse(localStorage.getItem(IDENTITIES_KEY) || 'null');
    if (Array.isArray(parsed) && parsed.length) {
      return parsed.filter((row) => row && row.id).map((row) => ({ ...DEFAULT_IDENTITY, ...row }));
    }
  } catch {
    /* fall through to the legacy object */
  }

  // First run after this feature: turn the single invoice header into identity 1.
  let legacy = {};
  try {
    legacy = JSON.parse(localStorage.getItem(LEGACY_KEY) || '{}') || {};
  } catch {
    legacy = {};
  }
  const first = { ...DEFAULT_IDENTITY, ...legacy, id: 'default', label: legacy.label || 'Default' };
  writeIdentities([first]);
  return [first];
}

export function getIdentities() {
  return readIdentities();
}

export function getActiveIdentityId() {
  const list = readIdentities();
  let stored = null;
  try {
    stored = localStorage.getItem(ACTIVE_KEY);
  } catch {
    stored = null;
  }
  return list.some((row) => row.id === stored) ? stored : list[0].id;
}

export function setActiveIdentityId(id) {
  if (readIdentities().some((row) => row.id === id)) {
    try {
      localStorage.setItem(ACTIVE_KEY, id);
    } catch {
      /* ignore */
    }
  }
  return getActiveIdentityId();
}

export function getIdentity(id) {
  if (!id) return null;
  return readIdentities().find((row) => row.id === id) || null;
}

export function activeIdentity() {
  return getIdentity(getActiveIdentityId()) || readIdentities()[0] || { ...DEFAULT_IDENTITY };
}

export function identityOptions() {
  return readIdentities().map((row) => ({
    value: row.id,
    label: row.label ? `${row.label} — ${row.name}` : row.name,
  }));
}

/** Create or update one identity. A new row gets a fresh id. */
export function saveIdentity(patch) {
  const list = readIdentities();
  const index = list.findIndex((row) => row.id === patch.id);
  const row = { ...DEFAULT_IDENTITY, ...patch, id: patch.id || uid() };
  if (index >= 0) list[index] = row;
  else list.push(row);
  writeIdentities(list);
  if (!list.some((item) => item.id === getActiveIdentityId())) setActiveIdentityId(row.id);
  return row;
}

export function removeIdentity(id) {
  const list = readIdentities().filter((row) => row.id !== id);
  if (!list.length) return readIdentities();
  writeIdentities(list);
  if (getActiveIdentityId() === id) setActiveIdentityId(list[0].id);
  return list;
}

/** The active identity, for places that are not attached to one document. */
export function getBusiness() {
  return activeIdentity();
}

/** Kept for older callers: patches the active identity. */
export function saveBusiness(patch) {
  return saveIdentity({ ...activeIdentity(), ...patch });
}

/* ------------------------------- statement import helpers (this browser) */

const RULES_KEY = 'moneycraft.rules';
const MAPPINGS_KEY = 'moneycraft.mappings';

/** [{ id, match, categoryId }] — payee text -> category. */
export function getRules() {
  try {
    const list = JSON.parse(localStorage.getItem(RULES_KEY) || '[]');
    if (!Array.isArray(list)) return [];
    return list.filter((rule) => rule && rule.match && rule.categoryId);
  } catch {
    return [];
  }
}

export function saveRules(rules) {
  try {
    localStorage.setItem(RULES_KEY, JSON.stringify(rules));
  } catch {
    /* storage full or blocked: rules simply do not persist */
  }
  return rules;
}

/** Remember the column mapping for a bank's CSV header row. */
export function getSavedMapping(headerSignature) {
  try {
    const all = JSON.parse(localStorage.getItem(MAPPINGS_KEY) || '{}');
    return all[headerSignature] || null;
  } catch {
    return null;
  }
}

export function saveMapping(headerSignature, mapping) {
  try {
    const all = JSON.parse(localStorage.getItem(MAPPINGS_KEY) || '{}');
    all[headerSignature] = mapping;
    localStorage.setItem(MAPPINGS_KEY, JSON.stringify(all));
  } catch {
    /* storage full or blocked */
  }
}
