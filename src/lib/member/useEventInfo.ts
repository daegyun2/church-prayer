'use client';

// heartbeat(30초) + 공개 행사 정보. Supabase RPC 직접 호출 (Vercel 미경유)
// 화면이 숨겨지면 중단, 다시 보이면 즉시 1회 호출

import { useEffect, useRef, useState } from 'react';
import { EVENT_SLUG } from '@/lib/publicEnv';
import { PublicEventInfo, touchParticipant } from '@/lib/member/rest';

const HEARTBEAT_MS = 30_000;

export function useEventInfo(participantId: string | null) {
  const [info, setInfo] = useState<PublicEventInfo | null>(null);
  const [offline, setOffline] = useState(false);
  const idRef = useRef(participantId);
  idRef.current = participantId;

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const tick = async () => {
      if (cancelled) return;
      if (timer) clearTimeout(timer);
      timer = null;
      if (document.hidden) return;
      try {
        const next = await touchParticipant(EVENT_SLUG, idRef.current);
        if (!cancelled && next) setInfo(next);
        if (!cancelled) setOffline(false);
      } catch {
        if (!cancelled) setOffline(true);
      }
      if (!cancelled && !document.hidden) {
        // 동시 접속자의 요청이 한 순간에 몰리지 않도록 ±3초 지터
        timer = setTimeout(tick, HEARTBEAT_MS + (Math.random() * 6000 - 3000));
      }
    };

    const onVisibility = () => {
      if (!document.hidden) void tick();
      else if (timer) {
        clearTimeout(timer);
        timer = null;
      }
    };

    void tick();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', onVisibility);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', onVisibility);
    };
  }, []);

  // 참가 등록 직후 한 번 더 호출해 접속 상태 반영
  useEffect(() => {
    if (!participantId) return;
    touchParticipant(EVENT_SLUG, participantId).then((next) => next && setInfo(next)).catch(() => {});
  }, [participantId]);

  return { info, offline };
}
