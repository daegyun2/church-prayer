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
  // 서버에 이 기기의 참가 기록이 있는지. 지금 기기 ID로 보낸 요청의 응답만 반영 (동의 직후 이전 응답이 섞이지 않게)
  const [registered, setRegistered] = useState<boolean | null>(null);
  const idRef = useRef(participantId);
  idRef.current = participantId;

  const apply = (next: PublicEventInfo | null, sentId: string | null) => {
    if (!next) return;
    setInfo(next);
    if (sentId && sentId === idRef.current && typeof next.registered === 'boolean') setRegistered(next.registered);
  };

  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | null = null;
    let cancelled = false;

    const tick = async () => {
      if (cancelled) return;
      if (timer) clearTimeout(timer);
      timer = null;
      if (document.hidden) return;
      try {
        const sentId = idRef.current;
        const next = await touchParticipant(EVENT_SLUG, sentId);
        if (!cancelled) apply(next, sentId);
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
    setRegistered(null);
    if (!participantId) return;
    touchParticipant(EVENT_SLUG, participantId)
      .then((next) => apply(next, participantId))
      .catch(() => {});
  }, [participantId]);

  return { info, offline, registered };
}
