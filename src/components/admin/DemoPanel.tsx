'use client';

import { useEffect, useState } from 'react';
import { DEMO_PER_TICK, DEMO_SIZES } from '@/lib/admin/demo';
import { Btn, Panel } from '@/components/admin/ui';
import type { Demo } from '@/components/admin/useDemo';

/** 시연: 예시 기도·댓글을 실제 접수와 같은 길로 넣고, 끝나면 그것만 지운다 */
export function DemoPanel({ demo }: { demo: Demo }) {
  const [size, setSize] = useState<number>(DEMO_SIZES[0]);
  const { run, clearing, counts, locked, msg, refresh } = demo;
  useEffect(() => void refresh(), [refresh]);
  const left = counts ? counts.prayers + counts.chats + counts.participants : 0;

  const onClear = async () => {
    const c = await refresh(); // 확인 창에 지금 건수를 보여 준다
    if (!c) return window.alert('건수를 확인하지 못했습니다. 다시 눌러 주세요.');
    if (window.confirm(`시연 글만 지울까요?\n시연 기도 ${c.prayers}개, 댓글 ${c.chats}개를 지웁니다. 되돌릴 수 없습니다.\n(성도님이 보낸 글은 그대로 남습니다)`)) void demo.clear();
  };

  return (
    <Panel title="시연">
      <div className="mb-1 text-[15px] font-semibold text-ink-sub">보낼 기도 수 (1초에 {DEMO_PER_TICK}개)</div>
      <div className="mb-3 grid grid-cols-3 gap-2">
        {DEMO_SIZES.map((n) => (
          <Btn key={n} variant={size === n ? 'primary' : 'outline'} aria-pressed={size === n} disabled={!!run} className="px-1" onClick={() => setSize(n)}>
            {n}개
          </Btn>
        ))}
      </div>
      <div className="grid gap-2 md:grid-cols-2">
        {run ? (
          <Btn variant="danger" onClick={demo.stop}>
            멈춤 ({run.done} / {run.total})
          </Btn>
        ) : (
          <Btn
            variant="primary"
            disabled={locked || clearing}
            onClick={() => {
              if (window.confirm(`예시 기도 ${size}개를 보낼까요?\nLED와 성도 폰에 바로 나옵니다. 끝나면 '시연 글만 지우기'를 눌러 주세요.`)) void demo.start(size);
            }}
          >
            시연 시작
          </Btn>
        )}
        <Btn variant="danger" disabled={!!run || clearing || left === 0} onClick={() => void onClear()}>
          {clearing ? '지우는 중…' : '시연 글만 지우기'}
        </Btn>
      </div>
      {msg && (
        <p role="status" className="mt-2 text-[15px] font-semibold text-ink">
          {msg}
        </p>
      )}
      <p className="mt-2 text-[14px] text-ink-sub">
        {locked && '예배 당일(12월 31일~1월 1일)에는 시작할 수 없습니다. '}
        {counts && !run && `지금 남은 시연 글: 기도 ${counts.prayers}개, 댓글 ${counts.chats}개. `}
        시연 중에는 이 관리자 화면을 닫지 마세요.
      </p>
    </Panel>
  );
}
