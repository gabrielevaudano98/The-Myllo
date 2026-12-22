// Probe of the public customer page (/api/public-quote) used to decide whether links can be offered.
/**
 * Whether the public customer page is switched on (server variables set). A request without a token
 * answers 503 `not_configured` when it is off and 404 when it is on. null: unknown (offline, other error).
 */
export async function publicPageReady(fetcher: typeof fetch = fetch): Promise<boolean | null> {
  try {
    const response = await fetcher('/api/public-quote', { method: 'GET', cache: 'no-store' });
    if (response.status === 503) {
      const body = await response.json().catch(() => null) as { status?: unknown } | null;
      return body?.status === 'not_configured' ? false : null;
    }
    return response.status === 404 ? true : null;
  } catch {
    return null;
  }
}
