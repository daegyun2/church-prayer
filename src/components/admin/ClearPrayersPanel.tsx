'use client';

import { useCallback, useEffect, useState } from 'react';
import { Btn, Panel } from '@/components/admin/ui';
import { adminFetch } from '@/lib/admin/api';

interface Counts {
  prayers: number;
  chats: number;
}

/** 테스트 뒤 정리: 기도제목(원하면 댓글도)을 모두 완전히 지운다. 지운 뒤에는 같은 폰으로 다시 기도를 보낼 수 있다 */
export function ClearPrayersPanel({ disabled, onCleared }: { disabled: boolean; onCleared: () => void }) {
  const [counts, setCounts] = useState<Counts | null>(null);
  const [locked, setLocked] = useState(false);
  const [withChats, setWithChats] = useState(false);
  const [working, setWorking] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  const refresh = useCallback(async (): Promise<Counts | null> => {
    try {
      const d = await adminFetch<{ counts: Counts; locked: boolean }>('/api/admin/clear-prayers');
      setCounts(d.counts);
      setLocked(d.locked);
      return d.counts;
    } catch {
      return null;
    }
  }, []);
  useEffect(() => void refresh(), [refresh, disabled]);

  const onClear = async () => {
    setWorking(true);
    setMsg(null);
    try {
      const c = await refresh(); // 확인 창에 지금 건수를 보여 준다
      if (!c) {
        setMsg('건수를 확인하지 못했습니다. 다시 눌러 주세요.');
        return;
      }
      const what = `기도제목 ${c.prayers}개${withChats ? `와 응원 댓글 ${c.chats}개` : ''}`;
      if (!window.confirm(`${what}를 모두 지울까요?\n성도님이 직접 보낸 글도 함께 지워지고, 되돌릴 수 없습니다.`)) return;
      const { deleted } = await adminFetch<{ deleted: Counts }>(`/api/admin/clear-prayers${withChats ? '?chats=1' : ''}`, { method: 'DELETE' });
      setMsg(`지웠습니다: 기도제목 ${deleted.prayers}개${withChats ? `, 응원 댓글 ${deleted.chats}개` : ''}`);
      onCleared();
      void refresh();
    } catch {
      setMsg('지우지 못했습니다. 다시 눌러 주세요.');
    } finally {
      setWorking(false);
    }
  };

  const nothing = !counts || (counts.prayers === 0 && !(withChats && counts.chats > 0));
  return (
    <Panel title="기도제목 모두 지우기">
      <label className="mb-2 flex min-h-[48px] items-center gap-3 text-[16px] text-ink">
        <input type="checkbox" className="h-6 w-6 accent-accent" checked={withChats} disabled={working || locked} onChange={(e) => setWithChats(e.target.checked)} />
        응원 댓글도 함께 지우기
      </label>
      <Btn variant="danger" className="w-full" disabled={disabled || working || locked || nothing} onClick={() => void onClear()}>
        {working ? '처리 중…' : '기도제목 모두 지우기'}
      </Btn>
      {msg && (
        <p role="status" className="mt-2 text-[15px] font-semibold text-ink">
          {msg}
        </p>
      )}
      <p className="mt-2 text-[14px] text-ink-sub">
        {locked
          ? "12월 31일부터 1월 31일까지는 진짜 기도를 지키기 위해 잠겨 있습니다. 꼭 지워야 하면 설정의 '행사 데이터 영구 삭제'를 쓰세요."
          : `${counts ? `지금 저장된 글: 기도제목 ${counts.prayers}개, 응원 댓글 ${counts.chats}개 (숨김·삭제한 글 포함). ` : ''}테스트 뒤 정리용입니다. 지운 뒤 폰을 새로고침하면 다시 기도를 보낼 수 있습니다.`}
      </p>
    </Panel>
  );
}
