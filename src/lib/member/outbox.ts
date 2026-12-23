'use client';

// 미전송함(outbox): 전송 전에 먼저 localStorage에 저장 → 성공하면 삭제.
// 네트워크 끊김·서버 오류·속도 제한이면 남겨 두었다가 online 이벤트와 10초 주기로 재전송한다.
// 재전송 때도 같은 clientRequestId를 쓰므로 서버에서 중복 저장되지 않는다.
// '동의 없음'(서버에서 참가자가 지워짐)이면 버리지 않고 보관 → 다시 동의하면 resumeAfterConsent()로 바로 보낸다.

import { useEffect, useSyncExternalStore } from 'react';
import { removeMyPrayer, replaceWithServerPrayer, setMyPrayerSeq } from '@/lib/member/myPrayers';
import { STORAGE_KEYS, readStorage, writeStorage } from '@/lib/member/storage';

export type OutboxKind = 'prayer' | 'chat';

export interface OutboxItem {
  id: string; // = clientRequestId
  kind: OutboxKind;
  body: Record<string, unknown>;
  createdAt: number;
  attempts: number;
  nextAt: number;
  waitConsent?: boolean; // 동의를 다시 받을 때까지 보류
}

export type SendOutcome =
  | { type: 'ok'; status?: string; seq?: number; duplicate: boolean }
  | { type: 'retry'; retryAfter?: number; reason: 'network' | 'server' | 'rate_limited' | 'consent' }
  | { type: 'fail'; code: string; retryAfter?: number; maxLen?: number; data?: Record<string, unknown> };

type ResultListener = (item: OutboxItem, outcome: SendOutcome, background: boolean) => void;

const MAX_ITEMS = 50;
const RETRY_INTERVAL_MS = 10_000;
const CONSENT_HOLD_MS = 60 * 60_000; // 동의 대기 중에는 반복 전송하지 않음 (resumeAfterConsent가 깨움)

let items: OutboxItem[] = [];
let loaded = false;
const inFlight = new Set<string>();
const changeListeners = new Set<() => void>();
const resultListeners = new Set<ResultListener>();
let flushing = false;

function load() {
  if (loaded || typeof window === 'undefined') return;
  loaded = true;
  try {
    const raw = readStorage(STORAGE_KEYS.outbox);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    items = Array.isArray(parsed) ? (parsed as OutboxItem[]).filter((i) => i && typeof i.id === 'string') : [];
  } catch {
    items = [];
  }
}

function persist() {
  writeStorage(STORAGE_KEYS.outbox, items.length ? JSON.stringify(items) : null);
  changeListeners.forEach((l) => l());
}

function upsert(item: OutboxItem) {
  load();
  const idx = items.findIndex((i) => i.id === item.id);
  if (idx >= 0) items[idx] = item;
  else items = [...items, item].slice(-MAX_ITEMS);
  persist();
}

function remove(id: string) {
  items = items.filter((i) => i.id !== id);
  persist();
}

