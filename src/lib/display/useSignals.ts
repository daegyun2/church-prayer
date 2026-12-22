'use client';

// LED·관리자 화면 전용 변경 신호 (폰은 사용 금지 — CLAUDE.md 2장)
// 2026-12-22: Supabase Realtime 대신 realtime_signals 버전을 Supabase REST로 직접 폴링 (Vercel 미경유)
//   - 행사 중(접수 중 또는 실시간·합심기도·마무리 모드) + 창이 보일 때: 1초
//   - 행사 중이 아닐 때(접수 마감 + 접속 안내): 15초
//   - 창이 안 보일 때: 10초, 다시 보이면 즉시 1회
// 버전이 올라간 신호 id('prayers' | 'chats' | 'settings')마다 onSignal 호출

import { useEffect, useRef, useState } from 'react';
import { PUBLIC_SUPABASE_ANON_KEY, PUBLIC_SUPABASE_URL } from '@/lib/publicEnv';

export type SignalId = 'prayers' | 'chats' | 'settings';

const ACTIVE_MS = 1000;
const IDLE_MS = 15_000;
const HIDDEN_MS = 10_000;
const TIMEOUT_MS = 5000;

/** 행사 중인지: 접수 중이거나 LED가 접속 안내가 아닌 모드 */
export function isEventActive(s: { prayer_open?: boolean; chat_open?: boolean; display_mode?: string } | null | undefined): boolean {
  if (!s) return true;
  return Boolean(s.prayer_open || s.chat_open || (s.display_mode && s.display_mode !== 'guide'));
}

export function useSignals(onSignal: (id: SignalId) => void, active: boolean) {
  const [connected, setConnected] = useState(true);
  const handlerRef = useRef(onSignal);
  handlerRef.current = onSignal;
  const activeRef = useRef(active);
  activeRef.current = active;
  const kickRef = useRef<() => void>(() => {});

  useEffect(() => {
    const versions = new Map<string, number>();
    let cancelled = false;
    let timer: ReturnType<typeof setTimeout> | null = null;
    let inFlight = false;
    let failures = 0;

    const bump = (id: unknown, version: unknown) => {
      if (typeof id !== 'string' || typeof version !== 'number') return;
      const prev = versions.get(id);
      if (prev !== undefined && version <= prev) return;
      versions.set(id, version);
      if (prev !== undefined && (id === 'prayers' || id === 'chats' || id === 'settings')) handlerRef.current(id);
    };

    const delay = () => (document.hidden ? HIDDEN_MS : activeRef.current ? ACTIVE_MS : IDLE_MS);
    const schedule = () => {
      if (cancelled) return;
      if (timer) clearTimeout(timer);
      timer = setTimeout(() => void poll(), delay());
    };

    const poll = async () => {
      if (cancelled || inFlight) return;
      inFlight = true;
      const controller = new AbortController();
      const abort = setTimeout(() => controller.abort(), TIMEOUT_MS);
      try {
        // 키를 주소에 넣고 헤더를 붙이지 않는다 → CORS 사전 확인(OPTIONS) 없이 요청 1번
        const res = await fetch(`${PUBLIC_SUPABASE_URL}/rest/v1/realtime_signals?select=id,version&apikey=${encodeURIComponent(PUBLIC_SUPABASE_ANON_KEY)}`, {
          cache: 'no-store',
          signal: controller.signal,
        });
        if (!res.ok) throw new Error(`signals ${res.status}`);
        const rows = (await res.json()) as { id: string; version: number }[];
        if (!cancelled) {
          rows.forEach((r) => bump(r.id, r.version));
          failures = 0;
          setConnected(true);
        }
      } catch {
        // 3번 연속 실패하면 '재연결 중' 표시. 다음 주기에 다시 시도
        failures += 1;
        if (!cancelled && failures >= 3) setConnected(false);
      } finally {
        clearTimeout(abort);
        inFlight = false;
        schedule();
      }
    };

    const now = () => {
      if (timer) clearTimeout(timer);
      timer = null;
      void poll();
    };
    kickRef.current = now;

    const onVisibility = () => {
      if (!document.hidden) now();
      else schedule();
    };

    now();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('online', now);
    return () => {
      cancelled = true;
      if (timer) clearTimeout(timer);
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('online', now);
    };
  }, []);

  // 행사 상태가 바뀌면(마감 → 접수 시작 등) 바로 새 주기로
  useEffect(() => {
    kickRef.current();
  }, [active]);

  return { connected };
}
