import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import {
  ApiError,
  NetworkError,
  createApiClient,
  type TokenStorage,
} from '../src/lib/api-client.ts';

function createMemoryStorage(initial: Record<string, string> = {}): TokenStorage & {
  dump: () => Record<string, string>;
} {
  const map = new Map<string, string>(Object.entries(initial));
  return {
    async getItem(key) {
      return map.get(key) ?? null;
    },
    async setItem(key, value) {
      map.set(key, value);
    },
    async deleteItem(key) {
      map.delete(key);
    },
    dump() {
      return Object.fromEntries(map.entries());
    },
  };
}

describe('Mobile api-client refresh & session handling', () => {
  it('refreshes access token on 401, rotates refresh token in storage, and retries request', async () => {
    const storage = createMemoryStorage({
      mme_access_token: 'expired-access',
      mme_refresh_token: 'refresh-1',
    });

    const calls: Array<{ url: string; auth?: string; body?: string }> = [];
    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);
      calls.push({
        url,
        auth: headers.get('Authorization') ?? undefined,
        body: typeof init?.body === 'string' ? init.body : undefined,
      });

      if (url.endsWith('/users/me')) {
        if (headers.get('Authorization') === 'Bearer expired-access') {
          return new Response(JSON.stringify({ message: 'Unauthorized' }), {
            status: 401,
          });
        }
        return new Response(
          JSON.stringify({ user: { id: 'u1', email: 'a@b.com', name: 'A' } }),
          { status: 200 },
        );
      }

      if (url.endsWith('/auth/refresh')) {
        assert.equal(headers.get('x-client-platform'), 'mobile');
        return new Response(
          JSON.stringify({
            accessToken: 'fresh-access',
            refreshToken: 'refresh-2',
          }),
          { status: 200 },
        );
      }

      throw new Error(`Unexpected URL: ${url}`);
    };

    const client = createApiClient({
      baseUrl: 'https://api.example.com/api/v1',
      storage,
      fetchImpl: fetchMock,
    });

    const result = await client.apiFetch<{ user: { id: string } }>('/users/me');
    assert.equal(result.user.id, 'u1');
    assert.deepEqual(storage.dump(), {
      mme_access_token: 'fresh-access',
      mme_refresh_token: 'refresh-2',
    });
    assert.equal(calls.length, 3);
    assert.equal(calls[2]?.auth, 'Bearer fresh-access');
  });

  it('clears credentials and notifies listener when refresh fails with 401 (expired/revoked/reused)', async () => {
    const storage = createMemoryStorage({
      mme_access_token: 'expired-access',
      mme_refresh_token: 'revoked-refresh',
    });

    let invalidated = 0;
    const fetchMock: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/users/me')) {
        return new Response(JSON.stringify({ message: 'Unauthorized' }), {
          status: 401,
        });
      }
      if (url.endsWith('/auth/refresh')) {
        return new Response(
          JSON.stringify({ message: 'Refresh token reuse detected' }),
          { status: 401 },
        );
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const client = createApiClient({
      baseUrl: 'https://api.example.com/api/v1',
      storage,
      fetchImpl: fetchMock,
    });
    client.setOnSessionInvalidated(() => {
      invalidated += 1;
    });

    await assert.rejects(
      () => client.apiFetch('/users/me'),
      (err: unknown) => err instanceof ApiError && err.status === 401,
    );

    assert.equal(invalidated, 1);
    assert.deepEqual(storage.dump(), {});
  });

  it('deduplicates concurrent 401 responses with a single-flight refresh request', async () => {
    const storage = createMemoryStorage({
      mme_access_token: 'expired-access',
      mme_refresh_token: 'refresh-1',
    });

    let refreshCount = 0;
    const fetchMock: typeof fetch = async (input, init) => {
      const url = String(input);
      const headers = new Headers(init?.headers);

      if (url.endsWith('/auth/refresh')) {
        refreshCount += 1;
        await new Promise((r) => setTimeout(r, 20));
        return new Response(
          JSON.stringify({
            accessToken: 'fresh-access',
            refreshToken: 'refresh-2',
          }),
          { status: 200 },
        );
      }

      if (headers.get('Authorization') === 'Bearer expired-access') {
        return new Response(JSON.stringify({ message: 'Unauthorized' }), {
          status: 401,
        });
      }

      return new Response(JSON.stringify({ ok: url }), { status: 200 });
    };

    const client = createApiClient({
      baseUrl: 'https://api.example.com/api/v1',
      storage,
      fetchImpl: fetchMock,
    });

    const [r1, r2, r3] = await Promise.all([
      client.apiFetch<{ ok: string }>('/bookings'),
      client.apiFetch<{ ok: string }>('/tickets'),
      client.apiFetch<{ ok: string }>('/users/me'),
    ]);

    assert.equal(refreshCount, 1);
    assert.equal(r1.ok, 'https://api.example.com/api/v1/bookings');
    assert.equal(r2.ok, 'https://api.example.com/api/v1/tickets');
    assert.equal(r3.ok, 'https://api.example.com/api/v1/users/me');
  });

  it('preserves stored tokens during temporary network errors on refresh or API calls', async () => {
    const storage = createMemoryStorage({
      mme_access_token: 'expired-access',
      mme_refresh_token: 'valid-refresh',
    });

    let invalidated = 0;
    const fetchMock: typeof fetch = async (input) => {
      const url = String(input);
      if (url.endsWith('/users/me')) {
        return new Response(JSON.stringify({ message: 'Unauthorized' }), {
          status: 401,
        });
      }
      if (url.endsWith('/auth/refresh')) {
        throw new TypeError('Network request failed');
      }
      throw new Error(`Unexpected URL: ${url}`);
    };

    const client = createApiClient({
      baseUrl: 'https://api.example.com/api/v1',
      storage,
      fetchImpl: fetchMock,
    });
    client.setOnSessionInvalidated(() => {
      invalidated += 1;
    });

    await assert.rejects(
      () => client.apiFetch('/users/me'),
      (err: unknown) => err instanceof NetworkError,
    );

    assert.equal(invalidated, 0);
    assert.deepEqual(storage.dump(), {
      mme_access_token: 'expired-access',
      mme_refresh_token: 'valid-refresh',
    });
  });
});
