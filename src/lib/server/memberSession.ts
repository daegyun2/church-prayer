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

/**
 * 기도응답 기록(/my)이 꺼져 있으면(설정 member_enabled, 기본 false) 404 응답. 켜져 있으면 null
 * 2026-12-24: 이번 행사에서는 숨김 (코드는 남기고 설정으로 끔)
 */
export async function memberOffResponse(): Promise<NextResponse | null> {
  try {
    const { callRpc } = await import('@/lib/server/rpc');
    const { currentEventSlug } = await import('@/lib/server/eventSlug');
    const rows = await callRpc<{ settings: Record<string, unknown> }[]>('get_event_with_settings', { p_event_slug: currentEventSlug() });
    if (rows?.[0]?.settings?.member_enabled === true) return null;
  } catch {
    // 확인하지 못하면 닫힌 것으로
  }
  return NextResponse.json({ ok: false, code: 'member_off' }, { status: 404 });
}
