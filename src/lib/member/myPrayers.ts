'use client';

// 내가 보낸 기도 (이 폰의 localStorage에만). 내 기도 순서 확인(D)과 기도카드 이미지(E)에 쓴다
// 서버에서는 내용 없이 상태만 받으므로, 내용은 여기 저장된 것을 보여 준다 (비공개 기도도 본인 폰에서는 보임)

import { useSyncExternalStore } from 'react';
import { STORAGE_KEYS, readStorage, writeStorage } from '@/lib/member/storage';

export interface MyPrayer {
  id: string; // clientRequestId
  seq?: number; // 서버 접수 번호 (전송 성공 후)
  content: string;
  namePublic: boolean;
  contentPublic: boolean;
  at: number; // 보낸 시각 (ms)
}

const MAX = 20;
let items: MyPrayer[] | null = null;
const listeners = new Set<() => void>();
const EMPTY: MyPrayer[] = [];

function load(): MyPrayer[] {
  if (items) return items;
  if (typeof window === 'undefined') return EMPTY;
  try {
    const parsed: unknown = JSON.parse(readStorage(STORAGE_KEYS.myPrayers) ?? '[]');
    items = Array.isArray(parsed) ? (parsed as MyPrayer[]).filter((p) => p && typeof p.id === 'string' && typeof p.content === 'string') : [];
  } catch {
    items = [];
  }
  return items;
}

function save(next: MyPrayer[]) {
  items = next.slice(0, MAX);
  writeStorage(STORAGE_KEYS.myPrayers, items.length ? JSON.stringify(items) : null);
  listeners.forEach((l) => l());
}

/** 보내기 직전에 기록 (최신이 앞) */
export function addMyPrayer(p: MyPrayer) {
  const cur = load().filter((x) => x.id !== p.id);
  save([p, ...cur]);
}

/** 전송 성공: 서버 번호 기록 */
export function setMyPrayerSeq(id: string, seq: number) {
  const cur = load();
  if (!cur.some((x) => x.id === id && x.seq !== seq)) return;
  save(cur.map((x) => (x.id === id ? { ...x, seq } : x)));
}

/** 전송 실패(다시 보내지 않는 오류): 목록에서 뺌 */
export function removeMyPrayer(id: string) {
  const cur = load();
  if (!cur.some((x) => x.id === id)) return;
  save(cur.filter((x) => x.id !== id));
}

/** 고치기 성공: 내용·공개 선택 바꿈 */
export function updateMyPrayer(id: string, patch: Partial<Pick<MyPrayer, 'content' | 'namePublic' | 'contentPublic'>>) {
  const cur = load();
  if (!cur.some((x) => x.id === id)) return;
  save(cur.map((x) => (x.id === id ? { ...x, ...patch } : x)));
}

/** 서버가 '이미 보낸 기도가 있어요'라고 할 때: 방금 쓴 것을 지우고 서버의 기도로 바꿈 (기기당 1개) */
export function replaceWithServerPrayer(tempId: string, p: MyPrayer) {
  const cur = load().filter((x) => x.id !== tempId && x.seq !== p.seq);
  save([p, ...cur]);
}

/** 서버에 더는 없는 기도는 이 폰에서도 잊는다 (행사 데이터 정리·테스트 데이터 삭제 뒤 옛 기도가 남지 않게)
 *  - 서버 번호(seq)가 있는 것만 대상. 아직 보내는 중(번호 없음)인 기도는 그대로 둔다
 *  - 숨김·삭제(soft)는 서버에 남아 있으므로 여기서 지워지지 않는다 (그 폰은 '담당자 확인 중'을 보여 줌) */
export function forgetMissingPrayers(serverSeqs: Set<number>) {
  const cur = load();
  if (!cur.some((x) => x.seq !== undefined && !serverSeqs.has(x.seq))) return;
  save(cur.filter((x) => x.seq === undefined || serverSeqs.has(x.seq)));
}

/** 이 폰의 내 기도 (기기당 1개라 맨 앞 하나) */
export function currentMyPrayer(list: MyPrayer[]): MyPrayer | null {
  return list[0] ?? null;
}

function subscribe(l: () => void) {
  listeners.add(l);
  return () => {
    listeners.delete(l);
  };
}

export function useMyPrayers(): MyPrayer[] {
  return useSyncExternalStore(subscribe, load, () => EMPTY);
}
