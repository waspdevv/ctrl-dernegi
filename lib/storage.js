'use strict';

const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { cloneDefaultDb, normalizeDb } = require('./seed');

const LOCAL_DB_PATH = path.join(process.cwd(), 'data', 'db.json');
const TMP_DB_PATH = '/tmp/ctrl-dernegi-db.json';

function detectMode() {
  if (process.env.GITHUB_TOKEN && process.env.GITHUB_REPO) {
    return 'github';
  }
  if (
    process.env.BLOB_READ_WRITE_TOKEN ||
    (process.env.BLOB_STORE_ID && process.env.VERCEL_OIDC_TOKEN)
  ) {
    return 'vercel-blob';
  }
  if (process.env.VERCEL) {
    return 'ephemeral-tmp';
  }
  return 'local-file';
}

function getStorageMeta() {
  const mode = detectMode();
  if (mode === 'github') {
    return {
      mode,
      persistent: true,
      label: `GitHub JSON (${process.env.GITHUB_REPO}/${process.env.GITHUB_PATH || 'db.json'})`,
      warning: null
    };
  }
  if (mode === 'vercel-blob') {
    return {
      mode,
      persistent: true,
      label: `Vercel Blob JSON (${process.env.BLOB_JSON_PATH || 'ctrl-dernek-db.json'})`,
      warning: null
    };
  }
  if (mode === 'local-file') {
    return {
      mode,
      persistent: true,
      label: 'Yerel JSON Dosyası (data/db.json)',
      warning: null
    };
  }
  return {
    mode: 'ephemeral-tmp',
    persistent: false,
    label: 'Geçici /tmp JSON (Kalıcı Değil)',
    warning:
      'Vercel dosya sistemi salt-okunur olduğu için kalıcı kayıt adına Vercel ortam değişkenlerine GITHUB_TOKEN + GITHUB_REPO veya Vercel Blob (BLOB_READ_WRITE_TOKEN) eklemelisiniz. Aksi halde veriler soğuk başlangıçta sıfırlanabilir.'
  };
}

function makeConflictError(msg) {
  const err = new Error(msg || 'STORAGE_CONFLICT');
  err.code = 'STORAGE_CONFLICT';
  return err;
}

// -------- Mode: GitHub Contents API (Pure JSON file in a repo, zero external DB!) --------
function getGithubConfig() {
  const repo = String(process.env.GITHUB_REPO || '').trim();
  const branch = String(process.env.GITHUB_BRANCH || 'main').trim();
  const filePath = String(process.env.GITHUB_PATH || 'db.json')
    .trim()
    .replace(/^\/+/, '');
  const token = String(process.env.GITHUB_TOKEN || '').trim();
  const apiUrl = `https://api.github.com/repos/${repo}/contents/${filePath.split('/').map(encodeURIComponent).join('/')}`;
  return { repo, branch, filePath, token, apiUrl };
}

async function readGithubDb() {
  const cfg = getGithubConfig();
  const url = `${cfg.apiUrl}?ref=${encodeURIComponent(cfg.branch)}&_ts=${Date.now()}`;
  const res = await fetch(url, {
    method: 'GET',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'ctrl-dernegi-app'
    },
    cache: 'no-store'
  });

  if (res.status === 404) {
    return { db: cloneDefaultDb(), versionToken: null };
  }
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`GitHub JSON okuma hatası (${res.status}): ${txt.slice(0, 180)}`);
  }

  const data = await res.json();
  const decoded = Buffer.from(data.content || '', 'base64').toString('utf8');
  const parsed = JSON.parse(decoded);
  return { db: normalizeDb(parsed), versionToken: data.sha || null };
}

async function writeGithubDb(db, sha) {
  const cfg = getGithubConfig();
  const contentB64 = Buffer.from(JSON.stringify(db, null, 2), 'utf8').toString('base64');
  const body = {
    message: 'chore: update db.json [skip ci]',
    content: contentB64,
    branch: cfg.branch
  };
  if (sha) {
    body.sha = sha;
  }

  const res = await fetch(cfg.apiUrl, {
    method: 'PUT',
    headers: {
      Authorization: `Bearer ${cfg.token}`,
      Accept: 'application/vnd.github+json',
      'Content-Type': 'application/json',
      'X-GitHub-Api-Version': '2022-11-28',
      'User-Agent': 'ctrl-dernegi-app'
    },
    body: JSON.stringify(body)
  });

  if (res.status === 409 || res.status === 422) {
    throw makeConflictError('GitHub JSON sürüm çakışması');
  }
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    throw new Error(`GitHub JSON yazma hatası (${res.status}): ${txt.slice(0, 180)}`);
  }
}

// -------- Mode: Vercel Blob (Vercel native object storage holding 1 JSON file) --------
async function loadVercelBlobSdk() {
  try {
    return await import('@vercel/blob');
  } catch (err) {
    throw new Error(
      '@vercel/blob paketi yüklenemedi. Vercel build sırasında optionalDependencies yüklendiğinden emin olun.'
    );
  }
}

