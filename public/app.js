/* Dashboard portefeuille — logique frontend (vanilla JS, aucun framework). */
'use strict';

const REFRESH_MS = 15_000;

const state = {
  positions: [],
  quotes: {},        // symbol -> quote
  fx: { EUR: 1 },    // devise -> unités par EUR
  selected: null,    // symbole affiché sur le graphique
  range: '1d',
  history: null,
  source: null,      // 'yahoo' | 'simulation'
  lastRefresh: null,
  editingId: null
};

const $ = (id) => document.getElementById(id);

const TYPE_LABELS = { action: 'Action', etf: 'ETF', future: 'Future' };
const TYPE_COLORS = { action: 'var(--series-1)', etf: 'var(--series-2)', future: 'var(--series-3)' };

/* ---------------------------------------------------------------- format */

const fmtEUR = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 0 });
const fmtEURfine = new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'EUR', maximumFractionDigits: 2 });
const fmtPct = new Intl.NumberFormat('fr-FR', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const fmtQty = new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 6 });

function fmtNative(value, currency) {
  if (currency === 'GBp') { value /= 100; currency = 'GBP'; }
  try {
    return new Intl.NumberFormat('fr-FR', { style: 'currency', currency, maximumFractionDigits: 2 }).format(value);
  } catch {
    return `${fmtPct.format(value)} ${currency ?? ''}`;
  }
}

function signed(text, value) {
  return (value >= 0 ? '+' : '') + text;
}

function deltaClass(value) {
  return value > 0 ? 'up' : value < 0 ? 'down' : '';
}

/* ---------------------------------------------------------------- calculs */

// Convertit un montant en devise native vers l'EUR.
function toEUR(amount, currency) {
  if (!currency || currency === 'EUR') return amount;
  if (currency === 'GBp') { amount /= 100; currency = 'GBP'; }
  const rate = state.fx[currency];
  return rate > 0 ? amount / rate : amount;
}

// Lignes calculées : valeur, P&L, variation du jour (le tout en EUR).
function computeRows() {
  return state.positions.map((pos) => {
    const q = state.quotes[pos.symbol];
    const currency = q?.currency ?? pos.currency ?? 'EUR';
    const price = q?.price ?? null;
    const units = pos.quantity * (pos.multiplier || 1);
    const value = price != null ? toEUR(price * units, currency) : null;
    const cost = toEUR(pos.avgPrice * units, currency);
    const pnl = value != null ? value - cost : null;
    const dayChange = q ? toEUR(q.change * units, currency) : null;
    return { pos, quote: q, currency, price, value, cost, pnl, dayChange };
  });
}

/* ---------------------------------------------------------------- API */

async function api(path, options) {
  const res = await fetch(path, options);
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error || `Erreur HTTP ${res.status}`);
  return body;
}

async function loadPortfolio() {
  const data = await api('/api/portfolio');
  state.positions = data.positions;
  if (!state.selected || !state.positions.some((p) => p.symbol === state.selected)) {
    state.selected = state.positions[0]?.symbol ?? null;
  }
}

async function refreshQuotes() {
  if (!state.positions.length) {
    state.quotes = {}; state.lastRefresh = new Date();
    renderAll();
    return;
  }
  const symbols = state.positions.map((p) => p.symbol).join(',');
  try {
    const data = await api(`/api/quotes?symbols=${encodeURIComponent(symbols)}`);
    state.quotes = data.quotes;
    state.fx = data.fx;
    const sources = Object.values(data.quotes).map((q) => q.source);
    state.source = sources.includes('simulation') ? 'simulation' : 'yahoo';
    state.lastRefresh = new Date();
  } catch (err) {
    console.error('refreshQuotes', err);
    state.source = 'erreur';
  }
  renderAll();
}

async function loadHistory() {
  if (!state.selected) { state.history = null; renderChart(); return; }
  try {
    state.history = await api(`/api/history?symbol=${encodeURIComponent(state.selected)}&range=${state.range}`);
  } catch (err) {
    console.error('loadHistory', err);
    state.history = null;
  }
  renderChart();
}

/* ---------------------------------------------------------------- rendu */

function renderAll() {
  renderBadge();
  renderTiles();
  renderAllocation();
  renderTable();
  renderChartHeader();
}

