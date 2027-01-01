import { z } from 'zod';

import { requireUser } from '@/server/auth';
import { db } from '@/server/db';
import { body, handler } from '@/server/http';

// A felhasználó beállításai, kamrája, receptjei: így másik telefonon is megvannak.
export const GET = handler((request) => {
  const r = db().prepare('SELECT data, rev FROM users WHERE id = ?').get(requireUser(request))!;
  return { data: r.data ? JSON.parse(r.data as string) : null, rev: r.rev };
});

export const PUT = handler(async (request) => {
  const user = requireUser(request);
  const { data } = await body(request, z.object({ data: z.record(z.string(), z.unknown()) }), 2_000_000);
  return db().prepare('UPDATE users SET data = ?, rev = rev + 1 WHERE id = ? RETURNING rev').get(JSON.stringify(data), user);
});
