'use strict';

const crypto = require('crypto');

const ADMIN_COOKIE_NAME = 'ctrl_admin_session';
const DEVICE_COOKIE_NAME = 'ctrl_did';
const USERNAME_RE = /^[a-zA-Z0-9_]{1,15}$/;

let warnedLocalAdmin = false;

function getAdminPasswordInfo() {
  const configured = process.env.ADMIN_PASSWORD;
  if (configured && String(configured).trim().length > 0) {
    return { password: String(configured), configured: true };
  }
  if (process.env.VERCEL) {
    return { password: null, configured: false };
  }
  if (!warnedLocalAdmin) {
    warnedLocalAdmin = true;
    console.warn(
      '[UYARI] ADMIN_PASSWORD ayarlanmamış! Yalnızca yerel geliştirme için varsayılan şifre "ctrl2026" kullanılıyor. .env veya Vercel Environment Variables içinde mutlaka değiştirin.'
    );
  }
  return { password: 'ctrl2026', configured: false };
}

function getSigningSecret() {
  if (process.env.SESSION_SECRET && String(process.env.SESSION_SECRET).trim().length >= 8) {
    return String(process.env.SESSION_SECRET);
  }
  const { password } = getAdminPasswordInfo();
  return crypto
    .createHash('sha256')
    .update('ctrl-dernek-secret-v1:' + (password || 'vercel-unconfigured'))
    .digest('hex');
}

function timingSafeEqualStr(a, b) {
  if (typeof a !== 'string' || typeof b !== 'string') return false;
  const ah = crypto.createHash('sha256').update(a, 'utf8').digest();
  const bh = crypto.createHash('sha256').update(b, 'utf8').digest();
  return crypto.timingSafeEqual(ah, bh);
}

function signToken(payloadStr) {
  const sig = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadStr)
    .digest('base64url');
  return payloadStr + '.' + sig;
}

function verifyToken(token) {
  if (typeof token !== 'string') return null;
  const idx = token.lastIndexOf('.');
  if (idx <= 0) return null;
  const payloadStr = token.slice(0, idx);
  const sig = token.slice(idx + 1);
  const expected = crypto
    .createHmac('sha256', getSigningSecret())
    .update(payloadStr)
    .digest('base64url');
  if (!timingSafeEqualStr(sig, expected)) return null;
  return payloadStr;
}

function parseCookies(req) {
  const header = (req.headers && req.headers.cookie) || '';
  const map = {};
  if (!header) return map;
  for (const part of header.split(';')) {
    const idx = part.indexOf('=');
    if (idx === -1) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    try {
      map[key] = decodeURIComponent(val);
    } catch {
      map[key] = val;
    }
  }
  return map;
}

function isSecureRequest(req) {
  if (process.env.VERCEL) return true;
  const proto = req.headers && req.headers['x-forwarded-proto'];
  if (typeof proto === 'string' && proto.toLowerCase().includes('https')) return true;
  return false;
}

function buildCookie(name, value, maxAgeSec, req) {
  const parts = [
    `${name}=${encodeURIComponent(value)}`,
    'Path=/',
    'HttpOnly',
    'SameSite=Lax',
    `Max-Age=${maxAgeSec}`
  ];
  if (isSecureRequest(req)) {
    parts.push('Secure');
  }
  return parts.join('; ');
}

function appendSetCookie(res, cookieStr) {
  const existing = res.getHeader ? res.getHeader('Set-Cookie') : undefined;
  if (!existing) {
    res.setHeader('Set-Cookie', [cookieStr]);
  } else if (Array.isArray(existing)) {
    res.setHeader('Set-Cookie', [...existing, cookieStr]);
  } else {
    res.setHeader('Set-Cookie', [String(existing), cookieStr]);
  }
}

function getOrCreateDeviceCookie(req) {
  const cookies = parseCookies(req);
  const existing = cookies[DEVICE_COOKIE_NAME];
  if (existing) {
    const payload = verifyToken(existing);
    if (payload && /^[a-f0-9]{24}$/.test(payload)) {
      return { deviceId: payload, setCookieHeader: null };
    }
  }
  const freshId = crypto.randomBytes(12).toString('hex');
  const signed = signToken(freshId);
  return {
    deviceId: freshId,
    setCookieHeader: buildCookie(DEVICE_COOKIE_NAME, signed, 60 * 60 * 24 * 365, req)
  };
}

