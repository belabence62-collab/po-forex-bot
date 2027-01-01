export class ApiError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** Hívás a saját szerverünkre. Minden hibája magyarul, a felhasználónak megmutatható szöveggel érkezik. */
export async function callApi<T>(path: string, token: string | null, init: { method?: string; body?: unknown; timeoutMs?: number } = {}): Promise<T> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), init.timeoutMs ?? 20_000);
  try {
    const res = await fetch(`/api/${path}`, {
      method: init.method ?? (init.body ? 'POST' : 'GET'),
      headers: { ...(init.body ? { 'Content-Type': 'application/json' } : {}), ...(token ? { Authorization: `Bearer ${token}` } : {}) },
      body: init.body ? JSON.stringify(init.body) : undefined,
      signal: abort.signal,
    });
    const data = await res.json().catch(() => null);
    if (!res.ok || data === null) throw new ApiError(res.status, data?.error ?? 'A szerver váratlan választ adott. Próbáld újra.');
    return data as T;
  } catch (e) {
    if (e instanceof ApiError) throw e;
    if (abort.signal.aborted) throw new ApiError(0, 'Túl sokáig tartott a válasz. Próbáld újra.');
    throw new ApiError(0, 'Nem érem el a szervert. Ellenőrizd az internetkapcsolatot.');
  } finally {
    clearTimeout(timer);
  }
}

export const messageOf = (e: unknown) => (e instanceof Error ? e.message : 'Valami elromlott. Próbáld újra.');
