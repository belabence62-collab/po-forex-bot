import express from 'express';
import { createRequestHandler } from 'expo-server/adapter/express';
import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';

const dist = (p) => fileURLToPath(new URL(`./dist/${p}`, import.meta.url));
if (!existsSync(dist('server'))) {
  console.error('Hiányzik a dist mappa. Futtasd előbb: npm run build');
  process.exit(1);
}
if (!process.env.FALAT_ACCESS_CODE) console.warn('FIGYELEM: nincs FALAT_ACCESS_CODE, bárki kérhet receptet a napi keretig.');

const app = express();
app.disable('x-powered-by');
app.use(express.static(dist('client'), { extensions: ['html'] }));
app.use(createRequestHandler({ build: dist('server') }));

const port = Number(process.env.PORT) || 3000;
app.listen(port, () => console.log(`Falat szerver: ${port}-es port`));
