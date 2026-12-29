'use strict';

const { CATEGORIES, ROLES } = require('../lib/roles-loader');
const { readDb, getStorageMeta } = require('../lib/storage');
const { sendJson, isAdminAuthenticated } = require('../lib/security');

module.exports = async function handler(req, res) {
  if (req.method !== 'GET') {
    return sendJson(res, 405, { ok: false, error: 'Sadece GET desteklenir.' });
  }

  try {
    const db = await readDb();
    const storageMeta = getStorageMeta();
    const claimsByRole = {};
    for (const c of db.claims) {
      claimsByRole[c.roleId] = {
        roleId: c.roleId,
        username: c.username,
        displayUsername: c.displayUsername || c.username,
        claimedAt: c.claimedAt,
        protected: Boolean(c.protected)
      };
    }

    const recentClaims = [...db.claims]
      .sort((a, b) => new Date(b.claimedAt).getTime() - new Date(a.claimedAt).getTime())
      .slice(0, 12)
      .map((c) => ({
        roleId: c.roleId,
        username: c.username,
        displayUsername: c.displayUsername || c.username,
        claimedAt: c.claimedAt
      }));

    const isAdmin = isAdminAuthenticated(req);

    return sendJson(res, 200, {
      ok: true,
      association: {
        name: 'kullanıcıadınınyanında#CTRLolanlarderneği',
        totalRoles: ROLES.length,
        claimedCount: Object.keys(claimsByRole).length,
        availableCount: ROLES.length - Object.keys(claimsByRole).length
      },
      settings: {
        cooldownSeconds: db.settings.cooldownSeconds,
        ipCooldownSeconds: db.settings.ipCooldownSeconds,
        maxClaimsPerDevice: db.settings.maxClaimsPerDevice,
        claimsPaused: db.settings.claimsPaused,
        announcement: db.settings.announcement
      },
      storage: {
        mode: storageMeta.mode,
        persistent: storageMeta.persistent,
        label: isAdmin ? storageMeta.label : undefined,
        warning: storageMeta.warning
      },
      updatedAt: db.updatedAt,
      categories: CATEGORIES,
      roles: ROLES,
      claimsByRole,
      recentClaims,
      isAdmin
    });
  } catch (err) {
    console.error('[api/state error]', err);
    return sendJson(res, 500, {
      ok: false,
      error: 'Dernek defteri şu an okunamadı. Lütfen birazdan tekrar dene.'
    });
  }
};
