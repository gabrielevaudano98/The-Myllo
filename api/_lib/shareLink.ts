// Client-area link included in the quote email (#57, #60). Interface for P2-A.
//
// Behind the feature flag MYLLO_CLIENT_LINKS=1. Today the device creates the share (P2-A's RPC) and
// passes its URL to send-quote; this only accepts a URL of our own client area, so the endpoint can
// never be used to mail arbitrary links from Myllo's domain. P2-A may replace the body with a server
// lookup/creation for `revisionId` (using `token` against `dataApiUrl`), keeping the signature.
// The URL MUST be the same on every retry of one send: the email payload is bound to the provider's
// idempotency key.

export interface ShareUrlRequest {
  revisionId: string;
  quoteId: string;
  token: string;
  dataApiUrl: string;
  /** Untrusted value from the request body. */
  clientShareUrl?: unknown;
  env: Record<string, string | undefined>;
}

export const DEFAULT_PUBLIC_APP_URL = 'https://myllo.tyave.com';

export async function getShareUrlForRevision({ clientShareUrl, env }: ShareUrlRequest): Promise<string | null> {
  if (env.MYLLO_CLIENT_LINKS !== '1' || typeof clientShareUrl !== 'string' || clientShareUrl.length > 500) return null;
  try {
    const url = new URL(clientShareUrl);
    const app = new URL(env.PUBLIC_APP_URL || DEFAULT_PUBLIC_APP_URL);
    const ownPage = url.protocol === 'https:' && url.origin === app.origin && !url.username && !url.password;
    return ownPage && /^\/c(\/|$)/.test(url.pathname) ? url.href : null;
  } catch {
    return null;
  }
}
