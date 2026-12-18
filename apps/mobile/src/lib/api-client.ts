export interface TokenStorage {
  getItem(key: string): Promise<string | null>;
  setItem(key: string, value: string): Promise<void>;
  deleteItem(key: string): Promise<void>;
}

export class ApiError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
  }
}

export class NetworkError extends Error {
  constructor(message = 'Network request failed') {
    super(message);
    this.name = 'NetworkError';
  }
}

export type RefreshResult =
  | { status: 'refreshed'; accessToken: string }
  | { status: 'invalid' }
  | { status: 'network_error' };

export interface ApiClientConfig {
  baseUrl: string;
  storage: TokenStorage;
  fetchImpl?: typeof fetch;
}

const ACCESS_TOKEN_KEY = 'mme_access_token';
const REFRESH_TOKEN_KEY = 'mme_refresh_token';
export const MOBILE_PLATFORM_HEADER = { 'x-client-platform': 'mobile' } as const;

export function createApiClient(config: ApiClientConfig) {
  const fetchFn = config.fetchImpl ?? fetch;

  let inMemoryAccessToken: string | null = null;
  let inMemoryRefreshToken: string | null = null;
  let refreshPromise: Promise<RefreshResult> | null = null;
  let onSessionInvalidated: (() => void) | null = null;

  function setOnSessionInvalidated(listener: (() => void) | null): void {
    onSessionInvalidated = listener;
  }

  async function saveAccessToken(token: string | null): Promise<void> {
    inMemoryAccessToken = token;
    try {
      if (token) {
        await config.storage.setItem(ACCESS_TOKEN_KEY, token);
      } else {
        await config.storage.deleteItem(ACCESS_TOKEN_KEY);
      }
    } catch {
      // ignore secure-store errors on unsupported targets
    }
  }

  async function loadAccessToken(): Promise<string | null> {
    if (inMemoryAccessToken) return inMemoryAccessToken;
    try {
      const stored = await config.storage.getItem(ACCESS_TOKEN_KEY);
      inMemoryAccessToken = stored;
      return stored;
    } catch {
      return null;
    }
  }

  async function saveRefreshToken(token: string | null): Promise<void> {
    inMemoryRefreshToken = token;
    try {
      if (token) {
        await config.storage.setItem(REFRESH_TOKEN_KEY, token);
      } else {
        await config.storage.deleteItem(REFRESH_TOKEN_KEY);
      }
    } catch {
      // ignore secure-store errors on unsupported targets
    }
  }

  async function loadRefreshToken(): Promise<string | null> {
    if (inMemoryRefreshToken) return inMemoryRefreshToken;
    try {
      const stored = await config.storage.getItem(REFRESH_TOKEN_KEY);
      inMemoryRefreshToken = stored;
      return stored;
    } catch {
      return null;
    }
  }

  async function saveSessionTokens(tokens: {
    accessToken: string | null;
    refreshToken?: string | null;
  }): Promise<void> {
    await saveAccessToken(tokens.accessToken);
    if (tokens.refreshToken !== undefined) {
      await saveRefreshToken(tokens.refreshToken);
    }
  }

  async function clearSessionTokens(): Promise<void> {
    await Promise.all([saveAccessToken(null), saveRefreshToken(null)]);
  }

  async function invalidateSession(): Promise<void> {
    await clearSessionTokens();
    onSessionInvalidated?.();
  }

  async function refreshAccessToken(): Promise<RefreshResult> {
    if (refreshPromise) return refreshPromise;

    refreshPromise = (async (): Promise<RefreshResult> => {
      const refreshToken = await loadRefreshToken();
      if (!refreshToken) {
        await invalidateSession();
        return { status: 'invalid' };
      }

      try {
        const res = await fetchFn(`${config.baseUrl}/auth/refresh`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            ...MOBILE_PLATFORM_HEADER,
          },
          body: JSON.stringify({ refreshToken }),
        });

        if (res.status === 401 || res.status === 403) {
          await invalidateSession();
          return { status: 'invalid' };
        }

        if (!res.ok) {
          return { status: 'network_error' };
        }

        const data = (await res.json()) as {
          accessToken?: string;
          refreshToken?: string;
        };
        if (!data.accessToken) {
          await invalidateSession();
          return { status: 'invalid' };
        }

        await saveSessionTokens({
          accessToken: data.accessToken,
          refreshToken: data.refreshToken ?? refreshToken,
        });

        return { status: 'refreshed', accessToken: data.accessToken };
      } catch {
        return { status: 'network_error' };
      } finally {
        refreshPromise = null;
      }
    })();

    return refreshPromise;
  }

  async function apiFetch<T>(
    path: string,
    options: RequestInit & { auth?: boolean; retryOn401?: boolean } = {},
  ): Promise<T> {
    const { auth = true, retryOn401 = true, headers, ...init } = options;
    const reqHeaders = new Headers(headers);
    if (!reqHeaders.has('Content-Type') && init.body) {
      reqHeaders.set('Content-Type', 'application/json');
    }
    if (auth) {
      const token = await loadAccessToken();
      if (token) {
        reqHeaders.set('Authorization', `Bearer ${token}`);
      }
    }

    let res: Response;
    try {
      res = await fetchFn(`${config.baseUrl}${path}`, {
        ...init,
        headers: reqHeaders,
      });
    } catch (err) {
      throw new NetworkError(
        err instanceof Error ? err.message : 'Network request failed',
      );
    }

    if (res.status === 401 && auth && retryOn401) {
      const refreshResult = await refreshAccessToken();
      if (refreshResult.status === 'refreshed') {
        return apiFetch<T>(path, { ...options, retryOn401: false });
      }
      if (refreshResult.status === 'network_error') {
        throw new NetworkError('Unable to refresh session due to network error');
      }
    }

    if (!res.ok) {
      let message = `Request failed (${res.status})`;
      try {
        const errBody = (await res.json()) as { message?: string | string[] };
        if (Array.isArray(errBody.message)) {
          message = errBody.message.join(', ');
        } else if (typeof errBody.message === 'string') {
          message = errBody.message;
        }
      } catch {
        // ignore non-JSON error bodies
      }
      throw new ApiError(res.status, message);
    }

    if (res.status === 204) {
      return undefined as T;
    }

    return (await res.json()) as T;
  }

  return {
    apiFetch,
    saveAccessToken,
    loadAccessToken,
    saveRefreshToken,
    loadRefreshToken,
    saveSessionTokens,
    clearSessionTokens,
    refreshAccessToken,
    setOnSessionInvalidated,
  };
}
