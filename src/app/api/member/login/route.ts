import { NextRequest } from 'next/server';
import { isSameOriginRequest } from '@/lib/security';
import { callRpc } from '@/lib/server/rpc';
import { handleServerError, jsonError, jsonOk, readJsonBody, str } from '@/lib/server/http';
import { memberStatus, setMemberCookie, memberOffResponse } from '@/lib/server/memberSession';

export const dynamic = 'force-dynamic';

/** 기도응답 기록: 로그인. 5번 틀리면 15분 잠금, 누적 10번이면 담당자 초기화 (DB에서 번호 기준으로 셈) */
export async function POST(request: NextRequest) {
  const off = await memberOffResponse();
  if (off) return off;
  if (!isSameOriginRequest(request)) return jsonError('bad_origin', 403);
  const body = await readJsonBody(request, 1024);
  const phone = str(body?.phone);
  const pin = str(body?.pin);
  if (!phone || !pin) return jsonError('bad_request', 400);
  try {
    const r = await callRpc<{ ok: boolean; code: string; token?: string; name?: string; remaining?: number; retry_after?: number }>(
      'member_login',
      { p_phone: phone.slice(0, 20), p_pin: pin }
    );
    if (!r.ok || !r.token) {
      return jsonError(r.code, r.code === 'wrong_pin' ? 401 : memberStatus(r.code), {
        remaining: r.remaining,
        retryAfter: r.retry_after,
      });
    }
    const res = jsonOk({ name: r.name });
    setMemberCookie(res, r.token);
    return res;
  } catch (err) {
    return handleServerError(err);
  }
}