async function readBlobDb() {
  const blobSdk = await loadVercelBlobSdk();
  const pathname = String(process.env.BLOB_JSON_PATH || 'ctrl-dernek-db.json').trim();
  const access = process.env.BLOB_ACCESS === 'public' ? 'public' : 'private';

  if (access === 'private' && typeof blobSdk.get === 'function') {
    const result = await blobSdk.get(pathname, { access: 'private', useCache: false });
    if (!result || !result.stream) {
      return { db: cloneDefaultDb(), versionToken: null };
    }
    const text = await new Response(result.stream).text();
    const etag = result.blob && result.blob.etag ? result.blob.etag : null;
    return { db: normalizeDb(JSON.parse(text)), versionToken: etag };
  }

  // Fallback for public stores
  const listRes = await blobSdk.list({ prefix: pathname, limit: 5 });
  const match = (listRes.blobs || []).find((b) => b.pathname === pathname);
  if (!match) {
    return { db: cloneDefaultDb(), versionToken: null };
  }
  const fetchRes = await fetch(`${match.url}?_ts=${Date.now()}`, { cache: 'no-store' });
  if (!fetchRes.ok) {
    throw new Error(`Vercel Blob JSON okunamadı (${fetchRes.status})`);
  }
  const text = await fetchRes.text();
  return { db: normalizeDb(JSON.parse(text)), versionToken: fetchRes.headers.get('etag') || null };
}

async function writeBlobDb(db, etag) {
  const blobSdk = await loadVercelBlobSdk();
  const pathname = String(process.env.BLOB_JSON_PATH || 'ctrl-dernek-db.json').trim();
  const access = process.env.BLOB_ACCESS === 'public' ? 'public' : 'private';

  const opts = {
    access,
    allowOverwrite: true,
    contentType: 'application/json; charset=utf-8',
    cacheControlMaxAge: 60
  };
  if (etag) {
    opts.ifMatch = etag;
  }

  try {
    await blobSdk.put(pathname, JSON.stringify(db, null, 2), opts);
  } catch (err) {
    if (err && (err.name === 'BlobPreconditionFailedError' || String(err.message).includes('Precondition'))) {
      throw makeConflictError('Vercel Blob ETag çakışması');
    }
    throw err;
  }
}

// -------- Mode: Local filesystem (data/db.json) --------
async function readFileDb(targetPath) {
  try {
    const raw = await fsp.readFile(targetPath, 'utf8');
    return { db: normalizeDb(JSON.parse(raw)), versionToken: null };
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      const seeded = cloneDefaultDb();
      try {
        await writeFileDbAtomic(targetPath, seeded);
      } catch {
        // Ignore write errors during cold read
      }
      return { db: seeded, versionToken: null };
    }
    throw err;
  }
}

async function writeFileDbAtomic(targetPath, db) {
  const dir = path.dirname(targetPath);
  if (!fs.existsSync(dir)) {
    await fsp.mkdir(dir, { recursive: true });
  }
  const tmpPath = `${targetPath}.${process.pid}.${Date.now()}.tmp`;
  await fsp.writeFile(tmpPath, JSON.stringify(db, null, 2), 'utf8');
  await fsp.rename(tmpPath, targetPath);
}

// Serializing writes within a single Node process (local dev / warm container)
let localMutex = Promise.resolve();

async function readDb() {
  const mode = detectMode();
  if (mode === 'github') {
    const { db } = await readGithubDb();
    return db;
  }
  if (mode === 'vercel-blob') {
    const { db } = await readBlobDb();
    return db;
  }
  if (mode === 'ephemeral-tmp') {
    const { db } = await readFileDb(TMP_DB_PATH);
    return db;
  }
  const { db } = await readFileDb(LOCAL_DB_PATH);
  return db;
}

async function mutateDb(mutatorFn) {
  const mode = detectMode();

  if (mode === 'local-file' || mode === 'ephemeral-tmp') {
    const targetPath = mode === 'ephemeral-tmp' ? TMP_DB_PATH : LOCAL_DB_PATH;
    const job = localMutex.then(async () => {
      const { db } = await readFileDb(targetPath);
      const outcome = await mutatorFn(db);
      if (outcome && outcome.commit !== false) {
        db.updatedAt = new Date().toISOString();
        await writeFileDbAtomic(targetPath, db);
      }
      return { db, result: outcome ? outcome.result : undefined };
    });
    localMutex = job.catch(() => {});
    return job;
  }

  // Optimistic concurrency retry loop for GitHub JSON & Vercel Blob JSON
  const maxAttempts = 5;
  for (let attempt = 0; attempt < maxAttempts; attempt++) {
    const loaded = mode === 'github' ? await readGithubDb() : await readBlobDb();
    const { db, versionToken } = loaded;
    const outcome = await mutatorFn(db);
    if (outcome && outcome.commit === false) {
      return { db, result: outcome.result };
    }
    db.updatedAt = new Date().toISOString();
    try {
      if (mode === 'github') {
        await writeGithubDb(db, versionToken);
      } else {
        await writeBlobDb(db, versionToken);
      }
      return { db, result: outcome ? outcome.result : undefined };
    } catch (err) {
      if (err && err.code === 'STORAGE_CONFLICT' && attempt < maxAttempts - 1) {
        await new Promise((r) => setTimeout(r, 80 * (attempt + 1)));
        continue;
      }
      throw err;
    }
  }
  throw new Error('Eşzamanlı kayıt çakışması aşılamadı. Lütfen tekrar deneyin.');
}

module.exports = {
  detectMode,
  getStorageMeta,
  readDb,
  mutateDb
};
