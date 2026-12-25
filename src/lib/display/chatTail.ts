'use client';

// LED 응원댓글: 온 순서대로 하나씩, 빠짐없이 (2026-12-26 사용자 요청)
// - 밀리면 대기했다가 차례대로 나온다. 건너뛰거나 묶지 않음
// - 새로고침하면 서버에 저장된 위치(chat_cursor = 끝까지 올라간 마지막 댓글) 다음부터 이어진다
// - 다른 화면에 다녀오거나 채팅창을 껐다 켜도 기다리던 댓글이 그대로 이어진다

import type { QueueItem } from '@/types/display';

interface QueueResponse {
  ok: boolean;
  items: QueueItem[];
  valid: number[];
  hasMore: boolean;
}

const BATCH = 100; // 서버가 한 번에 주는 최대
const LOW_WATER = 20;
const CHECK_MAX = 300; // 서버가 한 번에 확인하는 최대 (곧 나올 것부터)

export class ChatTail {
  private lastSeq: number;
  private hasMore = false;
  private pending: QueueItem[] = [];
  private loading: Promise<void> | null = null;
  /** 화면에 떠 있는 항목 중 숨김·삭제된 것 제거용 */
  onInvalid: ((valid: Set<number>, checked: number[]) => void) | null = null;

  constructor(
    private readonly getOnScreenSeqs: () => number[],
    startAfter: number
  ) {
    this.lastSeq = startAfter;
  }

  next(): QueueItem | null {
    if (this.hasMore && this.pending.length <= LOW_WATER) void this.load();
    return this.pending.shift() ?? null;
  }

  /** 끝까지 올라가지 못한 댓글을 맨 앞으로 되돌림 (다른 모드로 바뀔 때) */
  pushFront(items: QueueItem[]): void {
    this.pending.unshift(...items);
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
      const qs = new URLSearchParams({ kind: 'chat', after: String(this.lastSeq), limit: String(BATCH) });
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
      this.hasMore = data.hasMore;
      if (check.length && this.onInvalid) this.onInvalid(valid, check);
    } catch {
      // 다음 신호·안전망 재조회 때 다시
    }
  }
}
