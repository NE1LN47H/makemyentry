import { Platform } from 'react-native';
import * as SecureStore from 'expo-secure-store';
import {
  ApiError,
  MOBILE_PLATFORM_HEADER,
  NetworkError,
  createApiClient,
  type RefreshResult,
  type TokenStorage,
} from './api-client';

export const API_BASE_URL =
  process.env.EXPO_PUBLIC_API_URL ??
  (Platform.OS === 'android'
    ? 'http://10.0.2.2:4000/api/v1'
    : 'http://localhost:4000/api/v1');

const secureStoreAdapter: TokenStorage = {
  getItem: (key) => SecureStore.getItemAsync(key),
  setItem: (key, value) => SecureStore.setItemAsync(key, value),
  deleteItem: (key) => SecureStore.deleteItemAsync(key),
};

const client = createApiClient({
  baseUrl: API_BASE_URL,
  storage: secureStoreAdapter,
});

export {
  ApiError,
  MOBILE_PLATFORM_HEADER,
  NetworkError,
  type RefreshResult,
};

export const {
  apiFetch,
  saveAccessToken,
  loadAccessToken,
  saveRefreshToken,
  loadRefreshToken,
  saveSessionTokens,
  clearSessionTokens,
  refreshAccessToken,
  setOnSessionInvalidated,
} = client;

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
