'use client';

import { useCallback, useEffect, useState } from 'react';
import { ItemAction, ItemCard } from '@/components/admin/ItemCard';
import { Btn, Panel } from '@/components/admin/ui';
import { adminFetch } from '@/lib/admin/api';
import { runItemAction, staleNotice } from '@/lib/admin/actions';
import type { AdminItem, AdminStats } from '@/types/admin';

/** 승인 대기열: 큰 승인/숨김 버튼, 여러 개 선택해서 일괄 처리, flagged 사유 강조 */
export function ApprovalQueue({ refreshKey, stats, onChanged }: { refreshKey: number; stats: AdminStats | null; onChanged: () => void }) {
  const [kind, setKind] = useState<'prayer' | 'chat'>('prayer');
  const [items, setItems] = useState<AdminItem[]>([]);
  const [total, setTotal] = useState(0);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null); // 고쳐진 글 안내
  const [staleSeqs, setStaleSeqs] = useState<Set<number>>(new Set());

  const load = useCallback(async () => {
    try {
      const data = await adminFetch<{ items: AdminItem[]; total: number }>(
        `/api/admin/items?kind=${kind}&status=pending&sort=seq_asc&limit=100`
      );
      setItems(data.items);
      setTotal(data.total);
      setSelected((prev) => new Set([...prev].filter((seq) => data.items.some((i) => i.seq === seq))));
      setError(null);
    } catch {
      setError('목록을 불러오지 못했습니다.');
    }
  }, [kind]);

  useEffect(() => {
    void load();
  }, [load, refreshKey]);

  useEffect(() => setSelected(new Set()), [kind]);

  async function act(action: ItemAction, targets: AdminItem[]) {
    setBusy(true);
    try {
      const r = await runItemAction(kind, action, targets);
      if (r.done) {
        // 고쳐진 글은 승인되지 않고 남는다 → 안내하고, 새로 불러온 카드에 표시 + 선택 해제
        setNotice(r.stale.length ? staleNotice(r.stale) : null);
        setStaleSeqs(new Set(r.stale));
        setSelected(new Set());
        await load();
        onChanged();
      }
    } catch {
      setError('처리하지 못했습니다. 다시 시도해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  const chosen = items.filter((i) => selected.has(i.seq));
  const allSelected = items.length > 0 && chosen.length === items.length;

  return (
    <Panel
      title="승인 대기"
      right={
        <div className="flex gap-1 rounded-ui bg-track p-[3px]" role="tablist">
          {(['prayer', 'chat'] as const).map((k) => (
            <button
              key={k}
              type="button"
              role="tab"
              aria-selected={kind === k}
              onClick={() => setKind(k)}
              className={`min-h-[44px] rounded-seg px-4 text-[16px] ${kind === k ? 'bg-accent font-bold text-accent-fg' : 'text-ink-sub'}`}
            >
              {k === 'prayer' ? '기도제목' : '채팅'} {k === 'prayer' ? stats?.prayers_pending ?? '' : stats?.chats_pending ?? ''}
            </button>
          ))}
        </div>
      }
    >
      <div className="sticky top-0 z-10 -mx-1 mb-3 flex flex-wrap items-center gap-2 bg-white px-1 py-2">
        <label className="flex min-h-[48px] items-center gap-2 pr-2 text-[16px]">
          <input
            type="checkbox"
            checked={allSelected}
            onChange={(e) => setSelected(e.target.checked ? new Set(items.map((i) => i.seq)) : new Set())}
            className="h-6 w-6 accent-[#3A4D39]"
          />
          전체 선택
        </label>
        <Btn variant="primary" disabled={busy || chosen.length === 0} onClick={() => act('approve', chosen)}>
          선택 {chosen.length}건 승인
        </Btn>
        <Btn disabled={busy || chosen.length === 0} onClick={() => act('hide', chosen)}>
          선택 숨김
        </Btn>
        <span className="ml-auto text-[15px] text-ink-sub">
          대기 {total}건{total > items.length ? ` (앞 ${items.length}건 표시)` : ''}
        </span>
      </div>
      {error && <p className="mb-2 text-[15px] font-semibold text-danger">{error}</p>}
      {notice && (
          <p role="alert" className="mb-2 rounded-ui border-2 border-amber-500 bg-amber-50 px-3 py-2 text-[16px] font-bold text-amber-900">
            {notice}
          </p>
        )}
      {items.length === 0 ? (
        <p className="py-10 text-center text-[17px] text-ink-sub">승인을 기다리는 {kind === 'prayer' ? '기도제목' : '채팅'}이 없습니다.</p>
      ) : (
        <ul className="flex flex-col gap-3">
          {items.map((item) => (
            <ItemCard
              key={item.seq}
              kind={kind}
              item={item}
              busy={busy}
              changed={staleSeqs.has(item.seq)}
              selected={selected.has(item.seq)}
              onSelect={(c) =>
                setSelected((prev) => {
                  const next = new Set(prev);
                  if (c) next.add(item.seq);
                  else next.delete(item.seq);
                  return next;
                })
              }
              onAction={(a, i) => act(a, [i])}
            />
          ))}
        </ul>
      )}
    </Panel>
  );
}
