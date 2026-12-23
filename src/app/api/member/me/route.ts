import { NextRequest } from 'next/server';
import { callRpc } from '@/lib/server/rpc';
import { handleServerError, jsonError, jsonOk } from '@/lib/server/http';
import { clearMemberCookie, readMemberToken, memberOffResponse } from '@/lib/server/memberSession';

export const dynamic = 'force-dynamic';

/** 내 기도 목록 + 응답 기록 (본인만). /my를 열 때 1번 */
export async function GET(request: NextRequest) {
  const off = await memberOffResponse();
  if (off) return off;
  const token = readMemberToken(request);
  if (!token) return jsonError('unauthorized', 401);
  try {
    const r = await callRpc<{ ok: boolean; code: string; name?: string; items?: unknown[] }>('member_prayers', { p_token: token });
    if (!r.ok) {
      const res = jsonError(r.code, 401);
      clearMemberCookie(res);
      return res;
    }
    return jsonOk({ name: r.name, items: r.items ?? [] });
  } catch (err) {
    return handleServerError(err);
  }
}
