'use client';

// 본당 LED 송출 화면 (CLAUDE.md 5-2)
// 상단: 로고·행사명·표어 / 중앙 70%: 기도제목 / 오른쪽 30%: 채팅 / 하단: 접수 건수
// 모드: guide(접속 안내) | live | prayer_full(합심기도) | closing(마무리)

import { captionLine, churchName, eventTitle, tabTitle, yearEvent } from '@/lib/eventText';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { QrSvg } from '@/components/display/QrSvg';
import { ScrollTicker } from '@/components/display/ScrollTicker';
import { Stage } from '@/components/display/Stage';
import { FeedEntry, QueueFeeder } from '@/lib/display/feeder';
import { throttle } from '@/lib/display/throttle';
import { useSignals } from '@/lib/display/useSignals';
import { useWakeLock } from '@/lib/useWakeLock';
import type { DisplayState } from '@/types/display';

const HEADER_H = 150;
const FOOTER_H = 90;
const CURSOR_FLUSH_MS = 2000;
const SAFETY_RELOAD_MS = 15_000;

async function fetchState(): Promise<DisplayState | null> {
  try {
    const res = await fetch('/api/display/state', { cache: 'no-store' });
    if (!res.ok) return null;
    const data = (await res.json()) as { ok: boolean; state: DisplayState };
    return data.ok ? data.state : null;
  } catch {
    return null;
  }
}

export function DisplayApp() {
  const [state, setState] = useState<DisplayState | null>(null);
  const [loadError, setLoadError] = useState(false);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const s = await fetchState();
      if (cancelled) return;
      if (s) setState(s);
      else {
        setLoadError(true);
        setTimeout(load, 3000); // 서버 연결 전이면 3초마다 재시도
      }
    };
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  if (!state) {
    return (
      <Stage>
        <div className="flex h-full items-center justify-center text-[40px] text-warm-300">
          {loadError ? '서버에 연결하는 중…' : '불러오는 중…'}
        </div>
      </Stage>
    );
  }
  return <DisplayLive initial={state} />;
}

