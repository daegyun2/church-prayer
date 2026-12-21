import ExcelJS from 'exceljs';
import { NextRequest } from 'next/server';
import { requireAdmin } from '@/lib/adminAuth';
import { ItemFilters, parseFilters } from '@/lib/admin/filters';
import { DEFAULT_EVENT_NAME, churchName } from '@/lib/eventText';
import { toSafeCsvCell } from '@/lib/security';
import { supabaseAdmin } from '@/lib/supabaseAdmin';
import { currentEventId } from '@/lib/server/eventId';
import { currentEventSlug } from '@/lib/server/eventSlug';
import {
  CHAT_SHEET,
  Column,
  PRAYER_SHEET,
  fetchAllItems,
  fetchAllParticipants,
  participantSheet,
} from '@/lib/server/exportData';
import { handleServerError, jsonError } from '@/lib/server/http';
import { RpcUnavailableError } from '@/lib/server/rpc';

export const runtime = 'nodejs';
export const dynamic = 'force-dynamic';
export const maxDuration = 60;

type Scope = 'all' | 'prayer' | 'chat' | 'filtered';

interface Sheet {
  name: string;
  columns: Column[];
  rows: Record<string, unknown>[];
}

const BASE: Omit<ItemFilters, 'kind'> = {
  q: '',
  name: '',
  from: null,
  to: null,
  status: 'all', // 삭제(soft)된 글은 제외
  visibility: 'all',
  sort: 'seq_asc',
  participantId: null,
};

/**
 * 엑셀/CSV 내보내기 (관리자 전용, 비공개 기도 포함)
 *   scope=all       기도제목 + 실시간 채팅 + 참여 현황 (XLSX 3시트)
 *   scope=prayer    기도제목만
 *   scope=chat      채팅만
 *   scope=filtered  관리자 목록의 현재 필터 결과 (kind, q, name, from, to, status, visibility, sort)
 *   format=xlsx|csv (CSV는 시트 하나 — scope=all이면 400)
 */
export async function GET(request: NextRequest) {
  const denied = requireAdmin(request);
  if (denied) return denied;

  const params = request.nextUrl.searchParams;
  const scopeParam = params.get('scope');
  const scope: Scope = scopeParam === 'prayer' || scopeParam === 'chat' || scopeParam === 'filtered' ? scopeParam : 'all';
  const format = params.get('format') === 'csv' ? 'csv' : 'xlsx';
  if (format === 'csv' && scope === 'all') return jsonError('csv_needs_single_sheet', 400);

  try {
    if (!supabaseAdmin) throw new RpcUnavailableError();
    const eventId = await currentEventId();
    const { data: event } = await supabaseAdmin.from('events').select('title, year, settings').eq('slug', currentEventSlug()).maybeSingle();
    if (!eventId || !event) return jsonError('event_not_found', 404);

    const sheets: Sheet[] = [];
    let kindLabel: string;
    if (scope === 'filtered') {
      const f = parseFilters(params);
      const rows = await fetchAllItems(eventId, f);
      sheets.push({ name: f.kind === 'chat' ? '실시간 채팅' : '기도제목', columns: f.kind === 'chat' ? CHAT_SHEET : PRAYER_SHEET, rows });
      kindLabel = `${f.kind === 'chat' ? '채팅' : '기도제목'}_검색결과`;
    } else if (scope === 'prayer') {
      sheets.push({ name: '기도제목', columns: PRAYER_SHEET, rows: await fetchAllItems(eventId, { ...BASE, kind: 'prayer' }) });
      kindLabel = '기도제목';
    } else if (scope === 'chat') {
      sheets.push({ name: '실시간 채팅', columns: CHAT_SHEET, rows: await fetchAllItems(eventId, { ...BASE, kind: 'chat' }) });
      kindLabel = '채팅';
    } else {
      const [prayers, chats, participants] = await Promise.all([
        fetchAllItems(eventId, { ...BASE, kind: 'prayer' }),
        fetchAllItems(eventId, { ...BASE, kind: 'chat' }),
        fetchAllParticipants(eventId),
      ]);
      const ps = participantSheet(participants, prayers, chats);
      sheets.push(
        { name: '기도제목', columns: PRAYER_SHEET, rows: prayers },
        { name: '실시간 채팅', columns: CHAT_SHEET, rows: chats },
        { name: '참여 현황', columns: ps.columns, rows: ps.rows }
      );
      kindLabel = '전체';
    }

    const names = { ...(event.settings as Record<string, unknown>) };
    const filename = `${event.year}_${churchName(names)}_${String(names.event_name || DEFAULT_EVENT_NAME)}_${kindLabel}.${format}`;
    const body = format === 'csv' ? toCsv(sheets[0]) : await toXlsx(sheets);
    return new Response(body, {
      headers: {
        'Content-Type':
          format === 'csv' ? 'text/csv; charset=utf-8' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
        'Content-Disposition': contentDisposition(filename, `export.${format}`),
        'Cache-Control': 'no-store',
        'X-Content-Type-Options': 'nosniff',
      },
    });
  } catch (err) {
    return handleServerError(err);
  }
}

async function toXlsx(sheets: Sheet[]): Promise<ArrayBuffer> {
  const wb = new ExcelJS.Workbook();
  wb.created = new Date();
  for (const s of sheets) {
    const ws = wb.addWorksheet(s.name, { views: [{ state: 'frozen', ySplit: 1 }] });
    ws.columns = s.columns.map((c) => ({ header: c.header, width: c.width }));
    // 문자열은 문자열 값으로만 기록 → 수식으로 해석되지 않음
    for (const row of s.rows) ws.addRow(s.columns.map((c) => c.value(row)));
    s.columns.forEach((c, i) => {
      ws.getColumn(i + 1).alignment = c.wrap ? { wrapText: true, vertical: 'top' } : { vertical: 'top' };
    });
    const header = ws.getRow(1);
    header.font = { bold: true };
    header.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1EDE5' } };
    header.alignment = { vertical: 'middle' };
    ws.autoFilter = { from: { row: 1, column: 1 }, to: { row: s.rows.length + 1, column: s.columns.length } };
  }
  return (await wb.xlsx.writeBuffer()) as ArrayBuffer;
}

/** CSV: UTF-8 BOM + 수식 인젝션 방어(toSafeCsvCell). 줄바꿈은 따옴표 안에 그대로 유지 */
function toCsv(s: Sheet): string {
  const lines = [s.columns.map((c) => toSafeCsvCell(c.header)).join(',')];
  for (const row of s.rows) lines.push(s.columns.map((c) => toSafeCsvCell(c.value(row))).join(','));
  return `\uFEFF${lines.join('\r\n')}\r\n`;
}

/** 한글 파일명: RFC 5987 filename* + ASCII 대체 이름 */
function contentDisposition(filename: string, fallback: string): string {
  const safe = filename.replace(/[\\/:*?"<>|\r\n]+/g, '_').trim();
  const encoded = encodeURIComponent(safe).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return `attachment; filename="${fallback}"; filename*=UTF-8''${encoded}`;
}