async function postItem(item: OutboxItem): Promise<SendOutcome> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12_000);
  try {
    const res = await fetch(`/api/public/${item.kind}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ ...item.body, clientRequestId: item.id }),
      signal: controller.signal,
      cache: 'no-store',
    });
    let data: Record<string, unknown> = {};
    try {
      data = (await res.json()) as Record<string, unknown>;
    } catch {
      // 본문 없는 응답
    }
    if (res.ok && data.ok) {
      return {
        type: 'ok',
        status: data.status as string | undefined,
        seq: typeof data.seq === 'number' ? data.seq : undefined,
        duplicate: data.code === 'duplicate',
      };
    }
    const code = typeof data.code === 'string' ? data.code : 'server_error';
    const retryAfter = typeof data.retryAfter === 'number' ? data.retryAfter : undefined;
    if (res.status === 429 || code === 'rate_limited') return { type: 'retry', retryAfter, reason: 'rate_limited' };
    if (code === 'no_consent') return { type: 'retry', reason: 'consent' };
    if (res.status >= 500) return { type: 'retry', reason: 'server' };
    return {
      type: 'fail',
      code,
      retryAfter,
      maxLen: typeof data.maxLen === 'number' ? data.maxLen : undefined,
      data,
    };
  } catch {
    return { type: 'retry', reason: 'network' };
  } finally {
    clearTimeout(timer);
  }
}

async function sendAndSettle(item: OutboxItem, background: boolean): Promise<SendOutcome> {
  if (inFlight.has(item.id)) return { type: 'retry', reason: 'network' };
  inFlight.add(item.id);
  try {
    const outcome = await postItem(item);
    if (outcome.type === 'retry' && outcome.reason === 'consent') {
      upsert({ ...item, attempts: item.attempts + 1, nextAt: Date.now() + CONSENT_HOLD_MS, waitConsent: true });
    } else if (outcome.type === 'retry') {
      const delay = Math.max(RETRY_INTERVAL_MS, (outcome.retryAfter ?? 0) * 1000);
      upsert({ ...item, attempts: item.attempts + 1, nextAt: Date.now() + delay });
    } else {
      remove(item.id);
    }
    // 내 기도 목록(이 폰): 성공하면 접수 번호 기록, 다시 보내지 않는 실패면 목록에서 뺌
    if (item.kind === 'prayer') {
      if (outcome.type === 'ok' && outcome.seq !== undefined) setMyPrayerSeq(item.id, outcome.seq);
      else if (outcome.type === 'fail' && outcome.code === 'already_sent' && typeof outcome.data?.seq === 'number') {
        // 기기당 1개: 이 기기가 이미 보낸 기도로 바꿔 보여 준다
        const d = outcome.data;
        replaceWithServerPrayer(item.id, {
          id: `seq-${d.seq}`,
          seq: d.seq as number,
          content: typeof d.content === 'string' ? d.content : '',
          namePublic: d.namePublic !== false,
          contentPublic: d.contentPublic !== false,
          at: typeof d.createdAt === 'string' ? new Date(d.createdAt).getTime() : Date.now(),
        });
      } else if (outcome.type === 'fail') removeMyPrayer(item.id);
    }
    resultListeners.forEach((l) => l(item, outcome, background));
    return outcome;
  } finally {
    inFlight.delete(item.id);
  }
}

/** 전송: outbox에 먼저 저장한 뒤 즉시 1회 시도 */
export async function submitViaOutbox(kind: OutboxKind, id: string, body: Record<string, unknown>): Promise<SendOutcome> {
  const item: OutboxItem = { id, kind, body, createdAt: Date.now(), attempts: 0, nextAt: Date.now() };
  upsert(item);
  return sendAndSettle(item, false);
}

/** 재전송 대상(시간이 된 항목)을 순서대로 보낸다 */
export async function flushOutbox(): Promise<void> {
  load();
  if (flushing || items.length === 0) return;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
  flushing = true;
  try {
    const due = items.filter((i) => i.nextAt <= Date.now()).sort((a, b) => a.createdAt - b.createdAt);
    for (const item of due) {
      const outcome = await sendAndSettle(item, true);
      // 네트워크가 끊긴 상태면 나머지는 다음 주기로
      if (outcome.type === 'retry' && outcome.reason === 'network') break;
    }
  } finally {
    flushing = false;
  }
}

/** 다시 동의한 뒤: 동의 대기로 보류한 글을 바로 보낸다 */
export async function resumeAfterConsent(): Promise<void> {
  load();
  let changed = false;
  items = items.map((i) => {
    if (!i.waitConsent) return i;
    changed = true;
    return { ...i, waitConsent: false, nextAt: Date.now() };
  });
  if (changed) persist();
  await flushOutbox();
}

function subscribe(listener: () => void) {
  changeListeners.add(listener);
  return () => changeListeners.delete(listener);
}

let cachedCounts = { prayer: 0, chat: 0 };
function getCounts() {
  load();
  const prayer = items.filter((i) => i.kind === 'prayer').length;
  const chat = items.length - prayer;
  if (prayer !== cachedCounts.prayer || chat !== cachedCounts.chat) cachedCounts = { prayer, chat };
  return cachedCounts;
}
const serverCounts = { prayer: 0, chat: 0 };

export function onOutboxResult(listener: ResultListener) {
  resultListeners.add(listener);
  return () => {
    resultListeners.delete(listener);
  };
}

/** 미전송 건수 + 자동 재전송(online 이벤트, 10초 주기) */
export function useOutbox() {
  const counts = useSyncExternalStore(subscribe, getCounts, () => serverCounts);

  useEffect(() => {
    void flushOutbox();
    const onOnline = () => void flushOutbox();
    window.addEventListener('online', onOnline);
    const timer = setInterval(() => void flushOutbox(), RETRY_INTERVAL_MS);
    return () => {
      window.removeEventListener('online', onOnline);
      clearInterval(timer);
    };
  }, []);

  return counts;
}
