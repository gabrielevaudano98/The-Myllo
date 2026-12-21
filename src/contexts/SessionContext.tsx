import React, { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { authClient as neonAuth, onAuthStateChange } from '../services/auth';
import { takeReturn } from '../navigation/returnTo';
import { outcomeOf, startAuthPhase } from '../services/authTelemetry';

type Session = NonNullable<Awaited<ReturnType<typeof neonAuth.getSession>>['data']>;
interface SessionContextType {
  session: Session | null;
  isLoading: boolean;
  userId: string | null;
  refreshSession: (signal?: AbortSignal) => Promise<boolean>;
  signOut: () => Promise<void>;
  sessionError: boolean;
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
      setSession(next);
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
  }, [setSession]);

  const refreshSession = useCallback((signal?: AbortSignal) => readSession(signal, 'fresh'), [readSession]);

  // Use the same native auth API as sign-in; never depend on an adapter event.
  const signOut = useCallback(async () => {
    if (signingOut.current) return;
    signingOut.current = true;
    generation.current++;
    activeRead.current?.controller.abort();
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        neonAuth.signOut(),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('SIGN_OUT_TIMEOUT')), 12000);
        }),
      ]);
      if (result.error) throw result.error;
      generation.current++;
      setSession(null);
      setSessionError(false);
      setIsLoading(false);
      // Reload the app after confirmed server logout to discard in-memory
      // data and SDK caches without deleting per-user offline drafts.
      window.location.replace(window.location.pathname);
    } finally {
      clearTimeout(timer);
      signingOut.current = false;
    }
  }, [setSession]);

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
      void attempt(policy === 'fresh' ? 2 : 0).catch(() => {
        if (active && generation.current === latest) setSessionError(true);
      });
    };
    const { data: { subscription } } = onAuthStateChange(event => {
      if (!active) return;
      if (event === 'SIGNED_OUT') {
        generation.current++;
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
    restore(navigator.onLine ? 'fresh' : 'resume');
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
  }, [readSession, setSession]);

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

  return (
    <SessionContext.Provider value={{ session, isLoading, userId: session?.user.id ?? null, refreshSession, signOut, sessionError }}>
      {children}
    </SessionContext.Provider>
  );
};

export const useSession = () => {
  const context = useContext(SessionContext);
  if (!context) throw new Error('useSession must be used within a SessionProvider');
  return context;
};
