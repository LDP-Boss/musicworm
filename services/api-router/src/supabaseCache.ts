const TABLE = 'api_cache';
const CACHE_FETCH_TIMEOUT_MS = 2500;

function getConfig() {
  const url = (process.env.SUPABASE_URL || '').trim().replace(/\/$/, '');
  const serviceKey = (process.env.SUPABASE_SERVICE_ROLE_KEY || '').trim();
  return { url, serviceKey, enabled: Boolean(url && serviceKey) };
}

export function isSupabaseCacheEnabled(): boolean {
  return getConfig().enabled;
}

function buildHeaders(serviceKey: string, extra?: Record<string, string>): HeadersInit {
  return {
    apikey: serviceKey,
    Authorization: `Bearer ${serviceKey}`,
    'Content-Type': 'application/json',
    ...extra,
  };
}

async function fetchWithTimeout(url: string, init: RequestInit): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), CACHE_FETCH_TIMEOUT_MS);
  try {
    return await fetch(url, { ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

export async function getSupabaseCache<T>(key: string): Promise<T | null> {
  const { url, serviceKey, enabled } = getConfig();
  if (!enabled) return null;

  try {
    const nowIso = new Date().toISOString();
    const endpoint = `${url}/rest/v1/${TABLE}?cache_key=eq.${encodeURIComponent(
      key,
    )}&expires_at=gt.${encodeURIComponent(nowIso)}&select=payload&limit=1`;
    const res = await fetchWithTimeout(endpoint, {
      method: 'GET',
      headers: buildHeaders(serviceKey),
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{ payload?: T }>;
    return rows?.[0]?.payload ?? null;
  } catch {
    // Gracefully fail open so search/recommendations never block on cache outages
    return null;
  }
}

/** Reads the last stored payload even if expired, for graceful fallback during upstream HTTP 429. */
export async function getSupabaseStaleCache<T>(key: string): Promise<T | null> {
  const { url, serviceKey, enabled } = getConfig();
  if (!enabled) return null;

  try {
    const endpoint = `${url}/rest/v1/${TABLE}?cache_key=eq.${encodeURIComponent(
      key,
    )}&select=payload&limit=1`;
    const res = await fetchWithTimeout(endpoint, {
      method: 'GET',
      headers: buildHeaders(serviceKey),
    });
    if (!res.ok) return null;
    const rows = (await res.json()) as Array<{ payload?: T }>;
    return rows?.[0]?.payload ?? null;
  } catch {
    return null;
  }
}

export async function setSupabaseCache<T>(
  key: string,
  payload: T,
  ttlMs: number,
): Promise<void> {
  const { url, serviceKey, enabled } = getConfig();
  if (!enabled) return;

  try {
    const expiresAt = new Date(Date.now() + ttlMs).toISOString();
    const endpoint = `${url}/rest/v1/${TABLE}?on_conflict=cache_key`;
    await fetchWithTimeout(endpoint, {
      method: 'POST',
      headers: buildHeaders(serviceKey, {
        Prefer: 'resolution=merge-duplicates,return=minimal',
      }),
      body: JSON.stringify({
        cache_key: key,
        payload,
        expires_at: expiresAt,
      }),
    });
  } catch {
    // Best-effort write; ignore transient errors
  }
}

export async function pruneExpiredSupabaseCache(): Promise<void> {
  const { url, serviceKey, enabled } = getConfig();
  if (!enabled) return;

  try {
    const nowIso = new Date().toISOString();
    const endpoint = `${url}/rest/v1/${TABLE}?expires_at=lt.${encodeURIComponent(nowIso)}`;
    await fetchWithTimeout(endpoint, {
      method: 'DELETE',
      headers: buildHeaders(serviceKey),
    });
  } catch {
    // ignore cleanup failures
  }
}
