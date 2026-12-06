import { el, parseCsv, parseDate, parseMoney, uid } from '../lib.js';
import * as state from '../state.js';
import { scheduleSync } from '../sync.js';
import { cleanPayee, detectFormat, parseOfx, parseQif } from '../importers.js';
import { getRules, getSavedMapping, saveMapping, saveRules } from '../config.js';
import * as reconcile from '../reconcile.js';
import { banner, button, card, chip, field, input, kpi, pageHead, select, table } from '../ui.js';

const BLANK_MAPPING = { date: '', description: '', amount: '', debit: '', credit: '' };

const ui = {
  text: '',
  format: 'csv',
  headers: [],
  rows: [],
  parsed: [],
  mapping: { ...BLANK_MAPPING },
  accountId: '',
  categoryId: '',
  dayFirst: false,
  skipDuplicates: true,
  applyRules: true,
  fileName: '',
  result: null,
  error: '',
  ruleMatch: '',
  ruleCategory: '',
};

function guessMapping(headers) {
  const find = (patterns) =>
    headers.find((header) => patterns.some((pattern) => pattern.test(header.toLowerCase()))) || '';
  return {
    date: find([/date/, /posted/]),
    description: find([/description/, /payee/, /memo/, /details/, /name/, /narrative/]),
    amount: find([/^amount$/, /amount/, /value/]),
    debit: find([/debit/, /withdraw/, /money out/, /paid out/]),
    credit: find([/credit/, /deposit/, /money in/, /paid in/]),
  };
}

function signature() {
  return ui.headers.join('|').toLowerCase();
}

function hasRows() {
  return ui.rows.length > 1 || ui.parsed.length > 0;
}

function clearFile() {
  ui.text = '';
  ui.format = 'csv';
  ui.rows = [];
  ui.parsed = [];
  ui.headers = [];
  ui.mapping = { ...BLANK_MAPPING };
  ui.result = null;
  ui.error = '';
  ui.fileName = '';
}

export function render(root, ctx) {
  const { data } = state;
  if (!ui.accountId) ui.accountId = data.accounts[0]?.id || '';

  root.append(pageHead('Import a statement'));
  if (ui.error) root.append(banner(ui.error, 'danger'));
  if (ui.result) root.append(banner(ui.result, 'info'));

  if (!data.accounts.length) {
    root.append(
      card(
        null,
        banner('Add an account first, so imported rows have somewhere to land.', 'warn'),
        el('div', { class: 'row-actions' }, el('a', { class: 'btn', href: '#/settings' }, 'Open settings')),
      ),
    );
    return;
  }

  root.append(sourceCard(ctx));
  if (ui.format === 'csv' && ui.headers.length) root.append(mappingCard(ctx));
  if (hasRows()) root.append(previewCard(ctx));
  root.append(rulesCard(ctx));
}

export function commands(ctx) {
  return [
    {
      label: 'Statement',
      items: [
        { label: 'Choose file', run: () => document.getElementById('import-file')?.click() },
        {
          label: 'Read pasted text',
          run: () => ingest(ui.text, '', ctx),
        },
      ],
    },
    {
      label: 'Data',
      items: [{ label: 'Recently deleted', run: () => ctx.navigate('trash') }],
    },
  ];
}

/* ------------------------------------------------------------- reading */

function ingest(text, fileName, ctx) {
  const trimmed = String(text || '');
  ui.text = trimmed;
  ui.fileName = fileName;
  ui.result = null;
  ui.error = '';

  if (!trimmed.trim()) {
    clearFile();
    ctx.refresh();
    return;
  }

  const format = detectFormat(trimmed, fileName);
  ui.format = format;

  if (format === 'csv') {
    const rows = parseCsv(trimmed);
    if (rows.length < 2) {
      ui.rows = [];
      ui.parsed = [];
      ui.headers = [];
      ui.error = 'Need a header row and at least one data row.';
      ctx.refresh();
      return;
    }
    ui.rows = rows;
    ui.parsed = [];
    ui.headers = rows[0].map((header) => header.trim());
    ui.mapping = getSavedMapping(signature()) || guessMapping(ui.headers);
    ctx.refresh();
    return;
  }

  const parsed = format === 'qif' ? parseQif(trimmed) : parseOfx(trimmed);
  ui.rows = [];
  ui.headers = [];
  ui.mapping = { ...BLANK_MAPPING };
  ui.parsed = parsed;
  if (!parsed.length) {
    ui.error = `No transactions found in that ${format.toUpperCase()} file.`;
  }
  ctx.refresh();
}

