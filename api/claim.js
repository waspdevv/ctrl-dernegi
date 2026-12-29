'use strict';

const { ROLE_MAP } = require('../lib/roles-loader');
const { mutateDb } = require('../lib/storage');
const { pruneDeviceLocks } = require('../lib/seed');
const {
  getOrCreateDeviceCookie,
  appendSetCookie,
  getClientIpHash,
  normalizeXUsername,
  readJsonBody,
  sendJson
} = require('../lib/security');

function formatWait(seconds) {
  if (seconds >= 3600) {
    const h = Math.ceil(seconds / 3600);
    return `${h} saat`;
  }
  if (seconds >= 60) {
    const m = Math.ceil(seconds / 60);
    return `${m} dakika`;
  }
  return `${seconds} saniye`;
}

module.exports = async function handler(req, res) {
  if (req.method !== 'POST') {
    return sendJson(res, 405, { ok: false, error: 'Sadece POST desteklenir.' });
  }

  let body;
  try {
    body = await readJsonBody(req, 32 * 1024);
  } catch (err) {
    return sendJson(res, 400, { ok: false, error: 'Geçersiz istek gövdesi.' });
  }

  const roleId = Number(body && body.roleId);
  const role = ROLE_MAP.get(roleId);
  if (!role) {
    return sendJson(res, 404, { ok: false, error: 'Böyle bir görev koltuğu bulunamadı.' });
  }

  const userCheck = normalizeXUsername(body && body.username);
  if (!userCheck.valid) {
    return sendJson(res, 400, { ok: false, error: userCheck.error });
  }

  const { deviceId, setCookieHeader } = getOrCreateDeviceCookie(req);
  if (setCookieHeader) {
    appendSetCookie(res, setCookieHeader);
  }
  const ipHash = getClientIpHash(req);
  const nowMs = Date.now();

  try {
    const { result } = await mutateDb(async (db) => {
      if (db.settings.claimsPaused) {
        return {
          commit: false,
          result: {
            status: 403,
            payload: {
              ok: false,
              error: 'Yeni görev alımları yönetim kurulu tarafından geçici olarak durduruldu.'
            }
          }
        };
      }

      const existingRoleClaim = db.claims.find((c) => c.roleId === roleId);
      if (existingRoleClaim) {
        return {
          commit: false,
          result: {
            status: 409,
            payload: {
              ok: false,
              error: `Bu görev az önce @${existingRoleClaim.displayUsername || existingRoleClaim.username} tarafından kapıldı! Başka bir görev seç.`
            }
          }
        };
      }

      const existingUserClaim = db.claims.find((c) => c.username === userCheck.username);
      if (existingUserClaim) {
        const heldRole = ROLE_MAP.get(existingUserClaim.roleId);
        return {
          commit: false,
          result: {
            status: 409,
            payload: {
              ok: false,
              error: `@${userCheck.displayUsername} zaten ${heldRole ? `${heldRole.code} ${heldRole.title}` : 'bir'} görevine sahip! Her X hesabı sadece 1 görev alabilir ve görevler kalıcıdır.`
            }
          }
        };
      }

      // Device cookie cap & cooldown
      const deviceRec = db.deviceLocks.byDevice[deviceId] || { count: 0, lastClaimAt: 0 };
      if (db.settings.maxClaimsPerDevice > 0 && deviceRec.count >= db.settings.maxClaimsPerDevice) {
        return {
          commit: false,
          result: {
            status: 429,
            payload: {
              ok: false,
              error: `Bu cihazdan en fazla ${db.settings.maxClaimsPerDevice} görev alınabilir.`
            }
          }
        };
      }

      if (db.settings.cooldownSeconds > 0 && deviceRec.lastClaimAt > 0) {
        const elapsedSec = Math.floor((nowMs - deviceRec.lastClaimAt) / 1000);
        const remainSec = db.settings.cooldownSeconds - elapsedSec;
        if (remainSec > 0) {
          return {
            commit: false,
            result: {
              status: 429,
              payload: {
                ok: false,
                retryAfter: remainSec,
                error: `Spam koruması: Bu cihazdan yeni bir görev almak için ${formatWait(remainSec)} beklemelisin.`
              }
            }
          };
        }
      }

      // IP hash burst cooldown
      const ipRec = db.deviceLocks.byIp[ipHash] || { count: 0, lastClaimAt: 0 };
      if (db.settings.ipCooldownSeconds > 0 && ipRec.lastClaimAt > 0) {
        const elapsedIpSec = Math.floor((nowMs - ipRec.lastClaimAt) / 1000);
        const remainIpSec = db.settings.ipCooldownSeconds - elapsedIpSec;
        if (remainIpSec > 0) {
          return {
            commit: false,
            result: {
              status: 429,
              payload: {
                ok: false,
                retryAfter: remainIpSec,
                error: `Aynı ağdan art arda görev alınamıyor. Lütfen ${formatWait(remainIpSec)} sonra tekrar dene.`
              }
            }
          };
        }
      }

      // Record permanent claim!
      const claim = {
        roleId: role.id,
        username: userCheck.username,
        displayUsername: userCheck.displayUsername,
        claimedAt: new Date(nowMs).toISOString(),
        source: 'web',
        protected: false
      };
      db.claims.push(claim);

      db.deviceLocks.byDevice[deviceId] = {
        count: (deviceRec.count || 0) + 1,
        lastClaimAt: nowMs
      };
      db.deviceLocks.byIp[ipHash] = {
        count: (ipRec.count || 0) + 1,
        lastClaimAt: nowMs
      };

      pruneDeviceLocks(db, nowMs);

      return {
        commit: true,
        result: {
          status: 201,
          payload: {
            ok: true,
            claim,
            role,
            message: `Tebrikler @${claim.displayUsername}! ${role.code} ${role.title} koltuğu resmen ve kalıcı olarak mühürlendi.`
          }
        }
      };
    });

    return sendJson(res, result.status, result.payload);
  } catch (err) {
    console.error('[api/claim error]', err);
    return sendJson(res, 500, {
      ok: false,
      error: 'Görev kaydedilirken bir sorun oluştu. Lütfen tekrar dene.'
    });
  }
};