function createAdminSessionCookie(req) {
  const exp = Date.now() + 1000 * 60 * 60 * 12; // 12 hours
  const payload = Buffer.from(JSON.stringify({ role: 'admin', exp }), 'utf8').toString('base64url');
  const signed = signToken(payload);
  return buildCookie(ADMIN_COOKIE_NAME, signed, 60 * 60 * 12, req);
}

function clearAdminSessionCookie(req) {
  return buildCookie(ADMIN_COOKIE_NAME, '', 0, req);
}

function isAdminAuthenticated(req) {
  const cookies = parseCookies(req);
  const raw = cookies[ADMIN_COOKIE_NAME];
  if (!raw) return false;
  const payloadB64 = verifyToken(raw);
  if (!payloadB64) return false;
  try {
    const parsed = JSON.parse(Buffer.from(payloadB64, 'base64url').toString('utf8'));
    return parsed && parsed.role === 'admin' && typeof parsed.exp === 'number' && parsed.exp > Date.now();
  } catch {
    return false;
  }
}

function getClientIpHash(req) {
  let ip = 'unknown';
  const fwd = req.headers && req.headers['x-forwarded-for'];
  if (typeof fwd === 'string' && fwd.trim()) {
    ip = fwd.split(',')[0].trim();
  } else if (req.headers && typeof req.headers['x-real-ip'] === 'string') {
    ip = req.headers['x-real-ip'].trim();
  } else if (req.socket && req.socket.remoteAddress) {
    ip = req.socket.remoteAddress;
  }
  return crypto
    .createHash('sha256')
    .update('ctrl-ip-v1:' + getSigningSecret() + ':' + ip)
    .digest('hex')
    .slice(0, 20);
}

function normalizeXUsername(input) {
  if (typeof input !== 'string') {
    return { valid: false, error: 'Lütfen geçerli bir X kullanıcı adı yaz.' };
  }
  const trimmed = input.trim().replace(/^@+/, '').trim();
  if (!trimmed) {
    return { valid: false, error: 'X kullanıcı adını boş bırakamazsın.' };
  }
  if (trimmed.length > 15) {
    return { valid: false, error: 'X kullanıcı adı en fazla 15 karakter olabilir.' };
  }
  if (!USERNAME_RE.test(trimmed)) {
    return {
      valid: false,
      error: 'Sadece İngilizce harf, rakam ve alt çizgi (_) kullanabilirsin (örn: enesberrke).'
    };
  }
  return {
    valid: true,
    username: trimmed.toLowerCase(),
    displayUsername: trimmed
  };
}

function readJsonBody(req, maxBytes = 1024 * 1024) {
  if (req.body && typeof req.body === 'object' && !Buffer.isBuffer(req.body)) {
    return Promise.resolve(req.body);
  }
  if (typeof req.body === 'string') {
    if (!req.body.trim()) return Promise.resolve({});
    try {
      return Promise.resolve(JSON.parse(req.body));
    } catch {
      return Promise.reject(new Error('INVALID_JSON'));
    }
  }
  if (Buffer.isBuffer(req.body)) {
    try {
      return Promise.resolve(JSON.parse(req.body.toString('utf8')));
    } catch {
      return Promise.reject(new Error('INVALID_JSON'));
    }
  }

  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('BODY_TOO_LARGE'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (chunks.length === 0) {
        resolve({});
        return;
      }
      const raw = Buffer.concat(chunks).toString('utf8');
      try {
        resolve(JSON.parse(raw));
      } catch {
        reject(new Error('INVALID_JSON'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, data, extraHeaders) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  if (extraHeaders && typeof extraHeaders === 'object') {
    for (const [k, v] of Object.entries(extraHeaders)) {
      res.setHeader(k, v);
    }
  }
  res.end(JSON.stringify(data));
}

function getQueryParam(req, name) {
  if (req.query && typeof req.query === 'object' && req.query[name] !== undefined) {
    return String(req.query[name]);
  }
  try {
    const u = new URL(req.url || '/', 'http://localhost');
    return u.searchParams.get(name);
  } catch {
    return null;
  }
}

module.exports = {
  getAdminPasswordInfo,
  timingSafeEqualStr,
  getOrCreateDeviceCookie,
  createAdminSessionCookie,
  clearAdminSessionCookie,
  isAdminAuthenticated,
  appendSetCookie,
  getClientIpHash,
  normalizeXUsername,
  readJsonBody,
  sendJson,
  getQueryParam
};