function renderBadge() {
  const dot = $('live-dot');
  const label = $('live-label');
  dot.className = 'live-dot';
  if (state.source === 'yahoo') {
    dot.classList.add('live');
    label.textContent = 'Temps réel différé · Yahoo Finance';
  } else if (state.source === 'simulation') {
    dot.classList.add('sim');
    label.textContent = 'Mode simulation (réseau indisponible)';
  } else if (state.source === 'erreur') {
    label.textContent = 'Serveur injoignable';
  } else {
    label.textContent = 'Connexion…';
  }
  $('last-refresh').textContent = state.lastRefresh
    ? state.lastRefresh.toLocaleTimeString('fr-FR')
    : '—';
}

function renderTiles() {
  const rows = computeRows().filter((r) => r.value != null);
  const total = rows.reduce((s, r) => s + r.value, 0);
  const cost = rows.reduce((s, r) => s + r.cost, 0);
  const pnl = total - cost;
  const day = rows.reduce((s, r) => s + (r.dayChange ?? 0), 0);
  const prevTotal = total - day;

  $('tile-total').textContent = rows.length ? fmtEUR.format(total) : '—';

  const pnlEl = $('tile-pnl');
  pnlEl.textContent = rows.length ? signed(fmtEUR.format(pnl), pnl) : '—';
  pnlEl.className = 'tile-value ' + deltaClass(pnl);
  const pnlPct = $('tile-pnl-pct');
  pnlPct.textContent = cost > 0 ? signed(fmtPct.format((pnl / cost) * 100) + ' % vs prix de revient', pnl) : '—';
  pnlPct.className = 'tile-sub ' + deltaClass(pnl);

  const dayEl = $('tile-day');
  dayEl.textContent = rows.length ? signed(fmtEUR.format(day), day) : '—';
  dayEl.className = 'tile-value ' + deltaClass(day);
  const dayPct = $('tile-day-pct');
  dayPct.textContent = prevTotal > 0 ? signed(fmtPct.format((day / prevTotal) * 100) + ' % aujourd’hui', day) : '—';
  dayPct.className = 'tile-sub ' + deltaClass(day);

  $('tile-count').textContent = state.positions.length;
  const counts = {};
  for (const p of state.positions) counts[p.type] = (counts[p.type] || 0) + 1;
  $('tile-types').textContent = Object.entries(counts)
    .map(([t, n]) => `${n} ${TYPE_LABELS[t]?.toLowerCase() ?? t}${n > 1 && t !== 'etf' ? 's' : ''}`)
    .join(' · ') || '—';
}

function allocRow(label, value, total, color) {
  const pct = total > 0 ? (value / total) * 100 : 0;
  const row = document.createElement('div');
  row.className = 'alloc-row';
  row.innerHTML = `
    <div class="alloc-head">
      <span class="alloc-name"><span class="alloc-swatch" style="background:${color}"></span>${label}</span>
      <span class="alloc-val">${fmtPct.format(pct)} % · ${fmtEUR.format(value)}</span>
    </div>
    <div class="alloc-track"><div class="alloc-fill" style="width:${Math.max(0, Math.min(100, pct))}%;background:${color}"></div></div>`;
  return row;
}

function renderAllocation() {
  const rows = computeRows().filter((r) => r.value != null && r.value > 0);
  const total = rows.reduce((s, r) => s + r.value, 0);

  const byType = $('alloc-types');
  byType.textContent = '';
  for (const type of ['action', 'etf', 'future']) {
    const v = rows.filter((r) => r.pos.type === type).reduce((s, r) => s + r.value, 0);
    if (v > 0) byType.appendChild(allocRow(TYPE_LABELS[type], v, total, TYPE_COLORS[type]));
  }
  if (!byType.children.length) byType.innerHTML = '<p class="tile-sub">Aucune donnée</p>';

  const byPos = $('alloc-positions');
  byPos.textContent = '';
  const sorted = [...rows].sort((a, b) => b.value - a.value);
  for (const r of sorted.slice(0, 8)) {
    byPos.appendChild(allocRow(r.pos.symbol, r.value, total, TYPE_COLORS[r.pos.type]));
  }
  const rest = sorted.slice(8).reduce((s, r) => s + r.value, 0);
  if (rest > 0) byPos.appendChild(allocRow('Autres', rest, total, 'var(--text-muted)'));
  if (!byPos.children.length) byPos.innerHTML = '<p class="tile-sub">Aucune donnée</p>';
}

