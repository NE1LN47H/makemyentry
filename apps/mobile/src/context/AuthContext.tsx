import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useState,
  type ReactNode,
} from 'react';
import {
  ApiError,
  MOBILE_PLATFORM_HEADER,
  apiFetch,
  clearSessionTokens,
  loadAccessToken,
  loadRefreshToken,
  saveSessionTokens,
  setOnSessionInvalidated,
  type AuthUser,
} from '../lib/api';

interface AuthContextValue {
  user: AuthUser | null;
  loading: boolean;
  login: (email: string, password: string) => Promise<AuthUser>;
  register: (name: string, email: string, password: string) => Promise<void>;
  logout: () => Promise<void>;
  refreshProfile: () => Promise<void>;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: ReactNode }) {
  const [user, setUser] = useState<AuthUser | null>(null);
  const [loading, setLoading] = useState(true);

  const refreshProfile = useCallback(async () => {
    try {
      const [accessToken, refreshToken] = await Promise.all([
        loadAccessToken(),
        loadRefreshToken(),
      ]);
      if (!accessToken && !refreshToken) {
        setUser(null);
        return;
      }
      const me = await apiFetch<{ user: AuthUser }>('/users/me');
      setUser(me.user);
    } catch (err) {
      if (err instanceof ApiError && (err.status === 401 || err.status === 403)) {
        await clearSessionTokens();
        setUser(null);
      }
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    setOnSessionInvalidated(() => setUser(null));
    void refreshProfile();
    return () => setOnSessionInvalidated(null);
  }, [refreshProfile]);

  const login = useCallback(async (email: string, password: string) => {
    const res = await apiFetch<{
      accessToken: string;
      refreshToken?: string;
      user: AuthUser;
    }>('/auth/login', {
      method: 'POST',
      auth: false,
      headers: MOBILE_PLATFORM_HEADER,
      body: JSON.stringify({ email, password }),
    });
    await saveSessionTokens({
      accessToken: res.accessToken,
      refreshToken: res.refreshToken ?? null,
    });
    setUser(res.user);
    return res.user;
  }, []);

  const register = useCallback(
    async (name: string, email: string, password: string) => {
      await apiFetch('/auth/register', {
        method: 'POST',
        auth: false,
        body: JSON.stringify({ name, email, password }),
      });
    },
    [],
  );

  const logout = useCallback(async () => {
    try {
      const refreshToken = await loadRefreshToken();
      await apiFetch('/auth/logout', {
        method: 'POST',
        headers: MOBILE_PLATFORM_HEADER,
        body: JSON.stringify(refreshToken ? { refreshToken } : {}),
      });
    } catch {
      // ignore network error during logout
    } finally {
      await clearSessionTokens();
      setUser(null);
    }
  }, []);

  return (
    <AuthContext.Provider
      value={{ user, loading, login, register, logout, refreshProfile }}
    >
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) {
    throw new Error('useAuth must be used within AuthProvider');
  }
  return ctx;
}
