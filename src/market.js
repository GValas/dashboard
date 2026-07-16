// Source de données de marché : Yahoo Finance en priorité, simulation
// (marche aléatoire) en repli lorsque le réseau est indisponible.

const YAHOO_BASE = 'https://query1.finance.yahoo.com';
const HEADERS = { 'User-Agent': 'Mozilla/5.0 (portfolio-dashboard)' , 'Accept': 'application/json' };

const RANGES = {
  '1d':  { interval: '5m',  points: 78,  stepMs: 5 * 60e3 },
  '5d':  { interval: '15m', points: 130, stepMs: 15 * 60e3 },
  '1mo': { interval: '1d',  points: 22,  stepMs: 24 * 3600e3 },
  '6mo': { interval: '1d',  points: 128, stepMs: 24 * 3600e3 },
  '1y':  { interval: '1d',  points: 252, stepMs: 24 * 3600e3 },
  '5y':  { interval: '1wk', points: 260, stepMs: 7 * 24 * 3600e3 }
};

// ---------------------------------------------------------------- cache

const cache = new Map(); // key -> { expires, value }
function cached(key, ttlMs, fn) {
  const hit = cache.get(key);
  if (hit && hit.expires > Date.now()) return hit.value;
  const value = fn();
  cache.set(key, { expires: Date.now() + ttlMs, value });
  return value;
}

// Après un échec réseau on n'insiste pas pendant 60 s.
let yahooDownUntil = 0;
function yahooAvailable() {
  return Date.now() >= yahooDownUntil;
}
function markYahooDown() {
  yahooDownUntil = Date.now() + 60e3;
}

async function yahooFetch(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6000);
  try {
    const res = await fetch(url, { headers: HEADERS, signal: controller.signal });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    clearTimeout(timer);
  }
}

// ---------------------------------------------------------------- simulateur

// Marche aléatoire déterministe par symbole : le prix de base dépend du hash
// du symbole, puis le cours évolue à chaque appel avec une volatilité douce.
const simState = new Map(); // symbol -> { price, prevClose, lastTick }

function hashCode(str) {
  let h = 2166136261;
  for (let i = 0; i < str.length; i++) {
    h ^= str.charCodeAt(i);
    h = Math.imul(h, 16777619);
  }
  return h >>> 0;
}

