import 'server-only';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { ItemFilters } from '@/lib/admin/filters';
import { statusLabel } from '@/lib/admin/labels';
import { queryItems } from '@/lib/server/itemsQuery';
import { RpcUnavailableError } from '@/lib/server/rpc';

const PAGE = 1000; // Supabase REST 한 번 최대 행 수

/** 필터에 맞는 행 전체 (1000행씩 나눠 조회) */
export async function fetchAllItems(eventId: string, f: ItemFilters): Promise<Record<string, unknown>[]> {
  const all: Record<string, unknown>[] = [];
  for (let from = 0; ; from += PAGE) {
    const { rows, count } = await queryItems(eventId, f, [from, from + PAGE - 1]);
    all.push(...rows);
    if (rows.length < PAGE || all.length >= count) break;
  }
  return all;
}

export interface ParticipantRow {
  id: string;
  name: string;
  consented_at: string | null;
  first_seen_at: string | null;
  last_seen_at: string | null;
  is_blocked: boolean;
}

export async function fetchAllParticipants(eventId: string): Promise<ParticipantRow[]> {
  if (!supabaseAdmin) throw new RpcUnavailableError();
  const all: ParticipantRow[] = [];
  for (let from = 0; ; from += PAGE) {
    const { data, error } = await supabaseAdmin
      .from('participants')
      .select('id, name, consented_at, first_seen_at, last_seen_at, is_blocked')
      .eq('event_id', eventId)
      .order('first_seen_at', { ascending: true })
      .order('id', { ascending: true })
      .range(from, from + PAGE - 1);
    if (error) throw new Error(`participants: ${error.message}`);
    all.push(...((data ?? []) as ParticipantRow[]));
    if (!data || data.length < PAGE) break;
  }
  return all;
}

/** UTC ISO → "2026-12-31 23:15:02" (KST) */
export function kstText(iso: unknown): string {
  if (typeof iso !== 'string' || !iso) return '';
  const d = new Date(new Date(iso).getTime() + 9 * 3600 * 1000);
  return d.toISOString().replace('T', ' ').slice(0, 19);
}

const yesNo = (v: unknown) => (v ? '공개' : '비공개');

export interface Column {
  header: string;
  width: number;
  wrap?: boolean;
  value: (row: Record<string, unknown>) => string | number;
}

/** 이름은 원래 이름 그대로 (공개 여부는 별도 열) */
export const PRAYER_SHEET: Column[] = [
  { header: '접수번호', width: 10, value: (r) => Number(r.seq) },
  { header: '이름', width: 14, value: (r) => String(r.author_name ?? '') },
  { header: '기도내용', width: 70, wrap: true, value: (r) => String(r.content ?? '') },
  { header: '접수 일시(KST)', width: 21, value: (r) => kstText(r.created_at) },
  { header: '이름 공개', width: 11, value: (r) => yesNo(r.name_public) },
  { header: '기도내용 공개', width: 13, value: (r) => yesNo(r.content_public) },
  { header: '송출상태', width: 15, value: (r) => statusLabel('prayer', String(r.status), String(r.display_status)) },
  { header: '확인 필요 사유', width: 18, value: (r) => (Array.isArray(r.flag_reasons) ? r.flag_reasons.join(', ') : '') },
];

export const CHAT_SHEET: Column[] = [
  { header: '접수번호', width: 10, value: (r) => Number(r.seq) },
  { header: '이름', width: 14, value: (r) => String(r.author_name ?? '') },
  { header: '채팅내용', width: 60, wrap: true, value: (r) => String(r.content ?? '') },
  { header: '접수 일시(KST)', width: 21, value: (r) => kstText(r.created_at) },
  { header: '이름 공개', width: 11, value: (r) => yesNo(r.name_public) },
  { header: '송출상태', width: 15, value: (r) => statusLabel('chat', String(r.status), String(r.display_status)) },
  { header: '확인 필요 사유', width: 18, value: (r) => (Array.isArray(r.flag_reasons) ? r.flag_reasons.join(', ') : '') },
];

/** 참여 현황: 참가자별 기도·채팅 건수 (삭제 제외) */
export function participantSheet(
  participants: ParticipantRow[],
  prayers: Record<string, unknown>[],
  chats: Record<string, unknown>[]
): { columns: Column[]; rows: Record<string, unknown>[] } {
  const count = (rows: Record<string, unknown>[]) => {
    const m = new Map<string, number>();
    rows.forEach((r) => m.set(String(r.participant_id), (m.get(String(r.participant_id)) ?? 0) + 1));
    return m;
  };
  const pc = count(prayers);
  const cc = count(chats);
  const rows = participants.map((p, i) => ({ ...p, no: i + 1, prayers: pc.get(p.id) ?? 0, chats: cc.get(p.id) ?? 0 }));
  const columns: Column[] = [
    { header: '번호', width: 8, value: (r) => Number(r.no) },
    { header: '이름', width: 14, value: (r) => String(r.name ?? '') },
    { header: '기도제목 수', width: 12, value: (r) => Number(r.prayers) },
    { header: '채팅 수', width: 10, value: (r) => Number(r.chats) },
    { header: '동의 일시(KST)', width: 21, value: (r) => kstText(r.consented_at) },
    { header: '첫 접속(KST)', width: 21, value: (r) => kstText(r.first_seen_at) },
    { header: '마지막 접속(KST)', width: 21, value: (r) => kstText(r.last_seen_at) },
    { header: '차단', width: 8, value: (r) => (r.is_blocked ? '차단' : '') },
  ];
  return { columns, rows };
}
