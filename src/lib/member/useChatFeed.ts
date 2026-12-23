'use client';

// 채팅 피드 폴링: Supabase REST 직접 (Vercel 미경유, Realtime 미사용)
// - 4초 ± 0.5초 지터로 feed_seq > lastSeq만 조회
// - 화면이 숨겨지면 중단, 다시 보이면 즉시 1회
// - 2026-12-24: 응원 댓글 칸이 화면에 보일 때(active)만. 다시 보이면 즉시 1회 (받은 위치는 유지)
// - 60초마다 최근 200개 전체 재조회 → 관리자가 숨긴 채팅을 폰에서도 제거

import { useEffect, useRef, useState } from 'react';
import { FeedItem, fetchFeedAfter, fetchLatestFeed } from '@/lib/member/rest';

const POLL_MS = 4000;
const JITTER_MS = 500;
const RESYNC_MS = 60_000;
const KEEP = 200;

export function useChatFeed(eventId: string | null, active = true) {
  const [items, setItems] = useState<FeedItem[]>([]);
  const lastSeqRef = useRef(0);
  const lastResyncRef = useRef(0);
  const pokeRef = useRef<() => void>(() => {});

  useEffect(() => {
    lastSeqRef.current = 0;
    lastResyncRef.current = 0;
    setItems([]);
  }, [eventId]);

  useEffect(() => {
    if (!eventId || !active) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let running = false;

    const schedule = () => {
      if (cancelled || document.hidden) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(poll, POLL_MS + (Math.random() * 2 * JITTER_MS - JITTER_MS));
    };

    async function poll() {
      if (cancelled || running) return;
      if (timer) clearTimeout(timer);
      timer = null;
      if (document.hidden) return;
      running = true;
      try {
        const now = Date.now();
        if (lastResyncRef.current === 0 || now - lastResyncRef.current >= RESYNC_MS) {
          const latest = await fetchLatestFeed(eventId!, KEEP);
          if (cancelled) return;
          lastResyncRef.current = now;
          lastSeqRef.current = latest.length ? latest[latest.length - 1].feed_seq : lastSeqRef.current;
          setItems(latest);
        } else {
          const fresh = await fetchFeedAfter(eventId!, lastSeqRef.current);
          if (cancelled) return;
          if (fresh.length) {
            lastSeqRef.current = fresh[fresh.length - 1].feed_seq;
            setItems((prev) => {
              const seen = new Set(prev.map((i) => i.feed_seq));
              const merged = prev.concat(fresh.filter((i) => !seen.has(i.feed_seq)));
              return merged.length > KEEP ? merged.slice(merged.length - KEEP) : merged;
            });
          }
        }
      } catch {
        // 일시적 네트워크 오류: 다음 주기에 다시 시도
      } finally {
        running = false;
        schedule();
      }
    }

    pokeRef.current = () => void poll();

    const onVisibility = () => {
      if (!document.hidden) void poll();
      else if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };

    void poll();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onVisibility);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onVisibility);
    };
  }, [eventId, active]);

  /** 내 채팅 전송 직후 빨리 보이도록 즉시 조회 */
  const refreshSoon = () => setTimeout(() => pokeRef.current(), 600);

  return { items, refreshSoon };
}
