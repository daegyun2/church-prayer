import localFont from 'next/font/local';
import { Noto_Serif_KR } from 'next/font/google';

// Pretendard Variable (자체 호스팅). 원본 2MB → KS X 1001 한글 2,350자 + 라틴·기호로 서브셋(약 500KB)
// 서브셋에 없는 글자는 시스템 폰트로 자동 대체된다. 라이선스: ./fonts/Pretendard-LICENSE.txt (OFL)
export const pretendard = localFont({
  src: './fonts/PretendardVariable.woff2',
  weight: '45 920',
  display: 'swap',
  variable: '--font-pretendard',
});

// 행사 제목과 "기도제목을 보냈어요"에만 사용
export const notoSerifKr = Noto_Serif_KR({
  weight: '700',
  display: 'swap',
  preload: false,
  variable: '--font-serif',
});
