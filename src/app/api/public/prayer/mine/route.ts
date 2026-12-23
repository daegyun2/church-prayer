import { NextRequest } from 'next/server';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { currentEventId } from '@/lib/server/eventId';
import { handleServerError, jsonError, jsonOk, readJsonBody, str } from '@/lib/server/http';
import { isSameOriginRequest, isValidUuid } from '@/lib/security';

export const dynamic = 'force-dynamic';

/**
 * 이 폰이 보낸 기도 되찾기 (기기당 1개). 폰에 저장된 내 기도가 없을 때만 한 번 부른다
 * (브라우저가 저장을 잃은 경우 등). 본인 폰의 기기 UUID로만 조회 → '본인 폰' 예외 범위
 */
export async function POST(request: NextRequest) {
  if (!isSameOriginRequest(request)) return jsonError('bad_origin', 403);
  const body = await readJsonBody(request, 512);
  const participantId = str(body?.participantId);
  if (!participantId || !isValidUuid(participantId)) return jsonError('bad_request', 400);
  try {
    if (!supabaseAdmin) return jsonError('server_error', 503);
    const eventId = await currentEventId();
    if (!eventId) return jsonError('event_not_found', 404);
    const { data, error } = await supabaseAdmin
      .from('prayers')
      .select('seq, content, name_public, content_public, created_at')
      .eq('event_id', eventId)
      .eq('participant_id', participantId)
      .order('seq', { ascending: true })
      .limit(1);
    if (error) throw new Error(error.message);
    const p = data?.[0];
    if (!p) return jsonOk({ prayer: null });
    return jsonOk({
      prayer: { seq: p.seq, content: p.content, namePublic: p.name_public, contentPublic: p.content_public, createdAt: p.created_at },
    });
  } catch (err) {
    return handleServerError(err);
  }
}
