import { createHash } from 'node:crypto';

export const REFRESH_COOKIE_NAME = 'mme_refresh_token';
export const REFRESH_COOKIE_PATH = '/api/v1/auth';
export const DEFAULT_JWT_ISSUER = 'makemyentry';
export const DEFAULT_JWT_AUDIENCE = 'makemyentry-api';
export const DEFAULT_ACCESS_TTL_SECONDS = 900;
export const DEFAULT_REFRESH_TTL_DAYS = 30;

export function hashOpaqueToken(token: string): string {
  return createHash('sha256').update(token).digest('hex');
}
