#!/usr/bin/env node
// SMART PRECISION AI PRO – indító.
// 1) Ha a szerver már fut, csak megnyitja az ablakot; különben elindítja.
// 2) A felületet saját alkalmazásablakban nyitja meg (Chrome / Edge / Brave / Chromium
//    "app" mód), ha egyik sincs, az alapértelmezett böngészőben.
// 3) Első indításkor létrehozza az asztali és Start menü / Alkalmazások ikont.
// Kapcsolók: --no-open (ablak nélkül), --no-shortcut (ikon létrehozása nélkül)

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { spawn, execFileSync } from 'node:child_process';
import { ROOT, loadConfig } from './server/config.js';

const args = new Set(process.argv.slice(2));
const major = Number(process.versions.node.split('.')[0]);
if (major < 20) {
  console.error(`Node.js 20 vagy újabb szükséges (jelenlegi: ${process.versions.node}). Letöltés: https://nodejs.org`);
  process.exit(1);
}

// Első indításkor a .env létrehozása a mintából
const envFile = path.join(ROOT, '.env');
if (!fs.existsSync(envFile) && fs.existsSync(path.join(ROOT, '.env.example'))) {
  fs.copyFileSync(path.join(ROOT, '.env.example'), envFile);
  console.log('Létrehozva: .env (itt add meg az adatforrás kulcsait).');
}

const cfg = loadConfig();
const host = cfg.host === '0.0.0.0' || cfg.host === '::' ? '127.0.0.1' : cfg.host;
const url = `http://${host}:${cfg.port}`;

async function alreadyRunning() {
  try {
    const res = await fetch(`${url}/api/meta`, { signal: AbortSignal.timeout(1500) });
    if (res.status === 401) return true;
    const body = await res.json();
    return Boolean(body?.engine);
  } catch {
    return false;
  }
}

function exists(p) { try { return Boolean(p) && fs.existsSync(p); } catch { return false; } }

function which(cmd) {
  try { return execFileSync(process.platform === 'win32' ? 'where' : 'which', [cmd], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().split(/\r?\n/)[0].trim() || null; } catch { return null; }
}

function findAppBrowser() {
  const env = process.env;
  if (process.platform === 'win32') {
    const roots = [env['PROGRAMFILES(X86)'], env.PROGRAMFILES, env.LOCALAPPDATA].filter(Boolean);
    const rel = ['Microsoft\\Edge\\Application\\msedge.exe', 'Google\\Chrome\\Application\\chrome.exe', 'BraveSoftware\\Brave-Browser\\Application\\brave.exe'];
    for (const r of rel) for (const root of roots) { const p = path.join(root, r); if (exists(p)) return p; }
    return null;
  }
  if (process.platform === 'darwin') {
    const apps = ['Google Chrome.app/Contents/MacOS/Google Chrome', 'Microsoft Edge.app/Contents/MacOS/Microsoft Edge', 'Brave Browser.app/Contents/MacOS/Brave Browser', 'Chromium.app/Contents/MacOS/Chromium'];
    for (const a of apps) for (const base of ['/Applications', path.join(os.homedir(), 'Applications')]) { const p = path.join(base, a); if (exists(p)) return p; }
    return null;
  }
  for (const c of ['google-chrome', 'google-chrome-stable', 'microsoft-edge', 'brave-browser', 'chromium', 'chromium-browser']) { const p = which(c); if (p) return p; }
  return null;
}

function openWindow() {
  const browser = findAppBrowser();
  const detach = { detached: true, stdio: 'ignore' };
  try {
    if (browser) {
      spawn(browser, [`--app=${url}`, '--window-size=1440,920'], detach).unref();
      return;
    }
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '""', url], { ...detach, windowsVerbatimArguments: true }).unref();
    else if (process.platform === 'darwin') spawn('open', [url], detach).unref();
    else spawn('xdg-open', [url], detach).unref();
  } catch {
    console.log(`Nyisd meg a böngészőben: ${url}`);
  }
}

async function main() {
  if (await alreadyRunning()) {
    console.log(`A SMART PRECISION AI PRO már fut: ${url}`);
    if (!args.has('--no-open')) openWindow();
    return;
  }
  const { startServer } = await import('./server/index.js');
  try {
    await startServer(cfg);
  } catch (err) {
    if (err.code === 'EADDRINUSE') console.error(`A ${cfg.port} port foglalt egy másik programmal. Állíts be másik PORT-ot a .env fájlban.`);
    else console.error('Indítási hiba:', err.message);
    process.exit(1);
  }
  if (!args.has('--no-shortcut')) {
    const marker = path.join(cfg.dataDir, '.shortcut-created');
    if (!exists(marker)) {
      try {
        const { installShortcuts } = await import('./tools/install-shortcut.js');
        const made = installShortcuts();
        fs.writeFileSync(marker, new Date().toISOString());
        for (const m of made) console.log(`Indító ikon létrehozva: ${m}`);
      } catch (err) {
        console.warn('Az indító ikont nem sikerült létrehozni:', err.message);
      }
    }
  }
  if (!args.has('--no-open')) openWindow();
  console.log('Az ablak bezárható; a figyelés addig fut, amíg ez a program fut. Leállítás: Ctrl+C vagy ennek az ablaknak a bezárása.');
}

main();
