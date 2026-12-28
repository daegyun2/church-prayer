'use client';

// 폰 → Supabase 직접 호출 (Vercel 미경유). supabase-js 대신 fetch만 사용해 번들을 가볍게 유지
import { PUBLIC_SUPABASE_ANON_KEY, PUBLIC_SUPABASE_URL } from '@/lib/publicEnv';

// 조회(GET)는 키를 주소에 넣고 헤더를 붙이지 않는다 → 브라우저 CORS 사전 확인(OPTIONS)이 생기지 않음 (요청 수 절반)
// heartbeat(POST)는 JSON 헤더 때문에 사전 확인이 필요하지만, cache: 'no-store'를 빼면 브라우저가 1시간 재사용한다
const headers = {
  apikey: PUBLIC_SUPABASE_ANON_KEY,
  Authorization: `Bearer ${PUBLIC_SUPABASE_ANON_KEY}`,
};
const KEY_PARAM = `apikey=${encodeURIComponent(PUBLIC_SUPABASE_ANON_KEY)}`;

export interface PublicEventInfo {
  event_id: string;
  title: string;
  year: number;
  slogan: string;
  event_name: string;
  church_name: string;
  prayer_open: boolean;
  chat_open: boolean;
  prayer_max_len: number;
  chat_max_len: number;
  registered?: boolean | null; // 이 기기가 서버에 동의한 참가자로 있는지 (기기 ID를 보냈을 때만)
  amen_enabled?: boolean; // '함께 기도합니다' 켜짐 (관리자가 끌 수 있음)
  slogan_label?: string; // 2027년 표어 (기도카드 이미지용)
  slogan_highlight?: string;
  slogan_verse?: string;
  member_enabled?: boolean; // 기도응답 기록(/my) 켜짐 (기본 꺼짐, 2026-12-24)
  retention_until?: string | null; // 보관 기한 (동의 문구)
}

export interface FeedItem {
  feed_seq: number;
  chat_seq: number;
  display_name: string;
  content: string;
  created_at: string;
}

async function fetchWithTimeout(url: string, init: RequestInit, timeoutMs = 8000): Promise<Response> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    // GET은 no-store(오래된 피드 방지). POST는 원래 캐시되지 않으므로 기본값 → 사전 확인 결과 재사용
    return await fetch(url, { cache: init.method && init.method !== 'GET' ? 'default' : 'no-store', ...init, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/** heartbeat + 공개 행사 정보 (anon RPC: touch_participant) */
export async function touchParticipant(eventSlug: string, participantId: string | null): Promise<PublicEventInfo | null> {
  const res = await fetchWithTimeout(`${PUBLIC_SUPABASE_URL}/rest/v1/rpc/touch_participant`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_event_slug: eventSlug, p_participant_id: participantId }),
  });
  if (!res.ok) throw new Error(`touch ${res.status}`);
  return (await res.json()) as PublicEventInfo | null;
}

const FEED_SELECT = 'feed_seq,chat_seq,display_name,content,created_at';

/** 새 채팅만: feed_seq > afterSeq (오름차순) */
export async function fetchFeedAfter(eventId: string, afterSeq: number, limit = 100): Promise<FeedItem[]> {
  const url =
    `${PUBLIC_SUPABASE_URL}/rest/v1/chat_feed?select=${FEED_SELECT}` +
    `&event_id=eq.${encodeURIComponent(eventId)}&feed_seq=gt.${afterSeq}&order=feed_seq.asc&limit=${limit}&${KEY_PARAM}`;
  const res = await fetchWithTimeout(url, {});
  if (!res.ok) throw new Error(`feed ${res.status}`);
  return (await res.json()) as FeedItem[];
}

/** 최근 N개 전체 (오름차순으로 반환) — 첫 로드와 60초 주기 재동기화(숨김 반영)용 */
export async function fetchLatestFeed(eventId: string, limit = 200): Promise<FeedItem[]> {
  const url =
    `${PUBLIC_SUPABASE_URL}/rest/v1/chat_feed?select=${FEED_SELECT}` +
    `&event_id=eq.${encodeURIComponent(eventId)}&order=feed_seq.desc&limit=${limit}&${KEY_PARAM}`;
  const res = await fetchWithTimeout(url, {});
  if (!res.ok) throw new Error(`feed ${res.status}`);
  const rows = (await res.json()) as FeedItem[];
  return rows.reverse();
}

