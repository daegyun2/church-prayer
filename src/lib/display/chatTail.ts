'use client';

// LED 응원댓글: 항상 최신 위주 (시안 pastor-live 오른쪽)
// - 밀리면 순서대로 다 보여 주지 않고 최신 KEEP개만 남긴다 (폰 채팅창에는 전부 남아 있음)
// - 처음 켜면 최신 KEEP개를 바로 보여 준다 (새로고침해도 빈 화면이 아니게)

import type { QueueItem } from '@/types/display';

interface QueueResponse {
  ok: boolean;
  items: QueueItem[];
  valid: number[];
}

export const CHAT_KEEP = 6;

export class ChatTail {
  private lastSeq = 0;
  private pending: QueueItem[] = [];
  private loading: Promise<void> | null = null;
  /** 화면에 떠 있는 항목 중 숨김·삭제된 것 제거용 */
  onInvalid: ((valid: Set<number>, checked: number[]) => void) | null = null;

  constructor(private readonly getOnScreenSeqs: () => number[]) {}

  backlog(): number {
    return this.pending.length;
  }

  next(): QueueItem | null {
    return this.pending.shift() ?? null;
  }

  load(): Promise<void> {
    if (!this.loading) {
      this.loading = this.doLoad().finally(() => {
        this.loading = null;
      });
    }
    return this.loading;
  }

  private async doLoad(): Promise<void> {
    try {
      const check = Array.from(new Set([...this.getOnScreenSeqs(), ...this.pending.map((i) => i.seq)])).slice(0, 60);
      const qs = new URLSearchParams({ kind: 'chat', after: String(this.lastSeq), limit: String(CHAT_KEEP), tail: '1' });
      if (check.length) qs.set('check', check.join(','));
      const res = await fetch(`/api/display/queue?${qs}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as QueueResponse;
      const valid = new Set(data.valid);
      this.pending = this.pending.filter((i) => !check.includes(i.seq) || valid.has(i.seq));
      for (const item of data.items) {
        if (item.seq > this.lastSeq) {
          this.pending.push(item);
          this.lastSeq = item.seq;
        }
      }
      // 밀린 건 건너뛰기: 최신 KEEP개만
      if (this.pending.length > CHAT_KEEP) this.pending = this.pending.slice(-CHAT_KEEP);
      if (check.length && this.onInvalid) this.onInvalid(valid, check);
    } catch {
      // 다음 신호·안전망 재조회 때 다시
    }
  }
}
