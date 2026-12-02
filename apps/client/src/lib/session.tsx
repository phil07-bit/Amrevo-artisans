import { createContext, type ReactNode, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { setOnUnauthorized, setToken } from './api';
import { storage } from './storage';

interface Session { ready: boolean; token: string | null; signIn(token: string): Promise<void>; signOut(): Promise<void> }
const Ctx = createContext<Session | null>(null);
const KEY = 'amrevo.token';

export function SessionProvider({ children }: { children: ReactNode }) {
  const [token, setTok] = useState<string | null>(null);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    storage.get(KEY).then((t) => { setToken(t); setTok(t); }).finally(() => setReady(true));
  }, []);

  const signIn = useCallback(async (t: string) => { setToken(t); setTok(t); await storage.set(KEY, t); }, []);
  const signOut = useCallback(async () => { setToken(null); setTok(null); await storage.set(KEY, null); }, []);
  useEffect(() => setOnUnauthorized(() => { void signOut(); }), [signOut]);

  const v = useMemo(() => ({ ready, token, signIn, signOut }), [ready, token, signIn, signOut]);
  return <Ctx.Provider value={v}>{children}</Ctx.Provider>;
}

export function useSession(): Session {
  const s = useContext(Ctx);
  if (!s) throw new Error('useSession outside SessionProvider');
  return s;
}
