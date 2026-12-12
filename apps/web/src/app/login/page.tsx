'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useState, type FormEvent } from 'react';
import { ArrowRight, Lock, Mail } from 'lucide-react';
import { ThemeToggle } from '../../components/app-shell';
import { useAuth } from '../../components/auth-provider';
import { ApiError } from '../../lib/api';

export default function LoginPage() {
  const router = useRouter();
  const { login } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [submitting, setSubmitting] = useState(false);

  async function handleSubmit(e: FormEvent) {
    e.preventDefault();
    setError(null);
    setSubmitting(true);
    try {
      await login(email, password);
      router.push('/');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Unable to sign in');
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <div className="min-h-screen flex items-center justify-center p-4">
      <div className="w-full max-w-md bg-surface rounded-3xl border border-line p-7 shadow-sm">
        <div className="flex items-center justify-between mb-6">
          <Link href="/" className="inline-flex items-center gap-2">
            <span className="w-8 h-8 rounded-xl bg-[#0D1510] text-mint flex items-center justify-center font-bold text-sm border border-white/15">
              M
            </span>
            <span className="font-semibold text-lg tracking-tight">
              MakeMyEntry
            </span>
          </Link>
          <ThemeToggle />
        </div>

        <h1 className="text-2xl font-bold tracking-tight mb-1">
          Welcome back
        </h1>
        <p className="text-sm text-ink-muted mb-6">
          Sign in to access your QR tickets, bookings, and organizer tools.
        </p>

        {error && (
          <div className="mb-4 rounded-2xl bg-red-50 border border-red-200 px-4 py-3 text-sm text-red-700">
            {error}
          </div>
        )}

        <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-ink-muted mb-1.5">
              Email
            </label>
            <div className="relative">
              <Mail className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="email"
                required
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="you@example.com"
                className="w-full rounded-2xl border border-line bg-canvas/50 pl-10 pr-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-obsidian"
              />
            </div>
          </div>

          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="block text-xs font-semibold uppercase tracking-wider text-ink-muted">
                Password
              </label>
              <Link
                href="/forgot-password"
                className="text-xs font-medium text-ink-muted hover:text-ink"
              >
                Forgot password?
              </Link>
            </div>
            <div className="relative">
              <Lock className="w-4 h-4 text-ink-muted absolute left-3.5 top-1/2 -translate-y-1/2" />
              <input
                type="password"
                required
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="••••••••"
                className="w-full rounded-2xl border border-line bg-canvas/50 pl-10 pr-4 py-3 text-sm focus:outline-none focus:ring-2 focus:ring-obsidian"
              />
            </div>
          </div>

          <button
            type="submit"
            disabled={submitting}
            className="w-full rounded-full bg-mint hover:bg-mint-hover text-[#0D1510] font-semibold py-3.5 px-5 text-sm flex items-center justify-center gap-2 transition-colors disabled:opacity-60"
          >
            <span>{submitting ? 'Signing in...' : 'Sign In'}</span>
            <ArrowRight className="w-4 h-4" />
          </button>
        </form>

        <p className="mt-6 text-center text-sm text-ink-muted">
          New to MakeMyEntry?{' '}
          <Link href="/register" className="font-semibold text-ink underline">
            Create an account
          </Link>
        </p>
      </div>
    </div>
  );
}
