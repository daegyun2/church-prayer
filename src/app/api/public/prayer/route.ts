import { NextRequest } from 'next/server';
import { callRpc } from '@/lib/server/rpc';
import { currentEventSlug } from '@/lib/server/eventSlug';
import { bool, handleServerError, jsonError, jsonOk, readJsonBody, statusForCode, str } from '@/lib/server/http';
import { isSameOriginRequest, isValidUuid } from '@/lib/security';

export const dynamic = 'force-dynamic';

interface SubmitResult {
  ok: boolean;
  code: string;
  seq?: number;
  status?: string;
  retry_after?: number;
  max_len?: number;
  // already_sent: 이 기기가 이미 보낸 기도 (본인 폰에 다시 보여 주기 위해)
  content?: string;
  name_public?: boolean;
  content_public?: boolean;
  created_at?: string;
}

/** 기도제목 접수 (기기당 1개, 2026-12-24). 같은 clientRequestId 재전송은 기존 접수를 그대로 반환(중복 방지) */
export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return jsonError('bad_origin', 403);
  const body = await readJsonBody(request);
  const participantId = str(body?.participantId);
  const clientRequestId = str(body?.clientRequestId);
  const content = str(body?.content);
  const name = str(body?.name) ?? '';
  if (
    !participantId || !isValidUuid(participantId) ||
    !clientRequestId || !isValidUuid(clientRequestId) ||
    content === null || content.length > 4000
  ) {
    return jsonError('bad_request', 400);
  }

  try {
    const result = await callRpc<SubmitResult>('submit_prayer', {
      p_event_slug: currentEventSlug(),
      p_participant_id: participantId,
      p_name: name.slice(0, 40),
      p_content: content,
      p_name_public: bool(body?.namePublic, true),
      p_content_public: bool(body?.contentPublic, true),
      p_client_request_id: clientRequestId,
    });
    if (!result.ok && result.code === 'already_sent') {
      return jsonError('already_sent', 409, {
        seq: result.seq,
        status: result.status,
        content: result.content,
        namePublic: result.name_public,
        contentPublic: result.content_public,
        createdAt: result.created_at,
      });
    }
    if (!result.ok) {
      return jsonError(result.code, statusForCode(result.code), {
        retryAfter: result.retry_after,
        maxLen: result.max_len,
      });
    }
    return jsonOk({ code: result.code, seq: result.seq, status: result.status });
  } catch (err) {
    return handleServerError(err);
  }
}
