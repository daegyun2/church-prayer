import { NextRequest } from 'next/server';
import { isSameOriginRequest } from '@/lib/security';
import { callRpc } from '@/lib/server/rpc';
import { handleServerError, jsonError, jsonOk } from '@/lib/server/http';
import { clearMemberCookie, readMemberToken } from '@/lib/server/memberSession';

export const dynamic = 'force-dynamic';

export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return jsonError('bad_origin', 403);
  const token = readMemberToken(request);
  try {
    if (token) await callRpc('member_logout', { p_token: token });
    const res = jsonOk({});
    clearMemberCookie(res);
    return res;
  } catch (err) {
    return handleServerError(err);
  }
}
