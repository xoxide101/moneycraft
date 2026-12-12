// Automatic Subscriptions & Recurring Charge Detector (Mint / Rocket Money style).
// Scans register history for repeating monthly/weekly/quarterly charges, flags
// price increases, and lets users convert any detected charge into a Planned Bill.

import { daysBetween } from './lib.js';
import { normalizePayee } from './reconcile.js';

const SUB_HINT =
  /rent|mortgage|insur|internet|fiber|phone|mobile|wireless|electric|water|gas|utilit|netflix|spotify|hulu|disney|apple|icloud|google|adobe|microsoft|office|aws|hosting|domain|gym|fitness|subscription|membership|saas|software|telecom/i;

export function detectSubscriptions(transactions = [], plans = []) {
  const byPayee = new Map();
  for (const tx of transactions) {
    if (!tx || tx.deleted || tx.transferId || Number(tx.amount) >= 0) continue;
    const norm = normalizePayee(tx.payee);
    if (!norm) continue;
    if (!byPayee.has(norm)) byPayee.set(norm, []);
    byPayee.get(norm).push(tx);
  }

  const trackedNames = new Set(
    (plans || [])
      .filter((p) => !p.deleted && p.status === 'planned')
      .map((p) => normalizePayee(p.payee || p.name)),
  );

  const detected = [];
  for (const [norm, rows] of byPayee.entries()) {
    const sorted = [...rows].sort((a, b) => String(a.date || '').localeCompare(String(b.date || '')));
    const latest = sorted[sorted.length - 1];
    const latestAmt = Math.abs(Math.round(Number(latest.amount) || 0));
    if (!latestAmt) continue;

    let cadence = null;
    let avgGap = null;
    if (sorted.length >= 2) {
      const gaps = [];
      for (let i = 1; i < sorted.length; i += 1) {
        const g = Math.abs(daysBetween(String(sorted[i - 1].date).slice(0, 10), String(sorted[i].date).slice(0, 10)));
        if (g > 0) gaps.push(g);
      }
      if (gaps.length) {
        avgGap = Math.round(gaps.reduce((s, v) => s + v, 0) / gaps.length);
        if (avgGap >= 24 && avgGap <= 37) cadence = 'monthly';
        else if (avgGap >= 6 && avgGap <= 9) cadence = 'weekly';
        else if (avgGap >= 12 && avgGap <= 17) cadence = 'biweekly';
        else if (avgGap >= 80 && avgGap <= 105) cadence = 'quarterly';
      }
    }

    const keywordMatch = SUB_HINT.test(`${latest.payee || ''} ${latest.notes || ''}`);
    if (!cadence && !keywordMatch) continue;

    const prevAmt =
      sorted.length >= 2 ? Math.abs(Math.round(Number(sorted[sorted.length - 2].amount) || 0)) : null;
    const priceDelta = prevAmt !== null ? latestAmt - prevAmt : 0;
    const frequency = cadence || 'monthly';
    const monthlyEst =
      frequency === 'weekly'
        ? Math.round((latestAmt * 52) / 12)
        : frequency === 'biweekly'
          ? Math.round((latestAmt * 26) / 12)
          : frequency === 'quarterly'
            ? Math.round(latestAmt / 3)
            : latestAmt;

    detected.push({
      key: norm,
      payee: latest.payee || 'Subscription',
      categoryId: latest.categoryId || '',
      accountId: latest.accountId || '',
      latestDate: String(latest.date || '').slice(0, 10),
      amount: latestAmt,
      monthlyEst,
      annualEst: monthlyEst * 12,
      frequency,
      count: sorted.length,
      confirmed: Boolean(cadence),
      priceDelta,
      tracked: trackedNames.has(norm),
    });
  }

  detected.sort((a, b) => Number(b.confirmed) - Number(a.confirmed) || b.monthlyEst - a.monthlyEst);
  return {
    items: detected,
    monthlyTotal: detected.reduce((s, r) => s + r.monthlyEst, 0),
    annualTotal: detected.reduce((s, r) => s + r.annualEst, 0),
  };
}
