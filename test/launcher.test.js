import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildIcns, windowsScript } from '../tools/install-shortcut.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

test('macOS ikon (.icns): érvényes szerkezet, PNG bejegyzésekkel', () => {
  const b = buildIcns();
  assert.equal(b.subarray(0, 4).toString('ascii'), 'icns');
  assert.equal(b.readUInt32BE(4), b.length);
  let i = 8;
  const types = [];
  while (i < b.length) {
    types.push(b.subarray(i, i + 4).toString('ascii'));
    assert.deepEqual([...b.subarray(i + 8, i + 12)], [0x89, 0x50, 0x4e, 0x47]);
    i += b.readUInt32BE(i + 4);
  }
  assert.equal(i, b.length);
  assert.ok(types.includes('ic09'));
});

test('Windows ikon (.ico): 6 méret, 256 px-ig', () => {
  const b = fs.readFileSync(path.join(ROOT, 'public/icons/icon.ico'));
  assert.equal(b.readUInt16LE(2), 1);
  assert.equal(b.readUInt16LE(4), 6);
});

test('Windows parancsikon szkript: saját ikon, indító, aposztróf escape', () => {
  const s = windowsScript();
  assert.match(s, /icon\.ico,0'/);
  assert.match(s, /launcher\.js/);
  assert.match(s, /GetFolderPath\('Desktop'\)/);
  assert.match(s, /GetFolderPath\('Programs'\)/);
  for (const line of s.split('\n').filter((l) => l.includes('= \''))) {
    const inner = line.slice(line.indexOf("'") + 1, line.lastIndexOf("'"));
    assert.ok(!/(^|[^'])'([^']|$)/.test(inner), `escape hiba: ${line}`);
  }
});

test('PWA manifest: érvényes, a hivatkozott ikonok léteznek', () => {
  const m = JSON.parse(fs.readFileSync(path.join(ROOT, 'public/manifest.webmanifest'), 'utf8'));
  assert.equal(m.display, 'standalone');
  assert.ok(m.icons.some((i) => i.purpose === 'maskable'));
  for (const i of m.icons) assert.ok(fs.existsSync(path.join(ROOT, 'public', i.src)), i.src);
});

test('Service worker: az API és az árfolyamadat sosem jön gyorsítótárból', () => {
  const sw = fs.readFileSync(path.join(ROOT, 'public/sw.js'), 'utf8');
  assert.match(sw, /url\.pathname\.startsWith\('\/api\/'\)\) return;/);
});

test('Indítófájlok megvannak', () => {
  for (const f of ['Inditas.bat', 'Ikon-letrehozasa.bat', 'Inditas.command', 'inditas.sh', 'launcher.js']) assert.ok(fs.existsSync(path.join(ROOT, f)), f);
  assert.match(fs.readFileSync(path.join(ROOT, 'Inditas.bat'), 'utf8'), /\r\n/);
});