function DisplayLive({ initial }: { initial: DisplayState }) {
  const [state, setState] = useState(initial);
  const s = state.settings;
  const mode = s.display_mode;

  // 브라우저 탭 제목: "{title} · {church_name}"
  useEffect(() => {
    document.title = tabTitle(state);
  }, [state]);

  // 기도/채팅 각각 독립 대기열 (첫 커서는 서버 저장값 → 새로고침해도 이어서 송출)
  const prayerOnScreen = useRef<() => number[]>(() => []);
  const chatOnScreen = useRef<() => number[]>(() => []);
  const prayerFeeder = useMemo(
    () => new QueueFeeder('prayer', initial.prayer_cursor, () => prayerOnScreen.current(), initial.prayer_resume ?? null),
    [initial.prayer_cursor, initial.prayer_resume]
  );
  const chatFeeder = useMemo(() => new QueueFeeder('chat', initial.chat_cursor, () => chatOnScreen.current()), [initial.chat_cursor]);

  useEffect(() => {
    prayerFeeder.setRepeat(s.prayer_repeat);
  }, [prayerFeeder, s.prayer_repeat]);

  // 첫 로드 + 안전망 재조회
  useEffect(() => {
    void prayerFeeder.init();
    void chatFeeder.init();
    const t = setInterval(() => {
      void prayerFeeder.loadFresh();
      void chatFeeder.loadFresh();
    }, SAFETY_RELOAD_MS);
    return () => clearInterval(t);
  }, [prayerFeeder, chatFeeder]);

  // 신호 → 재조회 (같은 종류는 0.7초에 1번으로 묶음, 접수 건수는 3초에 1번)
  const throttles = useMemo(() => {
    const refreshState = async () => {
      const next = await fetchState();
      if (next) setState(next);
    };
    return {
      prayers: throttle(() => void prayerFeeder.loadFresh(), 700),
      chats: throttle(() => void chatFeeder.loadFresh(), 700),
      settings: throttle(() => void refreshState(), 500),
      counts: throttle(() => void refreshState(), 3000),
    };
  }, [prayerFeeder, chatFeeder]);
  useEffect(
    () => () => Object.values(throttles).forEach((t) => t.cancel()),
    [throttles]
  );

  const onSignal = useCallback(
    (id: 'prayers' | 'chats' | 'settings') => {
      if (id === 'settings') {
        throttles.settings.call();
        // 비공개 표시 방식 변경 등으로 대기열 구성이 바뀔 수 있음
        throttles.prayers.call();
      } else {
        throttles[id].call();
        throttles.counts.call();
      }
    },
    [throttles]
  );
  const { realtimeOk } = useSignals('display-signals', onSignal);

  // 송출 커서 보고 (2초마다)
  // - cursor: 끝까지 보인 최댓값 → 송출 완료 처리 (뒤로 가지 않음)
  // - resume(기도만): 화면 위로 지나간 마지막 항목 → 새로고침하면 그다음부터 다시 보여 줌 (반복 중엔 뒤로 갈 수 있음)
  const shownMax = useRef({ prayer: initial.prayer_cursor, chat: initial.chat_cursor });
  const sentMax = useRef({ prayer: initial.prayer_cursor, chat: initial.chat_cursor });
  const prayerResume = useRef<number | null>(initial.prayer_resume ?? null);
  const sentResume = useRef<number | null>(initial.prayer_resume ?? null);
  useEffect(() => {
    const t = setInterval(() => {
      (['prayer', 'chat'] as const).forEach((kind) => {
        const cursor = shownMax.current[kind];
        const resume = kind === 'prayer' ? prayerResume.current : null;
        const cursorChanged = cursor > sentMax.current[kind];
        const resumeChanged = kind === 'prayer' && resume !== null && resume !== sentResume.current;
        if (!cursorChanged && !resumeChanged) return;
        fetch('/api/display/cursor', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify(resumeChanged ? { kind, cursor, resume } : { kind, cursor }),
        })
          .then((res) => {
            if (!res.ok) return;
            sentMax.current[kind] = Math.max(sentMax.current[kind], cursor);
            if (resumeChanged) sentResume.current = resume;
          })
          .catch(() => {});
      });
    }, CURSOR_FLUSH_MS);
    return () => clearInterval(t);
  }, []);
  const onPrayerExit = useCallback((e: FeedEntry) => {
    prayerResume.current = e.seq;
  }, []);
  const onPrayerShown = useCallback((e: FeedEntry) => {
    shownMax.current.prayer = Math.max(shownMax.current.prayer, e.seq);
  }, []);
  const onChatShown = useCallback((e: FeedEntry) => {
    shownMax.current.chat = Math.max(shownMax.current.chat, e.seq);
  }, []);

  useWakeLock(true);

  const tickersActive = mode === 'live' || mode === 'prayer_full';
  const chatShown = mode === 'live' && s.chat_visible;

  const renderPrayer = useCallback(
    (e: FeedEntry) => (
      <article>
        <div className="font-semibold text-warm-300" style={{ fontSize: Math.round(s.prayer_font_px * 0.62) }}>
          {e.name}
        </div>
        <p className={`prewrap mt-2 ${e.private ? 'text-warm-300' : 'text-warm-50'}`} style={{ fontSize: s.prayer_font_px, lineHeight: 1.5 }}>
          {e.content}
        </p>
      </article>
    ),
    [s.prayer_font_px]
  );
  const renderChat = useCallback(
    (e: FeedEntry) => (
      <div style={{ fontSize: s.chat_font_px, lineHeight: 1.4 }}>
        <span className="mr-3 font-bold text-warm-300">{e.name}</span>
        <span className="prewrap text-warm-50">{e.content}</span>
      </div>
    ),
    [s.chat_font_px]
  );

  // 화면에 붙어 있는 항목 seq (ScrollTicker가 갱신) → 공급기가 숨김 여부 확인에 사용
  const prayerSeqs = useRef<number[]>([]);
  const chatSeqs = useRef<number[]>([]);
  prayerOnScreen.current = () => prayerSeqs.current;
  chatOnScreen.current = () => chatSeqs.current;

  return (
    <>
      <Stage>
        <Header state={state} />

        <div className="absolute inset-x-0 flex" style={{ top: HEADER_H, height: 1080 - HEADER_H - FOOTER_H }}>
          <section
            className="h-full px-16"
            style={{ width: chatShown ? '70%' : '100%' }}
            aria-label="기도제목"
          >
            <ScrollTicker
              feeder={prayerFeeder}
              speed={s.prayer_speed}
              playing={tickersActive && s.prayer_playing}
              gap={72}
              renderItem={renderPrayer}
              onShown={onPrayerShown}
              onExit={onPrayerExit}
              seqsRef={prayerSeqs}
              emptyText="기도제목을 기다리고 있습니다"
            />
          </section>
          <section
            className="h-full border-l border-night-700 bg-night-950/50 px-10"
            style={{ width: '30%', display: chatShown ? 'block' : 'none' }}
            aria-label="응원 채팅"
          >
            <ScrollTicker
              feeder={chatFeeder}
              speed={s.chat_speed}
              playing={chatShown && s.chat_playing}
              gap={24}
              catchUp
              renderItem={renderChat}
              onShown={onChatShown}
              seqsRef={chatSeqs}
              emptyText="응원을 기다립니다"
            />
          </section>
        </div>

        <Footer prayers={state.counts.prayers} chats={state.counts.chats} />

        {mode === 'guide' && <GuideMode state={state} />}
        {mode === 'closing' && <ClosingMode state={state} />}

        {!realtimeOk && (
          <div className="absolute right-6 top-6 h-3 w-3 rounded-full bg-amber-500/70" title="실시간 연결 재시도 중 (5초 백업 폴링 동작 중)" />
        )}
      </Stage>
      <FullscreenButton />
    </>
  );
}

