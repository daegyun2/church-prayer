import 'server-only';
import { NextRequest, NextResponse } from 'next/server';

// 기도응답 기록(/my) 로그인 유지: DB가 만든 무작위 토큰(64자 hex)을 HttpOnly 쿠키에 (DB에는 SHA-256만)
export const MEMBER_COOKIE = 'cp_member';
const MAX_AGE = 400 * 24 * 60 * 60; // DB 세션 만료와 같게

export function readMemberToken(request: NextRequest): string | null {
  const v = request.cookies.get(MEMBER_COOKIE)?.value;
  return v && /^[0-9a-f]{64}$/.test(v) ? v : null;
}

export function setMemberCookie(res: NextResponse, token: string) {
  res.cookies.set({
    name: MEMBER_COOKIE,
    value: token,
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: MAX_AGE,
  });
}

export function clearMemberCookie(res: NextResponse) {
  res.cookies.set({ name: MEMBER_COOKIE, value: '', httpOnly: true, sameSite: 'lax', secure: process.env.NODE_ENV === 'production', path: '/', maxAge: 0 });
}

export function memberStatus(code: string): number {
  switch (code) {
    case 'unauthorized':
      return 401;
    case 'locked':
    case 'needs_reset':
      return 423;
    case 'exists':
    case 'linked_other':
      return 409;
    case 'not_found':
      return 404;
    default:
      return 400;
  }
}
