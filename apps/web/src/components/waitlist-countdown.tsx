'use client';

import { useEffect, useRef, useState } from 'react';

export function getSecondsRemaining(
  expiresAtIso: string | null,
  nowMs: number,
): number {
  if (!expiresAtIso) return 0;
  const target = new Date(expiresAtIso).getTime();
  if (!Number.isFinite(target)) return 0;
  return Math.max(0, Math.floor((target - nowMs) / 1000));
}

export function formatCountdownMmSs(seconds: number): string {
  const safe = Math.max(0, Math.floor(seconds));
  const mm = String(Math.floor(safe / 60)).padStart(2, '0');
  const ss = String(safe % 60).padStart(2, '0');
  return `${mm}:${ss}`;
}

export function useWaitlistCountdown(
  expiresAtIso: string | null,
  onExpire?: () => void,
): number {
  const [nowMs, setNowMs] = useState<number>(() => Date.now());
  const expiredFiredRef = useRef<string | null>(null);

  useEffect(() => {
    if (!expiresAtIso) return;

    const timer = window.setInterval(() => {
      const tick = Date.now();
      setNowMs(tick);
      if (
        getSecondsRemaining(expiresAtIso, tick) === 0 &&
        expiredFiredRef.current !== expiresAtIso
      ) {
        expiredFiredRef.current = expiresAtIso;
        onExpire?.();
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [expiresAtIso, onExpire]);

  return getSecondsRemaining(expiresAtIso, nowMs);
}
