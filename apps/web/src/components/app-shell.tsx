'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import {
  Briefcase,
  CalendarCheck,
  Compass,
  LogOut,
  Moon,
  Sun,
  Ticket,
  User,
} from 'lucide-react';
import { Suspense, type ReactNode } from 'react';
import { useAuth } from './auth-provider';
import { useTheme } from './theme-provider';

interface AppShellProps {
  children: ReactNode;
  dark?: boolean;
  hideBottomNav?: boolean;
}

const NAV_ITEMS = [
  { href: '/', label: 'Discover', icon: Compass },
  { href: '/bookings', label: 'Bookings', icon: CalendarCheck },
  { href: '/tickets', label: 'Tickets', icon: Ticket },
  { href: '/dashboard', label: 'Organizer', icon: Briefcase },
];

export function ThemeToggle({ darkSurface = false }: { darkSurface?: boolean }) {
  const { theme, toggleTheme } = useTheme();
  return (
    <button
      type="button"
      onClick={toggleTheme}
      aria-label={theme === 'dark' ? 'Switch to light theme' : 'Switch to dark theme'}
      title={theme === 'dark' ? 'Light mode' : 'Dark mode'}
      className={`p-2 rounded-full transition-colors ${
        darkSurface
          ? 'bg-white/10 hover:bg-white/20 text-white'
          : 'bg-surface border border-line hover:bg-surface-muted text-ink'
      }`}
    >
      {theme === 'dark' ? (
        <Sun className="w-4 h-4 text-mint" />
      ) : (
        <Moon className="w-4 h-4" />
      )}
    </button>
  );
}

function DesktopNavLinks({ dark }: { dark: boolean }) {
  const pathname = usePathname();
  return (
    <nav className="flex items-center gap-1.5">
      {NAV_ITEMS.map((item) => {
        const active =
          item.href === '/'
            ? pathname === '/'
            : pathname.startsWith(item.href);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={`px-4 py-2 rounded-full text-sm font-medium transition-colors ${
              active
                ? dark
                  ? 'bg-mint text-[#0D1510]'
                  : 'bg-ink text-canvas'
                : dark
                  ? 'text-white/75 hover:text-white hover:bg-white/10'
                  : 'text-ink-muted hover:text-ink hover:bg-surface-muted'
            }`}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}

function MobileBottomNav({ dark }: { dark: boolean }) {
  const pathname = usePathname();
  return (
    <nav
      aria-label="Mobile Navigation"
      className={`md:hidden fixed bottom-0 inset-x-0 z-30 border-t backdrop-blur-lg print:hidden ${
        dark
          ? 'bg-[#0D1510]/95 border-white/10 text-white'
          : 'bg-surface/95 border-line text-ink'
      }`}
    >
      <div className="max-w-md mx-auto grid grid-cols-4 h-16 px-2">
        {NAV_ITEMS.map((item) => {
          const Icon = item.icon;
          const active =
            item.href === '/'
              ? pathname === '/'
              : pathname.startsWith(item.href);
          return (
            <Link
              key={item.href}
              href={item.href}
              className={`flex flex-col items-center justify-center gap-1 text-[11px] font-medium transition-colors ${
                active
                  ? dark
                    ? 'text-mint'
                    : 'text-ink'
                  : dark
                    ? 'text-white/55'
                    : 'text-ink-muted'
              }`}
            >
              <Icon className="w-5 h-5" />
              <span>{item.label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}

export function AppShell({
  children,
  dark = false,
  hideBottomNav = false,
}: AppShellProps) {
  const { user, logout } = useAuth();

  return (
    <div
      className={
        dark
          ? 'min-h-screen bg-[#0D1510] text-white flex flex-col'
          : 'min-h-screen text-ink flex flex-col'
      }
    >
      {/* Desktop Top Navigation */}
      <header
        className={`hidden md:block sticky top-0 z-30 border-b backdrop-blur-md print:hidden ${
          dark
            ? 'bg-[#0D1510]/90 border-white/10 text-white'
            : 'bg-canvas/85 border-line text-ink'
        }`}
      >
        <div className="max-w-6xl mx-auto px-6 h-16 flex items-center justify-between gap-6">
          <Link href="/" className="flex items-center gap-2.5">
            <span className="w-8 h-8 rounded-xl bg-[#0D1510] text-mint flex items-center justify-center font-bold text-sm border border-white/15">
              M
            </span>
            <span className="font-semibold tracking-tight text-lg">
              MakeMyEntry
            </span>
          </Link>

          <Suspense fallback={<div className="h-9 w-72" />}>
            <DesktopNavLinks dark={dark} />
          </Suspense>

          <div className="flex items-center gap-2.5">
            <ThemeToggle darkSurface={dark} />
            {user ? (
              <div className="flex items-center gap-2">
                <Link
                  href="/profile"
                  className={`flex items-center gap-2 px-3 py-1.5 rounded-full text-sm transition-colors ${
                    dark
                      ? 'bg-white/10 hover:bg-white/20 text-white'
                      : 'bg-surface border border-line hover:bg-surface-muted text-ink'
                  }`}
                >
                  <User className="w-4 h-4 text-mint" />
                  <span className="font-medium max-w-[140px] truncate">
                    {user.name}
                  </span>
                </Link>
                <button
                  type="button"
                  onClick={() => void logout()}
                  title="Sign out"
                  className={`p-2 rounded-full transition-colors ${
                    dark
                      ? 'bg-white/10 hover:bg-white/20 text-white'
                      : 'bg-surface border border-line hover:bg-surface-muted text-ink-muted'
                  }`}
                >
                  <LogOut className="w-4 h-4" />
                </button>
              </div>
            ) : (
              <div className="flex items-center gap-2">
                <Link
                  href="/login"
                  className={`px-4 py-2 rounded-full text-sm font-medium ${
                    dark
                      ? 'text-white/80 hover:text-white'
                      : 'text-ink-muted hover:text-ink'
                  }`}
                >
                  Sign in
                </Link>
                <Link
                  href="/register"
                  className="px-4 py-2 rounded-full text-sm font-semibold bg-mint text-[#0D1510] hover:bg-mint-hover transition-colors"
                >
                  Get Started
                </Link>
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Mobile Compact Header Bar for Brand + Theme Toggle */}
      <div
        className={`md:hidden flex items-center justify-between px-4 h-14 border-b print:hidden ${
          dark
            ? 'bg-[#0D1510]/90 border-white/10 text-white'
            : 'bg-canvas/85 border-line text-ink'
        }`}
      >
        <Link href="/" className="flex items-center gap-2">
          <span className="w-7 h-7 rounded-lg bg-[#0D1510] text-mint flex items-center justify-center font-bold text-xs border border-white/15">
            M
          </span>
          <span className="font-semibold tracking-tight text-base">
            MakeMyEntry
          </span>
        </Link>
        <ThemeToggle darkSurface={dark} />
      </div>

      <main className={`flex-1 ${hideBottomNav ? '' : 'pb-24 md:pb-12'}`}>
        {children}
      </main>

      {/* Mobile Bottom Navigation */}
      {!hideBottomNav && (
        <Suspense fallback={null}>
          <MobileBottomNav dark={dark} />
        </Suspense>
      )}
    </div>
  );
}
