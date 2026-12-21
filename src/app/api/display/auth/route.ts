import { NextRequest, NextResponse } from 'next/server';
import { isValidDisplayKey, setDisplayCookie } from '@/lib/server/displayAuth';

export const dynamic = 'force-dynamic';

/** /display?key=... 최초 접속 → 키 확인 후 HttpOnly 쿠키 저장, 주소창에서 키를 지운 /display로 이동 */
export async function GET(request: NextRequest) {
  const key = request.nextUrl.searchParams.get('key') ?? '';
  const target = new URL('/display', request.nextUrl.origin);
  if (!isValidDisplayKey(key)) {
    target.searchParams.set('denied', '1');
    return NextResponse.redirect(target, { status: 303 });
  }
  const response = NextResponse.redirect(target, { status: 303 });
  setDisplayCookie(response);
  response.headers.set('Cache-Control', 'no-store');
  response.headers.set('Referrer-Policy', 'no-referrer');
  return response;
}