function renderTable() {
  const tbody = $('positions-body');
  tbody.textContent = '';
  const rows = computeRows();
  const total = rows.reduce((s, r) => s + (r.value ?? 0), 0);

  if (!rows.length) {
    tbody.innerHTML = '<tr class="empty-row"><td colspan="10">Aucune position — cliquez sur « + Position » pour commencer.</td></tr>';
    return;
  }

  for (const r of [...rows].sort((a, b) => (b.value ?? 0) - (a.value ?? 0))) {
    const { pos, quote } = r;
    const tr = document.createElement('tr');
    if (pos.symbol === state.selected) tr.classList.add('selected');

    const dayPct = quote ? quote.changePercent : null;
    const pnlPct = r.cost > 0 && r.pnl != null ? (r.pnl / r.cost) * 100 : null;
    const weight = total > 0 && r.value != null ? (r.value / total) * 100 : null;
    const mult = pos.multiplier && pos.multiplier !== 1 ? ` ×${fmtQty.format(pos.multiplier)}` : '';

    tr.innerHTML = `
      <td><span class="sym">${pos.symbol}</span><span class="sub">${escapeHtml(pos.name)}</span></td>
      <td class="col-hide-sm"><span class="type-chip"><span class="dot" style="background:${TYPE_COLORS[pos.type]}"></span>${TYPE_LABELS[pos.type] ?? pos.type}</span></td>
      <td class="num col-hide-xs">${fmtQty.format(pos.quantity)}${mult}</td>
      <td class="num col-hide-sm">${fmtNative(pos.avgPrice, r.currency)}</td>
      <td class="num col-hide-xs">${r.price != null ? fmtNative(r.price, r.currency) : '—'}</td>
      <td class="num ${deltaClass(dayPct ?? 0)}">${dayPct != null ? signed(fmtPct.format(dayPct) + ' %', dayPct) : '—'}</td>
      <td class="num">${r.value != null ? fmtEUR.format(r.value) : '—'}</td>
      <td class="num ${deltaClass(r.pnl ?? 0)}">${r.pnl != null ? signed(fmtEURfine.format(r.pnl), r.pnl) : '—'}${pnlPct != null ? `<span class="sub">${signed(fmtPct.format(pnlPct) + ' %', pnlPct)}</span>` : ''}</td>
      <td class="num col-hide-sm">${weight != null ? fmtPct.format(weight) + ' %' : '—'}</td>
      <td><div class="row-actions">
        <button data-action="edit" title="Modifier">✎</button>
        <button data-action="delete" title="Supprimer">✕</button>
      </div></td>`;

    tr.addEventListener('click', (e) => {
      const btn = e.target.closest('button[data-action]');
      if (btn) {
        e.stopPropagation();
        if (btn.dataset.action === 'edit') openDialog(pos);
        else deletePosition(pos);
        return;
      }
      if (state.selected !== pos.symbol) {
        state.selected = pos.symbol;
        renderTable();
        renderChartHeader();
        loadHistory();
      }
    });
    tbody.appendChild(tr);
  }
}

function escapeHtml(s) {
  return String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
}

/* ---------------------------------------------------------------- graphique */

function renderChartHeader() {
  const pos = state.positions.find((p) => p.symbol === state.selected);
  const q = state.selected ? state.quotes[state.selected] : null;
  $('chart-title').textContent = pos ? `${pos.symbol} — ${pos.name}` : 'Sélectionnez une position';
  $('chart-price').textContent = q ? fmtNative(q.price, q.currency) : '—';
  const changeEl = $('chart-change');
  if (q) {
    changeEl.textContent = `${signed(fmtNative(q.change, q.currency), q.change)} (${signed(fmtPct.format(q.changePercent) + ' %', q.change)})`;
    changeEl.className = 'chart-change ' + deltaClass(q.change);
  } else {
    changeEl.textContent = '—';
    changeEl.className = 'chart-change';
  }
}

const SVG_NS = 'http://www.w3.org/2000/svg';
function svgEl(tag, attrs = {}) {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
  return el;
}

function niceTicks(min, max, count = 4) {
  if (min === max) { min -= 1; max += 1; }
  const span = max - min;
  const step0 = span / count;
  const mag = Math.pow(10, Math.floor(Math.log10(step0)));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => span / s <= count + 0.5) || 10 * mag;
  const ticks = [];
  for (let v = Math.ceil(min / step) * step; v <= max + step * 1e-9; v += step) ticks.push(v);
  return ticks;
}

