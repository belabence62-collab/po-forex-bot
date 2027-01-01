import type { z } from 'zod';

/** Olyan hiba, amelynek a szövegét a felhasználó is láthatja. */
export class UserError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

export function handler(fn: (request: Request) => Promise<unknown> | unknown) {
  return async (request: Request) => {
    try {
      return Response.json((await fn(request)) ?? {}, { headers: { 'Cache-Control': 'no-store' } });
    } catch (e) {
      if (e instanceof UserError) return Response.json({ error: e.message }, { status: e.status });
      console.error(new URL(request.url).pathname, e);
      return Response.json({ error: 'Valami elromlott a szerveren. Próbáld újra.' }, { status: 500 });
    }
  };
}

export async function body<S extends z.ZodType>(request: Request, schema: S, maxBytes = 500_000): Promise<z.output<S>> {
  const text = await request.text();
  if (text.length > maxBytes) throw new UserError(413, 'Túl nagy a küldött adat.');
  let json: unknown;
  try {
    json = JSON.parse(text);
  } catch {
    throw new UserError(400, 'Hibás kérés.');
  }
  const r = schema.safeParse(json);
  if (!r.success) throw new UserError(400, 'Hibás kérés. Ellenőrizd a megadott adatokat.');
  return r.data;
}

/** A hívó címe. A proxy által utoljára hozzáfűzött érték az, amit a hívó nem tud hamisítani. */
export const callerIp = (request: Request) =>
  request.headers.get('x-real-ip') ?? request.headers.get('x-forwarded-for')?.split(',').pop()?.trim() ?? 'local';
