import { NextRequest } from 'next/server';
import { callRpc } from '@/lib/server/rpc';
import { currentEventSlug } from '@/lib/server/eventSlug';
import { handleServerError, jsonError, jsonOk } from '@/lib/server/http';
import { requireDisplay } from '@/lib/server/displayAuth';

export const dynamic = 'force-dynamic';

/** LED 화면 상태 (행사 문구, 송출 설정, 커서, 접수 건수) */
export async function GET(request: NextRequest) {
  const denied = requireDisplay(request);
  if (denied) return denied;
  try {
    const state = await callRpc<Record<string, unknown> | null>('get_display_state', { p_event_slug: currentEventSlug() });
    if (!state) return jsonError('event_not_found', 404);
    return jsonOk({ state });
  } catch (err) {
    return handleServerError(err);
  }
}
