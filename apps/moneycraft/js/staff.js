// Staff profiles and UI permissions.
//
// These are workflow controls, not authentication: the browser keeps the
// active staff id, and the server only records the display name in its audit
// log. The shared API token remains the real credential, so a determined user
// can still call the API directly. That is why roles hide/guard actions rather
// than claiming to secure the database.

import * as state from './state.js';

const ACTIVE_ID_KEY = 'moneycraft.staff.activeId';
const ACTIVE_NAME_KEY = 'moneycraft.staff.activeName';

export const ROLES = [
  {
    value: 'owner',
    label: 'Owner',
    description: 'Everything, including staff, backups and settings.',
  },
  {
    value: 'manager',
    label: 'Manager',
    description: 'Day-to-day books, refunds, purchasing, reports and backups.',
  },
  {
    value: 'cashier',
    label: 'Cashier',
    description: 'Till sales only; no refunds, voids, purchasing or settings.',
  },
];

const MANAGER = [
  'sale',
  'refund',
  'void',
  'discount',
  'purchase',
  'reconcile',
  'reports',
  'backup',
  'invoice',
  'expense',
  'inventory',
  'settings',
];

const CASHIER = ['sale'];

export const PERMISSIONS = {
  owner: ['*'],
  manager: MANAGER,
  cashier: CASHIER,
};

const LABELS = {
  sale: 'take sales',
  refund: 'refund a sale',
  void: 'void a sale',
  discount: 'give a discount',
  purchase: 'record purchases',
  reconcile: 'reconcile an account',
  reports: 'view reports',
  backup: 'manage backups',
  invoice: 'edit invoices',
  expense: 'edit expenses',
  inventory: 'change inventory',
  settings: 'change settings',
  staff: 'manage staff',
};

function stored(key) {
  try {
    return localStorage.getItem(key) || '';
  } catch {
    return '';
  }
}

function store(key, value) {
  try {
    if (value) localStorage.setItem(key, value);
    else localStorage.removeItem(key);
  } catch {
    /* private mode: the session still works until reload */
  }
}

/** The selected active staff row, or a safe owner default when none is set. */
export function activeStaff(data = state.data) {
  const id = stored(ACTIVE_ID_KEY);
  const row = id ? (data.staff || []).find((item) => item.id === id && !item.deleted && item.active !== false) : null;
  if (row) return row;
  return {
    id: '',
    name: 'Owner',
    role: 'owner',
    active: true,
    isDefault: true,
  };
}

export function activeStaffId() {
  return stored(ACTIVE_ID_KEY);
}

export function setActiveStaff(id, name = '') {
  store(ACTIVE_ID_KEY, id || '');
  store(ACTIVE_NAME_KEY, name || '');
  return activeStaff();
}

export function clearActiveStaff() {
  setActiveStaff('', '');
}

/** Whether the selected role may do an action. No selected staff = owner. */
export function can(action, data = state.data) {
  const role = activeStaff(data).role || 'owner';
  const allowed = PERMISSIONS[role] || CASHIER;
  return allowed.includes('*') || allowed.includes(action);
}

/** Throw a message a view can show, instead of silently hiding the action. */
export function guard(action, data = state.data) {
  if (can(action, data)) return true;
  const staff = activeStaff(data);
  throw new Error(
    `${staff.name || 'This staff member'} (${staff.role}) is not allowed to ${
      LABELS[action] || action
    }. Switch to an owner or manager in Office.`,
  );
}

/** SHA-256 hex. A PIN is a convenience lock, not a password. */
export async function hashPin(pin) {
  const text = String(pin || '');
  if (!text) return '';
  if (globalThis.crypto?.subtle) {
    const bytes = new TextEncoder().encode(text);
    const digest = await crypto.subtle.digest('SHA-256', bytes);
    return [...new Uint8Array(digest)].map((byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  // crypto.subtle needs a secure context. A LAN server on plain HTTP does not
  // provide one, so keep a deterministic local PIN lock working and mark it.
  let hash = 2166136261;
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `fallback-${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

export async function verifyPin(staff, pin) {
  if (!staff?.pinHash) return true;
  return (await hashPin(pin)) === staff.pinHash;
}

/** Audit display name, sent with sync writes and email requests. */
export function actorHeaders() {
  const staff = activeStaff();
  return staff.isDefault || !staff.id ? {} : { 'x-moneycraft-actor': staff.name };
}

export function actorName() {
  return activeStaff().name || 'Owner';
}

export function roleLabel(role) {
  return ROLES.find((row) => row.value === role)?.label || role || 'Owner';
}
