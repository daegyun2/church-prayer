'use client';

// 시연: 이 관리자 화면이 1초에 한 번씩 예시 글을 넣는다. 탭을 옮겨도 계속되고, 화면을 닫으면 멈춘다.

import { useCallback, useEffect, useRef, useState } from 'react';
import { AdminApiError, adminFetch } from '@/lib/admin/api';
import { DEMO_PER_TICK } from '@/lib/admin/demo';

export interface DemoCounts {
  prayers: number;
  chats: number;
  participants: number;
}

const MAX_FAILS = 5; // 연달아 이만큼 실패하면 멈춤

function failText(err: unknown): string | null {
  if (!(err instanceof AdminApiError)) return null;
  if (err.code === 'closed') return "기도제목 접수가 마감되어 있어요. 위 '접수'에서 접수 중으로 바꾼 뒤 다시 시작해 주세요.";
  if (err.code === 'demo_locked') return '예배 당일에는 시연을 시작할 수 없습니다.';
  if (err.status === 401) return '로그인이 풀려 시연을 멈췄습니다.';
  return null;
}

export function useDemo() {
  const [run, setRun] = useState<{ done: number; total: number } | null>(null);
  const [clearing, setClearing] = useState(false);
  const [counts, setCounts] = useState<DemoCounts | null>(null);
  const [locked, setLocked] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const activeRef = useRef(false);
  const stopRef = useRef(false);

  const refresh = useCallback(async (): Promise<DemoCounts | null> => {
    try {
      const d = await adminFetch<{ counts: DemoCounts; locked: boolean }>('/api/admin/demo');
      setCounts(d.counts);
      setLocked(d.locked);
      return d.counts;
    } catch {
      return null;
    }
  }, []);

  useEffect(() => {
    void refresh();
    return () => {
      stopRef.current = true;
    };
  }, [refresh]);

  const start = useCallback(
    async (total: number) => {
      if (activeRef.current) return;
      activeRef.current = true;
      stopRef.current = false;
      setMsg(null);
      setRun({ done: 0, total });
      let done = 0;
      let fails = 0;
      let error: string | null = null;
      for (let tick = 0; done < total && !stopRef.current; tick++) {
        const began = Date.now();
        try {
          const r = await adminFetch<{ added: number }>('/api/admin/demo', {
            body: { index: done, prayers: Math.min(DEMO_PER_TICK, total - done), chat: tick % 2 === 0 },
          });
          done += r.added;
          fails = 0;
          setRun({ done, total });
        } catch (err) {
          error = failText(err);
          if (!error && ++fails >= MAX_FAILS) error = '서버 연결이 좋지 않아 시연을 멈췄습니다.';
          if (error) break;
        }
        if (done < total) await new Promise((r) => setTimeout(r, Math.max(0, 1000 - (Date.now() - began))));
      }
      activeRef.current = false;
      setRun(null);
      setMsg(error ?? (done >= total ? `시연 기도 ${done}개를 모두 보냈습니다.` : `멈췄습니다. 시연 기도 ${done}개를 보냈습니다.`));
      void refresh();
    },
    [refresh]
  );

  const stop = useCallback(() => {
    stopRef.current = true;
  }, []);

  const clear = useCallback(async () => {
    if (activeRef.current) return;
    setClearing(true);
    setMsg(null);
    try {
      const { deleted } = await adminFetch<{ deleted: DemoCounts }>('/api/admin/demo', { method: 'DELETE' });
      setMsg(`지웠습니다: 시연 기도 ${deleted.prayers}개, 댓글 ${deleted.chats}개`);
    } catch {
      setMsg('지우지 못했습니다. 다시 눌러 주세요.');
    } finally {
      setClearing(false);
      void refresh();
    }
  }, [refresh]);

  return { run, clearing, counts, locked, msg, start, stop, clear, refresh };
}

export type Demo = ReturnType<typeof useDemo>;
