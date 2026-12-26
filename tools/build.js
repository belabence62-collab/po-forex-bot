#!/usr/bin/env node
// Kiadási csomag készítése: dist/SmartPrecisionAIPro-v<verzió>.zip
// Minden benne van, ami a futtatáshoz kell (szerver, felület, ikonok, indítók,
// eszközök, tesztek, dokumentáció) – a saját adatok (.env, data/*.json) nélkül.
// Külső program nélkül működik (Windows-on is).

import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(ROOT, 'package.json'), 'utf8'));
const TOP = 'SmartPrecisionAIPro';
const OUT_DIR = path.join(ROOT, 'dist');
const OUT = path.join(OUT_DIR, `${TOP}-v${pkg.version}.zip`);

const SKIP_DIRS = new Set(['.git', 'dist', 'node_modules', '.claude']);
const EXECUTABLE = new Set(['Inditas.command', 'inditas.sh', 'launcher.js', 'tools/install-shortcut.js', 'tools/import-otc-csv.js', 'tools/build.js']);

function skipFile(rel) {
  if (rel === '.env' || rel.startsWith('.env.') && rel !== '.env.example') return true;
  if (rel.startsWith('data/') && rel !== 'data/.gitkeep') return true; // saját jelzések, beállítások, kulcsok kimaradnak
  return false;
}

function collect(dir, base = '') {
  const out = [];
  for (const e of fs.readdirSync(dir, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name))) {
    const rel = base ? `${base}/${e.name}` : e.name;
    if (e.isDirectory()) { if (!SKIP_DIRS.has(e.name)) out.push(...collect(path.join(dir, e.name), rel)); }
    else if (e.isFile() && !skipFile(rel)) out.push(rel);
  }
  return out;
}

const CRC_TABLE = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
function crc32(buf) { let c = 0xffffffff; for (const b of buf) c = CRC_TABLE[(c ^ b) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; }

function dosTime(d) {
  return { time: (d.getHours() << 11) | (d.getMinutes() << 5) | (d.getSeconds() >> 1), date: ((d.getFullYear() - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate() };
}

export function buildZip(files) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  const { time, date } = dosTime(new Date());
  for (const rel of files) {
    const data = fs.readFileSync(path.join(ROOT, rel));
    const name = Buffer.from(`${TOP}/${rel}`, 'utf8');
    const comp = zlib.deflateRawSync(data, { level: 9 });
    const useDeflate = comp.length < data.length;
    const body = useDeflate ? comp : data;
    const crc = crc32(data);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(0x0800, 6); // UTF-8 nevek
    lh.writeUInt16LE(useDeflate ? 8 : 0, 8); lh.writeUInt16LE(time, 10); lh.writeUInt16LE(date, 12);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(body.length, 18); lh.writeUInt32LE(data.length, 22);
    lh.writeUInt16LE(name.length, 26); lh.writeUInt16LE(0, 28);
    locals.push(lh, name, body);
    const mode = EXECUTABLE.has(rel) ? 0o100755 : 0o100644;
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0); ch.writeUInt16LE(0x0314, 4); ch.writeUInt16LE(20, 6); ch.writeUInt16LE(0x0800, 8);
    ch.writeUInt16LE(useDeflate ? 8 : 0, 10); ch.writeUInt16LE(time, 12); ch.writeUInt16LE(date, 14);
    ch.writeUInt32LE(crc, 16); ch.writeUInt32LE(body.length, 20); ch.writeUInt32LE(data.length, 24);
    ch.writeUInt16LE(name.length, 28); ch.writeUInt32LE((mode << 16) >>> 0, 38); ch.writeUInt32LE(offset, 42);
    centrals.push(ch, name);
    offset += 30 + name.length + body.length;
  }
  const cdir = Buffer.concat(centrals);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0); end.writeUInt16LE(files.length, 8); end.writeUInt16LE(files.length, 10);
  end.writeUInt32LE(cdir.length, 12); end.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cdir, end]);
}

const files = collect(ROOT);
fs.mkdirSync(OUT_DIR, { recursive: true });
fs.writeFileSync(OUT, buildZip(files));
console.log(`Kész: ${path.relative(ROOT, OUT)} (${files.length} fájl, ${(fs.statSync(OUT).size / 1024).toFixed(0)} KB)`);