// ---------------------------------------------------------------------
// 기도 카드 (함께 기도하기) — prayer_cards: 승인된 공개 기도만, 익명은 '익명'
// rev: 카드가 생기거나 빠질 때 / crev: 공감 수가 바뀔 때. 둘 다 '마지막으로 받은 값 이후'만 받는다
// ---------------------------------------------------------------------
export interface PrayerCard {
  prayer_seq: number;
  ord: number; // 승인 순서
  display_name: string;
  content: string;
  created_at: string;
  removed: boolean;
  amen_count: number;
  rev: number;
  crev: number;
}
export interface CardCount {
  s: number; // prayer_seq
  o: number; // ord (= approved_seq, LED 카드 번호)
  n: number; // amen_count
  r: number; // crev
}

const CARD_SELECT = 'prayer_seq,ord,display_name,content,created_at,removed,amen_count,rev,crev';

/** 최근 카드 (승인 순서 역순) — 첫 로드, '더 보기'(beforeOrd) */
export async function fetchCards(eventId: string, limit: number, beforeOrd?: number): Promise<PrayerCard[]> {
  const url =
    `${PUBLIC_SUPABASE_URL}/rest/v1/prayer_cards?select=${CARD_SELECT}` +
    `&event_id=eq.${encodeURIComponent(eventId)}&removed=is.false` +
    (beforeOrd !== undefined ? `&ord=lt.${beforeOrd}` : '') +
    `&order=ord.desc&limit=${limit}&${KEY_PARAM}`;
  const res = await fetchWithTimeout(url, {});
  if (!res.ok) throw new Error(`cards ${res.status}`);
  return (await res.json()) as PrayerCard[];
}

/**
 * 바뀐 것만 한 번에 (요청 1번): 생기거나 빠진 카드(rev > afterRev) + 공감 수가 바뀐 카드(crev > afterCrev, 번호·숫자만)
 * STABLE RPC를 GET으로 → 헤더 없이 주소의 apikey만 → 사전 확인(OPTIONS) 없음
 */
export async function fetchWallChanges(
  eventId: string,
  afterRev: number,
  afterCrev: number,
  opts: { cards?: boolean; counts?: boolean } = {}
): Promise<{ cards: PrayerCard[]; counts: CardCount[] }> {
  const url =
    `${PUBLIC_SUPABASE_URL}/rest/v1/rpc/get_prayer_wall?p_event_id=${encodeURIComponent(eventId)}` +
    `&p_rev=${afterRev}&p_crev=${afterCrev}` +
    `&p_with_cards=${opts.cards === false ? 'false' : 'true'}&p_with_counts=${opts.counts === false ? 'false' : 'true'}&${KEY_PARAM}`;
  const res = await fetchWithTimeout(url, {});
  if (!res.ok) throw new Error(`wall ${res.status}`);
  const j = (await res.json()) as { cards: PrayerCard[]; counts: [number, number, number, number][] };
  return { cards: j.cards ?? [], counts: (j.counts ?? []).map(([s, o, n, r]) => ({ s, o, n, r })) };
}

export type AmenResult = { ok: boolean; code: string; count?: number; retry_after?: number };

/** '함께 기도합니다' (anon RPC: amen_prayer) */
export async function amenPrayer(eventSlug: string, participantId: string, prayerSeq: number): Promise<AmenResult> {
  const res = await fetchWithTimeout(`${PUBLIC_SUPABASE_URL}/rest/v1/rpc/amen_prayer`, {
    method: 'POST',
    headers: { ...headers, 'Content-Type': 'application/json' },
    body: JSON.stringify({ p_event_slug: eventSlug, p_participant_id: participantId, p_prayer_seq: prayerSeq }),
  });
  if (!res.ok) throw new Error(`amen ${res.status}`);
  return (await res.json()) as AmenResult;
}

// ---------------------------------------------------------------------
// 나의 기도 순서 (D) — 내용 없이 상태만. STABLE RPC GET
// ---------------------------------------------------------------------
export type MyPrayerState = 'pending' | 'waiting' | 'displayed' | 'private' | 'hidden';
export interface MyPrayerStatus {
  seq: number;
  state: MyPrayerState;
  ahead: number | null;
  edited?: boolean;
  can_replay?: boolean; // '화면에 한 번 더 보기'를 누를 수 있음 (화면에 나왔고 아직 안 눌렀음)
}
export interface MyPrayersResult {
  items: MyPrayerStatus[];
  page_sec: number;
  per_page?: number; // LED가 실제로 한 화면에 올린 평균 장수
  repeat: boolean;
  playing: boolean;
}

export async function fetchMyPrayers(eventSlug: string, participantId: string): Promise<MyPrayersResult> {
  const url =
    `${PUBLIC_SUPABASE_URL}/rest/v1/rpc/get_my_prayers?p_event_slug=${encodeURIComponent(eventSlug)}` +
    `&p_participant_id=${encodeURIComponent(participantId)}&${KEY_PARAM}`;
  const res = await fetchWithTimeout(url, {});
  if (!res.ok) throw new Error(`my ${res.status}`);
  return (await res.json()) as MyPrayersResult;
}
