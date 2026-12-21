import { NextRequest } from 'next/server';
import { callRpc } from '@/lib/server/rpc';
import { currentEventSlug } from '@/lib/server/eventSlug';
import { handleServerError, jsonError, jsonOk, readJsonBody } from '@/lib/server/http';
import { requireDisplay } from '@/lib/server/displayAuth';

export const dynamic = 'force-dynamic';

/** 송출 위치 보고: 화면에 완전히 표시된 마지막 approved_seq (뒤로 가지 않음) */
export async function POST(request: NextRequest) {
  const denied = requireDisplay(request);
  if (denied) return denied;
  const body = await readJsonBody(request, 1024);
  const kind = body?.kind;
  const cursor = body?.cursor;
  if ((kind !== 'prayer' && kind !== 'chat') || typeof cursor !== 'number' || !Number.isSafeInteger(cursor) || cursor < 0) {
    return jsonError('bad_request', 400);
  }
  try {
    const saved = await callRpc<number | null>('set_display_cursor', {
      p_event_slug: currentEventSlug(),
      p_kind: kind,
      p_cursor: cursor,
      p_force: false,
    });
    return jsonOk({ cursor: saved });
  } catch (err) {
    return handleServerError(err);
  }
}
