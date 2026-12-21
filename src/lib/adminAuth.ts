import 'server-only';
import crypto from 'crypto';
import { NextRequest, NextResponse } from 'next/server';
import { isSameOriginRequest, safeEqualString } from '@/lib/security';
import { isSupabaseAdminConfigured, supabaseAdmin } from '@/lib/supabaseAdmin';

export const ADMIN_SESSION_COOKIE_NAME = 'church_prayer_admin_session';
const SESSION_TTL_SECONDS = 60 * 60 * 12; // 12시간 (예배 당일 운영 동안 안정적 유지)
const MAX_LOGIN_FAILURES = 5;
const LOCKOUT_DURATION_MS = 5 * 60 * 1000; // 5분 차단

interface SessionPayload {
  role: 'admin';
  iat: number;
  exp: number;
}

const globalFallbackSecret = globalThis as unknown as {
  __churchPrayerDevSessionSecret?: string;
  __churchPrayerLoginAttempts?: Map<
    string,
    { failedCount: number; lockedUntil: number | null }
  >;
};

function getSessionSecret(): string | null {
  const envSecret = process.env.ADMIN_SESSION_SECRET?.trim();
  if (envSecret && envSecret.length >= 16) {
    return envSecret;
  }
  // 프로덕션(Supabase Admin 활성 환경)에서는 ADMIN_SESSION_SECRET 미설정 시 안전하게 실패(Fail-Closed)
  if (process.env.NODE_ENV === 'production' && isSupabaseAdminConfigured) {
    return null;
  }
  if (!globalFallbackSecret.__churchPrayerDevSessionSecret) {
    globalFallbackSecret.__churchPrayerDevSessionSecret = crypto
      .randomBytes(32)
      .toString('hex');
  }
  return globalFallbackSecret.__churchPrayerDevSessionSecret;
}

export function createAdminSessionToken(): string | null {
  const secret = getSessionSecret();
  if (!secret) return null;

  const nowSec = Math.floor(Date.now() / 1000);
  const payload: SessionPayload = {
    role: 'admin',
    iat: nowSec,
    exp: nowSec + SESSION_TTL_SECONDS,
  };
  const encodedPayload = Buffer.from(JSON.stringify(payload)).toString(
    'base64url'
  );
  const signature = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');
  return `${encodedPayload}.${signature}`;
}

export function verifyAdminSessionToken(token: string | undefined): boolean {
  if (!token) return false;
  const secret = getSessionSecret();
  if (!secret) return false;

  const parts = token.split('.');
  if (parts.length !== 2) return false;
  const [encodedPayload, signature] = parts;
  if (!encodedPayload || !signature) return false;

  const expectedSig = crypto
    .createHmac('sha256', secret)
    .update(encodedPayload)
    .digest('base64url');

  if (!safeEqualString(signature, expectedSig)) return false;

  try {
    const decoded = JSON.parse(
      Buffer.from(encodedPayload, 'base64url').toString('utf8')
    ) as Partial<SessionPayload>;
    const nowSec = Math.floor(Date.now() / 1000);
    return (
      decoded.role === 'admin' &&
      typeof decoded.exp === 'number' &&
      decoded.exp > nowSec
    );
  } catch {
    return false;
  }
}

export function isAdminAuthenticated(request: NextRequest): boolean {
  const token = request.cookies.get(ADMIN_SESSION_COOKIE_NAME)?.value;
  return verifyAdminSessionToken(token);
}

/**
 * 관리자 전용 API 라우트 상단에서 호출하는 인증·CSRF 가드
 * 인증 통과 시 null 반환, 실패 시 401/403 NextResponse 반환
 */
export function requireAdmin(request: NextRequest): NextResponse | null {
  if (request.method !== 'GET' && !isSameOriginRequest(request)) {
    return NextResponse.json(
      { ok: false, error: '유효하지 않은 요청 출처입니다.' },
      { status: 403 }
    );
  }
  if (!isAdminAuthenticated(request)) {
    return NextResponse.json(
      { ok: false, error: '관리자 인증이 필요합니다. 다시 로그인해 주세요.' },
      { status: 401 }
    );
  }
  return null;
}

export function setAdminSessionCookie(
  response: NextResponse,
  token: string
): void {
  response.cookies.set({
    name: ADMIN_SESSION_COOKIE_NAME,
    value: token,
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: SESSION_TTL_SECONDS,
  });
}

export function clearAdminSessionCookie(response: NextResponse): void {
  response.cookies.set({
    name: ADMIN_SESSION_COOKIE_NAME,
    value: '',
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 0,
  });
}

export const ADMIN_PASSWORD_MIN_LENGTH = 8;

