'use client';

// 송출 대기열 공급기 (기도/채팅 각각 독립 인스턴스 — 채팅 폭주가 기도 송출에 영향 없음)
// - fresh: 아직 송출 안 된 새 항목 (approved_seq 오름차순)
// - repeat: 반복 재생용 (fresh가 비었을 때만 사용, 새 항목이 생기면 fresh가 우선)
// - replay: 새로고침 직후, 새로고침 전에 화면에 떠 있던 항목 (resume, cursor] — 가장 먼저 다시 보여 준다
//   (cursor는 '끝까지 보인 순간' 올라가므로 화면에 4~5건이 떠 있는 동안 이미 송출 완료로 처리된다)

import type { QueueItem } from '@/types/display';

export interface FeedEntry extends QueueItem {
  repeat: boolean;
}

interface QueueResponse {
  ok: boolean;
  items: QueueItem[];
  valid: number[];
  updated?: QueueItem[]; // check로 넘긴 항목 중 성도가 고친 글의 지금 내용
  hasMore: boolean;
}

const LOW_WATER = 10;

export class QueueFeeder {
  private fresh: QueueItem[] = [];
  private replay: QueueItem[] = [];
  private ready = false; // 첫 로드(replay + fresh)가 끝나기 전에는 아무것도 내보내지 않음 (반복이 먼저 끼어들지 않게)
  private repeatList: QueueItem[] = [];
  private freshAfter: number;
  private repeatAfter = 0;
  private loadingRepeat = false;
  private repeatRetryAt = 0; // 반복할 항목이 없을 때 매 프레임 재조회하지 않도록
  private hasMore = false;
  repeatEnabled = false;
  /** 마지막으로 서버에서 받은 유효성 결과 (화면에 떠 있는 항목 중 숨김 처리된 것 제거용) */
  onInvalid: ((validSeqs: Set<number>, checked: number[]) => void) | null = null;

  /** 화면에 떠 있는 항목 중 성도가 고친 글을 바꿔 보여 주기용 */
  onUpdated: ((updated: Map<number, QueueItem>) => void) | null = null;

  constructor(
    readonly kind: 'prayer' | 'chat',
    private readonly initialCursor: number,
    private readonly getOnScreenSeqs: () => number[],
    private readonly resumeAfter: number | null = null
  ) {
    this.freshAfter = initialCursor;
  }

  /** 첫 로드: 새로고침 전 화면 항목(replay) + 새 항목(fresh). 끝나야 next()가 항목을 내보낸다 */
  private initPromise: Promise<void> | null = null;
  init(): Promise<void> {
    // 여러 번 불려도 한 번만 (개발 모드 StrictMode는 effect를 두 번 실행한다 → replay가 두 번 채워지던 문제)
    if (!this.initPromise) {
      this.initPromise = Promise.all([this.loadReplay(), this.loadFresh()])
        .then(() => undefined)
        .finally(() => {
          this.ready = true;
        });
    }
    return this.initPromise;
  }

  private async loadReplay(): Promise<void> {
    const after = this.resumeAfter;
    if (after === null || after >= this.initialCursor) return;
    try {
      const qs = new URLSearchParams({ kind: this.kind, after: String(after), limit: '100' });
      const res = await fetch(`/api/display/queue?${qs}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as QueueResponse;
      this.replay = data.items.filter((i) => i.seq <= this.initialCursor);
    } catch {
      // 못 받으면 replay 없이 진행 (새 항목·반복은 정상 동작)
    }
  }

  /** 한 화면에 다 못 넣은 항목을 순서 그대로 되돌림 (다음 화면 맨 앞) */
  pushFront(entries: FeedEntry[]) {
    for (let i = entries.length - 1; i >= 0; i--) {
      const { repeat, ...item } = entries[i];
      if (repeat) {
        // replay(새로고침 전 화면)·반복 항목은 반복 목록 앞으로
        if (item.seq > this.freshAfter) this.fresh.unshift(item);
        else this.replay.unshift(item);
      } else {
        this.fresh.unshift(item);
      }
    }
  }

  /**
   * 아직 화면에 떠 있어서 지금은 또 올릴 수 없는 항목을 미룬다.
   * 반복 항목은 반드시 반복 목록으로 → 새 기도가 언제나 먼저 나온다
   * (2026-12-28: pushFront로 되돌리면 새 항목보다 앞선 replay에 들어가, 기도가 몇 개뿐일 때 새 기도가 계속 막혔다)
   */
  defer(entry: FeedEntry) {
    const { repeat, ...item } = entry;
    if (repeat) this.repeatList.unshift(item);
    else this.fresh.unshift(item);
  }

  /** 대기 중인 새 항목 수 (채팅 따라잡기 속도 계산용) */
  backlog(): number {
    return this.fresh.length;
  }

  next(): FeedEntry | null {
    if (!this.ready) return null;
    // 새로고침 전 화면에 있던 항목: 이미 송출 완료라 커서 보고는 하지 않는다(repeat: true)
    const replayed = this.replay.shift();
    if (replayed) return { ...replayed, repeat: true };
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
  loadFresh(): Promise<void> {
    // 이미 받는 중이면 같은 요청을 기다린다 (init이 첫 로드 완료를 확실히 기다리도록)
    if (!this.freshPromise) {
      this.freshPromise = this.doLoadFresh().finally(() => {
        this.freshPromise = null;
      });
    }
    return this.freshPromise;
  }

  private freshPromise: Promise<void> | null = null;

  private async doLoadFresh(): Promise<void> {
    try {
      const onScreen = this.getOnScreenSeqs();
      const check = Array.from(new Set([...onScreen, ...this.replay.map((i) => i.seq), ...this.repeatList.map((i) => i.seq), ...this.fresh.map((i) => i.seq)])).slice(0, 300);
      const qs = new URLSearchParams({ kind: this.kind, after: String(this.freshAfter), limit: '50' });
      if (check.length) qs.set('check', check.join(','));
      const res = await fetch(`/api/display/queue?${qs}`, { cache: 'no-store' });
      if (!res.ok) return;
      const data = (await res.json()) as QueueResponse;
      const valid = new Set(data.valid);
      // 대기 중이던 항목 중 숨김/삭제된 것 제거
      this.fresh = this.fresh.filter((i) => !check.includes(i.seq) || valid.has(i.seq));
      this.replay = this.replay.filter((i) => !check.includes(i.seq) || valid.has(i.seq));
      this.repeatList = this.repeatList.filter((i) => !check.includes(i.seq) || valid.has(i.seq));
      const updated = new Map((data.updated ?? []).map((i) => [i.seq, i]));
      if (updated.size) {
        const apply = (i: QueueItem) => (updated.has(i.seq) ? { ...i, ...updated.get(i.seq) } : i);
        this.fresh = this.fresh.map(apply);
        this.replay = this.replay.map(apply);
        this.repeatList = this.repeatList.map(apply);
      }
      for (const item of data.items) {
        if (item.seq > this.freshAfter) {
          this.fresh.push(item);
          this.freshAfter = item.seq;
        }
      }
      this.hasMore = data.hasMore;
      if (check.length && this.onInvalid) this.onInvalid(valid, check);
      if (updated.size && this.onUpdated) this.onUpdated(updated);
    } catch {
      // 다음 신호/백업 폴링 때 재시도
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
