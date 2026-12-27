'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { Suspense, useEffect, useState } from 'react';
import {
  ArrowLeft,
  CheckCircle2,
  Clock,
  CreditCard,
  ShieldCheck,
} from 'lucide-react';
import { AppShell } from '../../../components/app-shell';
import { SkeletonBlock } from '../../../components/skeletons';
import { ApiError, apiFetch, formatInr, type BookingSummary } from '../../../lib/api';

declare global {
  interface Window {
    Razorpay?: new (options: Record<string, unknown>) => { open: () => void };
  }
}

interface BookingDetailResponse {
  booking: BookingSummary;
  items: Array<{
    id: string;
    ticketTypeId: string;
    ticketTypeName?: string;
    quantity: number;
    unitPriceInPaise: number;
    totalPriceInPaise: number;
  }>;
}

function CheckoutContent() {
  const { bookingId } = useParams<{ bookingId: string }>();
  const router = useRouter();

  const [detail, setDetail] = useState<BookingDetailResponse | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [secondsLeft, setSecondsLeft] = useState<number | null>(null);
  const [paying, setPaying] = useState(false);
  const [polling, setPolling] = useState(false);
  const [stubOrderId, setStubOrderId] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    void (async () => {
      try {
        const data = await apiFetch<BookingDetailResponse>(
          `/bookings/${bookingId}`,
        );
        if (!active) return;
        setDetail(data);
        if (data.booking.expiresAt) {
          const diff = Math.max(
            0,
            Math.floor(
              (new Date(data.booking.expiresAt).getTime() - Date.now()) / 1000,
            ),
          );
          setSecondsLeft(diff);
        }
      } catch (err) {
        if (active) {
          setError(
            err instanceof ApiError ? err.message : 'Unable to load booking',
          );
        }
      } finally {
        if (active) setLoading(false);
      }
    })();
    return () => {
      active = false;
    };
  }, [bookingId]);

  useEffect(() => {
    if (!detail || detail.booking.status !== 'pending' || !secondsLeft) {
      return;
    }
    const id = window.setInterval(() => {
      setSecondsLeft((s) => (s === null ? null : Math.max(0, s - 1)));
    }, 1000);
    return () => window.clearInterval(id);
  }, [detail, secondsLeft]);

  useEffect(() => {
    if (!polling) return;
    const id = window.setInterval(() => {
      void (async () => {
        try {
          const updated = await apiFetch<BookingDetailResponse>(
            `/bookings/${bookingId}`,
          );
          setDetail(updated);
          if (updated.booking.status === 'confirmed') {
            setPolling(false);
            router.push('/tickets');
          }
        } catch {
          // keep polling until confirmed or expired
        }
      })();
    }, 2500);
    return () => window.clearInterval(id);
  }, [polling, bookingId, router]);

  async function loadRazorpayScript(): Promise<boolean> {
    if (window.Razorpay) return true;
    return new Promise((resolve) => {
      const script = document.createElement('script');
      script.src = 'https://checkout.razorpay.com/v1/checkout.js';
      script.onload = () => resolve(true);
      script.onerror = () => resolve(false);
      document.body.appendChild(script);
    });
  }

  async function handlePayNow() {
    if (!detail) return;
    setPaying(true);
    setError(null);
    try {
      const order = await apiFetch<{
        providerOrderId: string;
        amountInPaise: number;
        currency: string;
        keyId: string;
      }>('/payments/orders', {
        method: 'POST',
        body: JSON.stringify({ bookingId: detail.booking.id }),
      });

      if (order.keyId === 'rzp_test_stub') {
        setStubOrderId(order.providerOrderId);
        setPolling(true);
        return;
      }

      const loaded = await loadRazorpayScript();
      if (!loaded || !window.Razorpay) {
        setError('Unable to load Razorpay checkout widget.');
        return;
      }

      const rzp = new window.Razorpay({
        key: order.keyId,
        amount: order.amountInPaise,
        currency: order.currency,
        order_id: order.providerOrderId,
        name: 'MakeMyEntry',
        description: `Booking ${detail.booking.bookingReference}`,
        handler: () => {
          setPolling(true);
        },
      });
      rzp.open();
    } catch (err) {
      setError(
        err instanceof ApiError ? err.message : 'Unable to start payment',
      );
    } finally {
      setPaying(false);
    }
  }

  async function handleSimulateMockPayment() {
    if (!detail) return;
    setPaying(true);
    setError(null);
    try {
      await apiFetch('/payments/orders/mock-confirm', {
        method: 'POST',
        body: JSON.stringify({ bookingId: detail.booking.id }),
      });
      const updated = await apiFetch<BookingDetailResponse>(
        `/bookings/${bookingId}`,
      );
      setDetail(updated);
      setPolling(false);
      router.push('/tickets');
    } catch (err) {
      setError(
        err instanceof ApiError
          ? err.message
          : 'Unable to confirm mock payment',
      );
    } finally {
      setPaying(false);
    }
  }

  const safeSeconds = secondsLeft ?? 0;
  const mm = String(Math.floor(safeSeconds / 60)).padStart(2, '0');
  const ss = String(safeSeconds % 60).padStart(2, '0');

  return (
    <AppShell>
      <div className="max-w-xl mx-auto px-4 pt-6 md:pt-10">
        <div className="flex items-center gap-3 mb-6">
          <Link
            href="/bookings"
            className="w-10 h-10 rounded-full bg-surface border border-line flex items-center justify-center"
          >
            <ArrowLeft className="w-4 h-4" />
          </Link>
          <span className="text-sm font-semibold text-ink-muted">
            Checkout & Reservation Hold
          </span>
        </div>

        {loading ? (
          <div className="bg-surface rounded-3xl border border-line p-6 sm:p-7 space-y-5">
            <div className="flex items-center justify-between">
              <div className="space-y-2">
                <SkeletonBlock className="h-3 w-28" />
                <SkeletonBlock className="h-6 w-48" />
              </div>
              <SkeletonBlock className="h-7 w-16 rounded-full" />
            </div>
            <div className="rounded-2xl bg-canvas/70 border border-line p-4 space-y-3">
              <SkeletonBlock className="h-4 w-full" />
              <SkeletonBlock className="h-5 w-1/2" />
            </div>
            <SkeletonBlock className="h-12 w-full rounded-full" />
          </div>
        ) : !detail ? (
          <div className="bg-surface rounded-3xl border border-line p-7 text-center">
            <p className="text-sm text-red-700 mb-3">
              {error ?? 'Booking not found'}
            </p>
            <Link href="/" className="text-sm font-semibold underline">
              Back to Events
            </Link>
          </div>
        ) : (
          <div className="bg-surface rounded-3xl border border-line p-6 sm:p-7 shadow-sm space-y-5">
            <div className="flex items-center justify-between">
              <div>
                <p className="text-xs font-mono text-ink-muted">
                  {detail.booking.bookingReference}
                </p>
                <h1 className="text-xl font-bold mt-0.5">
                  {detail.booking.eventTitle ?? 'Complete Your Booking'}
                </h1>
              </div>

              {detail.booking.status === 'pending' && (
                <div className="px-3.5 py-1.5 rounded-full bg-obsidian text-mint text-xs font-bold tabular-nums flex items-center gap-1.5">
                  <Clock className="w-3.5 h-3.5" />
                  {mm}:{ss}
                </div>
              )}
            </div>

            {error && (
              <div className="rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700 dark:bg-red-950/60 dark:border-red-900 dark:text-red-200">
                {error}
              </div>
            )}

            <div className="rounded-2xl bg-canvas/70 border border-line p-4 space-y-2.5">
              {detail.items.map((item) => (
                <div
                  key={item.id}
                  className="flex items-center justify-between text-sm"
                >
                  <span className="text-ink-muted">
                    {item.ticketTypeName ?? 'Pass'} × {item.quantity}
                  </span>
                  <span className="font-semibold tabular-nums">
                    {formatInr(item.totalPriceInPaise)}
                  </span>
                </div>
              ))}
              <div className="pt-2.5 border-t border-line flex items-center justify-between font-bold text-base">
                <span>Total</span>
                <span className="tabular-nums">
                  {formatInr(detail.booking.totalInPaise)}
                </span>
              </div>
            </div>

            {detail.booking.status === 'confirmed' ? (
              <div className="rounded-2xl bg-surface-muted p-4 flex items-center justify-between">
                <div className="flex items-center gap-2.5 text-sm font-semibold">
                  <CheckCircle2 className="w-5 h-5 text-mint" />
                  Booking Confirmed!
                </div>
                <Link
                  href="/tickets"
                  className="rounded-full bg-mint text-[#0D1510] font-semibold px-4 py-2 text-xs"
                >
                  Open Wallet
                </Link>
              </div>
            ) : detail.booking.status !== 'pending' ||
              (Boolean(detail.booking.expiresAt) && secondsLeft === 0) ? (
              <div className="rounded-2xl bg-red-50 border border-red-200 p-4 text-sm text-red-800 dark:bg-red-950/60 dark:border-red-900 dark:text-red-200">
                This reservation has {detail.booking.status === 'pending' ? 'expired' : detail.booking.status}. Please select tickets again.
              </div>
            ) : (
              <div className="space-y-3">
                {polling && (
                  <div className="rounded-2xl bg-surface-muted p-4 text-xs text-ink-muted space-y-3">
                    <p>
                      {stubOrderId
                        ? `Stub order ${stubOrderId} created (Mock Test Mode).`
                        : 'Confirming payment with server webhook...'}
                    </p>
                    {stubOrderId && (
                      <button
                        type="button"
                        disabled={paying}
                        onClick={() => void handleSimulateMockPayment()}
                        className="w-full rounded-full bg-obsidian text-mint hover:opacity-90 font-semibold py-2.5 px-4 text-xs transition-opacity disabled:opacity-60"
                      >
                        {paying
                          ? 'Confirming Mock Payment...'
                          : 'Simulate Mock Payment Success'}
                      </button>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  disabled={paying}
                  onClick={() => void handlePayNow()}
                  className="w-full rounded-full bg-mint hover:bg-mint-hover text-[#0D1510] font-semibold py-3.5 px-5 text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
                >
                  <CreditCard className="w-4 h-4" />
                  <span>
                    {paying
                      ? 'Preparing Order...'
                      : `Pay ${formatInr(detail.booking.totalInPaise)}`}
                  </span>
                </button>
                <p className="text-[11px] text-center text-ink-muted flex items-center justify-center gap-1.5">
                  <ShieldCheck className="w-3.5 h-3.5" />
                  Verified server-side via Razorpay webhook before ticket issuance
                </p>
              </div>
            )}
          </div>
        )}
      </div>
    </AppShell>
  );
}

export default function CheckoutPage() {
  return (
    <Suspense
      fallback={
        <AppShell>
          <div className="max-w-xl mx-auto px-4 pt-10">
            <div className="bg-surface rounded-3xl border border-line p-6 space-y-4">
              <SkeletonBlock className="h-6 w-44" />
              <SkeletonBlock className="h-24 w-full rounded-2xl" />
              <SkeletonBlock className="h-11 w-full rounded-full" />
            </div>
          </div>
        </AppShell>
      }
    >
      <CheckoutContent />
    </Suspense>
  );
}
