import type { Page } from '@playwright/test';

// Synthetic SDK deliberately ignores cancellation, including during getSession.
// No network request is made to an auth service.
export async function mockAuthSdk(page: Page) {
  await page.route(/\/src\/integrations\/neon\/client\.ts(\?.*)?$/, route => route.fulfill({
    contentType: 'application/javascript',
    body: `
      const delay = ms => new Promise(resolve => setTimeout(resolve, ms));
      let session = null;
      export const dataApi = { auth: { onAuthStateChange: () => ({
        data: { subscription: { unsubscribe() {} } }
      }) } };
      export const neonAuth = {
        signIn: { email: async ({ email }, { signal }) => {
          const root = document.documentElement.dataset;
          root.attempts = String(Number(root.attempts || 0) + 1);
          signal.addEventListener('abort', () => { root.aborted = 'yes'; });
          const name = email.split('@')[0];
          if (name === 'unverified') return { error: { code: 'EMAIL_NOT_VERIFIED' } };
          // The hosted service answers 429 with a message and no code.
          if (name === 'limited') return { error: { status: 429, message: 'Too many requests. Please try again later.' } };
          if (name === 'invalid') return { error: { code: 'INVALID_EMAIL_OR_PASSWORD' } };
          if (name === 'late' || name === 'late-error') await delay(22000);
          if (name === 'late-error') return { error: { code: 'INVALID_PASSWORD' } };
          if (name === 'slow-read') await delay(15000);
          if (name === 'retry') await delay(5000);
          session = { user: { id: name } };
          return { error: null };
        }, magicLink: async ({ email, callbackURL, errorCallbackURL }, { signal }) => {
          const root = document.documentElement.dataset;
          root.magicRequests = String(Number(root.magicRequests || 0) + 1);
          root.magicCallback = new URL(callbackURL).searchParams.get('auth');
          root.magicErrorCallback = new URL(errorCallbackURL).searchParams.get('auth');
          return email.startsWith('unknown@') ? { error: { status: 404 } } : { error: null };
        }, social: async ({ disableRedirect }, { signal }) => {
          if (!disableRedirect || !signal) throw Error('Expected controlled redirect');
          document.documentElement.dataset.redirect = 'controlled';
          const scenario = new URLSearchParams(location.search).get('social');
          const urls = {
            valid: 'https://accounts.google.com/o/oauth2/v2/auth',
            lookalike: 'https://accounts.google.com.evil.example.invalid/',
            userinfo: 'https://attacker@accounts.google.com/',
            port: 'https://accounts.google.com:444/',
            http: 'http://accounts.google.com/',
            malformed: 'not-a-url'
          };
          if (scenario) return { data: { url: urls[scenario] } };
          await delay(22_000);
          return { data: { url: 'https://accounts.google.com/o/oauth2/v2/auth' } };
        } },
        requestPasswordReset: async ({ email }) => {
          const root = document.documentElement.dataset;
          root.resetRequests = String(Number(root.resetRequests || 0) + 1);
          if (email.startsWith('unknown@')) return { error: { status: 404 } };
          if (email.startsWith('nobody@')) return { error: { code: 'USER_NOT_FOUND', status: 400 } };
          return { error: null };
        },
        signUp: { email: async ({ email }) => email.startsWith('existing@')
          ? { error: { code: 'USER_ALREADY_EXISTS', status: 422 } } : { error: null } },
        emailOtp: {
          sendVerificationOtp: async ({ email }) => {
            const root = document.documentElement.dataset;
            root.codeRequests = String(Number(root.codeRequests || 0) + 1);
            root.codeEmail = email;
            return { error: null };
          },
          verifyEmail: async ({ email, otp }) => {
            document.documentElement.dataset.otp = otp;
            const codes = { '111111': 'INVALID_OTP', '222222': 'OTP_EXPIRED', '333333': 'TOO_MANY_ATTEMPTS' };
            if (codes[otp]) return { error: { code: codes[otp] } };
            session = { user: { id: email.split('@')[0] } };
            return { error: null };
          }
        },
        resetPassword: async ({ token }) => token === 'good'
          ? { error: null } : { error: { code: 'INVALID_TOKEN', status: 400 } },
        getSession: async options => {
          const fresh = options?.query?.disableCookieCache === true &&
            options?.fetchOptions?.headers?.['X-Force-Fetch'] === 'true' &&
            options?.fetchOptions?.cache === 'no-store';
          const root = document.documentElement.dataset;
          root.freshRead = fresh ? 'yes' : 'no';
          root.sessionReads = String(Number(root.sessionReads || 0) + 1);
          const data = session;
          // Initial online and interactive reads would receive a stale SDK
          // identity without cache bypass. Routine offline/wake reads use the
          // cached local workspace policy and have separate DATA replay checks.
          if (!fresh && ((root.sessionReads === '1' && navigator.onLine) || data)) {
            return { data: { user: { id: 'stale-cache' } }, error: null };
          }
          if (root.nextSlowRead === 'yes') {
            root.nextSlowRead = 'started';
            options.fetchOptions.signal.addEventListener('abort', () => { root.backgroundAborted = 'yes'; });
            await delay(7000);
          }
          if (data) document.documentElement.dataset.read = data.user.id;
          if (data?.user.id === 'resume') {
            root.resumeReads = String(Number(root.resumeReads || 0) + 1);
            if (root.resumeReads !== '1') return { data: null, error: null };
            await delay(1000);
          }
          if (data?.user.id === 'slow-read') await delay(7000);
          return { data, error: null };
        }
      };
    `,
  }));
}
