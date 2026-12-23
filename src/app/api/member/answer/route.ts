import { NextRequest } from 'next/server';
import { isSameOriginRequest } from '@/lib/security';
import { callRpc } from '@/lib/server/rpc';
import { handleServerError, jsonError, jsonOk, readJsonBody, str } from '@/lib/server/http';
import { memberStatus, readMemberToken, memberOffResponse } from '@/lib/server/memberSession';

export const dynamic = 'force-dynamic';

/** 응답 기록 저장 (응답 완료 여부, 응답 날짜, 응답 내용 1,000자) — 본인 기도만 */
export async function POST(request: NextRequest) {
  const off = await memberOffResponse();
  if (off) return off;
  if (!isSameOriginRequest(request)) return jsonError('bad_origin', 403);
  const token = readMemberToken(request);
  if (!token) return jsonError('unauthorized', 401);
  const body = await readJsonBody(request, 8192);
  const seq = body?.seq;
  const answered = body?.answered;
  const answeredOn = str(body?.answeredOn);
  const note = str(body?.note) ?? '';
  if (typeof seq !== 'number' || !Number.isSafeInteger(seq) || typeof answered !== 'boolean') return jsonError('bad_request', 400);
  if (answeredOn !== null && !/^\d{4}-\d{2}-\d{2}$/.test(answeredOn)) return jsonError('bad_request', 400);
  if (note.length > 1000) return jsonError('invalid_length', 400);
  try {
    const r = await callRpc<{ ok: boolean; code: string }>('member_save_answer', {
      p_token: token,
      p_prayer_seq: seq,
      p_answered: answered,
      p_answered_on: answered ? answeredOn : null,
      p_note: note,
    });
    if (!r.ok) return jsonError(r.code, memberStatus(r.code));
    return jsonOk({});
  } catch (err) {
    return handleServerError(err);
  }
}
