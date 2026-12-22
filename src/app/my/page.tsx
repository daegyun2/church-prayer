import type { Metadata } from 'next';
import { MyAnswersApp } from '@/components/my/MyAnswersApp';

export const metadata: Metadata = {
  title: '기도응답 기록 · 복음의 빛, 기도의 빛',
  robots: { index: false, follow: false },
};

export default function MyPage() {
  return <MyAnswersApp />;
}
