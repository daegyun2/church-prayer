import { NextRequest } from 'next/server';
import { requireAdmin } from '@/lib/adminAuth';
import { parseFilters } from '@/lib/admin/filters';
import { currentEventId } from '@/lib/server/eventId';
import { handleServerError, jsonError, jsonOk } from '@/lib/server/http';
import { queryItems } from '@/lib/server/itemsQuery';

export const dynamic = 'force-dynamic';

/** 관리자 목록 (비공개 기도 포함 — 관리자 API만 반환) */
export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const params = request.nextUrl.searchParams;
  const filters = parseFilters(params);
  const limit = Math.min(Math.max(Number(params.get('limit')) || 50, 1), 200);
  const offset = Math.max(Number(params.get('offset')) || 0, 0);
  try {
    const eventId = await currentEventId();
    if (!eventId) return jsonError('event_not_found', 404);
    const { rows, count } = await queryItems(eventId, filters, [offset, offset + limit - 1]);
    return jsonOk({ items: rows, total: count, offset, limit });
  } catch (err) {
    return handleServerError(err);
  }
}
