import 'server-only';
import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { isSameOriginRequest, safeEqualString } from '@/lib/security';

export const DISPLAY_COOKIE_NAME = 'church_prayer_display';
const COOKIE_MAX_AGE = 60 * 60 * 24 * 30; // 30일 (리허설~예배 기간 내내 유지)

function displayKey(): string {
  return process.env.DISPLAY_KEY?.trim() || '';
}

/** 쿠키에는 키 원문 대신 해시를 저장 */
function tokenFor(key: string): string {
  return crypto.createHash('sha256').update(`church-prayer-display:${key}`).digest('hex');
}

export function isValidDisplayKey(input: string): boolean {
  const key = displayKey();
  if (key.length < 8 || !input) return false;
  return safeEqualString(input, key);
}

export function isDisplayToken(token: string | undefined): boolean {
  const key = displayKey();
  if (key.length < 8 || !token) return false;
  return safeEqualString(token, tokenFor(key));
}

export function setDisplayCookie(response: NextResponse): void {
  response.cookies.set({
    name: DISPLAY_COOKIE_NAME,
    value: tokenFor(displayKey()),
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: COOKIE_MAX_AGE,
  });
}

/** LED API 가드: 쓰기 요청은 Same-Origin 검사 + 디스플레이 쿠키 */
export function requireDisplay(request: NextRequest): NextResponse | null {
  if (request.method !== 'GET' && !isSameOriginRequest(request)) {
    return NextResponse.json({ ok: false, code: 'bad_origin' }, { status: 403 });
  }
  if (!isDisplayToken(request.cookies.get(DISPLAY_COOKIE_NAME)?.value)) {
    return NextResponse.json({ ok: false, code: 'display_unauthorized' }, { status: 401 });
  }
  return null;
}
