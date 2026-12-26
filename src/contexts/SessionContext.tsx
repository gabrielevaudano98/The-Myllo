import { flushSync } from 'react-dom';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { hasPushOwner } from '../services/pushOwner';
import { authClient as neonAuth, onAuthStateChange } from '../services/auth';
import { activeWorkspaceId, readWorkspaces, refreshWorkspaces, subscribeWorkspaces, userScope } from '../services/workspace';
import { logger } from '../services/logger';
import { takeReturn } from '../navigation/returnTo';
import { outcomeOf, startAuthPhase } from '../services/authTelemetry';

type Session = NonNullable<Awaited<ReturnType<typeof neonAuth.getSession>>['data']>;
interface SessionContextType {
  session: Session | null;
  isLoading: boolean;
  userId: string | null;
  /** Active workspace (#55); the screens are remounted when it changes. */
  workspaceId: string | null;
  /** A workspace this account was removed from, whose local data awaits the warning. */
  lostWorkspaceId: string | null;
  /**
   * True while `userId` is only the identity last verified on this device, shown from its local
   * archive before the first session read answers (#58 C2). Remote work waits until it is false.
   */
  provisional: boolean;
  refreshSession: (signal?: AbortSignal) => Promise<boolean>;
  signOut: () => Promise<void>;
  sessionError: boolean;
}

// Offline cold start (#70): the last identity the server verified on this device may open its own
// local archive when the session cannot be verified (no network). Only the user id is kept, never
// tokens or document data; it is replaced by every verified read and removed on sign-out or when
// the server says there is no session. Remote work still checks the session (verifyReplaySession).
const VERIFIED_IDENTITY_KEY = 'myllo.verifiedIdentity';
const rememberIdentity = (id: string | null) => {
  try { if (id) localStorage.setItem(VERIFIED_IDENTITY_KEY, id); else localStorage.removeItem(VERIFIED_IDENTITY_KEY); } catch { /* storage unavailable */ }
};
const knownIdentity = (): string | null => {
  try { return localStorage.getItem(VERIFIED_IDENTITY_KEY) || null; } catch { return null; }
};
/** Whether a verified identity is remembered here: the start may open its archive (App waits, no sign-in screen). */
export const hasKnownIdentity = (): boolean => knownIdentity() !== null;
/** The known identity, only if this device holds its local archive. */
async function offlineIdentity(): Promise<string | null> {
  const id = knownIdentity();
  if (!id) return null;
  try {
    if (typeof indexedDB.databases !== 'function') return id;
    const names = new Set((await indexedDB.databases()).map(db => db.name));
    return names.has(`the_myllo_offline_${userScope(id)}`) ? id : null;
  } catch { return null; }
}
/**
 * Dispatched on window just before a signed-in account leaves the screen without having asked
 * to in this tab (expiry, revoked session, sign-out elsewhere, another account): open screens
 * keep their unsaved work for that account (useSessionDraft). Not sent on «Esci» in this tab.
 */
export const SESSION_ENDED_EVENT = 'myllo:session-ended';

export const SessionContext = createContext<SessionContextType | undefined>(undefined);

