import { NextRequest } from 'next/server';
import { requireAdmin } from '@/lib/adminAuth';
import { isValidUuid } from '@/lib/security';
import { callRpc } from '@/lib/server/rpc';
import { currentEventSlug } from '@/lib/server/eventSlug';
import { handleServerError, jsonError, jsonOk, readJsonBody, str } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

/** 사용자(기기) 차단/해제. hideItems면 그 사용자의 글을 모두 숨김 */
export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const body = await readJsonBody(request, 1024);
  const participantId = str(body?.participantId);
  if (!participantId || !isValidUuid(participantId) || typeof body?.blocked !== 'boolean') {
    return jsonError('bad_request', 400);
  }
  try {
    const found = await callRpc<boolean>('block_participant', {
      p_event_slug: currentEventSlug(),
      p_participant_id: participantId,
      p_blocked: body.blocked,
      p_hide_items: body.hideItems === true,
    });
    if (!found) return jsonError('not_found', 404);
    return jsonOk({});
  } catch (err) {
    return handleServerError(err);
  }
}

/** 차단된 사용자 목록 (해제용) */
export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try {
    const { supabaseAdmin } = await import('@/lib/supabaseAdmin');
    const { currentEventId } = await import('@/lib/server/eventId');
    const eventId = await currentEventId();
    if (!supabaseAdmin || !eventId) return jsonError('event_not_found', 404);
    const { data, error } = await supabaseAdmin
      .from('participants')
      .select('id, name, last_seen_at')
      .eq('event_id', eventId)
      .eq('is_blocked', true)
      .order('name');
    if (error) throw new Error(error.message);
    return jsonOk({ blocked: data ?? [] });
  } catch (err) {
    return handleServerError(err);
  }
}
