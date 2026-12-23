'use client';

// 본당 LED 송출 화면 (CLAUDE.md 5-2, 시안 docs/design/pastor-main.png · pastor-live.png)
// 모드: guide(접속 안내) | live(기도 카드 + 기도의 나무 + 응원댓글) | prayer_full(합심기도: 기도 카드 크게) | closing(마무리)
// - 기도제목: 카드 4장씩 pageSec초마다, 승인 순서대로 전부 (이어서 송출·반복 규칙 그대로)
// - 응원댓글: 최신 위주 (밀린 것은 건너뜀)
// - 기도의 나무: 승인된 기도 1건 = 불빛 1개

import { tabTitle } from '@/lib/eventText';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChatStream } from '@/components/display/ChatStream';
import { BottomBar, ClosingScreen, GlassPanel, GuideScreen, PanelIcons, treePreview } from '@/components/display/DisplayScreens';
import { PrayerCards } from '@/components/display/PrayerCards';
import { PrayerTree } from '@/components/display/PrayerTree';
import { Grass, Sky } from '@/components/display/Scenery';
import { Stage } from '@/components/display/Stage';
import { ChatTail } from '@/lib/display/chatTail';
import { FeedEntry, QueueFeeder } from '@/lib/display/feeder';
import { throttle } from '@/lib/display/throttle';
import { useSignals } from '@/lib/display/useSignals';
import { useAmenCounts } from '@/lib/display/useAmenCounts';
import { useWakeLock } from '@/lib/useWakeLock';
import type { DisplayState } from '@/types/display';

const CURSOR_FLUSH_MS = 2000;
const SAFETY_RELOAD_MS = 15_000;

