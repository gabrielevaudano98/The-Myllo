import { createRoot } from 'react-dom/client';
import { AccountSecurityPanel } from '../../src/components/AccountSecurity';
import '../../src/index.css';

// All identifiers and token-like strings below are placeholders. The fixture
// supplies the AccountSecurity API directly; it never uses an identity provider.
const fakeToken = (n: number) => `fixture-only-not-a-real-token-${n}`;
const initialSessions = [
  { id: 'fixture-current', userId: 'fixture-user', token: fakeToken(0), userAgent: 'Macintosh', updatedAt: '2025-01-03T11:00:00Z' },
  { id: 'fixture-secondary', userId: 'fixture-user', token: fakeToken(1), userAgent: 'Windows', updatedAt: '2025-01-02T10:00:00Z' },
  { id: 'fixture-tertiary', userId: 'fixture-user', token: fakeToken(2), userAgent: 'Android', updatedAt: '2025-01-01T10:00:00Z' },
];
const revoked = new Set<string>(JSON.parse(sessionStorage.getItem('fixture-revoked') || '[]'));
let sessions = initialSessions.filter(session => !revoked.has(session.id));
let accounts = [{ id: 'fixture-credential', userId: 'fixture-user', providerId: 'credential' }];
let sessionId = 'fixture-current';
let userId = 'fixture-user';
let verified = true;
let age = 0;
let listMode: 'success' | 'reject' | 'hold' = 'success';
let sessionMode: 'success' | 'reject' | 'hold' = 'success';
let listCurrentMissing = false;
let mixedOwner: 'none' | 'session' | 'account' = 'none';
let revokeMode: 'success' | 'false' | 'unchanged' = 'success';
let bypassReads = 0;
let forceFetchReads = 0;
let safeLinkRequests = 0;
let linkMode: 'success' | 'unsafe' | 'unconfirmed' = 'success';
let pendingList: (() => void) | null = null;
let pendingSession: (() => void) | null = null;
const counts = { session: 0, list: 0, accounts: 0, revoke: 0, revokeOthers: 0, link: 0 };
const persistRevocations = () => sessionStorage.setItem('fixture-revoked', JSON.stringify([...revoked]));
const result = <T,>(data: T) => ({ data, error: undefined });

const api = {
  getSession(options?: {query?: {disableCookieCache?: boolean}; fetchOptions?: { headers?: Record<string, string> }}) {
    counts.session++;
    if (options?.query?.disableCookieCache === true) bypassReads++;
    if (options?.fetchOptions?.headers?.['X-Force-Fetch'] === 'true') forceFetchReads++;
    const response = result({ session: { id: sessionId, userId, createdAt: new Date(Date.now() - age).toISOString() }, user: { id: userId, emailVerified: verified } });
    if (sessionMode === 'reject') return Promise.reject(new Error('synthetic session unavailable'));
    if (sessionMode === 'hold') return new Promise<typeof response>(resolve => { pendingSession = () => resolve(response); });
    return Promise.resolve(response);
  },
  listSessions() {
    counts.list++;
    const response = result(sessions.filter(session => !listCurrentMissing || session.id !== sessionId).map(session => ({ ...session, userId: mixedOwner === 'session' && session.id !== sessionId ? 'fixture-other' : session.userId })));
    if (listMode === 'reject') return Promise.reject(new Error('synthetic list unavailable'));
    if (listMode === 'hold') return new Promise<typeof response>(resolve => { pendingList = () => resolve(response); });
    return Promise.resolve(response);
  },
  listAccounts() {
    counts.accounts++;
    return Promise.resolve(result(accounts.map(account => ({ ...account, userId: mixedOwner === 'account' ? 'fixture-other' : account.userId }))));
  },
  revokeSession(input: { token: string }) {
    counts.revoke++;
    if (revokeMode === 'false') return Promise.resolve(result({ status: false }));
    if (revokeMode === 'unchanged') return Promise.resolve(result({ status: true }));
    const target = sessions.find(session => session.token === input.token);
    if (!target || target.id === sessionId) return Promise.resolve({ data: null, error: { code: 'SYNTHETIC_GUARD' } });
    sessions = sessions.filter(session => session.id !== target.id);
    revoked.add(target.id); persistRevocations();
    return Promise.resolve(result({ status: true }));
  },
  revokeOtherSessions() {
    counts.revokeOthers++;
    for (const session of sessions) if (session.id !== sessionId) revoked.add(session.id);
    sessions = sessions.filter(session => session.id === sessionId);
    persistRevocations();
    return Promise.resolve(result({ status: true }));
  },
  linkSocial(input: { provider: 'google'; callbackURL: string; errorCallbackURL: string; disableRedirect?: boolean }) {
    counts.link++;
    const expectedCallback = new URL('/?auth=link-google', location.origin).href;
    if (input.disableRedirect && input.callbackURL === expectedCallback && input.errorCallbackURL === expectedCallback) safeLinkRequests++;
    if (linkMode === 'unsafe') return Promise.resolve(result({ redirect: true, url: 'https://unsafe.example.invalid/' }));
    if (linkMode === 'unconfirmed') return Promise.resolve(result({ redirect: false }));
    accounts = [...accounts, { id: 'fixture-google', userId: 'fixture-user', providerId: 'google' }];
    // Synthetic response, no browser redirect.
    return Promise.resolve(result({ redirect: false }));
  },
};

const controls = {
  counts: () => ({ ...counts, bypassReads, forceFetchReads, safeLinkRequests }),
  setLinkMode(mode: typeof linkMode) { linkMode = mode; },
  setRevokeMode(mode: typeof revokeMode) { revokeMode = mode; },
  setListMode(mode: typeof listMode) { listMode = mode; },
  setSessionMode(mode: typeof sessionMode) { sessionMode = mode; },
  setCurrentMissing(value: boolean) { listCurrentMissing = value; },
  setMixedOwner(value: typeof mixedOwner) { mixedOwner = value; },
  setSession(options: { id?: string; userId?: string; verified?: boolean; age?: number }) {
    if (options.id !== undefined) sessionId = options.id;
    if (options.userId !== undefined) userId = options.userId;
    if (options.verified !== undefined) verified = options.verified;
    if (options.age !== undefined) age = options.age;
  },
  resolveList() { pendingList?.(); pendingList = null; },
  resolveSession() { pendingSession?.(); pendingSession = null; },
};

declare global { interface Window { accountSecurityFixture: typeof controls } }
window.accountSecurityFixture = controls;

createRoot(document.getElementById('root')!).render(<main className="p-4 max-w-xl mx-auto">
  <h1 className="text-xl font-semibold mb-4">Fixture account sintetico</h1>
  <AccountSecurityPanel api={api} googleEnabled userId="fixture-user" sessionId="fixture-current" />
</main>);
