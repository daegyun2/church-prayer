import { NextRequest } from 'next/server';
import { requireAdmin } from '@/lib/adminAuth';
import { callRpc } from '@/lib/server/rpc';
import { currentEventSlug } from '@/lib/server/eventSlug';
import { handleServerError, jsonError, jsonOk, readJsonBody } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

const RPC_BY_ACTION = { approve: 'approve_items', restore: 'approve_items', hide: 'hide_items', delete: 'delete_items' } as const;

/**
 * 승인 / 다시 보이기 / 숨김 / 삭제(soft) — 여러 건 일괄
 * approve는 '승인 대기'인 글만, restore는 '숨김'인 글만 바꾼다 (다른 관리자가 방금 숨긴 글을 늦게 온 승인이 되살리지 않게)
 */
export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const body = await readJsonBody(request, 65_536);
  const kind = body?.kind;
  const action = body?.action;
  const seqs = Array.isArray(body?.seqs) ? body.seqs : [];
  if (
    (kind !== 'prayer' && kind !== 'chat') ||
    (action !== 'approve' && action !== 'restore' && action !== 'hide' && action !== 'delete') ||
    seqs.length === 0 ||
    seqs.length > 1000 ||
    !seqs.every((n) => typeof n === 'number' && Number.isSafeInteger(n) && n > 0)
  ) {
    return jsonError('bad_request', 400);
  }
  // 기도 승인: 관리자가 본 버전(edit_count)을 함께 보내면, 그 사이 성도가 고친 글은 승인하지 않고 stale로 돌려준다
  const versions = Array.isArray(body?.versions) ? body.versions : null;
  if (versions && (kind !== 'prayer' || action !== 'approve' || versions.length !== seqs.length || !versions.every((n) => typeof n === 'number' && Number.isSafeInteger(n) && n >= 0))) {
    return jsonError('bad_request', 400);
  }
  try {
    if (versions) {
      const r = await callRpc<{ changed: number; stale: number[] }>('approve_prayers_checked', {
        p_event_slug: currentEventSlug(),
        p_seqs: seqs,
        p_versions: versions,
      });
      return jsonOk({ changed: r.changed, stale: r.stale ?? [] });
    }
    const changed = await callRpc<number>(RPC_BY_ACTION[action as keyof typeof RPC_BY_ACTION], {
      p_event_slug: currentEventSlug(),
      p_kind: kind,
      p_seqs: seqs,
      ...(action === 'approve' ? { p_from: 'pending' } : action === 'restore' ? { p_from: 'hidden' } : {}),
    });
    return jsonOk({ changed });
  } catch (err) {
    return handleServerError(err);
  }
}
