import type { Metadata } from 'next';
import { AuthProvider } from '../components/auth-provider';
import './globals.css';

export const metadata: Metadata = {
  title: 'MakeMyEntry — Live Events, Passes & Instant Check-In',
  description:
    'Discover curated live events, reserve general-admission passes, and carry your QR ticket wallet everywhere.',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="en" className="h-full antialiased">
      <body className="min-h-full flex flex-col bg-canvas text-ink">
        <AuthProvider>{children}</AuthProvider>
      </body>
    </html>
  );
}