function fmtAxisTime(ms, range) {
  const d = new Date(ms);
  if (range === '1d') return d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  if (range === '5d') return d.toLocaleDateString('fr-FR', { weekday: 'short', day: 'numeric' });
  if (range === '5y') return d.toLocaleDateString('fr-FR', { month: 'short', year: '2-digit' });
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' });
}

function fmtTooltipTime(ms, range) {
  const d = new Date(ms);
  if (range === '1d' || range === '5d') {
    return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short' }) + ' ' +
           d.toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' });
  }
  return d.toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' });
}

function renderChart() {
  const svg = $('chart');
  svg.textContent = '';
  const tooltip = $('chart-tooltip');
  tooltip.hidden = true;

  const wrap = $('chart-wrap');
  const width = Math.max(280, wrap.clientWidth);
  const height = Math.max(180, svg.clientHeight || 300);
  svg.setAttribute('viewBox', `0 0 ${width} ${height}`);

  const h = state.history;
  if (!h || !h.closes?.length) {
    const msg = svgEl('text', { x: width / 2, y: height / 2, 'text-anchor': 'middle', class: 'chart-empty' });
    msg.textContent = state.selected ? 'Historique indisponible' : 'Ajoutez une position pour voir un graphique';
    svg.appendChild(msg);
    return;
  }

  const m = { top: 12, right: 64, bottom: 26, left: 10 };
  const iw = width - m.left - m.right;
  const ih = height - m.top - m.bottom;

  const ts = h.timestamps;
  const cs = h.closes;
  let min = Math.min(...cs);
  let max = Math.max(...cs);
  if (h.previousClose != null && state.range === '1d') {
    min = Math.min(min, h.previousClose);
    max = Math.max(max, h.previousClose);
  }
  const pad = (max - min) * 0.06 || max * 0.01 || 1;
  min -= pad; max += pad;

  const x = (i) => m.left + (ts.length === 1 ? iw / 2 : (i / (ts.length - 1)) * iw);
  const y = (v) => m.top + (1 - (v - min) / (max - min)) * ih;

  // Grille horizontale + libellés de prix (recessifs).
  for (const t of niceTicks(min, max, 4)) {
    const gy = y(t);
    svg.appendChild(svgEl('line', {
      x1: m.left, x2: m.left + iw, y1: gy, y2: gy,
      stroke: 'var(--grid)', 'stroke-width': 1
    }));
    const label = svgEl('text', {
      x: m.left + iw + 8, y: gy + 4, 'font-size': 11, fill: 'var(--text-muted)'
    });
    label.textContent = t >= 1000 ? Math.round(t).toLocaleString('fr-FR') : t.toLocaleString('fr-FR', { maximumFractionDigits: 2 });
    svg.appendChild(label);
  }

  // Libellés temporels (≈5).
  const nLabels = Math.min(5, ts.length);
  for (let k = 0; k < nLabels; k++) {
    const i = Math.round((k / (nLabels - 1 || 1)) * (ts.length - 1));
    const anchor = k === 0 ? 'start' : k === nLabels - 1 ? 'end' : 'middle';
    const label = svgEl('text', {
      x: x(i), y: height - 8, 'font-size': 11, fill: 'var(--text-muted)', 'text-anchor': anchor
    });
    label.textContent = fmtAxisTime(ts[i], state.range);
    svg.appendChild(label);
  }

  // Clôture veille (1J) en pointillé.
  if (h.previousClose != null && state.range === '1d') {
    svg.appendChild(svgEl('line', {
      x1: m.left, x2: m.left + iw, y1: y(h.previousClose), y2: y(h.previousClose),
      stroke: 'var(--baseline)', 'stroke-width': 1, 'stroke-dasharray': '4 4'
    }));
  }

  // Aire + ligne.
  const defs = svgEl('defs');
  const gradId = 'grad-area';
  const grad = svgEl('linearGradient', { id: gradId, x1: 0, y1: 0, x2: 0, y2: 1 });
  const s1 = svgEl('stop', { offset: '0%', 'stop-color': 'var(--series-1)', 'stop-opacity': 0.22 });
  const s2 = svgEl('stop', { offset: '100%', 'stop-color': 'var(--series-1)', 'stop-opacity': 0 });
  grad.append(s1, s2);
  defs.appendChild(grad);
  svg.appendChild(defs);

  let lineD = '';
  let areaD = `M ${x(0)} ${m.top + ih}`;
  for (let i = 0; i < cs.length; i++) {
    const px = x(i), py = y(cs[i]);
    lineD += (i === 0 ? 'M' : 'L') + ` ${px.toFixed(2)} ${py.toFixed(2)} `;
    areaD += ` L ${px.toFixed(2)} ${py.toFixed(2)}`;
  }
  areaD += ` L ${x(cs.length - 1)} ${m.top + ih} Z`;

  svg.appendChild(svgEl('path', { d: areaD, fill: `url(#${gradId})`, stroke: 'none' }));
  svg.appendChild(svgEl('path', {
    d: lineD, fill: 'none', stroke: 'var(--series-1)',
    'stroke-width': 2, 'stroke-linejoin': 'round', 'stroke-linecap': 'round'
  }));

  // Dernier point.
  svg.appendChild(svgEl('circle', {
    cx: x(cs.length - 1), cy: y(cs[cs.length - 1]), r: 3.5,
    fill: 'var(--series-1)', stroke: 'var(--surface-1)', 'stroke-width': 2
  }));

  // Couche crosshair + tooltip.
  const cross = svgEl('line', {
    y1: m.top, y2: m.top + ih, stroke: 'var(--baseline)', 'stroke-width': 1, visibility: 'hidden'
  });
  const dot = svgEl('circle', {
    r: 4, fill: 'var(--series-1)', stroke: 'var(--surface-1)', 'stroke-width': 2, visibility: 'hidden'
  });
  svg.append(cross, dot);

  const hover = svgEl('rect', {
    x: m.left, y: m.top, width: iw, height: ih, fill: 'transparent'
  });
  hover.style.cursor = 'crosshair';
  svg.appendChild(hover);

  function onMove(evt) {
    const rect = svg.getBoundingClientRect();
    const clientX = evt.touches ? evt.touches[0].clientX : evt.clientX;
    const relX = ((clientX - rect.left) / rect.width) * width;
    const i = Math.max(0, Math.min(cs.length - 1,
      Math.round(((relX - m.left) / iw) * (cs.length - 1))));
    const px = x(i), py = y(cs[i]);
    cross.setAttribute('x1', px); cross.setAttribute('x2', px);
    cross.setAttribute('visibility', 'visible');
    dot.setAttribute('cx', px); dot.setAttribute('cy', py);
    dot.setAttribute('visibility', 'visible');

    tooltip.innerHTML = `<div class="tt-time">${fmtTooltipTime(ts[i], state.range)}</div>` +
      `<div class="tt-price">${fmtNative(cs[i], h.currency)}</div>`;
    tooltip.hidden = false;
    const wrapRect = wrap.getBoundingClientRect();
    const ttW = tooltip.offsetWidth;
    let left = (px / width) * wrapRect.width + 12;
    if (left + ttW > wrapRect.width - 4) left = (px / width) * wrapRect.width - ttW - 12;
    tooltip.style.left = `${left}px`;
    tooltip.style.top = `${(py / height) * wrapRect.height - 14}px`;
  }
  function onLeave() {
    cross.setAttribute('visibility', 'hidden');
    dot.setAttribute('visibility', 'hidden');
    tooltip.hidden = true;
  }
  hover.addEventListener('mousemove', onMove);
  hover.addEventListener('touchmove', onMove, { passive: true });
  hover.addEventListener('mouseleave', onLeave);
  hover.addEventListener('touchend', onLeave);
}

