import { NextRequest } from 'next/server';
import { callRpc } from '@/lib/server/rpc';
import { currentEventSlug } from '@/lib/server/eventSlug';
import { handleServerError, jsonError, jsonOk, readJsonBody, statusForCode, str } from '@/lib/server/http';
import { hashClientIp, isSameOriginRequest, isValidUuid } from '@/lib/security';

export const dynamic = 'force-dynamic';

interface ConsentResult {
  ok: boolean;
  code: string;
  name?: string;
  blocked?: boolean;
}

/** 개인정보 동의 + 이름 등록/변경 */
export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return jsonError('bad_origin', 403);
  const body = await readJsonBody(request);
  const participantId = str(body?.participantId);
  const name = str(body?.name);
  if (!participantId || !isValidUuid(participantId) || name === null) {
    return jsonError('bad_request', 400);
  }

  try {
    const result = await callRpc<ConsentResult>('consent_participant', {
      p_event_slug: currentEventSlug(),
      p_participant_id: participantId,
      p_name: name.slice(0, 40),
      p_ip_hash: hashClientIp(request),
    });
    if (!result.ok) return jsonError(result.code, statusForCode(result.code));
    return jsonOk({ code: result.code, name: result.name, blocked: result.blocked });
  } catch (err) {
    return handleServerError(err);
  }
}
