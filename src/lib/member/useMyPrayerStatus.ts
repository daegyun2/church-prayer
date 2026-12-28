'use client';

// 나의 기도 순서: Supabase GET /rpc/get_my_prayers (Vercel 미경유)
// - 15초 ± 1초. 단, 내 앞에 20개 이하로 남으면 2초 (2026-12-28 사용자 결정. 순서는 한 줄이라 이 조건인 폰은 많아야 21대 → 부하 거의 없음).
//   그보다 멀어도 남은 시간의 1/3마다(2~15초) 확인 → 카드 속도를 빠르게 해도 폰이 뒤처지지 않게 (2026-12-28)
//   이 폰에 보낸 기도가 있고, 그중 아직 '끝나지 않은'(승인 대기·송출 대기) 것이 있을 때만
// - refreshKey가 바뀌면(기도를 고친 뒤) 끝난 기도라도 다시 확인
// - 화면이 안 보이면 멈추고, 다시 보이면 즉시 1회. 전부 송출됨·비공개·숨김이면 더 묻지 않음

import { useEffect, useRef, useState } from 'react';
import type { MyPrayer } from '@/lib/member/myPrayers';
import { MyPrayersResult, fetchMyPrayers } from '@/lib/member/rest';
import { EVENT_SLUG } from '@/lib/publicEnv';

const POLL_MS = 15_000;
const JITTER_MS = 1000;
const CARDS_PER_PAGE = 4; // page_sec = 카드 4장이 올라가는 시간
const NEAR_AHEAD = 20;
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

    /** 다음 확인까지 기다릴 시간. 본당 화면이 쉬는 중이어도 앞쪽 폰은 자주 본다(시작하자마자 바로 나오므로) */
    const nextDelay = (): number => {
      const r = resultRef.current;
      let ms = POLL_MS;
      for (const i of r?.items ?? []) {
        if (!r || !seqs.includes(i.seq) || i.state !== 'waiting' || i.ahead === null) continue;
        const etaMs = (i.ahead * r.page_sec * 1000) / CARDS_PER_PAGE;
        if (i.ahead <= NEAR_AHEAD) ms = NEAR_POLL_MS;
        else if (r.playing) ms = Math.min(ms, Math.max(NEAR_POLL_MS, etaMs / 3));
      }
      const jitter = ms >= POLL_MS ? JITTER_MS : NEAR_JITTER_MS;
      return ms + (Math.random() * 2 - 1) * jitter;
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
        timer = setTimeout(poll, nextDelay());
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
