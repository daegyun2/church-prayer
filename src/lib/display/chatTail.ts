'use client';

// LED 응원댓글 (2026-12-24 사용자 요청: 최신 6개만 → 들어온 댓글 전부)
// - 처음 켜면 최신 CHAT_FIRST개만 (새로고침해도 빈 화면이 아니게, 지난 댓글을 다 틀지는 않게)
// - 그 뒤로 들어온 댓글은 순서대로 전부. 안전 상한만 둔다: 한 번에 최신 CHAT_BATCH개, 대기 CHAT_KEEP개

import type { QueueItem } from '@/types/display';

interface QueueResponse {
  ok: boolean;
  items: QueueItem[];
  valid: number[];
}

export const CHAT_FIRST = 6;
const CHAT_BATCH = 100; // 서버가 한 번에 주는 최대
const CHAT_KEEP = 200;
const CHECK_MAX = 300; // 서버가 한 번에 확인하는 최대

export class ChatTail {
  private lastSeq = 0;
  private loadedOnce = false;
  private pending: QueueItem[] = [];
  private loading: Promise<void> | null = null;
  /** 화면에 떠 있는 항목 중 숨김·삭제된 것 제거용 */
  onInvalid: ((valid: Set<number>, checked: number[]) => void) | null = null;

  constructor(private readonly getOnScreenSeqs: () => number[]) {}

  backlog(): number {
    return this.pending.length;
  }

  /** 가장 먼저 온 댓글 + 기다리는 것 중 글이 똑같은 댓글 전부 (한 리본으로 묶음) */
  nextGroup(): QueueItem[] {
    const first = this.pending[0];
    if (!first) return [];
    const key = first.content.trim();
    const same = this.pending.filter((i) => i.content.trim() === key);
    this.pending = this.pending.filter((i) => i.content.trim() !== key);
    return same;
  }

  /** 기다리는 리본 수 (같은 글은 하나로) */
  groups(): number {
    return new Set(this.pending.map((i) => i.content.trim())).size;
  }

  /** 대기 중인 것을 최신 n개만 남긴다 (멈춤·다른 화면이었다가 돌아올 때) */
  trim(n: number): void {
    if (this.pending.length > n) this.pending = this.pending.slice(-n);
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
      const check = Array.from(new Set([...this.getOnScreenSeqs(), ...this.pending.map((i) => i.seq)])).slice(0, CHECK_MAX);
      const qs = new URLSearchParams({ kind: 'chat', after: String(this.lastSeq), limit: String(this.loadedOnce ? CHAT_BATCH : CHAT_FIRST), tail: '1' });
      if (check.length) qs.set('check', check.join(','));
      const res = await fetch(`/api/display/queue?${qs}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as QueueResponse;
      this.loadedOnce = true;
      const valid = new Set(data.valid);
      this.pending = this.pending.filter((i) => !check.includes(i.seq) || valid.has(i.seq));
      for (const item of data.items) {
        if (item.seq > this.lastSeq) {
          this.pending.push(item);
          this.lastSeq = item.seq;
        }
      }
      this.trim(CHAT_KEEP);
      if (check.length && this.onInvalid) this.onInvalid(valid, check);
    } catch {
      // 다음 신호·안전망 재조회 때 다시
    }
  }
}
