import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';

export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL ??
  (Platform.OS === 'android'
    ? 'http://10.0.2.2:4000/api/v1'
    : 'http://localhost:4000/api/v1');

const ACCESS_TOKEN_KEY = 'mme_access_token';
let inMemoryToken: string | null = null;

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export async function saveAccessToken(token: string | null): Promise<void> {
  inMemoryToken = token;
  try {
    if (token) {
      await SecureStore.setItemAsync(ACCESS_TOKEN_KEY, token);
    } else {
      await SecureStore.deleteItemAsync(ACCESS_TOKEN_KEY);
    }
  } catch {
    // ignore secure-store errors on unsupported targets
  }
}

export async function loadAccessToken(): Promise<string | null> {
  if (inMemoryToken) return inMemoryToken;
  try {
    const stored = await SecureStore.getItemAsync(ACCESS_TOKEN_KEY);
    inMemoryToken = stored;
    return stored;
  } catch {
    return null;
  }
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { auth?: boolean } = {},
): Promise<T> {
  const { auth = true, headers, ...init } = options;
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

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: reqHeaders,
  });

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

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  emailVerifiedAt?: string | null;
}

export interface PublicEvent {
  id: string;
  title: string;
  slug: string;
  summary: string | null;
  description?: string | null;
  coverImageUrl: string | null;
  format: 'in_person' | 'online' | 'hybrid';
  timezone: string;
  startsAt: string;
  endsAt: string;
  organizer?: { id: string; name: string; slug: string };
  venue?: {
    id: string;
    name: string;
    city: string | null;
    addressLine1?: string | null;
  } | null;
}

export interface TicketTypeItem {
  id: string;
  name: string;
  description: string | null;
  priceInPaise: number;
  quantity: number;
  quantityReserved: number;
  quantitySold: number;
  minPerOrder: number;
  maxPerOrder: number;
}

export interface BookingSummary {
  id: string;
  bookingReference: string;
  eventId: string;
  eventTitle?: string;
  eventStartsAt?: string;
  eventTimezone?: string;
  status: 'pending' | 'confirmed' | 'cancelled' | 'expired' | 'refunded';
  totalInPaise: number;
  expiresAt: string | null;
  createdAt: string;
}

export interface WalletTicket {
  id: string;
  ticketCode: string;
  qrToken: string;
  status: 'valid' | 'used' | 'cancelled';
  bookingReference: string;
  eventTitle: string;
  eventStartsAt: string;
  eventEndsAt: string;
  eventTimezone: string;
  eventFormat: string;
  venueName: string | null;
  venueCity: string | null;
  ticketTypeName: string;
}

export function formatInr(paise: number): string {
  if (paise === 0) return 'Free';
  const rupees = paise / 100;
  return `₹${rupees % 1 === 0 ? rupees.toFixed(0) : rupees.toFixed(2)}`;
}

export function formatEventTime(iso: string, timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      hour: 'numeric',
      minute: '2-digit',
      hour12: true,
      timeZone: timeZone || 'Asia/Kolkata',
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleTimeString();
  }
}

export function formatEventDate(iso: string, timeZone?: string): string {
  try {
    return new Intl.DateTimeFormat('en-IN', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      timeZone: timeZone || 'Asia/Kolkata',
    }).format(new Date(iso));
  } catch {
    return new Date(iso).toLocaleDateString();
  }
}

export function formatDuration(startIso: string, endIso: string): string {
  const diffMs = new Date(endIso).getTime() - new Date(startIso).getTime();
  if (!Number.isFinite(diffMs) || diffMs <= 0) return 'Live';
  const totalMinutes = Math.round(diffMs / 60_000);
  const hours = Math.floor(totalMinutes / 60);
  const mins = totalMinutes % 60;
  if (hours === 0) return `${mins}m`;
  if (mins === 0) return `${hours}h`;
  return `${hours}h ${mins}m`;
}
