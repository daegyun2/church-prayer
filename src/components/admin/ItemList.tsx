'use client';

import { useCallback, useEffect, useState } from 'react';
import { ItemAction, ItemCard } from '@/components/admin/ItemCard';
import { Btn, Panel } from '@/components/admin/ui';
import { adminFetch, kstLocalToIso } from '@/lib/admin/api';
import { runItemAction, staleNotice } from '@/lib/admin/actions';
import { ItemFilters, filtersToParams } from '@/lib/admin/filters';
import type { AdminItem } from '@/types/admin';

const PAGE = 50;

type FormState = {
  kind: 'prayer' | 'chat';
  q: string;
  name: string;
  from: string; // datetime-local (KST)
  to: string;
  status: ItemFilters['status'];
  visibility: ItemFilters['visibility'];
  sort: ItemFilters['sort'];
};

const EMPTY: FormState = { kind: 'prayer', q: '', name: '', from: '', to: '', status: 'all', visibility: 'all', sort: 'seq_desc' };

export function toFilterParams(f: FormState): URLSearchParams {
  return filtersToParams({
    kind: f.kind,
    q: f.q,
    name: f.name,
    from: kstLocalToIso(f.from),
    to: kstLocalToIso(f.to),
    status: f.status,
    visibility: f.visibility,
    sort: f.sort,
  });
}

