// HTTP segéd: időkorlát, egyszerű újrapróbálás, egységes hibák.

export class ProviderError extends Error {
  constructor(message, { status = 0, retryable = false, code = 'PROVIDER_ERROR' } = {}) {
    super(message);
    this.status = status;
    this.retryable = retryable;
    this.code = code;
  }
}

export async function getJson(url, { headers = {}, timeoutMs = 10_000, retries = 1 } = {}) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { headers: { Accept: 'application/json', ...headers }, signal: AbortSignal.timeout(timeoutMs) });
      const text = await res.text();
      let body = null;
      try { body = text ? JSON.parse(text) : null; } catch { /* nem JSON */ }
      if (!res.ok) {
        const msg = body?.errorMessage || body?.msg || body?.message || text.slice(0, 200) || res.statusText;
        throw new ProviderError(`HTTP ${res.status}: ${msg}`, {
          status: res.status,
          retryable: res.status === 429 || res.status >= 500,
          code: res.status === 401 || res.status === 403 ? 'AUTH' : res.status === 429 ? 'RATE_LIMIT' : res.status === 451 ? 'GEO_BLOCKED' : 'HTTP',
        });
      }
      return body;
    } catch (err) {
      lastErr = err instanceof ProviderError ? err : new ProviderError(err.name === 'TimeoutError' ? 'Időtúllépés' : `Hálózati hiba: ${err.message}`, { retryable: true, code: 'NETWORK' });
      if (!lastErr.retryable || attempt === retries) break;
      await new Promise((r) => setTimeout(r, 400 * (attempt + 1)));
    }
  }
  throw lastErr;
}
