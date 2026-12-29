'use strict';

const rolesPayload = require('../data/roles.json');

const CATEGORIES = rolesPayload.categories || [];
const ROLES = rolesPayload.roles || [];

const CATEGORY_MAP = new Map();
for (const c of CATEGORIES) {
  CATEGORY_MAP.set(c.id, c);
}

const ROLE_MAP = new Map();
for (const r of ROLES) {
  ROLE_MAP.set(r.id, r);
}

module.exports = {
  CATEGORIES,
  ROLES,
  CATEGORY_MAP,
  ROLE_MAP
};
