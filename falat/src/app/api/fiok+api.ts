import { z } from 'zod';

import { deleteAccount, login, logout, register } from '@/server/auth';
import { body, handler } from '@/server/http';

const email = z.string().trim().toLowerCase().max(200).pipe(z.email());
const password = z.string().min(8).max(200);

const Schema = z.discriminatedUnion('action', [
  z.object({ action: z.literal('register'), email, password, invite: z.string().max(100) }),
  z.object({ action: z.literal('login'), email, password }),
  z.object({ action: z.literal('logout') }),
  z.object({ action: z.literal('delete'), password }),
]);

export const POST = handler(async (request) => {
  const b = await body(request, Schema, 2000);
  switch (b.action) {
    case 'register': return register(request, b.email, b.password, b.invite);
    case 'login': return login(request, b.email, b.password);
    case 'logout': return logout(request);
    case 'delete': return deleteAccount(request, b.password);
  }
});
