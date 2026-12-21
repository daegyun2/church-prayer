import { NextRequest } from 'next/server';
import { requireAdmin } from '@/lib/adminAuth';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { RpcUnavailableError } from '@/lib/server/rpc';
import { handleServerError, jsonError, jsonOk, readJsonBody, str } from '@/lib/server/http';

export const dynamic = 'force-dynamic';

/** 금칙어 목록 (전체 행사 공용) */
export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  try {
    if (!supabaseAdmin) throw new RpcUnavailableError();
    const { data, error } = await supabaseAdmin.from('banned_words').select('word').order('word');
    if (error) throw new Error(error.message);
    return jsonOk({ words: (data ?? []).map((r) => r.word as string) });
  } catch (err) {
    return handleServerError(err);
  }
}

/** 추가 { word } 또는 삭제 { word, remove: true } */
export async function POST(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;
  const body = await readJsonBody(request, 1024);
  const word = (str(body?.word) ?? '').trim();
  if (word.length < 1 || word.length > 50) return jsonError('bad_request', 400);
  try {
    if (!supabaseAdmin) throw new RpcUnavailableError();
    const { error } =
      body?.remove === true
        ? await supabaseAdmin.from('banned_words').delete().eq('word', word)
        : await supabaseAdmin.from('banned_words').upsert({ word }, { onConflict: 'word', ignoreDuplicates: true });
    if (error) throw new Error(error.message);
    return jsonOk({});
  } catch (err) {
    return handleServerError(err);
  }
}
