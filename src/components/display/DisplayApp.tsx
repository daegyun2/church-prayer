'use client';

// 본당 LED 송출 화면 (CLAUDE.md 5-2, 2026-12-24 그림 나무 개편: docs/design/led-live-reference.html · led-guide-reference.html)
// 모드: guide(접속 안내: 나무 가운데, 불빛 없음) | live(위로 흐르는 기도 카드 4줄 + 오른쪽 나무 + 떠오르는 응원 댓글)
//       | closing(마무리: 나무 가운데, 불빛 전부)
// - 나무 그림(TreeScene)은 모드가 바뀌어도 계속 떠 있고 위치만 옮긴다 → 접속 안내 → 실시간 전환 때 오른쪽으로 부드럽게 이동하며 불빛이 켜짐
// - 기도제목: 세로 4줄이 위로 계속 흐름(4장에 pageSec초), 승인 순서대로 전부 (이어서 송출·반복 규칙 그대로)
// - 응원 댓글: 온 순서대로 하나씩 (밀리면 기다렸다가 빠짐없이, 새로고침해도 이어서)
// - 기도의 나무: 접수된 기도 1건 = 불빛 1개 (counts.lit: 승인 대기 + 승인, 숨김·삭제 제외)

import { tabTitle } from '@/lib/eventText';
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ChatRise } from '@/components/display/ChatRise';
import { ClosingOverlay, GuideOverlay, LiveOverlay, glowPreview, treePreview } from '@/components/display/DisplayScreens';
import { glowProgress } from '@/components/display/TreeGlow';
import { PrayerFlow } from '@/components/display/PrayerFlow';
import { Stage } from '@/components/display/Stage';
import { TreeScene } from '@/components/display/TreeScene';
import { LIGHTS, TREE_VIEWS } from '@/lib/display/treeLights';
import { ChatTail } from '@/lib/display/chatTail';
import { FeedEntry, QueueFeeder } from '@/lib/display/feeder';
import { throttle } from '@/lib/display/throttle';
import { useSignals } from '@/lib/display/useSignals';
import { useWakeLock } from '@/lib/useWakeLock';
import type { DisplayState } from '@/types/display';

const CURSOR_FLUSH_MS = 1000; // 바뀐 것이 있을 때만 보냄. 2026-12-28: 2초 → 1초 (성도 폰 '화면에 나왔어요'가 빨리 뜨게)
const STATS_CACHE_MS = 10_000; // get_stats 캐시 시간
const SAFETY_RELOAD_MS = 15_000;

// 실시간 화면 배치 (1920×1080, 기준 led-live-reference)
const GRID_X = 56;
// 2026-12-24: 카드 묶음 아래 여백(66px)을 위쪽 숫자와의 간격과 비슷하게 → 화면 아래가 비어 보이지 않게
const GRID_Y = 200;
const GRID_H = 814; // 카드 4줄 × 187 + 간격 22
const LIVE_GRID_W = 884;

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
  const chatTail = useMemo(() => new ChatTail(() => chatOnScreen.current, initial.chat_cursor), [initial.chat_cursor]);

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

  // 신호 → 재조회 (같은 종류는 0.7초에 1번으로 묶음, 접수 건수·나무는 1초에 1번)
  const throttles = useMemo(() => {
    const refreshState = async () => {
      const next = await fetchState();
      if (next) setState(next);
    };
    return {
      prayers: throttle(() => void prayerFeeder.loadFresh(), 700),
      chats: throttle(() => void chatTail.load(), 700),
      settings: throttle(() => void refreshState(), 500),
      counts: throttle(() => void refreshState(), 1000),
    };
  }, [prayerFeeder, chatTail]);
  // 불빛 수는 바로 세지만 참여 인원 등 나머지 집계는 10초 캐시라 마지막 변경 직후에는 옛 숫자가 올 수 있다 → 잠잠해지면 한 번 더 읽어 숫자를 맞춘다
  const settleTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(
    () => () => {
      Object.values(throttles).forEach((t) => t.cancel());
      if (settleTimer.current) clearTimeout(settleTimer.current);
    },
    [throttles]
  );

  const onSignal = useCallback(
    (id: 'prayers' | 'chats' | 'settings') => {
      if (id === 'settings') {
        throttles.settings.call();
        throttles.prayers.call(); // 비공개 표시 방식 변경 등으로 대기열 구성이 바뀔 수 있음
      } else {
        throttles[id].call();
        throttles.counts.call();
        if (settleTimer.current) clearTimeout(settleTimer.current);
        settleTimer.current = setTimeout(() => throttles.counts.call(), STATS_CACHE_MS + 1000);
      }
    },
    [throttles]
  );
  const { connected } = useSignals(onSignal);


  // 송출 위치 보고 (1초마다)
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
            resumeChanged ? { kind, cursor, resume } : { kind, cursor }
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

  const cardsActive = mode === 'live';
  const chatShown = cardsActive && s.chat_visible;
  const closing = mode === 'closing';
  // 잎 전구 수 = 접수된 기도 수 (미리보기 ?tree=). 마무리 화면은 전구를 모두 켠다
  const counted = treePreview() ?? state.counts.lit ?? state.counts.approved;
  const lit = closing ? LIGHTS.length : counted;
  // 화면별 나무 위치·크기
  const view = cardsActive ? TREE_VIEWS.live : closing ? TREE_VIEWS.closing : TREE_VIEWS.guide;
  // 줄기 빛: 전구와 같은 받은 기도 수 기준 (미리보기 ?glow=기도수). 마무리 화면은 전부 켠다
  const fullAt = s.tree_full_at || 500;
  const glow = closing ? 1 : glowProgress(glowPreview() ?? counted, fullAt);

  return (
    <>
      <Stage>
        <TreeScene view={view} glow={glow} lit={lit} fullAt={fullAt} showLights={mode !== 'guide'} dimLeft={cardsActive} />

        {cardsActive && (
          <>
            <LiveOverlay state={state} lit={counted} />
            <div className="absolute" style={{ left: GRID_X, top: GRID_Y }}>
              <PrayerFlow
                feeder={prayerFeeder}
                playing={s.prayer_playing}
                pageSec={s.prayer_page_sec}
                width={LIVE_GRID_W}
                height={GRID_H}
                onShown={onPrayerShown}
                onExit={onPrayerExit}
                seqsRef={prayerOnScreen}
                emptyText="기도제목을 기다리고 있습니다"
              />
            </div>
            {chatShown && <ChatRise tail={chatTail} playing={s.chat_playing} onShown={onChatShown} seqsRef={chatOnScreen} />}
          </>
        )}

        {mode === 'guide' && <GuideOverlay state={state} />}
        {mode === 'closing' && <ClosingOverlay state={state} lit={counted} />}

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
