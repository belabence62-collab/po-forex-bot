// Belépési pont: POCKET OPTION AI SIGNAL PRO szerver.
import { createApp } from './app';
import { createLogger } from './logger';

const log = createLogger('main');

async function main() {
  const app = await createApp();
  await app.start();
  const shutdown = async (sig: string) => {
    log.info(`${sig} – leállítás…`);
    try {
      await app.stop();
    } finally {
      process.exit(0);
    }
  };
  process.on('SIGINT', () => void shutdown('SIGINT'));
  process.on('SIGTERM', () => void shutdown('SIGTERM'));
}

process.on('unhandledRejection', (e) => log.error('Kezeletlen hiba', e));
main().catch((e) => {
  log.error('Indítási hiba', e);
  process.exit(1);
});
