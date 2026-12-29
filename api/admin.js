'use strict';

const { ROLE_MAP } = require('../lib/roles-loader');
const { readDb, mutateDb, getStorageMeta } = require('../lib/storage');
const { normalizeDb, clampInt } = require('../lib/seed');
const {
  getAdminPasswordInfo,
  timingSafeEqualStr,
  createAdminSessionCookie,
  clearAdminSessionCookie,
  isAdminAuthenticated,
  appendSetCookie,
  getClientIpHash,
  normalizeXUsername,
  readJsonBody,
  sendJson,
  getQueryParam
} = require('../lib/security');

// Basic in-memory brute-force throttle for admin login
const loginAttempts = new Map();

function checkLoginRateLimit(ipHash) {
  const now = Date.now();
  const entry = loginAttempts.get(ipHash);
  if (!entry || now - entry.windowStart > 10 * 60 * 1000) {
    loginAttempts.set(ipHash, { count: 0, windowStart: now });
    return { allowed: true };
  }
  if (entry.count >= 8) {
    return { allowed: false, remainSec: Math.ceil((10 * 60 * 1000 - (now - entry.windowStart)) / 1000) };
  }
  return { allowed: true };
}

function recordLoginFail(ipHash) {
  const now = Date.now();
  const entry = loginAttempts.get(ipHash);
  if (!entry || now - entry.windowStart > 10 * 60 * 1000) {
    loginAttempts.set(ipHash, { count: 1, windowStart: now });
  } else {
    entry.count += 1;
  }
}

