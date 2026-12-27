import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

export const BACKUP_RETENTION_DAYS = 14;
export const BACKUP_MIN_KEEP = 3;
const MANIFEST_FILE = 'manifest.json';

export function sha256Hex(input) {
  return crypto.createHash('sha256').update(input).digest('hex');
}

export function originFromFilename(file) {
  const name = String(file || '');
  if (name.startsWith('auto-')) return 'scheduled';
  if (name.startsWith('before-restore-')) return 'pre_restore';
  if (name.startsWith('before-demo-')) return 'pre_demo';
  if (name.startsWith('manual-')) return 'manual';
  return 'legacy';
}

function readManifest(backupDir) {
  const fp = path.join(backupDir, MANIFEST_FILE);
  if (!fs.existsSync(fp)) return {};
  try {
    const parsed = JSON.parse(fs.readFileSync(fp, 'utf8'));
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

function writeManifest(backupDir, manifest) {
  const fp = path.join(backupDir, MANIFEST_FILE);
  const tmp = `${fp}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, JSON.stringify(manifest, null, 2));
  fs.renameSync(tmp, fp);
}

export function resolveSafeBackupPath(backupDir, fileName) {
  const base = path.basename(String(fileName || ''));
  if (!base || base === MANIFEST_FILE || !base.endsWith('.json')) return null;
  const resolvedDir = path.resolve(backupDir);
  const resolvedFile = path.resolve(backupDir, base);
  if (!resolvedFile.startsWith(resolvedDir + path.sep)) return null;
  return { file: base, path: resolvedFile };
}

export function pruneBackups(backupDir, { retentionDays = BACKUP_RETENTION_DAYS, minKeep = BACKUP_MIN_KEEP, nowMs = Date.now() } = {}) {
  if (!fs.existsSync(backupDir)) return [];
  const manifest = readManifest(backupDir);
  const files = fs.readdirSync(backupDir)
    .filter((f) => f.endsWith('.json') && f !== MANIFEST_FILE)
    .map((f) => {
      const fp = path.join(backupDir, f);
      const st = fs.statSync(fp);
      return { file: f, path: fp, mtimeMs: st.mtimeMs, origin: originFromFilename(f) };
    })
    .sort((a, b) => b.mtimeMs - a.mtimeMs);

  const byOrigin = new Map();
  for (const item of files) {
    const list = byOrigin.get(item.origin) || [];
    list.push(item);
    byOrigin.set(item.origin, list);
  }

  const maxAgeMs = Math.max(1, Number(retentionDays) || BACKUP_RETENTION_DAYS) * 86_400_000;
  const removed = [];
  for (const [origin, list] of byOrigin.entries()) {
    const cap = origin === 'scheduled' ? 14 : 20;
    list.forEach((item, idx) => {
      const tooOld = idx >= minKeep && (nowMs - item.mtimeMs) > maxAgeMs;
      const overCap = idx >= cap;
      if (tooOld || overCap) {
        try {
          fs.unlinkSync(item.path);
          delete manifest[item.file];
          removed.push(item.file);
        } catch {
          // ignore concurrent unlink
        }
      }
    });
  }

  for (const k of Object.keys(manifest)) {
    if (!fs.existsSync(path.join(backupDir, k))) delete manifest[k];
  }
  try { writeManifest(backupDir, manifest); } catch { /* ignore */ }
  return removed;
}

// A backup on the same disk as the database does not survive a dead disk. A failure here (USB
// unplugged, network share offline) is logged and never blocks the local backup.
function mirrorSnapshot(source, name, mirrorDir) {
  if (!mirrorDir) return;
  try {
    fs.mkdirSync(mirrorDir, { recursive: true });
    const tmp = path.join(mirrorDir, `${name}.tmp`);
    fs.copyFileSync(source, tmp);
    fs.renameSync(tmp, path.join(mirrorDir, name));
    pruneBackups(mirrorDir);
  } catch (e) {
    console.error('[backup] mirror copy failed:', e.message);
  }
}

export function writeSnapshot(backupDir, data, kind = 'manual', opts = {}) {
  fs.mkdirSync(backupDir, { recursive: true });
  const safeKind = String(kind || 'manual').replace(/[^a-z0-9_-]/gi, '').slice(0, 24) || 'manual';
  const stamp = new Date().toISOString().replace(/[:.]/g, '-');
  let name = `${safeKind}-${stamp}.json`;
  let seq = 1;
  while (fs.existsSync(path.join(backupDir, name))) {
    name = `${safeKind}-${stamp}-${seq++}.json`;
  }
  const payload = JSON.stringify(data);
  const fp = path.join(backupDir, name);
  const tmp = `${fp}.tmp-${process.pid}-${Date.now()}`;
  fs.writeFileSync(tmp, payload);
  fs.renameSync(tmp, fp);

  const sha256 = sha256Hex(payload);
  const manifest = readManifest(backupDir);
  manifest[name] = {
    sha256,
    size: Buffer.byteLength(payload),
    at: new Date().toISOString(),
    origin: originFromFilename(name),
    products: Array.isArray(data?.products) ? data.products.length : 0,
    sales: Array.isArray(data?.sales) ? data.sales.length : 0,
  };
  writeManifest(backupDir, manifest);
  pruneBackups(backupDir, opts);
  mirrorSnapshot(fp, name, opts.mirrorDir ?? process.env.BACKUP_MIRROR_DIR);
  return name;
}

export function listSnapshots(backupDir) {
  if (!fs.existsSync(backupDir)) return [];
  const manifest = readManifest(backupDir);
  return fs.readdirSync(backupDir)
    .filter((f) => f.endsWith('.json') && f !== MANIFEST_FILE)
    .map((f) => {
      const fp = path.join(backupDir, f);
      const st = fs.statSync(fp);
      const meta = manifest[f] || null;
      return {
        file: f,
        size: st.size,
        at: meta?.at || st.mtime.toISOString(),
        origin: meta?.origin || originFromFilename(f),
        sha256: meta?.sha256 || '',
        products: meta?.products ?? null,
        sales: meta?.sales ?? null,
        hasManifest: Boolean(meta?.sha256),
      };
    })
    .sort((a, b) => String(b.at).localeCompare(String(a.at)));
}

export function verifySnapshot(backupDir, fileName) {
  const safe = resolveSafeBackupPath(backupDir, fileName);
  if (!safe || !fs.existsSync(safe.path)) {
    return { ok: false, status: 404, error: 'النسخة الاحتياطية غير موجودة.' };
  }
  const raw = fs.readFileSync(safe.path);
  const actualSha = sha256Hex(raw);
  const manifest = readManifest(backupDir);
  const expected = manifest[safe.file]?.sha256 || '';
  if (expected && actualSha !== expected) {
    return {
      ok: false,
      status: 409,
      tampered: true,
      file: safe.file,
      expectedSha256: expected,
      actualSha256: actualSha,
      error: 'فشل التحقق من سلامة النسخة الاحتياطية (SHA-256 غير مطابق).',
    };
  }
  let parsed = null;
  try {
    parsed = JSON.parse(raw.toString('utf8'));
  } catch {
    return { ok: false, status: 400, file: safe.file, error: 'ملف النسخة الاحتياطية تالف أو ليس JSON صالحًا.' };
  }
  const schemaOk = Boolean(parsed && typeof parsed === 'object' && parsed.admin && parsed.meta?.secret && Array.isArray(parsed.products) && Array.isArray(parsed.sales));
  if (!schemaOk) {
    return { ok: false, status: 400, file: safe.file, error: 'الملف لا يطابق بنية نسخة احتياطية صالحة من دكان.' };
  }
  return {
    ok: true,
    status: 200,
    file: safe.file,
    path: safe.path,
    size: raw.length,
    sha256: actualSha,
    verifiedManifest: Boolean(expected),
    origin: manifest[safe.file]?.origin || originFromFilename(safe.file),
    products: parsed.products.length,
    sales: parsed.sales.length,
    data: parsed,
  };
}
