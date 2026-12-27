'use client';

// 관리자 화면 (PC/태블릿/폰 반응형)
// Realtime 신호(realtime_signals) + 5초 갱신으로 현황·승인 대기열을 최신으로 유지

import { useCallback, useEffect, useMemo, useState } from 'react';
import { ApprovalQueue } from '@/components/admin/ApprovalQueue';
import { DisplayControls } from '@/components/admin/DisplayControls';
import { ItemList } from '@/components/admin/ItemList';
import { LoginForm } from '@/components/admin/LoginForm';
import { SettingsPanel } from '@/components/admin/SettingsPanel';
import { StatsBar } from '@/components/admin/StatsBar';
import { Btn } from '@/components/admin/ui';
import { useDemo } from '@/components/admin/useDemo';
import { LogoMark } from '@/components/member/icons';
import { SESSION_EXPIRED_EVENT, adminFetch } from '@/lib/admin/api';
import { throttle } from '@/lib/display/throttle';
import { useSignals } from '@/lib/display/useSignals';
import type { AdminEvent, AdminStats } from '@/types/admin';
import type { EventSettings } from '@/types/db';

type Tab = 'control' | 'queue' | 'list' | 'settings';

export function AdminApp() {
  const [auth, setAuth] = useState<'checking' | 'in' | 'out'>('checking');

  useEffect(() => {
    adminFetch<{ authenticated: boolean }>('/api/admin/session')
      .then((d) => setAuth(d.authenticated ? 'in' : 'out'))
      .catch(() => setAuth('out'));
    const expired = () => setAuth('out');
    window.addEventListener(SESSION_EXPIRED_EVENT, expired);
    return () => window.removeEventListener(SESSION_EXPIRED_EVENT, expired);
  }, []);

  if (auth === 'checking') return <main className="min-h-dvh bg-paper" />;
  if (auth === 'out') return <LoginForm onLoggedIn={() => setAuth('in')} />;
  return <AdminMain onLogout={() => setAuth('out')} />;
}