/**
 * 서버 측 관리자 비밀번호 검증 (클라이언트에 비밀번호 절대 노출 없음)
 * - 4자리 PIN 금지: ADMIN_PASSWORD는 8자 이상이어야 하며, 미설정/짧으면 misconfigured로 실패(Fail-Closed)
 */
export function verifyAdminPassword(inputPassword: string): {
  valid: boolean;
  misconfigured?: boolean;
} {
  const expected = process.env.ADMIN_PASSWORD || '';
  if (expected.length < ADMIN_PASSWORD_MIN_LENGTH) {
    return { valid: false, misconfigured: true };
  }
  if (typeof inputPassword !== 'string' || inputPassword.length === 0 || inputPassword.length > 200) {
    return { valid: false };
  }
  return { valid: safeEqualString(inputPassword, expected) };
}

/**
 * 로그인 시도 기록 저장소: 프로덕션은 DB(admin_login_attempts)만 신뢰.
 * 인메모리 Map은 Supabase 미설정 로컬 개발용 폴백 (서버리스 인스턴스 간 공유 안 됨)
 */
function getMemoryAttemptsMap() {
  if (!globalFallbackSecret.__churchPrayerLoginAttempts) {
    globalFallbackSecret.__churchPrayerLoginAttempts = new Map();
  }
  return globalFallbackSecret.__churchPrayerLoginAttempts;
}

/**
 * Brute Force 방어: 5회 연속 실패 시 5분간 로그인 차단 확인
 */
export async function checkLoginLockout(ipHash: string): Promise<{
  locked: boolean;
  retryAfterSec: number;
  failedCount: number;
}> {
  const now = Date.now();

  if (supabaseAdmin) {
    const { data, error } = await supabaseAdmin
      .from('admin_login_attempts')
      .select('failed_count, locked_until')
      .eq('ip_hash', ipHash)
      .maybeSingle();

    if (!error && data) {
      const lockedUntilMs = data.locked_until
        ? new Date(data.locked_until as string).getTime()
        : null;
      if (lockedUntilMs && lockedUntilMs > now) {
        return {
          locked: true,
          retryAfterSec: Math.max(1, Math.ceil((lockedUntilMs - now) / 1000)),
          failedCount: Number(data.failed_count || 0),
        };
      }
      return {
        locked: false,
        retryAfterSec: 0,
        failedCount: lockedUntilMs && lockedUntilMs <= now ? 0 : Number(data.failed_count || 0),
      };
    }
  }

  const mem = getMemoryAttemptsMap().get(ipHash);
  if (mem?.lockedUntil && mem.lockedUntil > now) {
    return {
      locked: true,
      retryAfterSec: Math.max(1, Math.ceil((mem.lockedUntil - now) / 1000)),
      failedCount: mem.failedCount,
    };
  }
  return {
    locked: false,
    retryAfterSec: 0,
    failedCount: mem && (!mem.lockedUntil || mem.lockedUntil <= now) ? mem.failedCount : 0,
  };
}

export async function recordLoginFailure(ipHash: string): Promise<{
  locked: boolean;
  remainingAttempts: number;
  retryAfterSec: number;
}> {
  const current = await checkLoginLockout(ipHash);
  const nextCount = current.failedCount + 1;
  const shouldLock = nextCount >= MAX_LOGIN_FAILURES;
  const lockedUntilIso = shouldLock
    ? new Date(Date.now() + LOCKOUT_DURATION_MS).toISOString()
    : null;

  if (supabaseAdmin) {
    const { error } = await supabaseAdmin.from('admin_login_attempts').upsert({
      ip_hash: ipHash,
      failed_count: nextCount,
      locked_until: lockedUntilIso,
      updated_at: new Date().toISOString(),
    });
    if (error) {
      console.warn('admin_login_attempts upsert skipped:', error.message);
    }
  }

  const memMap = getMemoryAttemptsMap();
  if (memMap.size > 1000) memMap.clear();
  memMap.set(ipHash, {
    failedCount: nextCount,
    lockedUntil: shouldLock ? Date.now() + LOCKOUT_DURATION_MS : null,
  });

  return {
    locked: shouldLock,
    remainingAttempts: Math.max(0, MAX_LOGIN_FAILURES - nextCount),
    retryAfterSec: shouldLock ? Math.ceil(LOCKOUT_DURATION_MS / 1000) : 0,
  };
}

export async function resetLoginFailures(ipHash: string): Promise<void> {
  if (supabaseAdmin) {
    await supabaseAdmin
      .from('admin_login_attempts')
      .delete()
      .eq('ip_hash', ipHash);
  }
  getMemoryAttemptsMap().delete(ipHash);
}