/* -------------------------------------------------------------- cards */

function sourceCard(ctx) {
  const textarea = el('textarea', {
    placeholder: 'Paste CSV, QIF or OFX text here, or choose a file below…',
    oninput: (event) => {
      ui.text = event.target.value;
      ui.fileName = '';
    },
  });
  textarea.value = ui.text;

  const fileInput = el('input', {
    id: 'import-file',
    type: 'file',
    accept: '.csv,.qif,.ofx,.qfx,text/csv,text/plain,application/x-ofx',
    onchange: async (event) => {
      const file = event.target.files?.[0];
      if (!file) return;
      ingest(await file.text(), file.name, ctx);
    },
  });

  return card(
    'Statement file',
    el(
      'p',
      { class: 'muted' },
      'Banks export statements as CSV, QIF or OFX (Quicken .qfx too). The format is detected from the file itself — nothing leaves this machine.',
    ),
    fileInput,
    textarea,
    el(
      'div',
      { class: 'form-grid' },
      field('Account', select(
        state.data.accounts.map((account) => ({ value: account.id, label: account.name })),
        ui.accountId,
        (value) => {
          ui.accountId = value;
          ctx.refresh();
        },
      )),
      field('Default category', select(
        [
          { value: '', label: 'Uncategorised' },
          ...state.data.categories
            .filter((category) => category.kind === 'expense')
            .map((category) => ({ value: category.id, label: category.name })),
        ],
        ui.categoryId,
        (value) => {
          ui.categoryId = value;
          ctx.refresh();
        },
      ), 'Used when no rule matches'),
      field('Dates', select(
        [
          { value: 'us', label: 'MM/DD/YYYY' },
          { value: 'eu', label: 'DD/MM/YYYY' },
        ],
        ui.dayFirst ? 'eu' : 'us',
        (value) => {
          ui.dayFirst = value === 'eu';
          ctx.refresh();
        },
      ), 'Applies to CSV dates like 01/02/2026'),
      field('Duplicates', select(
        [
          { value: 'skip', label: 'Skip rows already imported' },
          { value: 'keep', label: 'Import everything' },
        ],
        ui.skipDuplicates ? 'skip' : 'keep',
        (value) => {
          ui.skipDuplicates = value === 'skip';
          ctx.refresh();
        },
      )),
      field('Category rules', select(
        [
          { value: 'on', label: 'Apply rules from below' },
          { value: 'off', label: 'Ignore rules' },
        ],
        ui.applyRules ? 'on' : 'off',
        (value) => {
          ui.applyRules = value === 'on';
          ctx.refresh();
        },
      )),
    ),
    el(
      'div',
      { class: 'row-actions' },
      hasRows() ? button('Clear', () => { clearFile(); ctx.refresh(); }, 'ghost') : null,
      button('Read pasted text', () => ingest(ui.text, '', ctx), 'primary'),
    ),
  );
}

function mappingCard(ctx) {
  const options = [
    { value: '', label: '— none —' },
    ...ui.headers.map((header, index) => ({
      value: String(index),
      label: header || `Column ${index + 1}`,
    })),
  ];
  const setter = (key) => (value) => {
    ui.mapping[key] = value;
    ctx.refresh();
  };

  return card(
    'Match the columns',
    el(
      'div',
      { class: 'form-grid' },
      field('Date', select(options, ui.mapping.date, setter('date'))),
      field('Description / payee', select(options, ui.mapping.description, setter('description'))),
      field('Amount (signed)', select(options, ui.mapping.amount, setter('amount'))),
      field('Debit (money out)', select(options, ui.mapping.debit, setter('debit'))),
      field('Credit (money in)', select(options, ui.mapping.credit, setter('credit'))),
    ),
    el('p', { class: 'muted' }, 'Use either the signed amount column, or debit and credit separately. The mapping is remembered for this bank next time.'),
  );
}

