import { Nanum_Brush_Script } from 'next/font/google';

// LED 제목용 붓글씨 (시안 pastor-main "복음의 빛, 기도의 빛"). /display에서만 불러온다 → 성도 폰 번들과 무관
export const brush = Nanum_Brush_Script({
  weight: '400',
  subsets: ['latin'],
  display: 'swap',
  preload: false,
  variable: '--font-brush',
});
