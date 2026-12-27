/** 예배 당일(12/31)과 다음 날 새벽(1/1, 자정을 넘김)에는 시연 시작을 막는다 (한국 시간) */
export function isDemoLocked(now: Date = new Date()): boolean {
  const kst = new Date(now.getTime() + 9 * 3600_000).toISOString().slice(5, 10);
  return kst === '12-31' || kst === '01-01';
}

export const DEMO_PER_TICK = 4; // 1초에 기도 4개
export const DEMO_SIZES = [100, 200, 400] as const;

/** '기도제목 모두 지우기'는 예배 당일부터 보관 기간(1/31)까지 막는다: 진짜 기도가 들어 있는 기간 (한국 시간) */
export function isClearLocked(now: Date = new Date()): boolean {
  const kst = new Date(now.getTime() + 9 * 3600_000).toISOString().slice(5, 10);
  return kst === '12-31' || kst.startsWith('01-');
}
