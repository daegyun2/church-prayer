// 관리자 목록·엑셀 공용 필터 (M4 목록과 M5 "현재 필터 적용 결과" 다운로드가 같은 규칙을 쓴다)

export type ItemKind = 'prayer' | 'chat';
export type StatusFilter = 'all' | 'pending' | 'approved' | 'displayed' | 'hidden' | 'deleted' | 'skipped' | 'flagged';
export type VisibilityFilter = 'all' | 'public' | 'private' | 'anon';
export type SortKey = 'seq_asc' | 'seq_desc' | 'name_asc' | 'name_desc';

export interface ItemFilters {
  kind: ItemKind;
  q: string; // 내용 키워드
  name: string; // 이름 검색
  from: string | null; // ISO (UTC)
  to: string | null; // ISO (UTC)
  status: StatusFilter;
  visibility: VisibilityFilter;
  sort: SortKey;
  participantId: string | null;
}

const STATUSES: StatusFilter[] = ['all', 'pending', 'approved', 'displayed', 'hidden', 'deleted', 'skipped', 'flagged'];
const VISIBILITIES: VisibilityFilter[] = ['all', 'public', 'private', 'anon'];
const SORTS: SortKey[] = ['seq_asc', 'seq_desc', 'name_asc', 'name_desc'];

function pick<T extends string>(value: string | null, allowed: readonly T[], fallback: T): T {
  return value && (allowed as readonly string[]).includes(value) ? (value as T) : fallback;
}

function isoOrNull(value: string | null): string | null {
  if (!value) return null;
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function parseFilters(params: URLSearchParams): ItemFilters {
  const pid = params.get('participantId');
  return {
    kind: params.get('kind') === 'chat' ? 'chat' : 'prayer',
    q: (params.get('q') ?? '').trim().slice(0, 100),
    name: (params.get('name') ?? '').trim().slice(0, 40),
    from: isoOrNull(params.get('from')),
    to: isoOrNull(params.get('to')),
    status: pick(params.get('status'), STATUSES, 'all'),
    visibility: pick(params.get('visibility'), VISIBILITIES, 'all'),
    sort: pick(params.get('sort'), SORTS, 'seq_desc'),
    participantId: pid && /^[0-9a-f-]{36}$/i.test(pid) ? pid : null,
  };
}

export function filtersToParams(f: Partial<ItemFilters>): URLSearchParams {
  const p = new URLSearchParams();
  Object.entries(f).forEach(([k, v]) => {
    if (v !== null && v !== undefined && v !== '' && v !== 'all') p.set(k, String(v));
  });
  return p;
}

/** LIKE 패턴 특수문자 이스케이프 */
export function likePattern(text: string): string {
  return `%${text.replace(/[\\%_]/g, (c) => `\\${c}`)}%`;
}
