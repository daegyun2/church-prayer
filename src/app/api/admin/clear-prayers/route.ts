import { NextRequest } from 'next/server';
import { isClearLocked } from '@/lib/admin/demo';
import { requireAdmin } from '@/lib/adminAuth';
import { currentEventId } from '@/lib/server/eventId';
import { handleServerError, jsonError, jsonOk } from '@/lib/server/http';
import { RpcUnavailableError } from '@/lib/server/rpc';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export const dynamic = 'force-dynamic';

/** 지금 저장된 글 수 (숨김·삭제한 글 포함) */
export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try {
    const eventId = await currentEventId();
    if (!eventId) return jsonError('event_not_found', 404);
    const [prayers, chats] = await Promise.all(
      (['prayers', 'chats'] as const).map(async (table) => {
        if (!supabaseAdmin) throw new RpcUnavailableError();
        const { count, error } = await supabaseAdmin.from(table).select('seq', { count: 'exact', head: true }).eq('event_id', eventId);
        if (error) throw new Error(`${table}: ${error.message}`);
        return count ?? 0;
      })
    );
    return jsonOk({ counts: { prayers, chats }, locked: isClearLocked() });
  } catch (err) {
    return handleServerError(err);
  }
}

/**
 * 테스트용: 이 행사의 기도제목을 모두 완전히 지운다 (?chats=1이면 응원 댓글도).
 * 행이 사라지므로 이미 기도를 보냈던 폰도 다시 쓸 수 있다. 참가자·설정은 남는다.
 * 예배 당일부터 보관 기간이 끝날 때까지(12/31~1/31)는 막는다 → 그때는 설정의 '행사 데이터 영구 삭제'(비밀번호)만
 */
export async function DELETE(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  if (isClearLocked()) return jsonError('clear_locked', 403);
  try {
    const eventId = await currentEventId();
    if (!eventId) return jsonError('event_not_found', 404);
    const deleted = { prayers: 0, chats: 0 };
    for (const table of request.nextUrl.searchParams.get('chats') === '1' ? (['prayers', 'chats'] as const) : (['prayers'] as const)) {
      if (!supabaseAdmin) throw new RpcUnavailableError();
      const { count, error } = await supabaseAdmin.from(table).delete({ count: 'exact' }).eq('event_id', eventId);
      if (error) throw new Error(`${table}: ${error.message}`);
      deleted[table] = count ?? 0;
    }
    return jsonOk({ deleted });
  } catch (err) {
    return handleServerError(err);
  }
}
