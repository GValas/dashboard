// Serveur HTTP sans dépendance : sert le front (public/) et expose une petite
// API JSON qui relaie Yahoo Finance (avec repli sur données simulées).

const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const market = require('./src/market');
const store = require('./src/store');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC_DIR = path.join(__dirname, 'public');

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.ico': 'image/x-icon'
};

function sendJson(res, status, body) {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store'
  });
  res.end(payload);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    let data = '';
    req.on('data', (chunk) => {
      data += chunk;
      if (data.length > 64 * 1024) reject(Object.assign(new Error('Corps trop volumineux'), { status: 413 }));
    });
    req.on('end', () => {
      try {
        resolve(data ? JSON.parse(data) : {});
      } catch {
        reject(Object.assign(new Error('JSON invalide'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

async function handleApi(req, res, url) {
  const parts = url.pathname.split('/').filter(Boolean); // ['api', ...]
  const route = parts[1];

  if (req.method === 'GET' && route === 'portfolio') {
    return sendJson(res, 200, { positions: store.list() });
  }

  if (req.method === 'POST' && route === 'positions' && parts.length === 2) {
    const body = await readBody(req);
    return sendJson(res, 201, store.add(body));
  }

  if (req.method === 'PUT' && route === 'positions' && parts[2]) {
    const body = await readBody(req);
    return sendJson(res, 200, store.update(parts[2], body));
  }

  if (req.method === 'DELETE' && route === 'positions' && parts[2]) {
    store.remove(parts[2]);
    return sendJson(res, 200, { ok: true });
  }

  if (req.method === 'GET' && route === 'quotes') {
    const symbols = (url.searchParams.get('symbols') || '')
      .split(',')
      .map((s) => s.trim().toUpperCase())
      .filter(Boolean)
      .slice(0, 50);
    if (!symbols.length) return sendJson(res, 400, { error: 'Paramètre symbols requis' });
    const quotes = await market.getQuotes(symbols);
    const currencies = Object.values(quotes).map((q) => (q.currency === 'GBp' ? 'GBP' : q.currency));
    const fx = await market.getFxRates(currencies);
    return sendJson(res, 200, { quotes, fx, serverTime: Date.now() });
  }

  if (req.method === 'GET' && route === 'history') {
    const symbol = (url.searchParams.get('symbol') || '').trim().toUpperCase();
    const range = url.searchParams.get('range') || '1d';
    if (!symbol) return sendJson(res, 400, { error: 'Paramètre symbol requis' });
    if (!market.RANGES[range]) return sendJson(res, 400, { error: 'Range invalide' });
    return sendJson(res, 200, await market.getHistory(symbol, range));
  }

  if (req.method === 'GET' && route === 'search') {
    const q = (url.searchParams.get('q') || '').trim();
    if (q.length < 1) return sendJson(res, 200, { results: [] });
    return sendJson(res, 200, await market.search(q));
  }

  return sendJson(res, 404, { error: 'Route inconnue' });
}

function serveStatic(res, pathname) {
  const rel = pathname === '/' ? 'index.html' : pathname.slice(1);
  const file = path.normalize(path.join(PUBLIC_DIR, rel));
  if (!file.startsWith(PUBLIC_DIR)) {
    res.writeHead(403);
    return res.end('Interdit');
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
      return res.end('Introuvable');
    }
    res.writeHead(200, {
      'Content-Type': MIME[path.extname(file)] || 'application/octet-stream',
      'Cache-Control': 'no-cache'
    });
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, `http://${req.headers.host || 'localhost'}`);
  try {
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
    } else if (req.method === 'GET') {
      serveStatic(res, url.pathname);
    } else {
      res.writeHead(405);
      res.end();
    }
  } catch (err) {
    sendJson(res, err.status || 500, { error: err.message || 'Erreur serveur' });
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Dashboard portefeuille :`);
  console.log(`  Local   → http://localhost:${PORT}`);
  for (const ifaces of Object.values(os.networkInterfaces())) {
    for (const iface of ifaces ?? []) {
      if (iface.family === 'IPv4' && !iface.internal) {
        console.log(`  Réseau  → http://${iface.address}:${PORT}  (téléphone sur le même Wi-Fi)`);
      }
    }
  }
});
