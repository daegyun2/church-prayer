'use client';

import { adminFetch } from '@/lib/admin/api';
import type { AdminItem } from '@/types/admin';
import type { ItemAction } from '@/components/admin/ItemCard';

export type ActionResult = { done: boolean; stale: number[] };

/** 기도가 고쳐져 승인되지 않았을 때 관리자 화면 안내 */
export function staleNotice(stale: number[]): string {
  return `글이 고쳐졌어요. 다시 확인해 주세요 (#${stale.join(', #')})`;
}

/**
 * 승인/숨김/삭제/차단 실행 (삭제·차단은 확인창).
 * done: 실행했는지, stale: 관리자가 읽는 사이 성도가 고쳐서 승인하지 않은 기도 번호
 */
export async function runItemAction(kind: 'prayer' | 'chat', action: ItemAction, items: AdminItem[]): Promise<ActionResult> {
  const none: ActionResult = { done: false, stale: [] };
  if (items.length === 0) return none;
  if (action === 'block') {
    const target = items[0];
    if (!window.confirm(`'${target.author_name}' 사용자(기기)를 차단할까요?\n차단하면 이 기기에서 더 이상 보낼 수 없습니다.`)) return none;
    const hideItems = window.confirm('이 사용자가 보낸 기도제목·채팅도 모두 숨길까요?\n(취소를 누르면 차단만 합니다)');
    await adminFetch('/api/admin/block', { body: { participantId: target.participant_id, blocked: true, hideItems } });
    return { done: true, stale: [] };
  }
  if (action === 'delete' && !window.confirm(`${items.length}건을 삭제할까요?\n삭제한 글은 송출되지 않고, 목록에서는 '삭제됨'으로만 볼 수 있습니다.`)) {
    return none;
  }
  if (action === 'approve') {
    // 화면에서 본 상태 기준으로 나눠 보낸다: 대기 → 승인, 숨김 → 다시 보이기
    // 그 사이 다른 관리자가 상태를 바꾼 글은 서버가 건너뛴다
    // 기도는 화면에서 본 버전(edit_count)을 같이 보내서, 그 사이 고쳐진 글은 빼고 승인한다
    const pendingItems = items.filter((i) => i.status === 'pending');
    const hidden = items.filter((i) => i.status === 'hidden').map((i) => i.seq);
    let stale: number[] = [];
    if (pendingItems.length) {
      const body: Record<string, unknown> = { kind, action: 'approve', seqs: pendingItems.map((i) => i.seq) };
      if (kind === 'prayer') body.versions = pendingItems.map((i) => i.edit_count ?? 0);
      const r = await adminFetch<{ stale?: number[] }>('/api/admin/moderate', { body });
      stale = r.stale ?? [];
    }
    if (hidden.length) await adminFetch('/api/admin/moderate', { body: { kind, action: 'restore', seqs: hidden } });
    return { done: pendingItems.length + hidden.length > 0, stale };
  }
  await adminFetch('/api/admin/moderate', { body: { kind, action, seqs: items.map((i) => i.seq) } });
  return { done: true, stale: [] };
}