function previewCard(ctx) {
  const analysis = analyseRecords();
  const source = ui.fileName ? ` from ${ui.fileName}` : '';
  const statusLabel = (entry) => {
    if (entry.status === 'new') return el('span', { class: 'amount-pos' }, 'New');
    if (entry.status === 'duplicate') return el('span', { class: 'muted' }, 'Already imported');
    if (entry.status === 'match') {
      return el(
        'span',
        { class: 'amount-pos' },
        `Matches ${entry.match.date} · ${entry.match.payee || 'register row'}`,
      );
    }
    if (entry.status === 'split') {
      return el(
        'span',
        { class: 'amount-pos' },
        `Matches ${entry.group.transactions.length} rows · ${entry.reason}`,
      );
    }
    if (entry.status === 'possible-split') {
      return el(
        'div',
        { class: 'row-actions' },
        chip('Check split', 'warn'),
        el(
          'span',
          { class: 'muted' },
          `${entry.group.transactions.length} rows add to this amount but do not share the payee; imported as one row`,
        ),
      );
    }
    return el('span', { class: 'amount-neg' }, 'Unreadable');
  };

  return card(
    `Preview · ${ui.format.toUpperCase()}`,
    el(
      'div',
      { class: 'grid cols-4' },
      kpi('New', String(analysis.fresh), 'will be added'),
      kpi(
        'Possible matches',
        String(analysis.matched),
        analysis.splitGroups || analysis.possibleSplits
          ? [
              analysis.splitGroups
                ? `${analysis.splitGroups} split deposit${analysis.splitGroups === 1 ? '' : 's'}`
                : '',
              analysis.possibleSplits
                ? `${analysis.possibleSplits} unsure split${analysis.possibleSplits === 1 ? '' : 's'}`
                : '',
            ]
              .filter(Boolean)
              .join(' · ')
          : 'mark the existing row cleared',
      ),
      kpi('Already imported', String(analysis.duplicates), 'skipped when duplicates are on'),
      kpi('Unreadable', String(analysis.invalid), 'missing date or amount'),
    ),
    table(
      ['Date', 'Payee', 'Amount', 'Status'],
      analysis.rows.slice(0, 12).map((entry) => [
        entry.row.date || '—',
        entry.row.payee || '—',
        entry.row.amount === null ? '—' : (entry.row.amount / 100).toFixed(2),
        statusLabel(entry),
      ]),
      { compact: true },
    ),
    el(
      'p',
      { class: 'muted' },
      `${analysis.total} rows parsed${source}. Exact duplicates are skipped and confident matches mark the existing register row cleared instead of creating a second one. A deposit that several register rows add up to is linked as one group.`,

    ),
    el(
      'div',
      { class: 'row-actions' },
      button(`Import ${analysis.total} rows`, () => void runImport(ctx), 'primary'),
      ui.accountId
        ? el('a', {
            class: 'btn ghost',
            href: `#/transactions?reconcile=1&account=${encodeURIComponent(ui.accountId)}&date=${encodeURIComponent(
              analysis.rows
                .map((entry) => entry.row.date)
                .filter(Boolean)
                .sort()
                .at(-1) || '',
            )}`,
          }, 'Reconcile now')
        : null,
    ),
  );
}

function rulesCard(ctx) {
  const rules = getRules();
  const rows = rules.map((rule) => [
    rule.match,
    state.categoryName(rule.categoryId),
    el('button', {
      class: 'icon-btn',
      title: 'Delete rule',
      onclick: () => {
        saveRules(rules.filter((item) => item.id !== rule.id));
        ctx.refresh();
      },
    }, '✕'),
  ]);

  return card(
    'Category rules',
    el(
      'p',
      { class: 'muted' },
      'When an imported payee contains this text, the row gets this category. Rules stay in this browser so a recurring shop is categorised every month.',
    ),
    rows.length
      ? table(['Payee contains', 'Category', ''], rows, { compact: true })
      : el('p', { class: 'muted' }, 'No rules yet.'),
    el(
      'div',
      { class: 'form-grid' },
      field('Payee contains', input({
        value: ui.ruleMatch,
        placeholder: 'COFFEE',
        oninput: (event) => (ui.ruleMatch = event.target.value),
      })),
      field('Category', select(
        [
          { value: '', label: '— choose —' },
          ...state.data.categories.map((category) => ({ value: category.id, label: category.name })),
        ],
        ui.ruleCategory,
        (value) => {
          ui.ruleCategory = value;
        },
      )),
    ),
    el(
      'div',
      { class: 'row-actions' },
      button('Add rule', () => {
        const match = ui.ruleMatch.trim();
        if (!match || !ui.ruleCategory) {
          ui.error = 'A rule needs text to match and a category.';
          ctx.refresh();
          return;
        }
        saveRules([...rules, { id: uid(), match, categoryId: ui.ruleCategory }]);
        ui.ruleMatch = '';
        ui.ruleCategory = '';
        ui.error = '';
        ctx.refresh();
      }, 'primary'),
    ),
  );
}