function Logo() {
  const [ok, setOk] = useState(true);
  if (!ok) return null;
  // 로고는 public/brand/logo.png 교체 방식 (없으면 텍스트만)
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/brand/logo.png" alt="" className="h-[88px] w-auto" onError={() => setOk(false)} />;
}

/** 상단: 왼쪽 위 "{church_name} {year} {event_name}" / 큰 세리프 제목(title) / 금색 표어(slogan) */
function Header({ state }: { state: DisplayState }) {
  return (
    <header className="absolute inset-x-0 top-0 flex items-center gap-8 border-b border-night-700 px-16" style={{ height: HEADER_H }}>
      <Logo />
      <div className="min-w-0 flex-1">
        <div className="text-[24px] font-semibold leading-tight text-warm-300">
          {churchName(state)} {yearEvent(state)}
        </div>
        <div className="flex min-w-0 items-baseline gap-8">
          <div className="shrink-0 font-serif text-[50px] font-bold leading-tight text-warm-50">{eventTitle(state)}</div>
          {state.slogan && <div className="truncate text-[32px] font-semibold text-warm-400">{state.slogan}</div>}
        </div>
      </div>
    </header>
  );
}

function Footer({ prayers, chats }: { prayers: number; chats: number }) {
  return (
    <footer
      className="absolute inset-x-0 bottom-0 flex items-center justify-end gap-14 border-t border-night-700 px-16 text-[30px] text-warm-100"
      style={{ height: FOOTER_H }}
    >
      <span>
        기도제목 <b className="font-bold text-warm-50">{prayers.toLocaleString('ko-KR')}</b>건
      </span>
      <span>
        응원 <b className="font-bold text-warm-50">{chats.toLocaleString('ko-KR')}</b>건
      </span>
    </footer>
  );
}

