import { NextRequest } from 'next/server';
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
    const [prayers, chats, participants] = await Promise.all(
      (['prayers', 'chats', 'participants'] as const).map(async (table) => {
        if (!supabaseAdmin) throw new RpcUnavailableError();
        const { count, error } = await supabaseAdmin.from(table).select('event_id', { count: 'exact', head: true }).eq('event_id', eventId);
        if (error) throw new Error(`${table}: ${error.message}`);
        return count ?? 0;
      })
    );
    return jsonOk({ counts: { prayers, chats, participants } });
  } catch (err) {
    return handleServerError(err);
  }
}

/**
 * 이 행사의 기도제목을 모두 완전히 지운다. ?all=1이면 응원 댓글과 참가자(함께한 성도 수)도.
 * 행이 사라지므로 이미 기도를 보냈던 폰도 다시 쓸 수 있다. 설정은 남는다. 참가자를 지운 폰은 동의 화면이 다시 뜬다(이름은 채워져 있음).
 * 예배 직전에도 비울 수 있게 날짜 잠금은 두지 않는다 (2026-12-27 사용자 결정)
 */
export async function DELETE(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try {
    const eventId = await currentEventId();
    if (!eventId) return jsonError('event_not_found', 404);
    const deleted = { prayers: 0, chats: 0, participants: 0 };
    // 참가자를 지우면 그 사람의 글도 함께 지워지므로(CASCADE) 글을 먼저 지워 건수를 센다
    for (const table of request.nextUrl.searchParams.get('all') === '1' ? (['prayers', 'chats', 'participants'] as const) : (['prayers'] as const)) {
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
