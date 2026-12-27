#!/usr/bin/env node
// Runs server.js unattended: reads config.env, keeps a log, restarts the server if it dies.
// Used by the Windows installer:  node scripts/service.mjs <path-to-config.env>
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const configFile = process.argv[2];
const config = {};
if (configFile) {
  for (const line of fs.readFileSync(configFile, 'utf8').replace(/^\uFEFF/, '').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Z0-9_]+)\s*=(.*)$/);
    if (m) config[m[1]] = m[2].trim();
  }
}
const logDir = config.LOG_DIR || path.join(ROOT, 'logs');
fs.mkdirSync(logDir, { recursive: true });
const logFile = path.join(logDir, 'server.log');

function log(chunk) {
  try {
    if (fs.existsSync(logFile) && fs.statSync(logFile).size > 5 * 1024 * 1024) fs.renameSync(logFile, `${logFile}.1`);
    fs.appendFileSync(logFile, chunk);
  } catch { /* a full or locked log must never stop the shop */ }
}

let delay = 1000;
function start() {
  const startedAt = Date.now();
  // The stdin pipe closes if this process is killed; the server then saves and exits instead of lingering.
  const child = spawn(process.execPath, ['server.js'], {
    cwd: ROOT,
    env: { ...process.env, ...config, DUKKAN_DESKTOP_STDIN_SHUTDOWN: '1' },
    stdio: ['pipe', 'pipe', 'pipe'],
    windowsHide: true,
  });
  child.stdout.on('data', log);
  child.stderr.on('data', log);
  child.on('error', (e) => log(`[service] ${e.message}\n`));
  child.on('close', (code) => {
    delay = Date.now() - startedAt > 60_000 ? 1000 : Math.min(delay * 2, 60_000);
    log(`[service] ${new Date().toISOString()} server exited (${code}); restarting in ${delay / 1000}s\n`);
    setTimeout(start, delay);
  });
}
start();
