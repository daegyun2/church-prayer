import { NextRequest } from 'next/server';
import { callRpc } from '@/lib/server/rpc';
import { currentEventSlug } from '@/lib/server/eventSlug';
import { bool, handleServerError, jsonError, jsonOk, readJsonBody, statusForCode, str } from '@/lib/server/http';
import { isSameOriginRequest, isValidUuid } from '@/lib/security';

export const dynamic = 'force-dynamic';

interface EditResult {
  ok: boolean;
  code: string;
  seq?: number;
  status?: string;
  again?: boolean; // 화면에 나온 뒤 고쳐서 맨 뒤에 다시 줄을 섬
  retry_after?: number;
  max_len?: number;
}

/** 내 기도 고치기: 화면에 나온 뒤에도 가능, 숨김·삭제된 글만 거절 (서버 edit_prayer가 확인). status가 pending이면 담당자 확인 대기 */
export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return jsonError('bad_origin', 403);
  const body = await readJsonBody(request);
  const participantId = str(body?.participantId);
  const content = str(body?.content);
  const seq = body?.seq;
  if (
    !participantId || !isValidUuid(participantId) ||
    typeof seq !== 'number' || !Number.isSafeInteger(seq) || seq < 1 ||
    content === null || content.length > 4000
  ) {
    return jsonError('bad_request', 400);
  }
  try {
    const result = await callRpc<EditResult>('edit_prayer', {
      p_event_slug: currentEventSlug(),
      p_participant_id: participantId,
      p_seq: seq,
      p_content: content,
      p_name_public: bool(body?.namePublic, true),
      p_content_public: bool(body?.contentPublic, true),
    });
    if (!result.ok) {
      return jsonError(result.code, result.code === 'not_editable' ? 409 : statusForCode(result.code), {
        status: result.status,
        retryAfter: result.retry_after,
        maxLen: result.max_len,
      });
    }
    return jsonOk({ code: result.code, seq: result.seq, status: result.status, again: result.again === true });
  } catch (err) {
    return handleServerError(err);
  }
}
