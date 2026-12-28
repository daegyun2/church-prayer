import { NextRequest } from 'next/server';
import { callRpc } from '@/lib/server/rpc';
import { currentEventSlug } from '@/lib/server/eventSlug';
import { handleServerError, jsonError, jsonOk, readJsonBody, statusForCode, str } from '@/lib/server/http';
import { isSameOriginRequest, isValidUuid } from '@/lib/security';

export const dynamic = 'force-dynamic';

/** 내 기도를 화면에 한 번 더: 맨 뒤에 다시 줄을 선다. 화면에 나온 기도만, 기도 하나에 1번 (서버 replay_prayer가 확인) */
export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return jsonError('bad_origin', 403);
  const body = await readJsonBody(request, 1024);
  const participantId = str(body?.participantId);
  const seq = body?.seq;
  if (!participantId || !isValidUuid(participantId) || typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 1) {
    return jsonError('bad_request', 400);
  }
  try {
    const result = await callRpc<{ ok: boolean; code: string }>('replay_prayer', {
      p_event_slug: currentEventSlug(),
      p_participant_id: participantId,
      p_seq: seq,
    });
    if (!result.ok) return jsonError(result.code, ['replay_used', 'not_replayable'].includes(result.code) ? 409 : statusForCode(result.code));
    return jsonOk({ code: result.code });
  } catch (err) {
    return handleServerError(err);
  }
}
