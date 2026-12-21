import type { Metadata, Viewport } from 'next';
import { notoSerifKr, pretendard } from './fonts';
import './globals.css';

export const metadata: Metadata = {
  title: '복음의 빛, 기도의 빛',
  description: '송구영신예배 실시간 기도·소통',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#FAF8F5',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    <html lang="ko" className={`${pretendard.variable} ${notoSerifKr.variable}`}>
      <body className="font-sans antialiased">{children}</body>
    </html>
  );
}
