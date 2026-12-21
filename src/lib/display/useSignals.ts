'use client';

// LED·관리자 화면 전용 실시간 신호 (폰은 사용 금지 — CLAUDE.md 2장)
// - Supabase Realtime: realtime_signals 테이블 변경 구독
// - 5초 백업 폴링: Supabase REST로 realtime_signals 버전 직접 조회 (Vercel 미경유)
// 버전이 올라간 신호 id('prayers' | 'chats' | 'settings')마다 onSignal 호출

import { createClient, RealtimeChannel, SupabaseClient } from '@supabase/supabase-js';
import { useEffect, useRef, useState } from 'react';
import { PUBLIC_SUPABASE_ANON_KEY, PUBLIC_SUPABASE_URL } from '@/lib/publicEnv';

export type SignalId = 'prayers' | 'chats' | 'settings';

let client: SupabaseClient | null = null;
function getClient(): SupabaseClient {
  if (!client) {
    client = createClient(PUBLIC_SUPABASE_URL, PUBLIC_SUPABASE_ANON_KEY, {
      auth: { persistSession: false, autoRefreshToken: false },
    });
  }
  return client;
}

const BACKUP_POLL_MS = 5000;

export function useSignals(channelName: string, onSignal: (id: SignalId) => void) {
  const [realtimeOk, setRealtimeOk] = useState(false);
  const handlerRef = useRef(onSignal);
  handlerRef.current = onSignal;

  useEffect(() => {
    const versions = new Map<string, number>();
    let cancelled = false;

    const bump = (id: unknown, version: unknown, silent = false) => {
      if (typeof id !== 'string' || typeof version !== 'number') return;
      const prev = versions.get(id);
      if (prev !== undefined && version <= prev) return;
      versions.set(id, version);
      if (!silent && prev !== undefined && (id === 'prayers' || id === 'chats' || id === 'settings')) {
        handlerRef.current(id);
      }
    };

    const poll = async (silent = false) => {
      try {
        const res = await fetch(`${PUBLIC_SUPABASE_URL}/rest/v1/realtime_signals?select=id,version`, {
          headers: { apikey: PUBLIC_SUPABASE_ANON_KEY, Authorization: `Bearer ${PUBLIC_SUPABASE_ANON_KEY}` },
          cache: 'no-store',
        });
        if (!res.ok || cancelled) return;
        const rows = (await res.json()) as { id: string; version: number }[];
        rows.forEach((r) => bump(r.id, r.version, silent));
      } catch {
        // 네트워크 오류: 다음 주기에 재시도
      }
    };

    void poll(true);
    const timer = setInterval(() => void poll(), BACKUP_POLL_MS);

    let channel: RealtimeChannel | null = null;
    try {
      channel = getClient()
        .channel(channelName)
        .on('postgres_changes', { event: '*', schema: 'public', table: 'realtime_signals' }, (payload) => {
          const row = payload.new as { id?: unknown; version?: unknown } | null;
          if (row) bump(row.id, row.version);
        })
        .subscribe((status) => {
          if (!cancelled) setRealtimeOk(status === 'SUBSCRIBED');
        });
    } catch {
      setRealtimeOk(false);
    }

    return () => {
      cancelled = true;
      clearInterval(timer);
      if (channel) void getClient().removeChannel(channel);
    };
  }, [channelName]);

  return { realtimeOk };
}
