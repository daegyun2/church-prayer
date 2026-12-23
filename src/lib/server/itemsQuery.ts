import 'server-only';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { ItemFilters, likePattern } from '@/lib/admin/filters';
import { RpcUnavailableError } from '@/lib/server/rpc';

export const PRAYER_COLUMNS =
  'seq, participant_id, author_name, content, name_public, content_public, status, approved_seq, approved_at, display_status, displayed_at, flagged, flag_reasons, created_at, edited_at, edit_count';
export const CHAT_COLUMNS =
  'seq, participant_id, author_name, content, name_public, status, approved_seq, display_status, displayed_at, flagged, flag_reasons, created_at';

/**
 * 필터를 적용한 prayers/chats 조회 (관리자 목록, 엑셀 공용)
 * range: [from, to] 포함 인덱스
 */
export async function queryItems(eventId: string, f: ItemFilters, range: [number, number]) {
  if (!supabaseAdmin) throw new RpcUnavailableError();
  const table = f.kind === 'chat' ? 'chats' : 'prayers';
  let q = supabaseAdmin
    .from(table)
    .select(f.kind === 'chat' ? CHAT_COLUMNS : PRAYER_COLUMNS, { count: 'exact' })
    .eq('event_id', eventId);

  if (f.q) q = q.ilike('content', likePattern(f.q));
  if (f.name) q = q.ilike('author_name', likePattern(f.name));
  if (f.from) q = q.gte('created_at', f.from);
  if (f.to) q = q.lte('created_at', f.to);
  if (f.participantId) q = q.eq('participant_id', f.participantId);

  const shown = f.kind === 'chat' ? 'visible' : 'approved';
  switch (f.status) {
    case 'pending':
      q = q.eq('status', 'pending');
      break;
    case 'approved':
      q = q.eq('status', shown).eq('display_status', 'waiting');
      break;
    case 'displayed':
      q = q.eq('status', shown).eq('display_status', 'displayed');
      break;
    case 'skipped':
      q = q.eq('status', shown).eq('display_status', 'skipped');
      break;
    case 'hidden':
      q = q.eq('status', 'hidden');
      break;
    case 'deleted':
      q = q.eq('status', 'deleted');
      break;
    case 'flagged':
      q = q.eq('flagged', true).neq('status', 'deleted');
      break;
    default:
      // 전체: 삭제는 기본 제외 (상태 '삭제됨'으로 따로 조회)
      q = q.neq('status', 'deleted');
  }

  if (f.visibility === 'anon') q = q.eq('name_public', false);
  if (f.kind === 'prayer') {
    if (f.visibility === 'public') q = q.eq('content_public', true);
    if (f.visibility === 'private') q = q.eq('content_public', false);
  }

  switch (f.sort) {
    case 'seq_asc':
      q = q.order('seq', { ascending: true });
      break;
    case 'name_asc':
      q = q.order('author_name', { ascending: true }).order('seq', { ascending: true });
      break;
    case 'name_desc':
      q = q.order('author_name', { ascending: false }).order('seq', { ascending: true });
      break;
    default:
      q = q.order('seq', { ascending: false });
  }

  const { data, error, count } = await q.range(range[0], range[1]);
  if (error) throw new Error(`${table}: ${error.message}`);
  return { rows: (data ?? []) as unknown as Record<string, unknown>[], count: count ?? 0 };
}