/* ------------------------------------------------------------ importing */

function rowAmount(row) {
  if (ui.mapping.amount) {
    const cents = parseMoney(row[Number(ui.mapping.amount)]);
    return cents === null ? null : cents;
  }
  const debit = ui.mapping.debit ? parseMoney(row[Number(ui.mapping.debit)]) : null;
  const credit = ui.mapping.credit ? parseMoney(row[Number(ui.mapping.credit)]) : null;
  if (debit) return -Math.abs(debit);
  if (credit) return Math.abs(credit);
  return null;
}

function csvRecords() {
  return ui.rows.slice(1).map((row) => ({
    date: parseDate(row[Number(ui.mapping.date)], { dayFirst: ui.dayFirst }),
    amount: rowAmount(row),
    payee:
      cleanPayee(ui.mapping.description ? row[Number(ui.mapping.description)] : '') || 'Imported',
  }));
}

function accountTransactions() {
  return state.data.transactions.filter(
    (tx) => !tx.deleted && (!ui.accountId || tx.accountId === ui.accountId),
  );
}

/** Classify the parsed file without writing anything: new, duplicate, match. */
function analyseRecords() {
  const records = ui.format === 'csv' ? csvRecords() : ui.parsed;
  const existing = accountTransactions().slice();
  const consumed = new Set();
  const rows = [];
  let invalid = 0;
  let duplicates = 0;
  let matched = 0;
  let splitGroups = 0;
  let possibleSplits = 0;
  let fresh = 0;

  for (const row of records) {
    if (!row.date || row.amount === null || row.amount === 0) {
      invalid += 1;
      rows.push({ row, status: 'unreadable' });
      continue;
    }

    const importHash = reconcile.fingerprint(row);
    const duplicate = reconcile.findDuplicate({ ...row, importHash }, existing);
    if (duplicate) {
      duplicates += 1;
      rows.push({ row, status: 'duplicate', match: duplicate });
      continue;
    }

    const candidate = reconcile
      .matchCandidates(row, existing)
      .find((item) => item.confident);
    if (candidate) {
      matched += 1;
      rows.push({ row, status: 'match', match: candidate.transaction, reason: candidate.reason });
      // A file can contain the same row twice; keep it from matching itself
      // again later in the same preview.
      existing.push({ ...row, importHash, cleared: true });
      continue;
    }

    // One deposit that is really two or three register rows (a split payment,
    // or two invoices banked together). Only a confident group is offered.
    const groups = reconcile.matchGroups(row, existing, { exclude: consumed });
    const group = groups.find((item) => item.confident);
    if (group) {
      matched += 1;
      splitGroups += 1;
      rows.push({ row, status: 'split', group, reason: group.reason });
      for (const tx of group.transactions) {
        consumed.add(tx.id);
        const index = existing.findIndex((item) => item.id === tx.id);
        if (index >= 0) existing[index] = { ...existing[index], cleared: true, importHash };
      }
      continue;
    }

    // A group that adds up but is not safe to link on its own. It is shown so
    // the person can check it during reconciliation; the row is still imported
    // once rather than silently matched.
    const possible = groups.find((item) => item.transactions.length >= 2);
    if (possible) {
      possibleSplits += 1;
      fresh += 1;
      rows.push({ row, status: 'possible-split', group: possible, reason: possible.reason });
      existing.push({ ...row, importHash, cleared: true });
      continue;
    }

    fresh += 1;
    rows.push({ row, status: 'new' });
    existing.push({ ...row, importHash, cleared: true });
  }

  return {
    records,
    rows,
    invalid,
    duplicates,
    matched,
    splitGroups,
    possibleSplits,
    fresh,
    total: records.length,
  };
}