/* ---------------------------------------------------------------- dialog */

function openDialog(pos = null) {
  state.editingId = pos?.id ?? null;
  $('dialog-title').textContent = pos ? `Modifier ${pos.symbol}` : 'Ajouter une position';
  $('f-symbol').value = pos?.symbol ?? '';
  $('f-name').value = pos?.name ?? '';
  $('f-type').value = pos?.type ?? 'action';
  $('f-quantity').value = pos?.quantity ?? '';
  $('f-avgPrice').value = pos?.avgPrice ?? '';
  $('f-multiplier').value = pos?.multiplier ?? 1;
  $('form-error').hidden = true;
  $('search-results').hidden = true;
  $('position-dialog').showModal();
}

async function deletePosition(pos) {
  if (!confirm(`Supprimer la position ${pos.symbol} ?`)) return;
  try {
    await api(`/api/positions/${pos.id}`, { method: 'DELETE' });
    await loadPortfolio();
    await refreshQuotes();
    loadHistory();
  } catch (err) {
    alert(err.message);
  }
}

async function submitForm(e) {
  e.preventDefault();
  const payload = {
    symbol: $('f-symbol').value,
    name: $('f-name').value || $('f-symbol').value,
    type: $('f-type').value,
    quantity: Number($('f-quantity').value),
    avgPrice: Number($('f-avgPrice').value),
    multiplier: Number($('f-multiplier').value) || 1
  };
  try {
    if (state.editingId) {
      await api(`/api/positions/${state.editingId}`, {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
    } else {
      await api('/api/positions', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload)
      });
      state.selected = payload.symbol.toUpperCase();
    }
    $('position-dialog').close();
    await loadPortfolio();
    await refreshQuotes();
    loadHistory();
  } catch (err) {
    const errEl = $('form-error');
    errEl.textContent = err.message;
    errEl.hidden = false;
  }
}

