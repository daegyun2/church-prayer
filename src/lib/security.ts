import crypto from 'crypto';
import { NextRequest } from 'next/server';

/**
 * 타이밍 공격 방지 상수 시간 문자열 비교
 */
export function safeEqualString(a: string, b: string): boolean {
  const hashA = crypto.createHash('sha256').update(a).digest();
  const hashB = crypto.createHash('sha256').update(b).digest();
  return crypto.timingSafeEqual(hashA, hashB);
}

/**
 * 클라이언트 IP 추출 및 단방향 해시 (원본 IP 미보관)
 * ※ 기록용으로만 사용. IP 기반 속도 제한 금지 (셀룰러 CGNAT로 수백 명이 같은 IP를 공유)
 */
export function getClientIp(request: NextRequest): string {
  const forwarded = request.headers.get('x-forwarded-for');
  if (forwarded) {
    const first = forwarded.split(',')[0]?.trim();
    if (first) return first;
  }
  const realIp = request.headers.get('x-real-ip')?.trim();
  if (realIp) return realIp;
  return 'unknown';
}

export function hashClientIp(request: NextRequest): string {
  const ip = getClientIp(request);
  const salt = process.env.ADMIN_SESSION_SECRET || 'church-prayer-ip-salt';
  return crypto.createHash('sha256').update(`${salt}:${ip}`).digest('hex');
}

/**
 * 상태 변경 요청에 대한 Same-Origin 검사 (SameSite 쿠키와 이중 CSRF 방어)
 */
export function isSameOriginRequest(request: NextRequest): boolean {
  const host = request.headers.get('host');
  if (!host) return true;

  const origin = request.headers.get('origin');
  if (origin) {
    try {
      const originHost = new URL(origin).host;
      return originHost === host;
    } catch {
      return false;
    }
  }

  const referer = request.headers.get('referer');
  if (referer) {
    try {
      const refererHost = new URL(referer).host;
      return refererHost === host;
    } catch {
      return false;
    }
  }

  // 브라우저 fetch가 아닌 직접 non-browser 호출에서 쿠키가 동반되는 경우 허용 여부:
  // 브라우저 CSRF는 Origin 또는 Referer를 항상 포함하므로 둘 다 없으면 통과
  return true;
}

export function isValidUuid(value: string): boolean {
  return /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(
    value.trim()
  );
}

/**
 * CSV 수식 인젝션 방어 + 따옴표 이스케이프 (church-cafe 로직)
 * (공백 뒤) =, +, -, @, 탭, CR로 시작하는 셀은 앞에 작은따옴표를 붙여 수식 실행을 막는다
 */
export function toSafeCsvCell(value: unknown): string {
  let text = value === null || value === undefined ? '' : String(value);
  if (/^[\s]*[=+\-@\t\r]/.test(text)) {
    text = `'${text}`;
  }
  return `"${text.replace(/"/g, '""')}"`;
}
