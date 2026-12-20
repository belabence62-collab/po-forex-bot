// Egyszerű, atomikus JSON fájltárolás (írás ideiglenes fájlba, majd átnevezés).

import fs from 'node:fs';
import path from 'node:path';

export class JsonFile {
  constructor(file, fallback) {
    this.file = file;
    this.fallback = fallback;
    this.timer = null;
  }

  read() {
    try {
      if (!fs.existsSync(this.file)) return structuredClone(this.fallback);
      return JSON.parse(fs.readFileSync(this.file, 'utf8'));
    } catch (err) {
      // Sérült fájl: biztonsági másolat, majd alapértelmezés
      const bak = `${this.file}.corrupt-${Date.now()}`;
      try { fs.copyFileSync(this.file, bak); } catch { /* ignore */ }
      console.error(`[storage] Sérült fájl (${path.basename(this.file)}), mentve: ${bak} – ${err.message}`);
      return structuredClone(this.fallback);
    }
  }

  writeNow(data) {
    fs.mkdirSync(path.dirname(this.file), { recursive: true });
    const tmp = `${this.file}.tmp`;
    fs.writeFileSync(tmp, JSON.stringify(data, null, 1));
    fs.renameSync(tmp, this.file);
  }

  /** Késleltetett (összevont) írás. */
  writeSoon(getData, delay = 500) {
    if (this.timer) return;
    this.timer = setTimeout(() => {
      this.timer = null;
      try { this.writeNow(getData()); } catch (err) { console.error('[storage] Írási hiba:', err.message); }
    }, delay);
  }

  flush(getData) {
    if (this.timer) { clearTimeout(this.timer); this.timer = null; }
    this.writeNow(getData());
  }
}