function categoryFor(payee) {
  if (!ui.applyRules) return null;
  const text = String(payee || '').toLowerCase();
  return getRules().find((rule) => text.includes(rule.match.toLowerCase()))?.categoryId || null;
}

async function runImport(ctx) {
  if (!ui.accountId) {
    ui.error = 'Choose the account these rows belong to.';
    ctx.refresh();
    return;
  }
  if (ui.format === 'csv') {
    if (!ui.mapping.date) {
      ui.error = 'Pick the date column.';
      ctx.refresh();
      return;
    }
    if (!ui.mapping.amount && !ui.mapping.debit && !ui.mapping.credit) {
      ui.error = 'Pick an amount column, or debit/credit columns.';
      ctx.refresh();
      return;
    }
  }

  const existing = accountTransactions().slice();
  const consumed = new Set();
  const records = ui.format === 'csv' ? csvRecords() : ui.parsed;
  const notes = ui.format === 'csv' ? 'Imported from CSV' : `Imported from ${ui.format.toUpperCase()}`;
  const now = new Date().toISOString();

  let imported = 0;
  let duplicates = 0;
  let matched = 0;
  let splitGroups = 0;
  let invalid = 0;

  for (const row of records) {
    if (!row.date || row.amount === null || row.amount === 0) {
      invalid += 1;
      continue;
    }

    const importHash = reconcile.fingerprint(row);
    const duplicate = reconcile.findDuplicate({ ...row, importHash }, existing);
    if (ui.skipDuplicates && duplicate) {
      duplicates += 1;
      continue;
    }

    if (ui.skipDuplicates) {
      const candidate = reconcile
        .matchCandidates(row, existing)
        .find((item) => item.confident);
      if (candidate) {
        const linkNote = `Statement ${row.date} linked`;
        await state.commit(
          'transaction',
          {
            ...candidate.transaction,
            cleared: true,
            importHash,
            notes: String(candidate.transaction.notes || '').includes(linkNote)
              ? candidate.transaction.notes
              : [candidate.transaction.notes, linkNote].filter(Boolean).join(' · '),
          },
          'update',
        );
        const index = existing.findIndex((tx) => tx.id === candidate.transaction.id);
        if (index >= 0) existing[index] = { ...existing[index], importHash, cleared: true };
        matched += 1;
        continue;
      }

      const group = reconcile
        .matchGroups(row, existing, { exclude: consumed })
        .find((item) => item.confident);
      if (group) {
        const linkNote = `Statement ${row.date} linked (${group.transactions.length} rows)`;
        for (const tx of group.transactions) {
          consumed.add(tx.id);
          await state.commit(
            'transaction',
            {
              ...tx,
              cleared: true,
              importHash,
              notes: String(tx.notes || '').includes(linkNote)
                ? tx.notes
                : [tx.notes, linkNote].filter(Boolean).join(' · '),
            },
            'update',
          );
          const index = existing.findIndex((item) => item.id === tx.id);
          if (index >= 0) existing[index] = { ...existing[index], importHash, cleared: true };
        }
        matched += 1;
        splitGroups += 1;
        continue;
      }
    }

    const created = await state.commit(
      'transaction',
      {
        id: uid(),
        accountId: ui.accountId,
        categoryId: categoryFor(row.payee) || ui.categoryId || null,
        projectId: null,
        date: row.date,
        payee: row.payee,
        notes,
        amount: row.amount,
        importHash,
        cleared: true,
        rev: 0,
        createdAt: now,
      },
      'create',
    );
    existing.push(created);
    imported += 1;
  }

  if (ui.format === 'csv') saveMapping(signature(), ui.mapping);
  ui.result = `${imported} imported · ${matched} matched to existing rows${
    splitGroups ? ` (${splitGroups} split deposit${splitGroups === 1 ? '' : 's'})` : ''
  } · ${duplicates} already imported · ${invalid} unreadable rows skipped.`;
  ui.error = '';
  scheduleSync();
  ctx.refresh();
}
