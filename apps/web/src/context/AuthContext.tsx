import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { getSessionUser, signOut as apiSignOut } from '../api/auth';
import { ApiError, AUTH_EXPIRED_EVENT } from '../api/client';
import type { UserInfo } from '../api/types';

interface AuthContextValue {
  user: UserInfo | null;
  loading: boolean;
  sessionError: string | null;
  refreshUser: () => Promise<UserInfo | null>;
  setUser: (user: UserInfo | null) => void;
  logout: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, storeUser] = useState<UserInfo | null>(null);
  const [sessionError, setSessionError] = useState<string | null>(null);
  const generation = useRef(0);
  const [loading, setLoading] = useState(true);

  const setUser = useCallback((next: UserInfo | null) => {
    generation.current++;
    storeUser(next);
    setSessionError(null);
    setLoading(false);
  }, []);

  const refreshUser = useCallback(async () => {
    const request = ++generation.current;
    setLoading(true);
    setSessionError(null);
    try {
      const current = await getSessionUser();
      if (!current?.id) throw new Error('登录状态响应异常');
      if (request === generation.current) storeUser(current);
      return current;
    } catch (error) {
      if (request !== generation.current) return null;
      storeUser(null);
      if (!(error instanceof ApiError && [401, 403].includes(error.status))) {
        setSessionError('暂时无法验证登录状态，请检查网络或稍后重试。');
      }
      return null;
    } finally {
      if (request === generation.current) setLoading(false);
    }
  }, []);

  const logout = useCallback(async () => {
    try {
      await apiSignOut();
    } finally {
      setUser(null);
    }
  }, []);

  useEffect(() => {
    void refreshUser();
  }, [refreshUser]);

  useEffect(() => {
    const onExpired = () => {
      setUser(null);
    };
    window.addEventListener(AUTH_EXPIRED_EVENT, onExpired);
    return () => window.removeEventListener(AUTH_EXPIRED_EVENT, onExpired);
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading, sessionError, refreshUser, setUser, logout }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error('useAuth must be used inside AuthProvider');
  return ctx;
}
