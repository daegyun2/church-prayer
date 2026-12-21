import { NextRequest } from 'next/server';
import { requireAdmin } from '@/lib/adminAuth';
import { validateMeta, validateSettingsPatch } from '@/lib/admin/settingsSchema';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { callRpc, RpcUnavailableError } from '@/lib/server/rpc';
import { currentEventSlug } from '@/lib/server/eventSlug';
import { handleServerError, jsonError, jsonOk, readJsonBody } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

/** 행사 문구 + 전체 설정 */
export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try {
    if (!supabaseAdmin) throw new RpcUnavailableError();
    const { data, error } = await supabaseAdmin
      .from('events')
      .select('slug, title, year, slogan, closing_message, settings')
      .eq('slug', currentEventSlug())
      .maybeSingle();
    if (error) throw new Error(error.message);
    if (!data) return jsonError('event_not_found', 404);
    const defaults = await callRpc<Record<string, unknown>>('default_event_settings', {});
    return jsonOk({ event: { ...data, settings: { ...defaults, ...(data.settings as Record<string, unknown>) } } });
  } catch (err) {
    return handleServerError(err);
  }
}

/** 설정 일부 변경 { patch?: {...}, meta?: {title, year, slogan, closing_message} } */
export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const body = await readJsonBody(request, 8192);
  const patch = validateSettingsPatch(body?.patch ?? {});
  const meta = validateMeta(body?.meta);
  if (!patch || !meta) return jsonError('bad_request', 400);
  try {
    const result = await callRpc<{ ok: boolean; code?: string; settings?: Record<string, unknown> }>('update_event_settings', {
      p_event_slug: currentEventSlug(),
      p_patch: patch,
      p_meta: meta,
    });
    if (!result.ok) return jsonError(result.code ?? 'error', 400);
    return jsonOk({ settings: result.settings });
  } catch (err) {
    return handleServerError(err);
  }
}
