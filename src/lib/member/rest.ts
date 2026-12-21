'use client';

// 폰 → Supabase 직접 호출 (Vercel 미경유). supabase-js 대신 fetch만 사용해 번들을 가볍게 유지
import { PUBLIC_SUPABASE_ANON_KEY, PUBLIC_SUPABASE_URL } from '@/lib/publicEnv';

const headers = {
  apikey: PUBLIC_SUPABASE_ANON_KEY,
  Authorization: `Bearer ${PUBLIC_SUPABASE_ANON_KEY}`,
};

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
    return await fetch(url, { ...init, signal: controller.signal, cache: 'no-store' });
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
    `&event_id=eq.${encodeURIComponent(eventId)}&feed_seq=gt.${afterSeq}&order=feed_seq.asc&limit=${limit}`;
  const res = await fetchWithTimeout(url, { headers });
  if (!res.ok) throw new Error(`feed ${res.status}`);
  return (await res.json()) as FeedItem[];
}

/** 최근 N개 전체 (오름차순으로 반환) — 첫 로드와 60초 주기 재동기화(숨김 반영)용 */
export async function fetchLatestFeed(eventId: string, limit = 200): Promise<FeedItem[]> {
  const url =
    `${PUBLIC_SUPABASE_URL}/rest/v1/chat_feed?select=${FEED_SELECT}` +
    `&event_id=eq.${encodeURIComponent(eventId)}&order=feed_seq.desc&limit=${limit}`;
  const res = await fetchWithTimeout(url, { headers });
  if (!res.ok) throw new Error(`feed ${res.status}`);
  const rows = (await res.json()) as FeedItem[];
  return rows.reverse();
}
