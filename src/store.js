// Persistance du portefeuille dans un fichier JSON (data/portfolio.json).
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');

const DATA_DIR = path.join(__dirname, '..', 'data');
const FILE = path.join(DATA_DIR, 'portfolio.json');

const DEFAULT_PORTFOLIO = {
  positions: [
    { id: 'p-aapl', symbol: 'AAPL', name: 'Apple Inc.', type: 'action', quantity: 25, avgPrice: 168.4, currency: 'USD', multiplier: 1 },
    { id: 'p-mc', symbol: 'MC.PA', name: 'LVMH', type: 'action', quantity: 8, avgPrice: 612.0, currency: 'EUR', multiplier: 1 },
    { id: 'p-asml', symbol: 'ASML.AS', name: 'ASML Holding', type: 'action', quantity: 6, avgPrice: 705.5, currency: 'EUR', multiplier: 1 },
    { id: 'p-cw8', symbol: 'CW8.PA', name: 'Amundi MSCI World', type: 'etf', quantity: 40, avgPrice: 465.2, currency: 'EUR', multiplier: 1 },
    { id: 'p-spy', symbol: 'SPY', name: 'SPDR S&P 500 ETF', type: 'etf', quantity: 12, avgPrice: 512.7, currency: 'USD', multiplier: 1 },
    { id: 'p-es', symbol: 'ES=F', name: 'E-mini S&P 500', type: 'future', quantity: 1, avgPrice: 5320.0, currency: 'USD', multiplier: 50 },
    { id: 'p-gc', symbol: 'GC=F', name: 'Gold Futures', type: 'future', quantity: 1, avgPrice: 2410.0, currency: 'USD', multiplier: 100 }
  ]
};

function load() {
  try {
    const raw = fs.readFileSync(FILE, 'utf8');
    const data = JSON.parse(raw);
    if (!Array.isArray(data.positions)) throw new Error('format invalide');
    return data;
  } catch {
    save(DEFAULT_PORTFOLIO);
    return structuredClone(DEFAULT_PORTFOLIO);
  }
}

function save(data) {
  fs.mkdirSync(DATA_DIR, { recursive: true });
  const tmp = FILE + '.tmp';
  fs.writeFileSync(tmp, JSON.stringify(data, null, 2));
  fs.renameSync(tmp, FILE);
}

function sanitizePosition(input, existing = {}) {
  const types = ['action', 'etf', 'future'];
  const symbol = String(input.symbol ?? existing.symbol ?? '').trim().toUpperCase();
  if (!symbol || symbol.length > 20) throw new Error('Symbole invalide');
  const quantity = Number(input.quantity ?? existing.quantity);
  const avgPrice = Number(input.avgPrice ?? existing.avgPrice);
  const multiplier = Number(input.multiplier ?? existing.multiplier ?? 1);
  if (!Number.isFinite(quantity) || quantity === 0) throw new Error('Quantité invalide');
  if (!Number.isFinite(avgPrice) || avgPrice < 0) throw new Error('Prix de revient invalide');
  if (!Number.isFinite(multiplier) || multiplier <= 0) throw new Error('Multiplicateur invalide');
  const type = types.includes(input.type) ? input.type : (existing.type ?? 'action');
  return {
    id: existing.id ?? 'p-' + crypto.randomUUID().slice(0, 8),
    symbol,
    name: String(input.name ?? existing.name ?? symbol).trim().slice(0, 80) || symbol,
    type,
    quantity,
    avgPrice,
    currency: String(input.currency ?? existing.currency ?? '').trim().toUpperCase() || null,
    multiplier
  };
}

function list() {
  return load().positions;
}

function add(input) {
  const data = load();
  const pos = sanitizePosition(input);
  data.positions.push(pos);
  save(data);
  return pos;
}

function update(id, input) {
  const data = load();
  const idx = data.positions.findIndex((p) => p.id === id);
  if (idx === -1) throw Object.assign(new Error('Position introuvable'), { status: 404 });
  const pos = sanitizePosition(input, data.positions[idx]);
  data.positions[idx] = pos;
  save(data);
  return pos;
}

function remove(id) {
  const data = load();
  const before = data.positions.length;
  data.positions = data.positions.filter((p) => p.id !== id);
  if (data.positions.length === before) throw Object.assign(new Error('Position introuvable'), { status: 404 });
  save(data);
}

module.exports = { list, add, update, remove };