/* Autocomplétion du symbole via /api/search. */
let searchTimer = null;
function onSymbolInput() {
  clearTimeout(searchTimer);
  const q = $('f-symbol').value.trim();
  const box = $('search-results');
  if (q.length < 2) { box.hidden = true; return; }
  searchTimer = setTimeout(async () => {
    try {
      const data = await api(`/api/search?q=${encodeURIComponent(q)}`);
      box.textContent = '';
      if (!data.results.length) { box.hidden = true; return; }
      for (const r of data.results) {
        const btn = document.createElement('button');
        btn.type = 'button';
        btn.innerHTML = `<strong>${escapeHtml(r.symbol)}</strong> — ${escapeHtml(r.name)} ` +
          `<span class="sr-meta">${escapeHtml(r.exchange)} ${escapeHtml(r.type)}</span>`;
        btn.addEventListener('click', () => {
          $('f-symbol').value = r.symbol;
          if (!$('f-name').value || state.editingId === null) $('f-name').value = r.name;
          const t = (r.type || '').toUpperCase();
          if (t === 'ETF') $('f-type').value = 'etf';
          else if (t === 'FUTURE') $('f-type').value = 'future';
          else if (t === 'EQUITY') $('f-type').value = 'action';
          box.hidden = true;
        });
        box.appendChild(btn);
      }
      box.hidden = false;
    } catch {
      box.hidden = true;
    }
  }, 300);
}

/* ---------------------------------------------------------------- thème */

function applyTheme(theme) {
  if (theme) document.documentElement.dataset.theme = theme;
  else delete document.documentElement.dataset.theme;
  renderChart();
}

function toggleTheme() {
  const current = document.documentElement.dataset.theme ||
    (matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light');
  const next = current === 'dark' ? 'light' : 'dark';
  localStorage.setItem('theme', next);
  applyTheme(next);
}

/* ---------------------------------------------------------------- init */

function bindEvents() {
  $('btn-add').addEventListener('click', () => openDialog());
  $('btn-cancel').addEventListener('click', () => $('position-dialog').close());
  $('position-form').addEventListener('submit', submitForm);
  $('f-symbol').addEventListener('input', onSymbolInput);
  $('btn-theme').addEventListener('click', toggleTheme);
  $('btn-refresh').addEventListener('click', () => { refreshQuotes(); loadHistory(); });

  $('range-picker').addEventListener('click', (e) => {
    const btn = e.target.closest('button[data-range]');
    if (!btn) return;
    state.range = btn.dataset.range;
    for (const b of $('range-picker').children) b.classList.toggle('active', b === btn);
    loadHistory();
  });

  let resizeTimer = null;
  window.addEventListener('resize', () => {
    clearTimeout(resizeTimer);
    resizeTimer = setTimeout(renderChart, 150);
  });
}

async function init() {
  const savedTheme = localStorage.getItem('theme');
  if (savedTheme) applyTheme(savedTheme);
  bindEvents();
  await loadPortfolio();
  await refreshQuotes();
  await loadHistory();
  setInterval(refreshQuotes, REFRESH_MS);
  // Le graphique intraday se rafraîchit aussi (60 s côté serveur).
  setInterval(() => { if (state.range === '1d') loadHistory(); }, 60_000);
}

init();
