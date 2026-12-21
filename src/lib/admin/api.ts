'use client';

// 관리자 API 호출 헬퍼. 401이면 세션 만료 이벤트를 보내 로그인 화면으로 돌아간다

export class AdminApiError extends Error {
  constructor(
    readonly code: string,
    readonly status: number,
    readonly data: Record<string, unknown> = {}
  ) {
    super(code);
  }
}

export const SESSION_EXPIRED_EVENT = 'admin-session-expired';

export async function adminFetch<T = Record<string, unknown>>(path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(path, {
    method: init?.method ?? (init?.body !== undefined ? 'POST' : 'GET'),
    headers: init?.body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: init?.body !== undefined ? JSON.stringify(init.body) : undefined,
    cache: 'no-store',
  });
  const data = (await res.json().catch(() => ({}))) as Record<string, unknown>;
  if (res.status === 401 && data.code !== 'wrong_password') {
    window.dispatchEvent(new Event(SESSION_EXPIRED_EVENT));
  }
  if (!res.ok || data.ok === false) {
    throw new AdminApiError(typeof data.code === 'string' ? data.code : typeof data.error === 'string' ? data.error : 'error', res.status, data);
  }
  return data as T;
}

/** KST 날짜·시간 */
export function formatKst(iso: string | null | undefined, withSeconds = false): string {
  if (!iso) return '';
  return new Intl.DateTimeFormat('ko-KR', {
    timeZone: 'Asia/Seoul',
    month: 'numeric',
    day: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
    second: withSeconds ? '2-digit' : undefined,
    hour12: false,
  }).format(new Date(iso));
}

/** datetime-local 입력값(KST로 간주) → ISO(UTC) */
export function kstLocalToIso(value: string): string | null {
  if (!value) return null;
  const d = new Date(`${value}:00+09:00`);
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}
