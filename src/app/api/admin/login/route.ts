import { NextRequest, NextResponse } from 'next/server';
import {
  checkLoginLockout,
  createAdminSessionToken,
  recordLoginFailure,
  resetLoginFailures,
  setAdminSessionCookie,
  verifyAdminPassword,
} from '@/lib/adminAuth';
import { hashClientIp, isSameOriginRequest } from '@/lib/security';
import { jsonError, readJsonBody, str } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

/** 관리자 로그인: 비밀번호(8자 이상) + 5회 실패 시 5분 차단 (church-cafe 로직) */
export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return jsonError('bad_origin', 403);
  const body = await readJsonBody(request, 1024);
  const password = str(body?.password) ?? '';
  const ipHash = hashClientIp(request);

  const lock = await checkLoginLockout(ipHash);
  if (lock.locked) {
    return jsonError('locked', 429, { retryAfter: lock.retryAfterSec });
  }

  const check = verifyAdminPassword(password);
  if (check.misconfigured) {
    console.error('ADMIN_PASSWORD가 설정되지 않았거나 8자 미만입니다.');
    return jsonError('server_not_configured', 503);
  }
  if (!check.valid) {
    const fail = await recordLoginFailure(ipHash);
    return jsonError(fail.locked ? 'locked' : 'wrong_password', fail.locked ? 429 : 401, {
      remaining: fail.remainingAttempts,
      retryAfter: fail.retryAfterSec,
    });
  }

  const token = createAdminSessionToken();
  if (!token) return jsonError('server_not_configured', 503);
  await resetLoginFailures(ipHash);
  const response = NextResponse.json({ ok: true }, { headers: { 'Cache-Control': 'no-store' } });
  setAdminSessionCookie(response, token);
  return response;
}
