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
  if (action === 'approve') {
    // 화면에서 본 상태 기준으로 나눠 보낸다: 대기 → 승인, 숨김 → 다시 보이기
    // 그 사이 다른 관리자가 상태를 바꾼 글은 서버가 건너뛴다
    const pending = items.filter((i) => i.status === 'pending').map((i) => i.seq);
    const hidden = items.filter((i) => i.status === 'hidden').map((i) => i.seq);
    if (pending.length) await adminFetch('/api/admin/moderate', { body: { kind, action: 'approve', seqs: pending } });
    if (hidden.length) await adminFetch('/api/admin/moderate', { body: { kind, action: 'restore', seqs: hidden } });
    return pending.length + hidden.length > 0;
  }
  await adminFetch('/api/admin/moderate', { body: { kind, action, seqs: items.map((i) => i.seq) } });
  return true;
}
