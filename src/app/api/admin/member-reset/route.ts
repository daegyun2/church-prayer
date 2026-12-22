import { NextRequest } from 'next/server';
import { requireAdmin } from '@/lib/adminAuth';
import { callRpc } from '@/lib/server/rpc';
import { handleServerError, jsonError, jsonOk, readJsonBody, str } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

/** 기도응답 기록 PIN 초기화: 본인 확인 후 새 임시 PIN을 정해 직접 알려 줌. 응답 기록은 보지 않는다 */
export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const body = await readJsonBody(request, 512);
  const phone = str(body?.phone);
  const pin = str(body?.pin);
  if (!phone || !pin) return jsonError('bad_request', 400);
  try {
    const r = await callRpc<{ ok: boolean; code: string; name?: string }>('member_admin_reset', {
      p_phone: phone.slice(0, 20),
      p_new_pin: pin,
    });
    if (!r.ok) return jsonError(r.code, r.code === 'not_found' ? 404 : 400);
    return jsonOk({ name: r.name });
  } catch (err) {
    return handleServerError(err);
  }
}
