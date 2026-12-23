'use client';

// 함께 기도하기 카드 목록: Supabase REST 직접 폴링 (Vercel 미경유, Realtime 미사용)
// - '함께 기도해요' 칸이 화면에 보이고(active) 폰 화면이 켜져 있을 때만 10초 ± 1초. 숨기면 멈추고, 다시 보이면 즉시 1회 (2026-12-24: 탭 대신 한 화면)
// - 첫 로드: 최근 40장. 이후에는 바뀐 것만: 카드(rev) + 공감 수(crev, 번호·숫자만)
// - 숨김·삭제된 카드는 removed 표시로 와서 목록에서 지운다

import { useCallback, useEffect, useRef, useState } from 'react';
import { PrayerCard, fetchCards, fetchWallChanges } from '@/lib/member/rest';

const POLL_MS = 10_000;
const JITTER_MS = 1000;
const PAGE = 40;

function maxOf(list: { rev: number }[], key: 'rev' | 'crev' = 'rev', start = 0) {
  return list.reduce((m, c) => Math.max(m, (c as unknown as Record<string, number>)[key]), start);
}

export function usePrayerWall(eventId: string | null, active: boolean, countsEnabled: boolean) {
  const [cards, setCards] = useState<PrayerCard[]>([]); // 승인 순서 역순 (최신 위)
  const [loaded, setLoaded] = useState(false);
  const [hasOlder, setHasOlder] = useState(false);
  const [error, setError] = useState(false);
  const revRef = useRef(0);
  const crevRef = useRef(0);
  const firstRef = useRef(true);
  const cardsRef = useRef<PrayerCard[]>([]);
  const countsEnabledRef = useRef(countsEnabled);
  countsEnabledRef.current = countsEnabled;
  const pokeRef = useRef<() => void>(() => {});

  const commit = (next: PrayerCard[]) => {
    cardsRef.current = next;
    setCards(next);
  };

  useEffect(() => {
    // 행사가 바뀌면 처음부터
    firstRef.current = true;
    revRef.current = 0;
    crevRef.current = 0;
    commit([]);
    setLoaded(false);
  }, [eventId]);

  useEffect(() => {
    if (!eventId || !active) return;
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let running = false;

    const schedule = () => {
      if (cancelled || document.hidden) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(poll, POLL_MS + (Math.random() * 2 - 1) * JITTER_MS);
    };

    async function poll() {
      if (cancelled || running) return;
      if (timer) clearTimeout(timer);
      timer = null;
      if (document.hidden) return;
      running = true;
      try {
        if (firstRef.current) {
          const list = await fetchCards(eventId!, PAGE);
          if (cancelled) return;
          firstRef.current = false;
          revRef.current = maxOf(list, 'rev', revRef.current);
          crevRef.current = maxOf(list, 'crev', crevRef.current);
          commit(list);
          setHasOlder(list.length >= PAGE);
          setLoaded(true);
        } else {
          let next = cardsRef.current;
          let changed = false;
          // 바뀐 카드 + 바뀐 공감 수를 요청 1번으로 (관리자가 공감을 끄면 공감 수는 받지 않음)
          const { cards: changes, counts } = await fetchWallChanges(eventId!, revRef.current, crevRef.current, {
            counts: countsEnabledRef.current,
          });
          if (cancelled) return;
          if (changes.length) {
            revRef.current = maxOf(changes, 'rev', revRef.current);
            const byId = new Map(next.map((c) => [c.prayer_seq, c]));
            const minOrd = next.length ? next[next.length - 1].ord : -Infinity;
            for (const c of changes) {
              if (c.removed) byId.delete(c.prayer_seq);
              else if (byId.has(c.prayer_seq) || c.ord > minOrd || next.length < PAGE) byId.set(c.prayer_seq, c);
            }
            next = Array.from(byId.values()).sort((a, b) => b.ord - a.ord);
            changed = true;
          }
          if (counts.length) {
            crevRef.current = counts.reduce((m, c) => Math.max(m, c.r), crevRef.current);
            const map = new Map(counts.map((c) => [c.s, c.n]));
            next = next.map((c) => (map.has(c.prayer_seq) ? { ...c, amen_count: Math.max(c.amen_count, map.get(c.prayer_seq)!) } : c));
            changed = true;
          }
          if (changed) commit(next);
        }
        setError(false);
      } catch {
        setError(true); // 일시적 네트워크 오류: 다음 주기에 다시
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

  /** 더 이전 카드 40장 */
  const loadOlder = useCallback(async () => {
    if (!eventId) return;
    const cur = cardsRef.current;
    const minOrd = cur.length ? cur[cur.length - 1].ord : undefined;
    try {
      const older = await fetchCards(eventId, PAGE, minOrd);
      const seen = new Set(cur.map((c) => c.prayer_seq));
      commit(cur.concat(older.filter((c) => !seen.has(c.prayer_seq))));
      setHasOlder(older.length >= PAGE);
    } catch {
      setError(true);
    }
  }, [eventId]);

  /** 내가 누른 공감을 바로 반영 (서버가 돌려준 수) */
  const setCount = useCallback((prayerSeq: number, count: number) => {
    commit(cardsRef.current.map((c) => (c.prayer_seq === prayerSeq ? { ...c, amen_count: Math.max(c.amen_count, count) } : c)));
  }, []);

  return { cards, loaded, hasOlder, error, loadOlder, setCount, refresh: () => pokeRef.current() };
}
