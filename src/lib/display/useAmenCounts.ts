'use client';

// LED 기도 카드의 '함께 기도합니다' 수
// Supabase GET /rpc/get_prayer_wall (공감 수만, 바뀐 것만) — LED 1대라 부하는 무시할 수준
// 카드 번호는 ord(= approved_seq, LED 대기열의 seq)

import { useEffect, useState } from 'react';
import { fetchWallChanges } from '@/lib/member/rest';

const POLL_MS = 5000;

export function useAmenCounts(eventId: string | null, active: boolean): Map<number, number> {
  const [counts, setCounts] = useState<Map<number, number>>(() => new Map());

  useEffect(() => {
    if (!eventId || !active) return;
    let cancelled = false;
    let crev = 0;
    let timer: ReturnType<typeof setTimeout> | null = null;
    const poll = async () => {
      if (timer) clearTimeout(timer);
      timer = null;
      if (cancelled) return;
      if (!document.hidden) {
        try {
          // 처음에는 전부(최대 500씩 이어 받기), 이후 바뀐 것만
          for (let round = 0; round < 10; round++) {
            const { counts: list } = await fetchWallChanges(eventId, Number.MAX_SAFE_INTEGER, crev, { cards: false });
            if (cancelled) return;
            if (!list.length) break;
            crev = list.reduce((m, c) => Math.max(m, c.r), crev);
            setCounts((prev) => {
              const next = new Map(prev);
              for (const c of list) if (c.n > 0) next.set(c.o, c.n);
              return next;
            });
            if (list.length < 500) break;
          }
        } catch {
          // 다음 주기에 다시
        }
      }
      if (!cancelled) timer = setTimeout(poll, POLL_MS);
    };
    void poll();
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
    };
  }, [eventId, active]);

  return counts;
}
