import type { Metadata, Viewport } from 'next';
import { Be_Vietnam_Pro } from 'next/font/google';
import { SecurityShield } from '@/components/SecurityShield';
import './globals.css';

const beVietnamPro = Be_Vietnam_Pro({
  subsets: ['vietnamese', 'latin'],
  weight: ['400', '500', '600', '700', '800'],
  display: 'swap',
  variable: '--font-be-vietnam',
});

export const metadata: Metadata = {
  title: 'trackingwork — Không gian Việc Nhà & Sức Khỏe',
  description: 'Ứng dụng theo dõi việc nhà và sức khỏe cá nhân chuẩn Apple VisionOS Liquid Glass.',
  manifest: '/manifest.json',
  appleWebApp: {
    capable: true,
    statusBarStyle: 'black-translucent',
    title: 'trackingwork',
  },
  icons: {
    icon: [
      { url: '/icon-192.png', sizes: '192x192', type: 'image/png' },
      { url: '/icon-512.png', sizes: '512x512', type: 'image/png' },
    ],
    apple: [{ url: '/apple-touch-icon.png', sizes: '180x180', type: 'image/png' }],
  },
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  maximumScale: 1,
  userScalable: false,
  viewportFit: 'cover',
  themeColor: '#03050A',
};

export default function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="vi" className={beVietnamPro.variable} suppressHydrationWarning>
      <body
        className={`${beVietnamPro.className} antialiased bg-[#ECF0F6] dark:bg-[#03050A] text-[#0F172A] dark:text-[#F8FAFC] min-h-screen selection:bg-emerald-500/30`}
      >
        <SecurityShield>{children}</SecurityShield>
      </body>
    </html>
  );
}
