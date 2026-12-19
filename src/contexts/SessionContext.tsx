import React, { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { neonAuth, supabase } from '../integrations/neon/client';

type Session = NonNullable<Awaited<ReturnType<typeof neonAuth.getSession>>['data']>;
interface SessionContextType {
  session: Session | null;
  isLoading: boolean;
  userId: string | null;
  refreshSession: (signal?: AbortSignal) => Promise<boolean>;
  signOut: () => Promise<void>;
  sessionError: boolean;
}

const SessionContext = createContext<SessionContextType | undefined>(undefined);

export const SessionProvider: React.FC<{ children: ReactNode }> = ({ children }) => {
  const [session, setSession] = useState<Session | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [sessionError, setSessionError] = useState(false);
  const generation = useRef(0);
  const signingOut = useRef(false);
  const interactiveRead = useRef<AbortSignal | null>(null);

  // The SDK may return a successful sign-in without an auth-state event.
  // Read the actual session after each interactive flow and on the first load.
  const refreshSession = useCallback(async (signal?: AbortSignal) => {
    if (signingOut.current || signal?.aborted) return false;
    // A background resume must not supersede an interactive sign-in read.
    if (!signal && interactiveRead.current && !interactiveRead.current.aborted) return false;
    if (signal) interactiveRead.current = signal;
    const current = ++generation.current;
    let timer: ReturnType<typeof setTimeout> | undefined;
    try {
      const result = await Promise.race([
        neonAuth.getSession(signal ? { fetchOptions: { signal } } : undefined),
        new Promise<never>((_, reject) => {
          timer = setTimeout(() => reject(new Error('SESSION_TIMEOUT')), 12000);
        }),
      ]);
      if (signal?.aborted || current !== generation.current) return false;
      if (result.error && result.error.status !== 401) throw result.error;
      const next = result.data?.user?.id ? result.data : null;
      if (next && new URLSearchParams(location.search).get('auth') === 'callback') {
        history.replaceState(null, '', location.pathname);
      }
      setSession(next);
      setSessionError(false);
      return Boolean(next);
    } finally {
      clearTimeout(timer);
      if (interactiveRead.current === signal) interactiveRead.current = null;
      if (current === generation.current) setIsLoading(false);
    }
  }, []);

  // Use the same native auth API as sign-in; never depend on an adapter event.
  const signOut = useCallback(async () => {
    if (signingOut.current) return;
    signingOut.current = true;
    generation.current++;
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
  }, []);

  useEffect(() => {
    let active = true;
    const restore = () => {
      if (!active) return;
      const read = refreshSession();
      const request = generation.current;
      void read.catch(() => {
        if (active && generation.current === request) setSessionError(true);
      });
    };
    const { data: { subscription } } = supabase.auth.onAuthStateChange(event => {
      if (!active) return;
      if (event === 'SIGNED_OUT') {
        generation.current++;
        setSession(null);
        setSessionError(false);
        setIsLoading(false);
      }
    });
    const resume = () => {
      if (document.visibilityState === 'visible' && navigator.onLine) restore();
    };
    restore();
    document.addEventListener('visibilitychange', resume);
    window.addEventListener('online', resume);
    window.addEventListener('pageshow', resume);
    return () => {
      active = false;
      generation.current++;
      document.removeEventListener('visibilitychange', resume);
      window.removeEventListener('online', resume);
      window.removeEventListener('pageshow', resume);
      subscription.unsubscribe();
    };
  }, [refreshSession]);

  useEffect(() => {
    if (!session) return;
    const interval = setInterval(() => {
      if (document.visibilityState === 'visible' && navigator.onLine) {
        void refreshSession().catch(() => setSessionError(true));
      }
    }, 5 * 60_000);
    return () => clearInterval(interval);
  }, [session, refreshSession]);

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
