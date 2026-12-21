'use client';

// 송출 대기열 공급기 (기도/채팅 각각 독립 인스턴스 — 채팅 폭주가 기도 송출에 영향 없음)
// - fresh: 아직 송출 안 된 새 항목 (approved_seq 오름차순)
// - repeat: 반복 재생용 (fresh가 비었을 때만 사용, 새 항목이 생기면 fresh가 우선)

import type { QueueItem } from '@/types/display';

export interface FeedEntry extends QueueItem {
  repeat: boolean;
}

interface QueueResponse {
  ok: boolean;
  items: QueueItem[];
  valid: number[];
  hasMore: boolean;
}

const LOW_WATER = 10;

export class QueueFeeder {
  private fresh: QueueItem[] = [];
  private repeatList: QueueItem[] = [];
  private freshAfter: number;
  private repeatAfter = 0;
  private loadingFresh = false;
  private loadingRepeat = false;
  private repeatRetryAt = 0; // 반복할 항목이 없을 때 매 프레임 재조회하지 않도록
  private hasMore = false;
  repeatEnabled = false;
  /** 마지막으로 서버에서 받은 유효성 결과 (화면에 떠 있는 항목 중 숨김 처리된 것 제거용) */
  onInvalid: ((validSeqs: Set<number>, checked: number[]) => void) | null = null;

  constructor(
    readonly kind: 'prayer' | 'chat',
    initialCursor: number,
    private readonly getOnScreenSeqs: () => number[]
  ) {
    this.freshAfter = initialCursor;
  }

  /** 대기 중인 새 항목 수 (채팅 따라잡기 속도 계산용) */
  backlog(): number {
    return this.fresh.length;
  }

  next(): FeedEntry | null {
    if (this.fresh.length <= LOW_WATER && this.hasMore) void this.loadFresh();
    const item = this.fresh.shift();
    if (item) return { ...item, repeat: false };
    if (!this.repeatEnabled || this.kind !== 'prayer') return null;
    const r = this.repeatList.shift();
    if (r) return { ...r, repeat: true };
    void this.loadRepeat();
    return null;
  }

  /** 신호 수신 시 호출: 새 항목 받기 + 화면/대기 항목 유효성 확인 */
  async loadFresh(): Promise<void> {
    if (this.loadingFresh) return;
    this.loadingFresh = true;
    try {
      const onScreen = this.getOnScreenSeqs();
      const check = Array.from(new Set([...onScreen, ...this.fresh.map((i) => i.seq)])).slice(0, 300);
      const qs = new URLSearchParams({ kind: this.kind, after: String(this.freshAfter), limit: '50' });
      if (check.length) qs.set('check', check.join(','));
      const res = await fetch(`/api/display/queue?${qs}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as QueueResponse;
      const valid = new Set(data.valid);
      // 대기 중이던 항목 중 숨김/삭제된 것 제거
      this.fresh = this.fresh.filter((i) => !check.includes(i.seq) || valid.has(i.seq));
      this.repeatList = this.repeatList.filter((i) => !check.includes(i.seq) || valid.has(i.seq));
      for (const item of data.items) {
        if (item.seq > this.freshAfter) {
          this.fresh.push(item);
          this.freshAfter = item.seq;
        }
      }
      this.hasMore = data.hasMore;
      if (check.length && this.onInvalid) this.onInvalid(valid, check);
    } catch {
      // 다음 신호/백업 폴링 때 재시도
    } finally {
      this.loadingFresh = false;
    }
  }

  private async loadRepeat(): Promise<void> {
    if (this.loadingRepeat || Date.now() < this.repeatRetryAt) return;
    this.loadingRepeat = true;
    this.repeatRetryAt = Date.now() + 5000;
    try {
      for (let attempt = 0; attempt < 2; attempt++) {
        const qs = new URLSearchParams({ kind: this.kind, after: String(this.repeatAfter), limit: '30' });
        const res = await fetch(`/api/display/queue?${qs}`, { cache: 'no-store' });
        if (!res.ok) return;
        const data = (await res.json()) as QueueResponse;
        // 반복은 이미 송출된 범위(freshAfter 이하)만
        const items = data.items.filter((i) => i.seq <= this.freshAfter);
        if (items.length) {
          this.repeatList.push(...items);
          this.repeatAfter = items[items.length - 1].seq;
          this.repeatRetryAt = 0;
          return;
        }
        if (this.repeatAfter === 0) return; // 반복할 항목 자체가 없음
        this.repeatAfter = 0; // 끝까지 돌았으면 처음부터
      }
    } catch {
      // 무시
    } finally {
      this.loadingRepeat = false;
    }
  }

  /** 반복을 끄면 대기 중인 반복 항목 비우기 */
  setRepeat(enabled: boolean) {
    this.repeatEnabled = enabled;
    if (!enabled) this.repeatList = [];
  }
}
