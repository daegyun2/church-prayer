import { NextRequest } from 'next/server';
import { callRpc } from '@/lib/server/rpc';
import { currentEventSlug } from '@/lib/server/eventSlug';
import { handleServerError, jsonError, jsonOk } from '@/lib/server/http';
import { requireDisplay } from '@/lib/server/displayAuth';

export const dynamic = 'force-dynamic';

function parseSeq(value: string | null): number {
  const n = Number(value);
  return Number.isSafeInteger(n) && n >= 0 ? n : 0;
}

/**
 * 송출 대기열: approved_seq > after 인 송출 가능 항목 + check로 넘긴 화면 항목 중 아직 유효한 것
 * updated: check 항목 중 성도가 고친 글의 지금 내용
 * 비공개 처리는 DB 함수(get_display_queue) 안에서 끝난다
 */
export async function GET(request: NextRequest) {
  const denied = requireDisplay(request);
  if (denied) return denied;

  const params = request.nextUrl.searchParams;
  const kind = params.get('kind');
  if (kind !== 'prayer' && kind !== 'chat') return jsonError('bad_request', 400);
  const after = parseSeq(params.get('after'));
  const limit = Math.min(Math.max(parseSeq(params.get('limit')) || 50, 1), 100);
  const check = (params.get('check') ?? '')
    .split(',')
    .map((s) => Number(s))
    .filter((n) => Number.isSafeInteger(n) && n > 0)
    .slice(0, 300);
  const tail = params.get('tail') === '1'; // 채팅: 최신 N개만 (밀리면 최신 위주)

  try {
    const result = await callRpc<{ items: unknown[]; valid: number[]; updated?: unknown[] } | null>('get_display_queue', {
      p_event_slug: currentEventSlug(),
      p_kind: kind,
      p_after: after,
      p_limit: limit,
      p_check: check,
      p_tail: tail,
    });
    if (!result) return jsonError('event_not_found', 404);
    return jsonOk({ items: result.items, valid: result.valid, updated: result.updated ?? [], hasMore: result.items.length >= limit });
  } catch (err) {
    return handleServerError(err);
  }
}
