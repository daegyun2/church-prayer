import { NextRequest } from 'next/server';
import { requireAdmin, verifyAdminPassword } from '@/lib/adminAuth';
import { callRpc } from '@/lib/server/rpc';
import { currentEventSlug } from '@/lib/server/eventSlug';
import { handleServerError, jsonError, jsonOk, readJsonBody, str } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

/**
 * 행사 데이터 영구 삭제 (기도·채팅·참가자). 비밀번호 재확인 + 확인 문구 필수
 * 행사 자체와 설정, 금칙어는 남는다
 */
export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const body = await readJsonBody(request, 1024);
  if (str(body?.confirm) !== '영구 삭제') return jsonError('confirm_required', 400);
  const check = verifyAdminPassword(str(body?.password) ?? '');
  if (!check.valid) return jsonError('wrong_password', 401);
  try {
    const result = await callRpc<Record<string, unknown>>('purge_event_data', { p_event_slug: currentEventSlug() });
    return jsonOk({ result });
  } catch (err) {
    return handleServerError(err);
  }
}
