import 'server-only';
import { supabaseAdmin } from '@/lib/supabaseAdmin';

export class RpcUnavailableError extends Error {
  constructor() {
    super('Supabase service_role이 설정되지 않았습니다 (SUPABASE_SERVICE_ROLE_KEY).');
  }
}

/**
 * service_role로 Supabase RPC 호출. DB 오류는 예외로 던진다.
 */
export async function callRpc<T>(fn: string, args: Record<string, unknown>): Promise<T> {
  if (!supabaseAdmin) throw new RpcUnavailableError();
  const { data, error } = await supabaseAdmin.rpc(fn, args);
  if (error) {
    throw new Error(`${fn}: ${error.message}`);
  }
  return data as T;
}
