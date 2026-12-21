'use client';

import { adminFetch } from '@/lib/admin/api';
import type { AdminItem } from '@/types/admin';
import type { ItemAction } from '@/components/admin/ItemCard';

/** 승인/숨김/삭제/차단 실행 (삭제·차단은 확인창). 실행했으면 true */
export async function runItemAction(kind: 'prayer' | 'chat', action: ItemAction, items: AdminItem[]): Promise<boolean> {
  if (items.length === 0) return false;
  if (action === 'block') {
    const target = items[0];
    if (!window.confirm(`'${target.author_name}' 사용자(기기)를 차단할까요?\n차단하면 이 기기에서 더 이상 보낼 수 없습니다.`)) return false;
    const hideItems = window.confirm('이 사용자가 보낸 기도제목·채팅도 모두 숨길까요?\n(취소를 누르면 차단만 합니다)');
    await adminFetch('/api/admin/block', { body: { participantId: target.participant_id, blocked: true, hideItems } });
    return true;
  }
  if (action === 'delete' && !window.confirm(`${items.length}건을 삭제할까요?\n삭제한 글은 송출되지 않고, 목록에서는 '삭제됨'으로만 볼 수 있습니다.`)) {
    return false;
  }
  await adminFetch('/api/admin/moderate', { body: { kind, action, seqs: items.map((i) => i.seq) } });
  return true;
}
