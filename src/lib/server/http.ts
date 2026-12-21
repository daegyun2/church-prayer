import 'server-only';
import { NextResponse } from 'next/server';
import { RpcUnavailableError } from '@/lib/server/rpc';

export const NO_STORE = { 'Cache-Control': 'no-store' };

export function jsonOk<T extends object>(body: T, status = 200) {
  return NextResponse.json({ ok: true, ...body }, { status, headers: NO_STORE });
}

export function jsonError(code: string, status: number, extra: Record<string, unknown> = {}) {
  return NextResponse.json({ ok: false, code, ...extra }, { status, headers: NO_STORE });
}

/** 요청 본문을 JSON 객체로 읽는다 (크기 제한 포함). 실패 시 null */
export async function readJsonBody(request: Request, maxBytes = 16_384): Promise<Record<string, unknown> | null> {
  try {
    const text = await request.text();
    if (text.length > maxBytes) return null;
    const parsed: unknown = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return null;
    return parsed as Record<string, unknown>;
  } catch {
    return null;
  }
}

/** 예외를 503/500 응답으로 변환 (내부 메시지는 로그에만) */
export function handleServerError(err: unknown) {
  if (err instanceof RpcUnavailableError) {
    console.error(err.message);
    return jsonError('server_not_configured', 503);
  }
  console.error(err);
  return jsonError('server_error', 500);
}

/** RPC 결과 코드 → HTTP 상태 */
export function statusForCode(code: string): number {
  switch (code) {
    case 'ok':
    case 'duplicate':
      return 200;
    case 'rate_limited':
      return 429;
    case 'closed':
    case 'blocked':
    case 'no_consent':
      return 403;
    case 'event_not_found':
      return 404;
    default:
      return 400;
  }
}

export function str(value: unknown): string | null {
  return typeof value === 'string' ? value : null;
}

export function bool(value: unknown, fallback: boolean): boolean {
  return typeof value === 'boolean' ? value : fallback;
}