export const SessionProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [session, setSessionState] = useState<Session | null>(() => {
    // Before Login or the workspace read the address: a sign-in callback names the screen to reopen.
    const address = takeReturn(location.href);
    if (address !== null) history.replaceState(null, '', address);
    return null;
  });
  const accountId = useRef<string | null>(null);
  const setSession = useCallback((next: Session | null) => {
    const previous = accountId.current;
    accountId.current = next?.user.id ?? null;
    if (previous && previous !== accountId.current && !signingOut.current) window.dispatchEvent(new Event(SESSION_ENDED_EVENT));
    setSessionState(next);
  }, []);
  const [isLoading, setIsLoading] = useState(true);
  const [sessionError, setSessionError] = useState(false);
  const [offlineUserId, setOfflineUserId] = useState<string | null>(null);
  // Fast start (#58 C2): until the first read answers, the last verified identity opens its own
  // local archive (only if this device holds it), like the offline cold start below. Cleared by
  // every answer and by sign-out; never used for remote work (`provisional`), which still waits
  // for a verified session.
  const [provisionalUserId, setProvisionalState] = useState<string | null>(null);
  const provisionalRef = useRef(provisionalUserId);
  const setProvisionalUserId = useCallback((next: string | null) => { provisionalRef.current = next; setProvisionalState(next); }, []);
  const generation = useRef(0);
  const signingOut = useRef(false);
  const interactiveRead = useRef<AbortSignal | null>(null);
  const activeRead = useRef<{ controller: AbortController; policy: 'fresh' | 'resume' } | null>(null);

  // The SDK may return a successful sign-in without an auth-state event.
  // Read the actual session after each interactive flow and on the first load.
  const readSession = useCallback(async (signal: AbortSignal | undefined, policy: 'fresh' | 'resume') => {
    if (signingOut.current || signal?.aborted) return false;
    // A background resume must not supersede an interactive sign-in read.
    if (!signal && interactiveRead.current && !interactiveRead.current.aborted) return false;
    // SDK deduplicates identical GETs. A second routine event must not abort
    // the in-flight request only to inherit its cancelled promise. Also give
    // online bootstrap/interactive reads priority over incidental wake events.
    if (policy === 'resume' && activeRead.current && !activeRead.current.controller.signal.aborted) return false;
    if (signal) interactiveRead.current = signal;
    const current = ++generation.current;
    activeRead.current?.controller.abort();
    const request = new AbortController();
    activeRead.current = { controller: request, policy };
    const cancel = () => request.abort();
    signal?.addEventListener('abort', cancel, { once: true });
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Only the reads a person waits for: start of the app and right after signing in (#17).
    const measured = policy === 'fresh' ? startAuthPhase('session') : undefined;
    try {
      const result = await Promise.race([
        // An online bootstrap or explicit login must not trust the previous
        // SDK/server cookie caches. Routine resume retains the local workspace
        // policy; remote replay/archive checks independently force verification
        // via verifyReplaySession before any remote data operation.
        neonAuth.getSession(policy === 'fresh' ? {
          query: { disableCookieCache: true },
          fetchOptions: { signal: request.signal, cache: 'no-store', headers: { 'X-Force-Fetch': 'true' } },
        } : { fetchOptions: { signal: request.signal } }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => { measured?.('timeout'); request.abort(); reject(new Error('SESSION_TIMEOUT')); }, 12000);
        }),
      ]);
      if (request.signal.aborted || current !== generation.current) return false;
      // 401 is a normal answer: nobody is signed in.
      measured?.(result.error?.status === 401 ? 'ok' : outcomeOf(result.error));
      if (result.error && result.error.status !== 401) throw result.error;
      const next = result.data?.user?.id ? result.data : null;
      if (next && new URLSearchParams(location.search).get('auth') === 'callback') {
        history.replaceState(null, '', location.pathname + location.hash);
      }
      rememberIdentity(next?.user.id ?? null);
      // The archive opened provisionally belongs to someone else than the server says: its open
      // screens keep their unsaved work, as when a verified account leaves (useSessionDraft).
      if (provisionalRef.current && provisionalRef.current !== next?.user.id && !signingOut.current) window.dispatchEvent(new Event(SESSION_ENDED_EVENT));
      setSession(next);
      setProvisionalUserId(null);
      setOfflineUserId(null);
      setSessionError(false);
      return Boolean(next);
    } catch (error) {
      // Reported once: a no-op after the outcomes above.
      measured?.(request.signal.aborted ? 'cancelled' : navigator.onLine ? 'network' : 'offline');
      throw error;
    } finally {
      clearTimeout(timer);
      signal?.removeEventListener('abort', cancel);
      if (activeRead.current?.controller === request) activeRead.current = null;
      if (interactiveRead.current === signal) interactiveRead.current = null;
      if (current === generation.current) setIsLoading(false);
    }
  }, [setSession, setProvisionalUserId]);

  const refreshSession = useCallback((signal?: AbortSignal) => readSession(signal, 'fresh'), [readSession]);

  // Use the same native auth API as sign-in; never depend on an adapter event.
  const signOut = useCallback(async () => {
    if (signingOut.current) return;
    signingOut.current = true;
    generation.current++;
    activeRead.current?.controller.abort();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      // While the session still answers: whoever uses this device next must not read these notifications.
      if (hasPushOwner()) await Promise.race([
        import('../services/pushDevice').then(push => push.disablePush()).catch(() => {}),
        new Promise(resolve => setTimeout(resolve, 3000)),
      ]);
      const result = await Promise.race([
        neonAuth.signOut(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('SIGN_OUT_TIMEOUT')), 12000);
        }),
      ]);
      if (result.error) throw result.error;
      generation.current++;
      rememberIdentity(null);
      // The sign-in page must not see the address of the document just left.
      window.history.replaceState(null, '', window.location.pathname);
      // Close the workspace before the reload: a screen with unsaved work, already confirmed,
      // would otherwise make the browser ask a second time.
      flushSync(() => {
        setOfflineUserId(null);
        setProvisionalUserId(null);
        setSession(null);
        setSessionError(false);
        setIsLoading(false);
      });
      // Reload the app after confirmed server logout to discard in-memory
      // data and SDK caches without deleting per-user offline drafts.
      window.location.replace(window.location.pathname);
    } finally {
      clearTimeout(timer);
      signingOut.current = false;
    }
  }, [setSession, setProvisionalUserId]);

  useEffect(() => {
    let active = true;
    const restore = (policy: 'fresh' | 'resume') => {
      if (!active) return;
      // Each attempt bumps `generation`; a retry is superseded only if something
      // else bumped it after our last attempt started.
      let latest = generation.current;
      const attempt = (retries: number): Promise<boolean> => {
        const read = readSession(undefined, policy);
        latest = generation.current;
        return read.catch(async error => {
          const settled = latest;
          if (retries <= 0 || !active || generation.current !== settled || !navigator.onLine) throw error;
          await new Promise(resolve => setTimeout(resolve, retries === 2 ? 400 : 1200));
          if (!active || generation.current !== settled) throw error;
          return attempt(retries - 1);
        });
      };
      void attempt(policy === 'fresh' ? 2 : 0).catch(async () => {
        if (!active || generation.current !== latest) return;
        setSessionError(true);
        // Session not verifiable: open the local archive of the last verified identity, if any.
        const id = await offlineIdentity();
        if (!active || generation.current !== latest) return;
        if (id) setOfflineUserId(id);
        setProvisionalUserId(null);
      });
    };
    const { data: { subscription } } = onAuthStateChange(event => {
      if (!active) return;
      if (event === 'SIGNED_OUT') {
        generation.current++;
        rememberIdentity(null);
        setOfflineUserId(null);
        setProvisionalUserId(null);
        activeRead.current?.controller.abort();
        setSession(null);
        // The SDK sends this only for an explicit sign-out (also from another tab), never for an
        // expiry: whoever signs in next must not land on this account's document.
        history.replaceState(null, '', location.pathname + location.search);
        setSessionError(false);
        setIsLoading(false);
      }
    });
    const resume = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) restore('resume');
    };
    const startGeneration = generation.current;
    restore(navigator.onLine ? 'fresh' : 'resume');
    // Read before the first answer only: any answer or sign-out bumps `generation` first.
    void offlineIdentity().then(id => {
      if (active && id && generation.current === startGeneration + 1 && activeRead.current) setProvisionalUserId(id);
    });
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', resume);
    window.addEventListener('pageshow', resume);
    return () => {
      active = false;
      generation.current++;
      activeRead.current?.controller.abort();
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', resume);
      window.removeEventListener('pageshow', resume);
      subscription.unsubscribe();
    };
  }, [readSession, setSession, setProvisionalUserId]);

  useEffect(() => {
    if (!session) return;
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        const read = readSession(undefined, 'resume');
        const request = generation.current;
        void read.catch(() => { if (generation.current === request) setSessionError(true); });
      }
    }, 5 * 60_000);
    return () => clearInterval(interval);
  }, [session, readSession]);

  const verifiedId: string | null = session?.user.id ?? (sessionError ? offlineUserId : null);
  const provisional = !verifiedId && !!provisionalUserId;
  const userId: string | null = verifiedId ?? provisionalUserId;
  const workspaceId = useSyncExternalStore(subscribeWorkspaces, () => userId ? activeWorkspaceId(userId) : null);
  const lostWorkspaceId = useSyncExternalStore(subscribeWorkspaces, () => userId ? readWorkspaces(userId).lost[0] ?? null : null);

  // Membership can change on the server at any time: read it on start, on wake,
  // periodically and after a refused request. Never blocks the screens.
  useEffect(() => {
    if (!userId || provisional) return;
    const check = () => {
      if (document.visibilityState !== 'visible' || !navigator.onLine) return;
      void refreshWorkspaces(userId).catch(error => logger.warn('session.workspaces_failed', { error }));
    };
    check();
    const interval = setInterval(check, 5 * 60_000);
    const events = ['online', 'pageshow', 'myllo:access-denied'];
    events.forEach(name => window.addEventListener(name, check));
    document.addEventListener('visibilitychange', check);
    return () => {
      clearInterval(interval);
      events.forEach(name => window.removeEventListener(name, check));
      document.removeEventListener('visibilitychange', check);
    };
  }, [userId, provisional]);

  return (
    <SessionContext.Provider value={{ session, isLoading, userId, workspaceId, lostWorkspaceId, provisional, refreshSession, signOut, sessionError }}>
      {children}
    </SessionContext.Provider>
  );
};

export const useSession = () => {
  const context = useContext(SessionContext);
  if (!context) throw new Error('useSession must be used within a SessionProvider');
  return context;
};
