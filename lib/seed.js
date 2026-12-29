'use strict';

const baseSeed = require('../data/db.json');

function cloneDefaultDb() {
  const cloned = JSON.parse(JSON.stringify(baseSeed));
  return normalizeDb(cloned);
}

function normalizeDb(raw) {
  const fallbackSettings = {
    cooldownSeconds: 300,
    ipCooldownSeconds: 60,
    maxClaimsPerDevice: 0,
    claimsPaused: false,
    announcement:
      'Dernek resmen açıldı! #001 Dernek Başkanı koltuğu @enesberrke tarafından mühürlendi. 299 görev seni bekliyor.'
  };

  const settings = Object.assign({}, fallbackSettings, (raw && raw.settings) || {});
  settings.cooldownSeconds = clampInt(settings.cooldownSeconds, 0, 86400 * 7, 300);
  settings.ipCooldownSeconds = clampInt(settings.ipCooldownSeconds, 0, 86400, 60);
  settings.maxClaimsPerDevice = clampInt(settings.maxClaimsPerDevice, 0, 20, 0);
  settings.claimsPaused = Boolean(settings.claimsPaused);
  settings.announcement = String(settings.announcement || '').slice(0, 280);

  const claims = Array.isArray(raw && raw.claims)
    ? raw.claims
        .filter((c) => c && Number.isInteger(Number(c.roleId)) && typeof c.username === 'string')
        .map((c) => ({
          roleId: Number(c.roleId),
          username: String(c.username).replace(/^@+/, '').trim().toLowerCase(),
          displayUsername: String(c.displayUsername || c.username).replace(/^@+/, '').trim(),
          claimedAt: c.claimedAt || new Date().toISOString(),
          source: c.source || 'web',
          protected: Boolean(c.protected)
        }))
    : [];

  // Ensure founder @enesberrke exists ONLY if raw had no claims array at all
  if (!Array.isArray(raw && raw.claims) || (raw.version === undefined && claims.length === 0)) {
    claims.push({
      roleId: 1,
      username: 'enesberrke',
      displayUsername: 'enesberrke',
      claimedAt: '2026-12-29T19:37:00.000Z',
      source: 'seed',
      protected: true
    });
  }

  const deviceLocksRaw = (raw && raw.deviceLocks) || {};
  const byDevice =
    deviceLocksRaw.byDevice && typeof deviceLocksRaw.byDevice === 'object'
      ? deviceLocksRaw.byDevice
      : {};
  const byIp =
    deviceLocksRaw.byIp && typeof deviceLocksRaw.byIp === 'object' ? deviceLocksRaw.byIp : {};

  return {
    version: 1,
    updatedAt: (raw && raw.updatedAt) || new Date().toISOString(),
    settings,
    claims,
    deviceLocks: {
      byDevice,
      byIp
    }
  };
}

function clampInt(val, min, max, fallback) {
  const n = Number(val);
  if (!Number.isFinite(n)) return fallback;
  return Math.max(min, Math.min(max, Math.round(n)));
}

function pruneDeviceLocks(db, nowMs) {
  const maxAgeMs = 1000 * 60 * 60 * 24 * 14; // keep records up to 14 days
  const keepDeviceCount = (db.settings && db.settings.maxClaimsPerDevice > 0);
  const byDevice = db.deviceLocks.byDevice || {};
  const byIp = db.deviceLocks.byIp || {};

  for (const key of Object.keys(byDevice)) {
    const entry = byDevice[key];
    if (!entry || typeof entry.lastClaimAt !== 'number') {
      delete byDevice[key];
      continue;
    }
    if (!keepDeviceCount && nowMs - entry.lastClaimAt > maxAgeMs) {
      delete byDevice[key];
    }
  }

  for (const key of Object.keys(byIp)) {
    const entry = byIp[key];
    if (!entry || typeof entry.lastClaimAt !== 'number' || nowMs - entry.lastClaimAt > 1000 * 60 * 60 * 24) {
      delete byIp[key];
    }
  }
}

module.exports = {
  cloneDefaultDb,
  normalizeDb,
  pruneDeviceLocks,
  clampInt
};
