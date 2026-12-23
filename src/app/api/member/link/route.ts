import { NextRequest } from 'next/server';
import { isSameOriginRequest, isValidUuid } from '@/lib/security';
import { callRpc } from '@/lib/server/rpc';
import { currentEventSlug } from '@/lib/server/eventSlug';
import { handleServerError, jsonError, jsonOk, readJsonBody, str } from '@/lib/server/http';
import { memberStatus, readMemberToken, memberOffResponse } from '@/lib/server/memberSession';

export const dynamic = 'force-dynamic';

/** 이 휴대폰(행사 당일 쓴 기기)에서 보낸 기도를 내 계정에 연결 */
export async function POST(request: NextRequest) {
  const off = await memberOffResponse();
  if (off) return off;
  if (!isSameOriginRequest(request)) return jsonError('bad_origin', 403);
  const token = readMemberToken(request);
  if (!token) return jsonError('unauthorized', 401);
  const body = await readJsonBody(request, 512);
  const participantId = str(body?.participantId);
  if (!participantId || !isValidUuid(participantId)) return jsonError('bad_request', 400);
  try {
    const r = await callRpc<{ ok: boolean; code: string }>('member_link_device', {
      p_token: token,
      p_event_slug: currentEventSlug(),
      p_participant_id: participantId,
    });
    if (!r.ok) return jsonError(r.code, memberStatus(r.code));
    return jsonOk({ code: r.code });
  } catch (err) {
    return handleServerError(err);
  }
}
