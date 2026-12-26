#!/usr/bin/env node
// Indító ikon létrehozása a saját ikonnal:
//   Windows: Asztal + Start menü parancsikon (icon.ico)
//   macOS:   ~/Applications/SMART PRECISION AI PRO.app (AppIcon.icns) + Asztal hivatkozás
//   Linux:   alkalmazásmenü bejegyzés (.desktop) + Asztal
// Futtatás kézzel: node tools/install-shortcut.js

import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const NAME = 'SMART PRECISION AI PRO';
const ICONS = path.join(ROOT, 'public', 'icons');
const NODE = process.execPath;
const LAUNCHER = path.join(ROOT, 'launcher.js');

/** PNG-kből .icns fájl (macOS) – a PNG-alapú bejegyzéseket a macOS 10.7+ támogatja. */
export function buildIcns() {
  const entries = [['icp4', 16], ['icp5', 32], ['icp6', 64], ['ic07', 128], ['ic08', 256], ['ic09', 512]];
  const parts = entries.map(([type, size]) => {
    const png = fs.readFileSync(path.join(ICONS, `icon-${size}.png`));
    const head = Buffer.alloc(8);
    head.write(type, 0, 'ascii');
    head.writeUInt32BE(png.length + 8, 4);
    return Buffer.concat([head, png]);
  });
  const body = Buffer.concat(parts);
  const head = Buffer.alloc(8);
  head.write('icns', 0, 'ascii');
  head.writeUInt32BE(body.length + 8, 4);
  return Buffer.concat([head, body]);
}

const psq = (s) => `'${String(s).replace(/'/g, "''")}'`;
const shq = (s) => `'${String(s).replace(/'/g, `'\\''`)}'`;

/** A Windows parancsikonokat létrehozó PowerShell szkript. */
export function windowsScript() {
  return `
$ErrorActionPreference = 'Stop'
$sh = New-Object -ComObject WScript.Shell
$made = @()
foreach ($dir in @([Environment]::GetFolderPath('Desktop'), [Environment]::GetFolderPath('Programs'))) {
  if (-not $dir) { continue }
  $p = Join-Path $dir ${psq(NAME + '.lnk')}
  $s = $sh.CreateShortcut($p)
  $s.TargetPath = ${psq(NODE)}
  $s.Arguments = ${psq(`"${LAUNCHER}"`)}
  $s.WorkingDirectory = ${psq(ROOT)}
  $s.IconLocation = ${psq(path.join(ICONS, 'icon.ico') + ',0')}
  $s.Description = 'SMART PRECISION AI PRO - piacelemzo es jelzesrendszer'
  $s.WindowStyle = 7
  $s.Save()
  $made += $p
}
$made -join [Environment]::NewLine
`;
}

function windows() {
  const script = windowsScript();
  const tmp = path.join(os.tmpdir(), `spa-shortcut-${process.pid}.ps1`);
  // UTF-8 BOM, hogy a PowerShell helyesen olvassa az ékezetes útvonalakat
  fs.writeFileSync(tmp, '\ufeff' + script, 'utf8');
  try {
    const out = execFileSync('powershell.exe', ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', tmp], { stdio: ['ignore', 'pipe', 'pipe'] }).toString();
    return out.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  } finally {
    fs.rmSync(tmp, { force: true });
  }
}

export function mac() {
  const appDir = path.join(os.homedir(), 'Applications', `${NAME}.app`);
  const contents = path.join(appDir, 'Contents');
  fs.mkdirSync(path.join(contents, 'MacOS'), { recursive: true });
  fs.mkdirSync(path.join(contents, 'Resources'), { recursive: true });
  fs.writeFileSync(path.join(contents, 'Info.plist'), `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>CFBundleName</key><string>${NAME}</string>
  <key>CFBundleDisplayName</key><string>${NAME}</string>
  <key>CFBundleIdentifier</key><string>local.smartprecision.aipro</string>
  <key>CFBundleVersion</key><string>1.1.0</string>
  <key>CFBundlePackageType</key><string>APPL</string>
  <key>CFBundleExecutable</key><string>launcher</string>
  <key>CFBundleIconFile</key><string>AppIcon</string>
  <key>LSMinimumSystemVersion</key><string>10.13</string>
</dict></plist>
`);
  fs.writeFileSync(path.join(contents, 'Resources', 'AppIcon.icns'), buildIcns());
  // Terminálablakban indul, hogy a napló látható legyen és bezárással leállítható
  const exe = path.join(contents, 'MacOS', 'launcher');
  fs.writeFileSync(exe, `#!/bin/sh\nopen -a Terminal ${shq(path.join(ROOT, 'Inditas.command'))}\n`);
  fs.chmodSync(exe, 0o755);
  fs.chmodSync(path.join(ROOT, 'Inditas.command'), 0o755);
  const made = [appDir];
  const desk = path.join(os.homedir(), 'Desktop', NAME);
  try { fs.rmSync(desk, { force: true }); fs.symlinkSync(appDir, desk); made.push(desk); } catch { /* nem kötelező */ }
  try { execFileSync('touch', [appDir]); } catch { /* ikon-gyorsítótár frissítése */ }
  return made;
}

export function linux() {
  const entry = `[Desktop Entry]
Type=Application
Version=1.0
Name=${NAME}
Comment=Piacelemző és jelzésrendszer (automatikus kereskedés nélkül)
Exec="${NODE}" "${LAUNCHER}"
Path=${ROOT}
Icon=${path.join(ICONS, 'icon-256.png')}
Terminal=true
Categories=Office;Finance;
StartupNotify=true
`;
  const made = [];
  const appsDir = path.join(os.homedir(), '.local', 'share', 'applications');
  fs.mkdirSync(appsDir, { recursive: true });
  const appFile = path.join(appsDir, 'smart-precision-ai-pro.desktop');
  fs.writeFileSync(appFile, entry, { mode: 0o755 });
  made.push(appFile);
  let desktop = path.join(os.homedir(), 'Desktop');
  try { desktop = execFileSync('xdg-user-dir', ['DESKTOP'], { stdio: ['ignore', 'pipe', 'ignore'] }).toString().trim() || desktop; } catch { /* alapértelmezés */ }
  if (fs.existsSync(desktop)) {
    const deskFile = path.join(desktop, 'smart-precision-ai-pro.desktop');
    fs.writeFileSync(deskFile, entry, { mode: 0o755 });
    try { execFileSync('gio', ['set', deskFile, 'metadata::trusted', 'true'], { stdio: 'ignore' }); } catch { /* nem minden asztal támogatja */ }
    made.push(deskFile);
  }
  return made;
}

export function installShortcuts() {
  if (process.platform === 'win32') return windows();
  if (process.platform === 'darwin') return mac();
  return linux();
}

if (import.meta.url === pathToFileURL(process.argv[1] || '').href) {
  try {
    for (const m of installShortcuts()) console.log(`Létrehozva: ${m}`);
    console.log('Kész – az alkalmazás az ikonnal indítható.');
  } catch (err) {
    console.error('Hiba:', err.message);
    process.exit(1);
  }
}