// 실시간 화면 배치 (1920×1080)
const PANEL_Y = 34;
const PANEL_H = 800;
const LIVE_PANEL_W = 772;
const FULL_PANEL_W = 1240;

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

  useEffect(() => {
    document.title = tabTitle(state);
  }, [state]);

  // 기도/채팅 각각 독립 대기열 (첫 커서는 서버 저장값 → 새로고침해도 이어서 송출)
  const prayerOnScreen = useRef<number[]>([]);
  const chatOnScreen = useRef<number[]>([]);
  const prayerFeeder = useMemo(
    () => new QueueFeeder('prayer', initial.prayer_cursor, () => prayerOnScreen.current, initial.prayer_resume ?? null),
    [initial.prayer_cursor, initial.prayer_resume]
  );
  const chatTail = useMemo(() => new ChatTail(() => chatOnScreen.current), []);

  useEffect(() => {
    prayerFeeder.setRepeat(s.prayer_repeat);
  }, [prayerFeeder, s.prayer_repeat]);

  // 첫 로드 + 안전망 재조회
  useEffect(() => {
    void prayerFeeder.init();
    void chatTail.load();
    const t = setInterval(() => {
      void prayerFeeder.loadFresh();
      void chatTail.load();
    }, SAFETY_RELOAD_MS);
    return () => clearInterval(t);
  }, [prayerFeeder, chatTail]);

  // 신호 → 재조회 (같은 종류는 0.7초에 1번으로 묶음, 접수 건수·나무는 3초에 1번)
  const throttles = useMemo(() => {
    const refreshState = async () => {
      const next = await fetchState();
      if (next) setState(next);
    };
    return {
      prayers: throttle(() => void prayerFeeder.loadFresh(), 700),
      chats: throttle(() => void chatTail.load(), 700),
      settings: throttle(() => void refreshState(), 500),
      counts: throttle(() => void refreshState(), 3000),
    };
  }, [prayerFeeder, chatTail]);
  useEffect(() => () => Object.values(throttles).forEach((t) => t.cancel()), [throttles]);

  const onSignal = useCallback(
    (id: 'prayers' | 'chats' | 'settings') => {
      if (id === 'settings') {
        throttles.settings.call();
        throttles.prayers.call(); // 비공개 표시 방식 변경 등으로 대기열 구성이 바뀔 수 있음
      } else {
        throttles[id].call();
        throttles.counts.call();
      }
    },
    [throttles]
  );
  const { connected } = useSignals(onSignal);

  // 카드의 '함께 기도합니다' 수 (5초마다, 바뀐 것만. 공감이 꺼져 있거나 카드 화면이 아니면 멈춤)
  const amens = useAmenCounts(state.event_id ?? null, s.amen_enabled !== false && (mode === 'live' || mode === 'prayer_full'));

  // 송출 위치 보고 (2초마다)
  // - cursor: 화면에 올라간 최댓값 → 송출 완료 처리 (뒤로 가지 않음)
  // - resume(기도만): 다음 화면으로 넘어가며 지나간 마지막 항목 → 새로고침하면 그다음부터 다시 (반복 중엔 뒤로 갈 수 있음)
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
          body: JSON.stringify(
            resumeChanged ? { kind, cursor, resume, ...(perPage.current ? { perPage: perPage.current } : {}) } : { kind, cursor }
          ),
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
  // 최근 화면 10개의 카드 장수 평균 (긴 기도가 많으면 2장, 짧으면 4장)
  const pageSizes = useRef<number[]>([]);
  const perPage = useRef<number | null>(null);
  const onPrayerPage = useCallback((n: number) => {
    pageSizes.current = [...pageSizes.current, n].slice(-10);
    perPage.current = Math.round((pageSizes.current.reduce((a, b) => a + b, 0) / pageSizes.current.length) * 100) / 100;
  }, []);
  const onPrayerExit = useCallback((e: FeedEntry) => {
    prayerResume.current = e.seq;
  }, []);
  const onPrayerShown = useCallback((e: FeedEntry) => {
    shownMax.current.prayer = Math.max(shownMax.current.prayer, e.seq);
  }, []);
  const onChatShown = useCallback((seq: number) => {
    shownMax.current.chat = Math.max(shownMax.current.chat, seq);
  }, []);

  useWakeLock(true);

  const icons = PanelIcons();
  const cardsActive = mode === 'live' || mode === 'prayer_full';
  const chatShown = mode === 'live' && s.chat_visible;
  const full = mode === 'prayer_full';
  const panelW = full ? FULL_PANEL_W : LIVE_PANEL_W;
  const cardFont = Math.round(s.prayer_font_px * (full ? 0.86 : 0.72));
  const innerH = PANEL_H - 152 - 54;

  return (
    <>
      <Stage>
        {(mode === 'live' || mode === 'prayer_full') && (
          <>
            <Sky variant="night" glowX={full ? 1590 : 960} />
            <Grass top={846} height={60} />

            <GlassPanel x={34} y={PANEL_Y} w={panelW} h={PANEL_H} icon={icons.prayer} titleWhite={full ? '합심' : '실시간'} titleYellow="기도제목">
              <PrayerCards
                feeder={prayerFeeder}
                playing={cardsActive && s.prayer_playing}
                pageSec={s.prayer_page_sec}
                fontPx={cardFont}
                width={panelW - 56}
                height={innerH}
                onShown={onPrayerShown}
                onExit={onPrayerExit}
                onPage={onPrayerPage}
                seqsRef={prayerOnScreen}
                amens={s.amen_enabled !== false ? amens : undefined}
                emptyText="기도제목을 기다리고 있습니다"
              />
            </GlassPanel>

            <div style={{ display: chatShown ? 'block' : 'none' }}>
              <GlassPanel x={1920 - 34 - LIVE_PANEL_W} y={PANEL_Y} w={LIVE_PANEL_W} h={PANEL_H} icon={icons.chat} titleWhite="실시간" titleYellow="응원댓글">
                <ChatStream
                  tail={chatTail}
                  playing={chatShown && s.chat_playing}
                  fontPx={s.chat_font_px}
                  height={innerH}
                  onShown={onChatShown}
                  seqsRef={chatOnScreen}
                />
              </GlassPanel>
            </div>

            {/* 기도의 나무 (패널 사이 가운데, 합심기도에서는 오른쪽 크게). 패널 위에 그려 불빛이 가리지 않게 */}
            <div className="absolute" style={full ? { left: 1590 - 290, top: 868 - 580 } : { left: 960 - 165, top: 862 - 330 }}>
              <PrayerTree
                size={full ? 580 : 330}
                lit={treePreview() ?? state.counts.lit ?? state.counts.approved}
                every={s.tree_branch_every}
                fullAt={s.tree_full_at}
                lightScale={full ? 1.4 : 2.1}
              />
            </div>

            <BottomBar state={state} />
          </>
        )}

        {mode === 'guide' && <GuideScreen state={state} />}
        {mode === 'closing' && <ClosingScreen state={state} />}

        {!connected && <div className="absolute right-6 top-6 h-3 w-3 rounded-full bg-amber-500/70" title="서버 연결 재시도 중" />}
      </Stage>
      <FullscreenButton />
    </>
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