function GuideMode({ state }: { state: DisplayState }) {
  const [url, setUrl] = useState('');
  useEffect(() => setUrl(`${window.location.origin}/`), []);
  return (
    <div className="absolute inset-0 flex items-center justify-center gap-28 bg-night-900 px-24">
      <div className="rounded-3xl bg-warm-50 p-6">{url && <QrSvg text={url} size={520} />}</div>
      <div className="max-w-[860px]">
        <div className="text-[32px] font-semibold text-warm-300">{captionLine(state)}</div>
        <h1 className="mt-2 font-serif text-[76px] font-bold leading-tight text-warm-50">{eventTitle(state)}</h1>
        {state.slogan && <p className="mt-3 text-[40px] font-semibold text-warm-400">{state.slogan}</p>}
        <ol className="mt-12 space-y-6 text-[44px] leading-snug text-warm-50">
          <li>
            <b className="mr-4 text-warm-300">1</b>휴대폰 카메라로 QR 코드를 비춰 주세요
          </li>
          <li>
            <b className="mr-4 text-warm-300">2</b>이름을 한 번만 적어 주세요
          </li>
          <li>
            <b className="mr-4 text-warm-300">3</b>기도제목과 응원을 보내 주세요
          </li>
        </ol>
        <p className="mt-12 text-[34px] text-warm-300">{url.replace(/^https?:\/\//, '').replace(/\/$/, '')}</p>
      </div>
    </div>
  );
}

function ClosingMode({ state }: { state: DisplayState }) {
  const stat = (label: string, value: number, unit: string) => (
    <div className="text-center">
      <div className="text-[36px] text-warm-300">{label}</div>
      <div className="mt-2 text-[120px] font-bold leading-none text-warm-50">
        {value.toLocaleString('ko-KR')}
        <span className="ml-2 text-[48px] font-semibold text-warm-300">{unit}</span>
      </div>
    </div>
  );
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center bg-night-900 px-24">
      <div className="text-[34px] font-semibold text-warm-300">{yearEvent(state)}</div>
      <h1 className="mt-2 font-serif text-[64px] font-bold text-warm-50">{eventTitle(state)}</h1>
      {state.slogan && <p className="mt-3 text-[38px] font-semibold text-warm-400">{state.slogan}</p>}
      <div className="mt-20 flex gap-32">
        {stat('함께한 성도', state.counts.participants, '명')}
        {stat('기도제목', state.counts.prayers, '건')}
        {stat('응원 메시지', state.counts.chats, '건')}
      </div>
      <p className="prewrap mt-24 max-w-[1500px] text-center font-serif text-[52px] font-bold leading-snug text-warm-50">
        {state.closing_message}
      </p>
      <div className="absolute inset-x-0 bottom-12 text-center text-[30px] text-warm-300">
        {churchName(state)} · {eventTitle(state)}
      </div>
    </div>
  );
}

/** 전체 화면 버튼: 마우스를 움직이면 3초간 보임 (무대 밖, 크기 고정) */
function FullscreenButton() {
  const [visible, setVisible] = useState(true);
  useEffect(() => {
    let t = setTimeout(() => setVisible(false), 3000);
    const show = () => {
      setVisible(true);
      clearTimeout(t);
      t = setTimeout(() => setVisible(false), 3000);
    };
    window.addEventListener('mousemove', show);
    window.addEventListener('touchstart', show);
    return () => {
      clearTimeout(t);
      window.removeEventListener('mousemove', show);
      window.removeEventListener('touchstart', show);
    };
  }, []);
  return (
    <button
      type="button"
      onClick={() => {
        if (document.fullscreenElement) void document.exitFullscreen();
        else void document.documentElement.requestFullscreen().catch(() => {});
      }}
      className={`fixed bottom-4 right-4 z-50 rounded-lg bg-white/15 px-4 py-2 text-sm text-white transition-opacity ${
        visible ? 'opacity-100' : 'pointer-events-none opacity-0'
      }`}
      style={{ cursor: visible ? 'pointer' : 'none' }}
    >
      전체 화면
    </button>
  );
}