/** 전체 목록: 기도/채팅, 이름·내용 검색, 날짜 범위, 공개 여부, 상태, 정렬 + 현재 필터로 내려받기 */
export function ItemList({ refreshKey, onChanged }: { refreshKey: number; onChanged: () => void }) {
  const [form, setForm] = useState<FormState>(EMPTY);
  const [applied, setApplied] = useState<FormState>(EMPTY);
  const [items, setItems] = useState<AdminItem[]>([]);
  const [total, setTotal] = useState(0);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null); // 고쳐진 글 안내
  const [staleSeqs, setStaleSeqs] = useState<Set<number>>(new Set());

  const load = useCallback(
    async (offset = 0) => {
      try {
        const params = toFilterParams(applied);
        params.set('limit', String(PAGE));
        params.set('offset', String(offset));
        const data = await adminFetch<{ items: AdminItem[]; total: number }>(`/api/admin/items?${params}`);
        setItems((prev) => (offset === 0 ? data.items : [...prev, ...data.items]));
        setTotal(data.total);
        setError(null);
      } catch {
        setError('목록을 불러오지 못했습니다.');
      }
    },
    [applied]
  );

  useEffect(() => {
    void load(0);
    setSelected(new Set());
  }, [load, refreshKey]);

  const set = <K extends keyof FormState>(k: K, v: FormState[K]) => setForm((f) => ({ ...f, [k]: v }));

  async function act(action: ItemAction, targets: AdminItem[]) {
    setBusy(true);
    try {
      const r = await runItemAction(applied.kind, action, targets);
      if (r.done) {
        // 고쳐진 글은 승인되지 않고 남는다 → 안내하고, 새로 불러온 카드에 표시 + 선택 해제
        setNotice(r.stale.length ? staleNotice(r.stale) : null);
        setStaleSeqs(new Set(r.stale));
        setSelected(new Set());
        await load(0);
        onChanged();
      }
    } catch {
      setError('처리하지 못했습니다.');
    } finally {
      setBusy(false);
    }
  }

  const exportHref = (scope: 'filtered' | 'all' | 'prayer' | 'chat', format: 'xlsx' | 'csv') => {
    const p = scope === 'filtered' ? toFilterParams(applied) : new URLSearchParams();
    p.set('scope', scope === 'filtered' ? 'filtered' : scope);
    p.set('format', format);
    return `/api/admin/export?${p}`;
  };

  const chosen = items.filter((i) => selected.has(i.seq));
  const field = 'h-12 rounded-ui border border-field-line bg-white px-3 text-[16px]';

  return (
    <div className="flex flex-col gap-4">
      <Panel title="검색·필터">
        <form
          className="grid gap-3 md:grid-cols-4"
          onSubmit={(e) => {
            e.preventDefault();
            setApplied(form);
          }}
        >
          <div className="flex gap-1 rounded-ui bg-track p-[3px] md:col-span-4" role="tablist">
            {(['prayer', 'chat'] as const).map((k) => (
              <button
                key={k}
                type="button"
                role="tab"
                aria-selected={form.kind === k}
                onClick={() => {
                  const next = { ...form, kind: k, visibility: 'all' as const };
                  setForm(next);
                  setApplied(next);
                }}
                className={`min-h-[44px] flex-1 rounded-seg text-[16px] ${form.kind === k ? 'bg-accent font-bold text-accent-fg' : 'text-ink-sub'}`}
              >
                {k === 'prayer' ? '기도제목' : '채팅'}
              </button>
            ))}
          </div>
          <label className="flex flex-col gap-1 text-[14px] text-ink-sub">
            이름
            <input className={field} value={form.name} onChange={(e) => set('name', e.target.value)} placeholder="이름 일부" />
          </label>
          <label className="flex flex-col gap-1 text-[14px] text-ink-sub md:col-span-3">
            내용 키워드
            <input className={field} value={form.q} onChange={(e) => set('q', e.target.value)} placeholder="예: 건강" />
          </label>
          <label className="flex flex-col gap-1 text-[14px] text-ink-sub">
            접수 시작 (KST)
            <input type="datetime-local" className={field} value={form.from} onChange={(e) => set('from', e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-[14px] text-ink-sub">
            접수 끝 (KST)
            <input type="datetime-local" className={field} value={form.to} onChange={(e) => set('to', e.target.value)} />
          </label>
          <label className="flex flex-col gap-1 text-[14px] text-ink-sub">
            상태
            <select className={field} value={form.status} onChange={(e) => set('status', e.target.value as FormState['status'])}>
              <option value="all">전체 (삭제 제외)</option>
              <option value="pending">승인 대기</option>
              <option value="approved">송출 대기</option>
              <option value="displayed">송출 완료</option>
              {form.kind === 'prayer' && <option value="skipped">비공개(미송출)</option>}
              <option value="hidden">숨김</option>
              <option value="flagged">확인 필요(감지됨)</option>
              <option value="deleted">삭제됨</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[14px] text-ink-sub">
            공개 여부
            <select className={field} value={form.visibility} onChange={(e) => set('visibility', e.target.value as FormState['visibility'])}>
              <option value="all">전체</option>
              {form.kind === 'prayer' && <option value="public">내용 공개</option>}
              {form.kind === 'prayer' && <option value="private">내용 비공개</option>}
              <option value="anon">익명 요청</option>
            </select>
          </label>
          <label className="flex flex-col gap-1 text-[14px] text-ink-sub">
            정렬
            <select className={field} value={form.sort} onChange={(e) => set('sort', e.target.value as FormState['sort'])}>
              <option value="seq_desc">최근 접수순</option>
              <option value="seq_asc">접수순</option>
              <option value="name_asc">이름 가나다순</option>
              <option value="name_desc">이름 역순</option>
            </select>
          </label>
          <div className="flex items-end gap-2 md:col-span-3">
            <Btn variant="primary" type="submit" className="min-w-[96px]">
              검색
            </Btn>
            <Btn
              onClick={() => {
                const reset = { ...EMPTY, kind: form.kind };
                setForm(reset);
                setApplied(reset);
              }}
            >
              초기화
            </Btn>
          </div>
        </form>
      </Panel>

      <Panel
        title={`${applied.kind === 'prayer' ? '기도제목' : '채팅'} ${total.toLocaleString('ko-KR')}건`}
        right={
          <div className="flex flex-wrap gap-2">
            <a href={exportHref('filtered', 'xlsx')} className="inline-flex min-h-[48px] items-center rounded-ui border border-accent px-4 text-[15px] font-semibold text-accent">
              이 결과 엑셀
            </a>
            <a href={exportHref('filtered', 'csv')} className="inline-flex min-h-[48px] items-center rounded-ui border border-field-line px-4 text-[15px] font-semibold text-ink">
              이 결과 CSV
            </a>
          </div>
        }
      >
        <div className="mb-3 flex flex-wrap items-center gap-2">
          <label className="flex min-h-[48px] items-center gap-2 pr-2 text-[16px]">
            <input
              type="checkbox"
              checked={items.length > 0 && chosen.length === items.length}
              onChange={(e) => setSelected(e.target.checked ? new Set(items.map((i) => i.seq)) : new Set())}
              className="h-6 w-6 accent-[#3A4D39]"
            />
            보이는 항목 전체 선택
          </label>
          <Btn variant="primary" disabled={busy || chosen.length === 0} onClick={() => act('approve', chosen.filter((i) => i.status === 'pending' || i.status === 'hidden'))}>
            선택 승인
          </Btn>
          <Btn disabled={busy || chosen.length === 0} onClick={() => act('hide', chosen)}>
            선택 숨김
          </Btn>
          <Btn variant="ghost" disabled={busy || chosen.length === 0} onClick={() => act('delete', chosen)}>
            선택 삭제
          </Btn>
        </div>
        {error && <p className="mb-2 text-[15px] font-semibold text-danger">{error}</p>}
        {notice && (
          <p role="alert" className="mb-2 rounded-ui border-2 border-amber-500 bg-amber-50 px-3 py-2 text-[16px] font-bold text-amber-900">
            {notice}
          </p>
        )}
        {items.length === 0 ? (
          <p className="py-10 text-center text-[17px] text-ink-sub">조건에 맞는 항목이 없습니다.</p>
        ) : (
          <ul className="flex flex-col gap-3">
            {items.map((item) => (
              <ItemCard
                key={item.seq}
                kind={applied.kind}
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
        {items.length < total && (
          <div className="mt-4 text-center">
            <Btn onClick={() => load(items.length)}>더 보기 ({items.length}/{total})</Btn>
          </div>
        )}
      </Panel>
    </div>
  );
}
