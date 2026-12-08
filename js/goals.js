// Mint & Monarch-style Financial Goals store (Emergency Fund, Savings, Debt,
// Equipment, Vacation). Persisted in localStorage so it works seamlessly in
// browser-only and static-host deployments without altering the core DB schema.

import { todayISO, uid } from './lib.js';

const GOALS_KEY = 'moneycraft.goals.v1';

export const GOAL_ICONS = ['🛡', '🏠', '🚗', '✈', '💻', '🎓', '💳', '🎯'];

export function loadGoals() {
  try {
    const raw = JSON.parse(localStorage.getItem(GOALS_KEY) || '[]');
    if (Array.isArray(raw)) return raw;
  } catch {
    /* ignore */
  }
  return [];
}

export function saveGoals(list) {
  try {
    localStorage.setItem(GOALS_KEY, JSON.stringify(list));
  } catch {
    /* ignore */
  }
}

export function upsertGoal(goal) {
  const list = loadGoals();
  const row = {
    id: goal.id || uid(),
    name: String(goal.name || '').trim() || 'Savings Goal',
    icon: goal.icon || '🎯',
    targetCents: Math.max(100, Math.round(Number(goal.targetCents) || 0)),
    savedCents: Math.max(0, Math.round(Number(goal.savedCents) || 0)),
    targetDate: String(goal.targetDate || '').slice(0, 10) || '',
    notes: String(goal.notes || ''),
  };
  const idx = list.findIndex((g) => g.id === row.id);
  if (idx >= 0) list[idx] = row;
  else list.push(row);
  saveGoals(list);
  return row;
}

export function contributeGoal(id, deltaCents) {
  const list = loadGoals();
  const item = list.find((g) => g.id === id);
  if (!item) return null;
  item.savedCents = Math.max(0, Math.round(item.savedCents + deltaCents));
  saveGoals(list);
  return item;
}

export function deleteGoal(id) {
  saveGoals(loadGoals().filter((g) => g.id !== id));
}

export function goalMetrics(goal) {
  const target = Math.max(1, Number(goal.targetCents) || 1);
  const saved = Math.max(0, Number(goal.savedCents) || 0);
  const remaining = Math.max(0, target - saved);
  const pct = Math.min(100, Math.round((saved / target) * 100));

  let monthlyNeeded = null;
  if (goal.targetDate && remaining > 0) {
    const today = todayISO();
    const [y1, m1] = today.slice(0, 7).split('-').map(Number);
    const [y2, m2] = goal.targetDate.slice(0, 7).split('-').map(Number);
    const months = Math.max(1, (y2 - y1) * 12 + (m2 - m1));
    monthlyNeeded = Math.ceil(remaining / months);
  }
  return { target, saved, remaining, pct, monthlyNeeded, done: remaining === 0 };
}
