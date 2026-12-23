'use client';

// localStorage 키 (행사 slug별로 분리 → 내년 행사에서 섞이지 않음)
import { EVENT_SLUG } from '@/lib/publicEnv';

const prefix = `cp:${EVENT_SLUG}:`;
export const STORAGE_KEYS = {
  deviceId: 'cp:device_id', // 기기 UUID는 행사와 무관하게 유지
  name: `${prefix}name`,
  consented: `${prefix}consented`,
  prayerDraft: `${prefix}prayer_draft`,
  prayerChoice: `${prefix}prayer_choice`, // 기도 쓰기의 실명/익명·담당자만 선택 (쓰던 글과 함께 유지)
  chatDraft: `${prefix}chat_draft`,
  outbox: `${prefix}outbox`,
  namePublic: `${prefix}name_public`,
  myChats: `${prefix}my_chats`, // 내가 보낸 채팅 seq (내 메시지 강조용)
  myAmens: `${prefix}my_amens`, // 내가 '함께 기도합니다'를 누른 기도 (prayer_seq)
  myPrayers: `${prefix}my_prayers`, // 내가 보낸 기도 (내 기도 순서·기도카드 이미지용, 이 폰에만)
  memberLinked: `${prefix}member_linked`, // 이 기기를 기도응답 기록 계정에 연결했는지
} as const;

export function readStorage(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function writeStorage(key: string, value: string | null): void {
  try {
    if (value === null) window.localStorage.removeItem(key);
    else window.localStorage.setItem(key, value);
  } catch {
    // 사파리 개인정보 보호 모드 등: 저장 실패는 무시 (기능은 계속 동작)
  }
}

/** crypto.randomUUID 미지원 구형 브라우저 대비 */
export function newUuid(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  const bytes = new Uint8Array(16);
  crypto.getRandomValues(bytes);
  bytes[6] = (bytes[6] & 0x0f) | 0x40;
  bytes[8] = (bytes[8] & 0x3f) | 0x80;
  const hex = Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join('');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

export function getOrCreateDeviceId(): string {
  const existing = readStorage(STORAGE_KEYS.deviceId);
  if (existing && /^[0-9a-f-]{36}$/i.test(existing)) return existing;
  const id = newUuid();
  writeStorage(STORAGE_KEYS.deviceId, id);
  return id;
}

/** 서버(char_length)와 같은 방식으로 글자 수 계산: 코드포인트 단위 */
export function charCount(text: string): number {
  return Array.from(text).length;
}

/** 내가 보낸 채팅 seq 목록 (최근 100개) */
export function readMyChatSeqs(): Set<number> {
  try {
    const parsed: unknown = JSON.parse(readStorage(STORAGE_KEYS.myChats) ?? '[]');
    return new Set(Array.isArray(parsed) ? parsed.filter((n): n is number => typeof n === 'number') : []);
  } catch {
    return new Set();
  }
}

export function addMyChatSeq(seq: number): Set<number> {
  const next = Array.from(readMyChatSeqs());
  next.push(seq);
  const trimmed = next.slice(-100);
  writeStorage(STORAGE_KEYS.myChats, JSON.stringify(trimmed));
  return new Set(trimmed);
}

/** KST 시:분 */
export function formatKstTime(iso: string): string {
  try {
    return new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: 'numeric', minute: '2-digit' }).format(new Date(iso));
  } catch {
    return '';
  }
}

/** 내가 공감한 기도 prayer_seq (최근 2,000개) */
export function readMyAmens(): Set<number> {
  try {
    const parsed: unknown = JSON.parse(readStorage(STORAGE_KEYS.myAmens) ?? '[]');
    return new Set(Array.isArray(parsed) ? parsed.filter((n): n is number => typeof n === 'number') : []);
  } catch {
    return new Set();
  }
}

export function addMyAmen(seq: number): Set<number> {
  const next = Array.from(readMyAmens());
  if (!next.includes(seq)) next.push(seq);
  const trimmed = next.slice(-2000);
  writeStorage(STORAGE_KEYS.myAmens, JSON.stringify(trimmed));
  return new Set(trimmed);
}
