import { randomUUID } from 'crypto';
import { NextRequest } from 'next/server';
import { DEMO_PER_TICK, isDemoLocked } from '@/lib/admin/demo';
import { requireAdmin } from '@/lib/adminAuth';
import { DEMO_ID_MAX, DEMO_ID_MIN, demoChat, demoName, demoPrayer, newDemoId } from '@/lib/server/demoData';
import { currentEventId } from '@/lib/server/eventId';
import { currentEventSlug } from '@/lib/server/eventSlug';
import { handleServerError, jsonError, jsonOk, readJsonBody } from '@/lib/server/http';
import { RpcUnavailableError, callRpc } from '@/lib/server/rpc';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export const dynamic = 'force-dynamic';

type Result = { ok: boolean; code: string };

const TABLES = [
  { table: 'chats', column: 'participant_id' },
  { table: 'prayers', column: 'participant_id' },
  { table: 'participants', column: 'id' },
] as const;

/** 지금 남아 있는 시연·테스트 글 수 */
export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try {
    const eventId = await currentEventId();
    if (!eventId) return jsonError('event_not_found', 404);
    const counts: Record<string, number> = {};
    await Promise.all(
      TABLES.map(async ({ table, column }) => {
        if (!supabaseAdmin) throw new RpcUnavailableError();
        const { count, error } = await supabaseAdmin
          .from(table)
          .select(column, { count: 'exact', head: true })
          .eq('event_id', eventId)
          .gte(column, DEMO_ID_MIN)
          .lte(column, DEMO_ID_MAX);
        if (error) throw new Error(`${table}: ${error.message}`);
        counts[table] = count ?? 0;
      })
    );
    return jsonOk({ counts, locked: isDemoLocked() });
  } catch (err) {
    return handleServerError(err);
  }
}

/** 시연 글 한 묶음 넣기 { index, prayers(1~4), chat }. 성도 글과 같은 접수 함수를 그대로 쓴다 */
export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  if (isDemoLocked()) return jsonError('demo_locked', 403);
  const body = await readJsonBody(request, 1024);
  const index = Number(body?.index);
  const prayers = Number(body?.prayers);
  if (!Number.isInteger(index) || index < 0 || index > 100_000 || !Number.isInteger(prayers) || prayers < 1 || prayers > DEMO_PER_TICK) {
    return jsonError('bad_request', 400);
  }
  const slug = currentEventSlug();
  try {
    const results = await Promise.all(
      Array.from({ length: prayers }, async (_, k) => {
        const i = index + k;
        const id = newDemoId();
        const name = demoName(i);
        const joined = await callRpc<Result>('consent_participant', { p_event_slug: slug, p_participant_id: id, p_name: name, p_ip_hash: null });
        if (!joined.ok) return joined;
        const sent = await callRpc<Result>('submit_prayer', {
          p_event_slug: slug,
          p_participant_id: id,
          p_name: name,
          p_content: demoPrayer(i),
          p_name_public: i % 4 !== 3, // 넷 중 하나는 익명
          p_content_public: true,
          p_client_request_id: randomUUID(),
        });
        // 댓글은 채팅 접수가 마감이면 그냥 넘어간다
        if (k === 0 && body?.chat === true) {
          await callRpc<Result>('submit_chat', {
            p_event_slug: slug,
            p_participant_id: id,
            p_name: name,
            p_content: demoChat(Math.floor(index / DEMO_PER_TICK / 2)),
            p_name_public: true,
            p_client_request_id: randomUUID(),
          });
        }
        return sent;
      })
    );
    const added = results.filter((r) => r.ok).length;
    if (added === 0) return jsonError(results[0].code, 409);
    return jsonOk({ added });
  } catch (err) {
    return handleServerError(err);
  }
}

/** 시연·테스트 글만 지우기. 테스트 전용 기기 번호 범위 밖(실제 성도)은 건드리지 않는다 */
export async function DELETE(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try {
    const eventId = await currentEventId();
    if (!eventId) return jsonError('event_not_found', 404);
    const deleted: Record<string, number> = {};
    for (const { table, column } of TABLES) {
      if (!supabaseAdmin) throw new RpcUnavailableError();
      const { count, error } = await supabaseAdmin
        .from(table)
        .delete({ count: 'exact' })
        .eq('event_id', eventId)
        .gte(column, DEMO_ID_MIN)
        .lte(column, DEMO_ID_MAX);
      if (error) throw new Error(`${table}: ${error.message}`);
      deleted[table] = count ?? 0;
    }
    return jsonOk({ deleted });
  } catch (err) {
    return handleServerError(err);
  }
}
