'use strict';

const fs = require('fs');
const path = require('path');
const http = require('http');

// Simple built-in .env loader (no dotenv dependency needed)
function loadDotEnv() {
  const envPath = path.join(__dirname, '.env');
  if (!fs.existsSync(envPath)) return;
  const lines = fs.readFileSync(envPath, 'utf8').split(/\r?\n/);
  for (const line of lines) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith('#')) continue;
    const idx = trimmed.indexOf('=');
    if (idx === -1) continue;
    const key = trimmed.slice(0, idx).trim();
    let val = trimmed.slice(idx + 1).trim();
    if ((val.startsWith('"') && val.endsWith('"')) || (val.startsWith("'") && val.endsWith("'"))) {
      val = val.slice(1, -1);
    }
    if (process.env[key] === undefined) {
      process.env[key] = val;
    }
  }
}

loadDotEnv();

const stateHandler = require('./api/state');
const claimHandler = require('./api/claim');
const adminHandler = require('./api/admin');
const { getStorageMeta } = require('./lib/storage');

const PUBLIC_DIR = path.join(__dirname, 'public');
const PORT = Number(process.env.PORT) || 3000;

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.ico': 'image/x-icon',
  '.woff2': 'font/woff2'
};

function serveStatic(reqPath, res) {
  let rel = reqPath === '/' ? 'index.html' : reqPath.replace(/^\/+/, '');
  const resolved = path.resolve(PUBLIC_DIR, rel);
  if (!resolved.startsWith(PUBLIC_DIR)) {
    res.statusCode = 403;
    res.end('Forbidden');
    return;
  }

  let target = resolved;
  if (!fs.existsSync(target) || fs.statSync(target).isDirectory()) {
    if (path.extname(rel) === '') {
      target = path.join(PUBLIC_DIR, 'index.html');
    } else {
      res.statusCode = 404;
      res.setHeader('Content-Type', 'text/plain; charset=utf-8');
      res.end('Bulunamadı');
      return;
    }
  }

  const ext = path.extname(target).toLowerCase();
  res.statusCode = 200;
  res.setHeader('Content-Type', MIME_TYPES[ext] || 'application/octet-stream');
  fs.createReadStream(target).pipe(res);
}

const server = http.createServer(async (req, res) => {
  const urlObj = new URL(req.url || '/', `http://localhost:${PORT}`);
  const pathname = urlObj.pathname;

  // Populate req.query to match Vercel Serverless Functions
  req.query = {};
  for (const [k, v] of urlObj.searchParams.entries()) {
    req.query[k] = v;
  }

  try {
    if (pathname === '/api/state') return await stateHandler(req, res);
    if (pathname === '/api/claim') return await claimHandler(req, res);
    if (pathname === '/api/admin') return await adminHandler(req, res);
    serveStatic(pathname, res);
  } catch (err) {
    console.error('[server error]', err);
    if (!res.headersSent) {
      res.statusCode = 500;
      res.setHeader('Content-Type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ ok: false, error: 'Sunucu hatası.' }));
    }
  }
});

server.listen(PORT, () => {
  const meta = getStorageMeta();
  console.log('');
  console.log('==========================================================');
  console.log(' kullanıcıadınınyanında#CTRLolanlarderneği çalışıyor!');
  console.log(` Adres   : http://localhost:${PORT}`);
  console.log(` Depolama: ${meta.label}`);
  console.log('==========================================================');
  console.log('');
});
