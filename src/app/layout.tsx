import type { Metadata, Viewport } from 'next';
import { notoSerifKr, pretendard } from './fonts';
import './globals.css';

export const metadata: Metadata = {
  title: '복음의 빛, 기도의 빛 · 첨단겨자씨교회',
  description: '송구영신예배 실시간 기도·소통',
};

export const viewport: Viewport = {
  width: 'device-width',
  initialScale: 1,
  themeColor: '#FAF8F5',
};

export default function RootLayout({ children }: { children: React.ReactNode }) {
  return (
    // suppressHydrationWarning: 브라우저 확장 프로그램이 <html>/<body>에 속성을 주입해 생기는 경고 억제 (이 요소 한 단계만 적용)
    <html lang="ko" className={`${pretendard.variable} ${notoSerifKr.variable}`} suppressHydrationWarning>
      <body className="font-sans antialiased" suppressHydrationWarning>{children}</body>
    </html>
  );
}
