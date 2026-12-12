// Monarch Money-style Auto-Categorization & Payee Cleanup Rules Engine.
// Matches transactions by payee substring (case-insensitive) and assigns a
// category and optional clean payee label. Can run live during Quick-Add or
// in batch across uncategorised register entries.

import { uid } from './lib.js';

const RULES_KEY = 'moneycraft.rules.v1';

export function loadRules() {
  try {
    const raw = JSON.parse(localStorage.getItem(RULES_KEY) || '[]');
    if (Array.isArray(raw)) return raw;
  } catch {
    /* ignore */
  }
  return [];
}

export function saveRules(list) {
  try {
    localStorage.setItem(RULES_KEY, JSON.stringify(list));
  } catch {
    /* ignore */
  }
}

export function upsertRule(rule) {
  const list = loadRules();
  const row = {
    id: rule.id || uid(),
    match: String(rule.match || '').trim(),
    categoryId: rule.categoryId || '',
    renamePayee: String(rule.renamePayee || '').trim(),
    enabled: rule.enabled !== false,
  };
  if (!row.match) return null;
  const idx = list.findIndex((r) => r.id === row.id);
  if (idx >= 0) list[idx] = row;
  else list.push(row);
  saveRules(list);
  return row;
}

export function deleteRule(id) {
  saveRules(loadRules().filter((r) => r.id !== id));
}

/** Find the first enabled rule matching a payee string. */
export function matchRuleForPayee(payee, rules = loadRules()) {
  const hay = String(payee || '').trim().toLowerCase();
  if (!hay) return null;
  for (const rule of rules) {
    if (rule.enabled === false || !rule.match) continue;
    if (hay.includes(rule.match.toLowerCase())) return rule;
  }
  return null;
}

/**
 * Preview which uncategorised (or all) live transactions match saved rules.
 * Returns array of { tx, rule, nextCategoryId, nextPayee }.
 */
export function findRuleMatches(transactions = [], { onlyUncategorised = true } = {}) {
  const rules = loadRules();
  if (!rules.length) return [];
  const hits = [];
  for (const tx of transactions) {
    if (!tx || tx.deleted || tx.transferId) continue;
    if (onlyUncategorised && tx.categoryId) continue;
    const rule = matchRuleForPayee(tx.payee, rules);
    if (!rule) continue;
    const nextCategoryId = rule.categoryId || tx.categoryId || null;
    const nextPayee = rule.renamePayee || tx.payee;
    if (nextCategoryId !== tx.categoryId || nextPayee !== tx.payee) {
      hits.push({ tx, rule, nextCategoryId, nextPayee });
    }
  }
  return hits;
}
