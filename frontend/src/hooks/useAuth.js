import { useCallback, useEffect, useState } from 'react';
import { api } from '../lib/api.js';

const STORAGE_KEY = 'krikbuzz.auth';

export function useAuth() {
  const [auth, setAuth] = useState(() => {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch {
      return null;
    }
  });

  useEffect(() => {
    try {
      if (auth) localStorage.setItem(STORAGE_KEY, JSON.stringify(auth));
      else localStorage.removeItem(STORAGE_KEY);
    } catch {
      // storage unavailable; session still works in-memory for this tab
    }
  }, [auth]);

  const login = useCallback(async (email, password) => {
    const res = await api.login(email, password);
    setAuth(res);
    return res;
  }, []);

  const signup = useCallback(async (email, password, name) => {
    const res = await api.signup(email, password, name);
    setAuth(res);
    return res;
  }, []);

  const logout = useCallback(() => setAuth(null), []);

  return { token: auth?.token ?? null, user: auth?.user ?? null, login, signup, logout };
}