module.exports = async function handler(req, res) {
  const action = getQueryParam(req, 'action') || '';

  // GET /api/admin -> session status & overview OR export
  if (req.method === 'GET') {
    const authed = isAdminAuthenticated(req);
    const storageMeta = getStorageMeta();
    const pwdInfo = getAdminPasswordInfo();

    if (action === 'export') {
      if (!authed) {
        return sendJson(res, 401, { ok: false, error: 'Yönetici oturumu gerekli.' });
      }
      try {
        const db = await readDb();
        res.statusCode = 200;
        res.setHeader('Content-Type', 'application/json; charset=utf-8');
        res.setHeader('Content-Disposition', 'attachment; filename="ctrl-dernegi-db.json"');
        res.setHeader('Cache-Control', 'no-store');
        res.end(JSON.stringify(db, null, 2));
        return;
      } catch (err) {
        return sendJson(res, 500, { ok: false, error: 'JSON dışa aktarılamadı.' });
      }
    }

    if (!authed) {
      return sendJson(res, 200, {
        ok: true,
        authenticated: false,
        passwordConfigured: pwdInfo.configured,
        storage: storageMeta
      });
    }

    try {
      const db = await readDb();
      return sendJson(res, 200, {
        ok: true,
        authenticated: true,
        passwordConfigured: pwdInfo.configured,
        storage: storageMeta,
        stats: {
          totalClaims: db.claims.length,
          deviceLockCount: Object.keys(db.deviceLocks.byDevice || {}).length,
          ipLockCount: Object.keys(db.deviceLocks.byIp || {}).length
        },
        settings: db.settings,
        claims: [...db.claims].sort((a, b) => a.roleId - b.roleId),
        updatedAt: db.updatedAt
      });
    } catch (err) {
      console.error('[api/admin GET error]', err);
      return sendJson(res, 500, { ok: false, error: 'Yönetim verisi okunamadı.' });
    }
  }

  if (req.method !== 'POST') {
    return sendJson(res, 405, { ok: false, error: 'Sadece GET ve POST desteklenir.' });
  }

  let body;
  try {
    body = await readJsonBody(req, 2 * 1024 * 1024);
  } catch (err) {
    return sendJson(res, 400, { ok: false, error: 'Geçersiz JSON verisi.' });
  }

  const effectiveAction = action || (body && body.action) || '';

  // Login
  if (effectiveAction === 'login') {
    const ipHash = getClientIpHash(req);
    const rate = checkLoginRateLimit(ipHash);
    if (!rate.allowed) {
      return sendJson(res, 429, {
        ok: false,
        error: `Çok fazla hatalı deneme. ${Math.ceil(rate.remainSec / 60)} dakika sonra tekrar dene.`
      });
    }

    const pwdInfo = getAdminPasswordInfo();
    if (!pwdInfo.password) {
      return sendJson(res, 503, {
        ok: false,
        error: 'Vercel ortam değişkenlerinde ADMIN_PASSWORD henüz tanımlanmamış.'
      });
    }

    const supplied = typeof (body && body.password) === 'string' ? body.password : '';
    if (!timingSafeEqualStr(supplied, pwdInfo.password)) {
      recordLoginFail(ipHash);
      return sendJson(res, 401, { ok: false, error: 'Yönetici şifresi hatalı.' });
    }

    loginAttempts.delete(ipHash);
    appendSetCookie(res, createAdminSessionCookie(req));
    return sendJson(res, 200, { ok: true, authenticated: true });
  }

  // Logout
  if (effectiveAction === 'logout') {
    appendSetCookie(res, clearAdminSessionCookie(req));
    return sendJson(res, 200, { ok: true, authenticated: false });
  }

  // Protected admin actions below
  if (!isAdminAuthenticated(req)) {
    return sendJson(res, 401, { ok: false, error: 'Bu işlem için yönetici girişi yapmalısın.' });
  }

  try {
    // 1. Release / delete a claim
    if (effectiveAction === 'release') {
      const roleId = Number(body && body.roleId);
      if (!ROLE_MAP.has(roleId)) {
        return sendJson(res, 400, { ok: false, error: 'Geçersiz görev ID.' });
      }
      const { result } = await mutateDb(async (db) => {
        const idx = db.claims.findIndex((c) => c.roleId === roleId);
        if (idx === -1) {
          return {
            commit: false,
            result: { status: 404, payload: { ok: false, error: 'Bu görev zaten boşta.' } }
          };
        }
        const removed = db.claims[idx];
        db.claims.splice(idx, 1);
        return {
          commit: true,
          result: {
            status: 200,
            payload: {
              ok: true,
              message: `#${String(roleId).padStart(3, '0')} görevi (@${removed.displayUsername || removed.username}) silindi ve tekrar boşa çıkarıldı.`
            }
          }
        };
      });
      return sendJson(res, result.status, result.payload);
    }

    // 2. Manual assign / override
    if (effectiveAction === 'assign') {
      const roleId = Number(body && body.roleId);
      const role = ROLE_MAP.get(roleId);
      if (!role) {
        return sendJson(res, 400, { ok: false, error: 'Geçersiz görev ID.' });
      }
      const check = normalizeXUsername(body && body.username);
      if (!check.valid) {
        return sendJson(res, 400, { ok: false, error: check.error });
      }
      const replaceExisting = Boolean(body && body.replace);

      const { result } = await mutateDb(async (db) => {
        // Remove previous role of the same user if replacing
        if (replaceExisting) {
          db.claims = db.claims.filter((c) => c.username !== check.username && c.roleId !== roleId);
        } else {
          const sameRole = db.claims.find((c) => c.roleId === roleId);
          if (sameRole) {
            return {
              commit: false,
              result: {
                status: 409,
                payload: {
                  ok: false,
                  error: `Bu koltuk şu an @${sameRole.displayUsername || sameRole.username} üzerinde. Üzerine yazmak için değiştir seçeneğini işaretle.`
                }
              }
            };
          }
          const sameUser = db.claims.find((c) => c.username === check.username);
          if (sameUser) {
            return {
              commit: false,
              result: {
                status: 409,
                payload: {
                  ok: false,
                  error: `@${check.displayUsername} zaten #${String(sameUser.roleId).padStart(3, '0')} görevine sahip. Taşımak için değiştir seçeneğini işaretle.`
                }
              }
            };
          }
        }

        const newClaim = {
          roleId,
          username: check.username,
          displayUsername: check.displayUsername,
          claimedAt: new Date().toISOString(),
          source: 'admin',
          protected: roleId === 1
        };
        db.claims.push(newClaim);

        return {
          commit: true,
          result: {
            status: 200,
            payload: {
              ok: true,
              claim: newClaim,
              message: `${role.code} ${role.title} koltuğu @${check.displayUsername} hesabına atandı.`
            }
          }
        };
      });
      return sendJson(res, result.status, result.payload);
    }

    // 3. Update settings
    if (effectiveAction === 'settings') {
      const { result } = await mutateDb(async (db) => {
        if (body.cooldownSeconds !== undefined) {
          db.settings.cooldownSeconds = clampInt(body.cooldownSeconds, 0, 86400 * 7, 300);
        }
        if (body.ipCooldownSeconds !== undefined) {
          db.settings.ipCooldownSeconds = clampInt(body.ipCooldownSeconds, 0, 86400, 60);
        }
        if (body.maxClaimsPerDevice !== undefined) {
          db.settings.maxClaimsPerDevice = clampInt(body.maxClaimsPerDevice, 0, 20, 0);
        }
        if (body.claimsPaused !== undefined) {
          db.settings.claimsPaused = Boolean(body.claimsPaused);
        }
        if (body.announcement !== undefined) {
          db.settings.announcement = String(body.announcement || '').trim().slice(0, 280);
        }
        return {
          commit: true,
          result: {
            status: 200,
            payload: { ok: true, settings: db.settings, message: 'Ayarlar JSON dosyasına kaydedildi.' }
          }
        };
      });
      return sendJson(res, result.status, result.payload);
    }

    // 4. Clear device & IP locks
    if (effectiveAction === 'clearLocks') {
      const { result } = await mutateDb(async (db) => {
        db.deviceLocks = { byDevice: {}, byIp: {} };
        return {
          commit: true,
          result: {
            status: 200,
            payload: { ok: true, message: 'Tüm cihaz ve ağ bekleme kilitleri temizlendi.' }
          }
        };
      });
      return sendJson(res, result.status, result.payload);
    }

    // 5. Import JSON backup
    if (effectiveAction === 'import') {
      const payload = body && body.data;
      if (!payload || typeof payload !== 'object' || !Array.isArray(payload.claims)) {
        return sendJson(res, 400, { ok: false, error: 'Geçerli bir db.json yedeği yüklenmedi.' });
      }
      const normalized = normalizeDb(payload);
      // Filter invalid role IDs and deduplicate
      const seenRoles = new Set();
      const seenUsers = new Set();
      const cleanClaims = [];
      for (const c of normalized.claims) {
        if (!ROLE_MAP.has(c.roleId)) continue;
        const uCheck = normalizeXUsername(c.username);
        if (!uCheck.valid) continue;
        if (seenRoles.has(c.roleId) || seenUsers.has(uCheck.username)) continue;
        seenRoles.add(c.roleId);
        seenUsers.add(uCheck.username);
        cleanClaims.push({
          roleId: c.roleId,
          username: uCheck.username,
          displayUsername: uCheck.displayUsername,
          claimedAt: c.claimedAt || new Date().toISOString(),
          source: c.source || 'import',
          protected: Boolean(c.protected)
        });
      }

      const { result } = await mutateDb(async (db) => {
        db.settings = normalized.settings;
        db.claims = cleanClaims;
        db.deviceLocks = normalized.deviceLocks;
        return {
          commit: true,
          result: {
            status: 200,
            payload: {
              ok: true,
              message: `Yedek başarıyla yüklendi (${cleanClaims.length} görev geri getirildi).`
            }
          }
        };
      });
      return sendJson(res, result.status, result.payload);
    }

    return sendJson(res, 400, { ok: false, error: 'Bilinmeyen yönetici işlemi.' });
  } catch (err) {
    console.error('[api/admin POST error]', err);
    return sendJson(res, 500, { ok: false, error: 'İşlem sırasında bir hata oluştu.' });
  }
};
