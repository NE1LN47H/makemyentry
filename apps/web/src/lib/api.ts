export const API_BASE_URL =
  process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1';

export class ApiError extends Error {
  constructor(
    public readonly status: number,
    message: string,
    public readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiError';
  }
}

export interface AuthUser {
  id: string;
  email: string;
  name: string;
  emailVerifiedAt?: string | null;
}

export interface PublicEvent {
  id: string;
  organizerId?: string;
  organizerName?: string;
  organizer?: { id: string; name: string; slug: string; logoUrl?: string | null };
  title: string;
  slug: string;
  summary: string | null;
  description?: string | null;
  coverImageUrl: string | null;
  format: 'in_person' | 'online' | 'hybrid';
  visibility?: 'public' | 'private';
  status?: string;
  timezone: string;
  startsAt: string;
  endsAt: string;
  venueId?: string | null;
  venueName?: string | null;
  venueCity?: string | null;
  venueAddressLine1?: string | null;
  venue?: {
    id: string;
    name: string;
    city: string | null;
    state?: string | null;
    addressLine1?: string | null;
  } | null;
  onlineUrl?: string | null;
}

export interface TicketTypeItem {
  id: string;
  eventId: string;
  name: string;
  description: string | null;
  priceInPaise: number;
  currency: string;
  quantity: number;
  quantityReserved: number;
  quantitySold: number;
  minPerOrder: number;
  maxPerOrder: number;
  salesStartAt: string | null;
  salesEndAt: string | null;
  available?: number;
  status?: 'active' | 'paused' | 'sold_out';
}

export type WaitlistStatus =
  | 'waiting'
  | 'offered'
  | 'claimed'
  | 'expired'
  | 'cancelled';

export interface WaitlistEntry {
  id: string;
  event: {
    id: string;
    title: string;
    slug: string;
    coverImageUrl: string | null;
    startsAt: string;
    endsAt: string;
    timezone: string;
    status: string;
  };
  ticketType: {
    id: string;
    name: string;
    priceInPaise: number;
    status: string;
  };
  quantity: number;
  status: WaitlistStatus;
  queuePosition: number | null;
  offerExpiresAt: string | null;
  offeredBookingId: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface BookingSummary {
  id: string;
  bookingReference: string;
  eventId: string;
  eventTitle?: string;
  eventStartsAt?: string;
  eventEndsAt?: string;
  eventTimezone?: string;
  status: 'pending' | 'confirmed' | 'cancelled' | 'expired' | 'refunded';
  subtotalInPaise: number;
  totalInPaise: number;
  currency: string;
  expiresAt: string | null;
  createdAt: string;
}

export interface WalletTicket {
  id: string;
  ticketCode: string;
  qrToken: string;
  status: 'valid' | 'used' | 'cancelled';
  checkedInAt: string | null;
  createdAt: string;
  bookingId: string;
  bookingReference: string;
  eventId: string;
  eventTitle: string;
  eventSlug: string;
  eventStartsAt: string;
  eventEndsAt: string;
  eventTimezone: string;
  eventFormat: string;
  venueName: string | null;
  venueAddressLine1?: string | null;
  venueCity: string | null;
  ticketTypeId: string;
  ticketTypeName: string;
  priceInPaise: number;
}

export interface OrganizerSummary {
  id: string;
  name: string;
  slug: string;
  description: string | null;
  approvalStatus: 'pending' | 'approved' | 'rejected';
  role?: string;
}

let accessTokenMemory: string | null = null;
let refreshPromise: Promise<string | null> | null = null;

export function setAccessToken(token: string | null) {
  accessTokenMemory = token;
}

export function getAccessToken(): string | null {
  return accessTokenMemory;
}

async function refreshAccessToken(): Promise<string | null> {
  if (refreshPromise) return refreshPromise;

  refreshPromise = (async () => {
    try {
      const res = await fetch(`${API_BASE_URL}/auth/refresh`, {
        method: 'POST',
        credentials: 'include',
      });
      if (!res.ok) {
        setAccessToken(null);
        return null;
      }
      const data = (await res.json()) as { accessToken?: string };
      const token = data.accessToken ?? null;
      setAccessToken(token);
      return token;
    } catch {
      setAccessToken(null);
      return null;
    } finally {
      refreshPromise = null;
    }
  })();

  return refreshPromise;
}

export async function apiFetch<T>(
  path: string,
  options: RequestInit & { auth?: boolean; retryOn401?: boolean } = {},
): Promise<T> {
  const { auth = true, retryOn401 = true, headers, ...init } = options;
  const reqHeaders = new Headers(headers);
  if (!reqHeaders.has('Content-Type') && init.body) {
    reqHeaders.set('Content-Type', 'application/json');
  }
  if (auth && accessTokenMemory) {
    reqHeaders.set('Authorization', `Bearer ${accessTokenMemory}`);
  }

  const response = await fetch(`${API_BASE_URL}${path}`, {
    ...init,
    headers: reqHeaders,
    credentials: 'include',
  });

  if (response.status === 401 && auth && retryOn401) {
    const refreshed = await refreshAccessToken();
    if (refreshed) {
      return apiFetch<T>(path, { ...options, retryOn401: false });
    }
  }

  if (!response.ok) {
    let message = `Request failed (${response.status})`;
    let details: unknown;
    try {
      const errBody = (await response.json()) as {
        message?: string | string[];
      };
      details = errBody;
      if (Array.isArray(errBody.message)) {
        message = errBody.message.join(', ');
      } else if (typeof errBody.message === 'string') {
        message = errBody.message;
      }
    } catch {
      // ignore non-JSON error bodies
    }
    throw new ApiError(response.status, message, details);
  }

  if (response.status === 204) {
    return undefined as T;
  }

  return (await response.json()) as T;
}

export function formatInr(paise: number): string {
  if (paise === 0) return 'Free';
  const rupees = paise / 100;
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    maximumFractionDigits: rupees % 1 === 0 ? 0 : 2,
  }).format(rupees);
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
