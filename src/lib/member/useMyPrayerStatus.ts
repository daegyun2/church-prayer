'use client';

// 나의 기도 순서: Supabase GET /rpc/get_my_prayers (Vercel 미경유)
// - 15초 ± 1초. 단, 내 앞에 10개 이하로 남으면 2초 (2026-12-28. 순서는 한 줄이라 이 조건인 폰은 많아야 11대 → 부하 거의 없음).
//   이 폰에 보낸 기도가 있고, 그중 아직 '끝나지 않은'(승인 대기·송출 대기) 것이 있을 때만
// - refreshKey가 바뀌면(기도를 고친 뒤) 끝난 기도라도 다시 확인
// - 화면이 안 보이면 멈추고, 다시 보이면 즉시 1회. 전부 송출됨·비공개·숨김이면 더 묻지 않음

import { useEffect, useRef, useState } from 'react';
import type { MyPrayer } from '@/lib/member/myPrayers';
import { MyPrayersResult, fetchMyPrayers } from '@/lib/member/rest';
import { EVENT_SLUG } from '@/lib/publicEnv';

const POLL_MS = 15_000;
const JITTER_MS = 1000;
const NEAR_AHEAD = 10;
const NEAR_POLL_MS = 2000;
const NEAR_JITTER_MS = 200;
const FINAL = new Set(['displayed', 'private', 'hidden']);

export function useMyPrayerStatus(deviceId: string, prayers: MyPrayer[], refreshKey = 0): MyPrayersResult | null {
  const [result, setResult] = useState<MyPrayersResult | null>(null);
  const resultRef = useRef<MyPrayersResult | null>(null);
  // 서버 번호가 있는 기도만 확인 대상 (번호가 없으면 아직 미전송함에 있음)
  const seqKey = prayers
    .map((p) => p.seq)
    .filter((s): s is number => typeof s === 'number')
    .join(',');

  useEffect(() => {
    if (!deviceId || !seqKey) return;
    const seqs = seqKey.split(',').map(Number);
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;

    const allFinal = () => {
      const r = resultRef.current;
      if (!r) return false;
      const byseq = new Map(r.items.map((i) => [i.seq, i.state]));
      return seqs.every((s) => FINAL.has(byseq.get(s) ?? ''));
    };

    /** 곧 내 차례 (본당 화면이 쉬는 중이면 급하지 않다) */
    const isNear = () => {
      const r = resultRef.current;
      return !!r && r.playing && r.items.some((i) => seqs.includes(i.seq) && i.state === 'waiting' && i.ahead !== null && i.ahead <= NEAR_AHEAD);
    };

    async function poll() {
      if (timer) clearTimeout(timer);
      timer = null;
      if (cancelled || document.hidden) return;
      try {
        const r = await fetchMyPrayers(EVENT_SLUG, deviceId);
        if (cancelled) return;
        resultRef.current = r;
        setResult(r);
      } catch {
        // 다음 주기에 다시
      }
      if (!cancelled && !allFinal()) {
        const [ms, jitter] = isNear() ? [NEAR_POLL_MS, NEAR_JITTER_MS] : [POLL_MS, JITTER_MS];
        timer = setTimeout(poll, ms + (Math.random() * 2 - 1) * jitter);
      }
    }

    const onVisibility = () => {
      if (!document.hidden) {
        if (!allFinal()) void poll();
      } else if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };
    void poll();
    document.addEventListener('visibilitychange', onVisibility);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [deviceId, seqKey, refreshKey]);

  return result;
}
