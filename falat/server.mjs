import express from 'express';
import { createRequestHandler } from 'expo-server/adapter/express';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

// Saját gépen a beállítások a .env fájlban vannak, szerveren a környezetben.
if (existsSync('.env')) process.loadEnvFile('.env');

const dist = (p) => fileURLToPath(new URL(`./dist/${p}`, import.meta.url));
if (!existsSync(dist('server'))) {
  console.error('Hiányzik a dist mappa. Futtasd előbb: npm run build');
  process.exit(1);
}
if (!process.env.FALAT_ACCESS_CODE) console.warn('FIGYELEM: nincs FALAT_ACCESS_CODE, bárki regisztrálhat.');

const app = express();
app.disable('x-powered-by');
app.use((req, res, next) => {
  if (!['POST', 'PUT'].includes(req.method)) return next();
  const size = Number(req.headers['content-length']);
  if (!(size <= 7_500_000)) return res.status(413).json({ error: 'Túl nagy a küldött adat.' });
  next();
});
app.use(express.static(dist('client'), { extensions: ['html'] }));
app.use(createRequestHandler({ build: dist('server') }));

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => {
  console.log(`Falat szerver: ${port}-es port`);
  // Óránként rákérdez, elavultak-e az akciók. Az első kérés indítja az adatgyűjtést.
  const poke = () => fetch(`http://127.0.0.1:${port}/api/allapot`).catch((e) => console.error('Akciófrissítés:', e.message));
  poke();
  setInterval(poke, 3600_000);
});
