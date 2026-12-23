import { NextRequest } from 'next/server';
import { callRpc } from '@/lib/server/rpc';
import { currentEventSlug } from '@/lib/server/eventSlug';
import { handleServerError, jsonError, jsonOk, readJsonBody } from '@/lib/server/http';
import { requireDisplay } from '@/lib/server/displayAuth';

export const dynamic = 'force-dynamic';

/**
 * 송출 위치 보고
 *   cursor: 화면에 끝까지 보인 마지막 approved_seq (송출 완료 처리, 뒤로 가지 않음)
 *   resume: (기도만, 선택) 화면 위로 지나간 마지막 approved_seq — 새로고침 시 이어서 송출할 위치
 *   perPage: (기도만, 선택) 최근 화면들에 실제로 올린 카드 장수 평균 → 성도 폰 '내 순서' 예상 시간 (2026-12-24)
 */
export async function POST(request: NextRequest) {
  const denied = requireDisplay(request);
  if (denied) return denied;
  const body = await readJsonBody(request, 1024);
  const kind = body?.kind;
  const cursor = body?.cursor;
  const resume = body?.resume;
  const perPage = typeof body?.perPage === 'number' && body.perPage >= 1 && body.perPage <= 10 ? body.perPage : undefined;
  const isSeq = (v: unknown): v is number => typeof v === 'number' && Number.isSafeInteger(v) && v >= 0;
  if ((kind !== 'prayer' && kind !== 'chat') || !isSeq(cursor) || (resume !== undefined && (kind !== 'prayer' || !isSeq(resume)))) {
    return jsonError('bad_request', 400);
  }
  try {
    const saved = await callRpc<number | null>('set_display_cursor', {
      p_event_slug: currentEventSlug(),
      p_kind: kind,
      p_cursor: cursor,
      p_force: false,
    });
    const savedResume =
      resume !== undefined
        ? await callRpc<number | null>('set_display_resume', { p_event_slug: currentEventSlug(), p_seq: resume, p_per_page: perPage ?? null })
        : undefined;
    return jsonOk({ cursor: saved, resume: savedResume });
  } catch (err) {
    return handleServerError(err);
  }
}
