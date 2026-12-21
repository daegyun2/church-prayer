import { NextRequest } from 'next/server';
import { requireAdmin } from '@/lib/adminAuth';
import { callRpc } from '@/lib/server/rpc';
import { currentEventSlug } from '@/lib/server/eventSlug';
import { handleServerError, jsonError, jsonOk } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try {
    const stats = await callRpc<Record<string, number> | null>('get_stats', { p_event_slug: currentEventSlug() });
    if (!stats) return jsonError('event_not_found', 404);
    return jsonOk({ stats });
  } catch (err) {
    return handleServerError(err);
  }
}