function AdminMain({ onLogout }: { onLogout: () => void }) {
  const [tab, setTab] = useState<Tab>('control');
  const [event, setEvent] = useState<AdminEvent | null>(null);
  const [stats, setStats] = useState<AdminStats | null>(null);
  const [itemsKey, setItemsKey] = useState(0);
  const [busy, setBusy] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const demo = useDemo(); // 탭을 옮겨도 시연이 이어지게 여기서 관리

  const loadEvent = useCallback(async () => {
    try {
      const d = await adminFetch<{ event: AdminEvent }>('/api/admin/settings');
      setEvent(d.event);
    } catch {
      // 세션 만료는 adminFetch가 처리
    }
  }, []);
  const loadStats = useCallback(async () => {
    try {
      const d = await adminFetch<{ stats: AdminStats }>('/api/admin/stats');
      setStats(d.stats);
    } catch {
      // 다음 주기에 재시도
    }
  }, []);

  useEffect(() => {
    void loadEvent();
    void loadStats();
    const t = setInterval(() => {
      if (!document.hidden) void loadStats();
    }, 5000);
    return () => clearInterval(t);
  }, [loadEvent, loadStats]);

  // 실시간 신호: 기도/채팅 변경 → 목록·현황 갱신 (1초에 1번으로 묶음), 설정 변경 → 설정 재조회
  const throttles = useMemo(
    () => ({
      items: throttle(() => {
        setItemsKey((k) => k + 1);
        void loadStats();
      }, 1000),
      settings: throttle(() => void loadEvent(), 500),
    }),
    [loadEvent, loadStats]
  );
  useEffect(() => () => Object.values(throttles).forEach((t) => t.cancel()), [throttles]);
  const { connected } = useSignals(
    (id) => (id === 'settings' ? throttles.settings.call() : throttles.items.call())
  );

  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 2500);
    return () => clearTimeout(t);
  }, [toast]);

  const patch = useCallback(
    async (p: Partial<EventSettings>, confirmText?: string) => {
      if (confirmText && !window.confirm(confirmText)) return;
      setBusy(true);
      // 낙관적 반영 → 실패 시 서버 값으로 되돌림
      setEvent((e) => (e ? { ...e, settings: { ...e.settings, ...p } } : e));
      try {
        const d = await adminFetch<{ settings: EventSettings }>('/api/admin/settings', { body: { patch: p } });
        setEvent((e) => (e ? { ...e, settings: d.settings } : e));
        setToast('적용했습니다');
      } catch {
        setToast('적용하지 못했습니다');
        void loadEvent();
      } finally {
        setBusy(false);
      }
    },
    [loadEvent]
  );

  const saveMeta = useCallback(
    async (meta: Partial<AdminEvent>) => {
      setBusy(true);
      try {
        await adminFetch('/api/admin/settings', { body: { meta } });
        await loadEvent();
        setToast('저장했습니다');
      } catch {
        setToast('저장하지 못했습니다');
      } finally {
        setBusy(false);
      }
    },
    [loadEvent]
  );

  const pendingTotal = (stats?.prayers_pending ?? 0) + (stats?.chats_pending ?? 0);
  const tabs: { id: Tab; label: string }[] = [
    { id: 'control', label: '송출 제어' },
    { id: 'queue', label: `승인 대기${pendingTotal ? ` ${pendingTotal}` : ''}` },
    { id: 'list', label: '전체 목록' },
    { id: 'settings', label: '설정' },
  ];

  return (
    <div className="min-h-dvh bg-paper">
      <header className="sticky top-0 z-20 border-b border-line bg-paper/95 backdrop-blur">
        <div className="mx-auto flex max-w-6xl items-center justify-between gap-3 px-4 py-2">
          <div className="flex min-w-0 items-center gap-2">
            <LogoMark size={26} className="shrink-0 text-accent" />
            <span className="truncate text-[17px] font-bold text-ink">
              {event ? `${event.settings.church_name} · ${event.year} ${event.settings.event_name}` : '관리자'}
            </span>
            <span
              className={`ml-1 h-2.5 w-2.5 shrink-0 rounded-full ${connected ? 'bg-accent' : 'bg-amber-500'}`}
              title={connected ? '연결됨' : '연결 재시도 중'}
            />
          </div>
          <div className="flex items-center gap-2">
            <a href="/api/admin/export?scope=all&format=xlsx" className="hidden min-h-[44px] items-center rounded-ui border border-accent px-3 text-[15px] font-semibold text-accent sm:inline-flex">
              전체 엑셀
            </a>
            <Btn
              variant="ghost"
              onClick={async () => {
                await fetch('/api/admin/logout', { method: 'POST' }).catch(() => {});
                onLogout();
              }}
            >
              로그아웃
            </Btn>
          </div>
        </div>
        {event && (
          <div className="mx-auto max-w-6xl px-4 pb-2">
            <button
              type="button"
              onClick={() => setTab('control')}
              title="송출 제어 → 송출 방식에서 바꿉니다"
              className={`flex min-h-[40px] w-full items-center gap-2 rounded-ui border px-3 text-left text-[15px] ${
                event.settings.prayer_moderation === 'approval'
                  ? 'border-amber-500 bg-amber-100 font-bold text-amber-900'
                  : 'border-line bg-white text-ink'
              }`}
            >
              {event.settings.prayer_moderation === 'approval' ? (
                <span>⚠ 기도제목 <b>승인 후 송출</b> 중: 승인해야 LED에 나갑니다</span>
              ) : (
                <span>
                  기도제목 <b className="text-accent">자동 송출</b>
                </span>
              )}
              <span className="ml-auto shrink-0 text-ink-sub">채팅 {event.settings.chat_moderation === 'auto' ? '자동' : '승인 후'} 송출</span>
            </button>
          </div>
        )}
        {demo.run && (
          <div className="mx-auto max-w-6xl px-4 pb-2">
            <div className="flex min-h-[48px] items-center justify-between gap-2 rounded-ui border border-amber-500 bg-amber-100 pl-3 text-[15px] font-bold text-amber-900">
              <span>
                시연 중: 기도 {demo.run.done} / {demo.run.total}
              </span>
              <Btn variant="danger" onClick={demo.stop}>
                멈춤
              </Btn>
            </div>
          </div>
        )}
        <nav className="mx-auto flex max-w-6xl gap-1 overflow-x-auto px-4 pb-2" role="tablist">
          {tabs.map((t) => (
            <button
              key={t.id}
              type="button"
              role="tab"
              aria-selected={tab === t.id}
              onClick={() => setTab(t.id)}
              className={`min-h-[44px] shrink-0 rounded-ui px-4 text-[16px] ${
                tab === t.id ? 'bg-accent font-bold text-accent-fg' : 'bg-white text-ink'
              } ${t.id === 'queue' && pendingTotal > 0 && tab !== t.id ? 'ring-2 ring-amber-400' : ''}`}
            >
              {t.label}
            </button>
          ))}
        </nav>
      </header>

      <main className="mx-auto flex max-w-6xl flex-col gap-4 px-4 py-4">
        <StatsBar stats={stats} />
        {!event ? (
          <p className="py-10 text-center text-ink-sub">불러오는 중…</p>
        ) : tab === 'control' ? (
          <DisplayControls settings={event.settings} onPatch={patch} busy={busy} demo={demo} />
        ) : tab === 'queue' ? (
          <ApprovalQueue refreshKey={itemsKey} stats={stats} onChanged={() => void loadStats()} />
        ) : tab === 'list' ? (
          <ItemList refreshKey={itemsKey} onChanged={() => void loadStats()} />
        ) : (
          <SettingsPanel event={event} onPatch={patch} onMeta={saveMeta} busy={busy} />
        )}
      </main>

      {toast && (
        <div role="status" className="fixed inset-x-0 bottom-6 z-50 mx-auto w-fit rounded-ui bg-ink px-5 py-3 text-[16px] font-semibold text-white">
          {toast}
        </div>
      )}
    </div>
  );
}
