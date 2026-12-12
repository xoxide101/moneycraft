// Monarch Money-style zero-dependency SVG Cash Flow Sankey Diagram.
// Visualises Income Sources -> Total Cash Hub -> Expense Categories & Net Savings.

import { el, fmtMoney } from '../../lib.js';
import { card } from '../../ui.js';

const SVG_NS = 'http://www.w3.org/2000/svg';
const COLORS = ['#3b82f6', '#f0b341', '#ec4899', '#8b5cf6', '#06b6d4', '#f97316', '#f26d61', '#64748b'];

function node(tag, attrs = {}, text = '') {
  const n = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) n.setAttribute(k, String(v));
  if (text) n.textContent = text;
  return n;
}

export function sankeyCard(pl, currency) {
  const incomeTotal = Math.max(0, Math.round(Number(pl.totalIncome) || 0));
  const expenseTotal = Math.max(0, Math.round(Number(pl.totalExpenses) || 0));
  const net = incomeTotal - expenseTotal;
  const hubTotal = Math.max(incomeTotal, expenseTotal, 1);

  if (incomeTotal === 0 && expenseTotal === 0) {
    return card(
      'Monarch Cash Flow Sankey',
      el('p', { class: 'muted' }, 'No income or expenses recorded in this period yet.'),
    );
  }

  // Left side: top 5 income categories + Other (+ Deficit bridge if spending > income)
  const sortedInc = [...(pl.income || [])].filter((r) => r.amount > 0).sort((a, b) => b.amount - a.amount);
  const leftNodes = sortedInc.slice(0, 5).map((r) => ({ label: r.label, value: r.amount, color: '#18c584' }));
  const otherInc = sortedInc.slice(5).reduce((s, r) => s + r.amount, 0);
  if (otherInc > 0) leftNodes.push({ label: 'Other Income', value: otherInc, color: '#10b981' });
  if (net < 0) leftNodes.push({ label: 'From Reserves / Debt', value: Math.abs(net), color: '#f26d61' });

  // Right side: top 6 expense categories + Other + Net Savings
  const sortedExp = [...(pl.expenses || [])].filter((r) => r.amount > 0).sort((a, b) => b.amount - a.amount);
  const rightNodes = sortedExp.slice(0, 6).map((r, i) => ({
    label: r.label,
    value: r.amount,
    color: COLORS[i % COLORS.length],
  }));
  const otherExp = sortedExp.slice(6).reduce((s, r) => s + r.amount, 0);
  if (otherExp > 0) rightNodes.push({ label: 'Other Expenses', value: otherExp, color: '#64748b' });
  if (net > 0) rightNodes.push({ label: 'Net Savings', value: net, color: '#18c584' });

  const W = 820;
  const H = Math.max(260, Math.max(leftNodes.length, rightNodes.length) * 38 + 40);
  const topPad = 24;
  const usableH = H - topPad * 2;
  const scale = (v) => Math.max(6, (v / hubTotal) * (usableH - Math.max(leftNodes.length, rightNodes.length) * 8));

  const svg = node('svg', { viewBox: `0 0 ${W} ${H}`, width: '100%', height: String(H), class: 'sankey-svg', role: 'img', 'aria-label': 'Cash Flow Sankey Diagram' });

  const xLeft = 175;
  const xHub = 398;
  const xRight = 620;
  const barW = 14;

  // Hub bar
  const hubH = Math.min(usableH, Math.max(60, usableH * 0.78));
  const hubY = (H - hubH) / 2;
  svg.append(node('rect', { x: xHub, y: hubY, width: barW, height: hubH, rx: 4, fill: '#18c584' }));
  svg.append(node('text', { x: xHub + barW / 2, y: hubY - 8, 'text-anchor': 'middle', class: 'sk-hub-lbl' }, `Cash Flow · ${fmtMoney(hubTotal, currency)}`));

  // Draw Left -> Hub flows
  let ly = topPad;
  let hyL = hubY;
  for (const item of leftNodes) {
    const h = scale(item.value);
    const hubSlice = (item.value / hubTotal) * hubH;
    svg.append(node('rect', { x: xLeft, y: ly, width: barW, height: h, rx: 3, fill: item.color }));
    const y0 = ly + h / 2;
    const y1 = hyL + hubSlice / 2;
    const mx = (xLeft + barW + xHub) / 2;
    svg.append(node('path', {
      d: `M ${xLeft + barW} ${y0} C ${mx} ${y0}, ${mx} ${y1}, ${xHub} ${y1}`,
      fill: 'none',
      stroke: item.color,
      'stroke-opacity': '0.32',
      'stroke-width': Math.max(3, Math.min(h, hubSlice)),
    }));
    svg.append(node('text', { x: xLeft - 8, y: ly + h / 2 + 4, 'text-anchor': 'end', class: 'sk-lbl' }, `${item.label} (${fmtMoney(item.value, currency)})`));
    ly += h + 10;
    hyL += hubSlice;
  }

  // Draw Hub -> Right flows
  let ry = topPad;
  let hyR = hubY;
  for (const item of rightNodes) {
    const h = scale(item.value);
    const hubSlice = (item.value / hubTotal) * hubH;
    svg.append(node('rect', { x: xRight, y: ry, width: barW, height: h, rx: 3, fill: item.color }));
    const y0 = hyR + hubSlice / 2;
    const y1 = ry + h / 2;
    const mx = (xHub + barW + xRight) / 2;
    svg.append(node('path', {
      d: `M ${xHub + barW} ${y0} C ${mx} ${y0}, ${mx} ${y1}, ${xRight} ${y1}`,
      fill: 'none',
      stroke: item.color,
      'stroke-opacity': '0.34',
      'stroke-width': Math.max(3, Math.min(h, hubSlice)),
    }));
    const pct = Math.round((item.value / hubTotal) * 100);
    svg.append(node('text', { x: xRight + barW + 8, y: ry + h / 2 + 4, 'text-anchor': 'start', class: 'sk-lbl' }, `${item.label} · ${fmtMoney(item.value, currency)} (${pct}%)`));
    ry += h + 10;
    hyR += hubSlice;
  }

  return card(
    `Monarch Cash Flow Sankey · ${pl.from} → ${pl.to}`,
    el('p', { class: 'muted' }, 'Visual breakdown of where every dollar of income flows across categories and net savings.'),
    el('div', { class: 'sankey-wrap' }, svg),
  );
}
