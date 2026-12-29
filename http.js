// fetch() with a timeout, retries on 429/5xx, and errors that never contain the URL (it may hold a key).
const sleep = ms => new Promise(r => setTimeout(r, ms));

export async function getJSON(label, url, { body, tries = 3, params = {} } = {}) {
  const u = new URL(url);
  for (const [k, v] of Object.entries(params)) if (v !== undefined && v !== '') u.searchParams.set(k, v);
  let why = 'no response';
  for (let i = 0; i < tries; i++) {
    let wait = 500 * 2 ** i;
    try {
      const res = await fetch(u, {
        method: body ? 'POST' : 'GET',
        headers: { 'User-Agent': 'next-up/1.0 (self-hosted)', ...(body && { 'Content-Type': 'application/json' }) },
        body: body && JSON.stringify(body),
        signal: AbortSignal.timeout(15000),
      });
      if (res.ok) return await res.json();
      why = `HTTP ${res.status}`;
      if (res.status !== 429 && res.status < 500) break;
      const after = Number(res.headers.get('retry-after'));
      if (after > 60) { why += `, retry after ${after}s`; break; }
      if (after > 0) wait = after * 1000;
    } catch (e) {
      why = e.name === 'TimeoutError' ? 'timed out' : e.cause?.code || (e instanceof SyntaxError ? 'invalid JSON' : e.cause?.message || e.name);
    }
    if (i < tries - 1) await sleep(wait);
  }
  throw new Error(`${label}: ${why}`);
}

export const chunk = (a, n) => Array.from({ length: Math.ceil(a.length / n) }, (_, i) => a.slice(i * n, i * n + n));
export { sleep };
