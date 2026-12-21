import 'server-only';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { currentEventSlug } from '@/lib/server/eventSlug';
import { RpcUnavailableError } from '@/lib/server/rpc';

// 행사 id는 바뀌지 않으므로 인스턴스 메모리에 캐시 (정합성에 영향 없음)
let cached: { slug: string; id: string } | null = null;

export async function currentEventId(): Promise<string | null> {
  const slug = currentEventSlug();
  if (cached?.slug === slug) return cached.id;
  if (!supabaseAdmin) throw new RpcUnavailableError();
  const { data, error } = await supabaseAdmin.from('events').select('id').eq('slug', slug).maybeSingle();
  if (error) throw new Error(`events: ${error.message}`);
  if (!data) return null;
  cached = { slug, id: data.id as string };
  return cached.id;
}
