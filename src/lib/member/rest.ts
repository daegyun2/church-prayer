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
