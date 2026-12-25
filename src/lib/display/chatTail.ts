'use client';

// LED 응원댓글: 온 순서대로 하나씩, 건너뛰지 않음 (2026-12-25 사용자 요청. 이전: 최신 6개만)
// - 밀리면(MERGE_FROM개 넘게 대기) 기다리는 것 중 글이 똑같은 댓글을 한 알약으로 묶는다 → 모두 담기면서 오래 밀리지 않음
// - 처음 켜거나 다른 화면에서 돌아오면 최신 CHAT_FIRST개부터 (지난 댓글을 다 틀지는 않게)

import type { QueueItem } from '@/types/display';

interface QueueResponse {
  ok: boolean;
  items: QueueItem[];
  valid: number[];
}

export const CHAT_FIRST = 6;
const CHAT_BATCH = 100; // 서버가 한 번에 주는 최대
const CHAT_KEEP = 250; // 대기 안전 상한
const CHECK_MAX = 300; // 서버가 한 번에 확인하는 최대
const MERGE_FROM = 4;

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

  /** 가장 먼저 온 댓글. 밀려 있으면 기다리는 것 중 같은 글도 함께 (한 알약으로 묶음) */
  next(): QueueItem[] {
    const first = this.pending[0];
    if (!first) return [];
    if (this.pending.length <= MERGE_FROM) return [this.pending.shift()!];
    const key = first.content.trim();
    const same = this.pending.filter((i) => i.content.trim() === key);
    this.pending = this.pending.filter((i) => i.content.trim() !== key);
    return same;
  }

  /** 대기 중인 것을 최신 n개만 남긴다 */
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
