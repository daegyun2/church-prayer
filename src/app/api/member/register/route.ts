import { NextRequest } from 'next/server';
import { isSameOriginRequest } from '@/lib/security';
import { callRpc } from '@/lib/server/rpc';
import { handleServerError, jsonError, jsonOk, readJsonBody, str } from '@/lib/server/http';
import { memberStatus, setMemberCookie, memberOffResponse } from '@/lib/server/memberSession';

export const dynamic = 'force-dynamic';

/** 기도응답 기록: 처음 등록 (휴대폰 번호 + 4자리 PIN + 이름 + 동의) */
export async function POST(request: NextRequest) {
  const off = await memberOffResponse();
  if (off) return off;
  if (!isSameOriginRequest(request)) return jsonError('bad_origin', 403);
  const body = await readJsonBody(request, 1024);
  const phone = str(body?.phone);
  const pin = str(body?.pin);
  const name = str(body?.name);
  if (!phone || !pin || !name || body?.consent !== true) return jsonError('bad_request', 400);
  try {
    const r = await callRpc<{ ok: boolean; code: string; token?: string; name?: string }>('member_register', {
      p_phone: phone.slice(0, 20),
      p_pin: pin,
      p_name: name.slice(0, 40),
    });
    if (!r.ok || !r.token) return jsonError(r.code, memberStatus(r.code));
    const res = jsonOk({ name: r.name });
    setMemberCookie(res, r.token);
    return res;
  } catch (err) {
    return handleServerError(err);
  }
}
