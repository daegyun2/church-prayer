import 'server-only';
import { currentEventId } from '@/lib/server/eventId';
import { currentEventSlug } from '@/lib/server/eventSlug';
import { callRpc } from '@/lib/server/rpc';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

/** 불빛 수(승인 대기 + 승인 기도)를 지금 바로 센다. 실패하면 null */
async function countLit(): Promise<number | null> {
  try {
    const eventId = await currentEventId();
    if (!eventId || !supabaseAdmin) return null;
    const { count, error } = await supabaseAdmin
      .from('prayers')
      .select('seq', { count: 'exact', head: true })
      .eq('event_id', eventId)
      .in('status', ['pending', 'approved']);
    return error ? null : count;
  } catch {
    return null;
  }
}

/**
 * LED 화면 상태. get_display_state의 집계는 10초 캐시(get_stats)라 숫자가 카드보다 늦게 한꺼번에 뛴다
 * → 불빛 수만 직접 세어 덮어쓴다 (2026-12-27). LED 몇 대만 부르므로 부담이 작다. 세지 못하면 캐시 값을 쓴다
 */
export async function loadDisplayState<T extends object>(): Promise<T | null> {
  const [state, lit] = await Promise.all([callRpc<(T & { counts?: object }) | null>('get_display_state', { p_event_slug: currentEventSlug() }), countLit()]);
  if (!state || lit === null) return state;
  return { ...state, counts: { ...state.counts, lit } };
}