function mulberry32(seed) {
  let a = seed >>> 0;
  return function () {
    a |= 0; a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SIM_BASES = {
  'AAPL': 232, 'MSFT': 448, 'MC.PA': 585, 'ASML.AS': 690, 'SPY': 560,
  'CW8.PA': 512, 'ES=F': 5610, 'NQ=F': 20250, 'GC=F': 2650, 'CL=F': 78,
  'EURUSD=X': 1.09, 'EURGBP=X': 0.85, 'EURCHF=X': 0.95, 'EURJPY=X': 168
};

function simBasePrice(symbol) {
  if (SIM_BASES[symbol] != null) return SIM_BASES[symbol];
  const rng = mulberry32(hashCode(symbol));
  return Math.round((15 + rng() * 585) * 100) / 100;
}

function simVolatility(symbol) {
  if (symbol.endsWith('=X')) return 0.0004;
  if (symbol.endsWith('=F')) return 0.0035;
  return 0.002;
}

function simQuote(symbol) {
  let st = simState.get(symbol);
  if (!st) {
    const base = simBasePrice(symbol);
    const rng = mulberry32(hashCode(symbol + ':open'));
    st = { price: base, prevClose: base * (1 + (rng() - 0.5) * 0.02), lastTick: Date.now() };
    simState.set(symbol, st);
  }
  // Un pas de marche aléatoire par tranche de ~5 s écoulées.
  const steps = Math.min(50, Math.floor((Date.now() - st.lastTick) / 5000));
  if (steps > 0) {
    const vol = simVolatility(symbol);
    for (let i = 0; i < steps; i++) {
      st.price *= 1 + (Math.random() - 0.5) * 2 * vol;
    }
    st.lastTick = Date.now();
  }
  const price = st.price;
  const change = price - st.prevClose;
  return {
    symbol,
    price,
    previousClose: st.prevClose,
    change,
    changePercent: (change / st.prevClose) * 100,
    currency: symbol.endsWith('.PA') || symbol.endsWith('.AS') || symbol === 'EURUSD=X' ? 'EUR' : 'USD',
    marketState: 'SIMULATED',
    time: Date.now(),
    source: 'simulation'
  };
}

function simHistory(symbol, range) {
  const cfg = RANGES[range] ?? RANGES['1mo'];
  const quote = simQuote(symbol);
  const rng = mulberry32(hashCode(symbol + ':' + range));
  const vol = simVolatility(symbol) * Math.sqrt(cfg.stepMs / 5000) * 0.6;
  const n = cfg.points;
  // Marche aléatoire générée à rebours pour aboutir exactement au cours actuel.
  const closes = new Array(n);
  closes[n - 1] = quote.price;
  for (let i = n - 2; i >= 0; i--) {
    closes[i] = closes[i + 1] / (1 + (rng() - 0.5) * 2 * vol);
  }
  const now = Date.now();
  const timestamps = Array.from({ length: n }, (_, i) => now - (n - 1 - i) * cfg.stepMs);
  return {
    symbol,
    range,
    timestamps,
    closes: closes.map((c) => Math.round(c * 10000) / 10000),
    previousClose: quote.previousClose,
    currency: quote.currency,
    source: 'simulation'
  };
}

// ---------------------------------------------------------------- Yahoo

function parseChartMeta(result) {
  const meta = result?.meta ?? {};
  const price = meta.regularMarketPrice;
  const prev = meta.chartPreviousClose ?? meta.previousClose ?? price;
  if (price == null) return null;
  const change = price - prev;
  return {
    symbol: meta.symbol,
    name: meta.shortName || meta.longName || meta.symbol,
    price,
    previousClose: prev,
    change,
    changePercent: prev ? (change / prev) * 100 : 0,
    currency: meta.currency || 'USD',
    marketState: meta.marketState || 'REGULAR',
    time: (meta.regularMarketTime ?? Math.floor(Date.now() / 1000)) * 1000,
    source: 'yahoo'
  };
}

async function yahooQuote(symbol) {
  const data = await yahooFetch(
    `${YAHOO_BASE}/v8/finance/chart/${encodeURIComponent(symbol)}?range=1d&interval=5m&includePrePost=false`
  );
  const q = parseChartMeta(data?.chart?.result?.[0]);
  if (!q) throw new Error('réponse Yahoo vide');
  return q;
}

async function yahooHistory(symbol, range) {
  const cfg = RANGES[range] ?? RANGES['1mo'];
  const data = await yahooFetch(
    `${YAHOO_BASE}/v8/finance/chart/${encodeURIComponent(symbol)}?range=${range}&interval=${cfg.interval}&includePrePost=false`
  );
  const result = data?.chart?.result?.[0];
  const ts = result?.timestamp ?? [];
  const closes = result?.indicators?.quote?.[0]?.close ?? [];
  const meta = result?.meta ?? {};
  const timestamps = [];
  const clean = [];
  for (let i = 0; i < ts.length; i++) {
    if (closes[i] != null) {
      timestamps.push(ts[i] * 1000);
      clean.push(closes[i]);
    }
  }
  if (!clean.length) throw new Error('historique Yahoo vide');
  return {
    symbol,
    range,
    timestamps,
    closes: clean,
    previousClose: meta.chartPreviousClose ?? meta.previousClose ?? null,
    currency: meta.currency || 'USD',
    source: 'yahoo'
  };
}

// ---------------------------------------------------------------- API publique

async function getQuote(symbol) {
  return cached('q:' + symbol, 15e3, async () => {
    if (yahooAvailable()) {
      try {
        return await yahooQuote(symbol);
      } catch {
        markYahooDown();
      }
    }
    return simQuote(symbol);
  });
}

async function getQuotes(symbols) {
  const unique = [...new Set(symbols)];
  const entries = await Promise.all(
    unique.map(async (s) => {
      try {
        return [s, await getQuote(s)];
      } catch {
        return [s, simQuote(s)];
      }
    })
  );
  return Object.fromEntries(entries);
}

// Taux de change : cours de EUR{CUR}=X, c.-à-d. combien de CUR pour 1 EUR.
async function getFxRates(currencies) {
  const needed = [...new Set(currencies)].filter((c) => c && c !== 'EUR');
  const rates = { EUR: 1 };
  await Promise.all(
    needed.map(async (cur) => {
      const q = await getQuote(`EUR${cur}=X`);
      if (q?.price > 0) rates[cur] = q.price;
    })
  );
  return rates;
}

async function getHistory(symbol, range) {
  const key = `h:${symbol}:${range}`;
  const ttl = range === '1d' ? 60e3 : 10 * 60e3;
  return cached(key, ttl, async () => {
    if (yahooAvailable()) {
      try {
        return await yahooHistory(symbol, range);
      } catch {
        markYahooDown();
      }
    }
    return simHistory(symbol, range);
  });
}

async function search(query) {
  if (!yahooAvailable()) return { results: [], source: 'simulation' };
  try {
    const data = await yahooFetch(
      `${YAHOO_BASE}/v1/finance/search?q=${encodeURIComponent(query)}&quotesCount=8&newsCount=0`
    );
    const results = (data?.quotes ?? [])
      .filter((q) => q.symbol)
      .map((q) => ({
        symbol: q.symbol,
        name: q.shortname || q.longname || q.symbol,
        exchange: q.exchDisp || q.exchange || '',
        type: q.quoteType || ''
      }));
    return { results, source: 'yahoo' };
  } catch {
    markYahooDown();
    return { results: [], source: 'simulation' };
  }
}

module.exports = { getQuotes, getFxRates, getHistory, search, RANGES };
