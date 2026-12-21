'use client';

// 아래에서 위로 흐르는 송출 영역 (CLAUDE.md 5-2)
// - requestAnimationFrame + transform: translateY만 사용 (top/scrollTop 금지)
// - 위로 완전히 사라진 항목은 DOM에서 빼고, 남은 항목의 화면 위치는 그대로 유지(앵커 보정)
// - 항목이 화면에 끝까지 다 보이면 onShown → 부모가 송출 커서로 보고 (송출 완료 기준)
// - 항목이 화면 위로 완전히 지나가면 onExit → 부모가 '이어서 송출할 위치'로 보고 (새로고침 복구 기준)
// - 기도/채팅은 이 컴포넌트를 각각 따로 쓰므로 렌더 루프가 완전히 분리된다

import { MutableRefObject, ReactNode, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FeedEntry, QueueFeeder } from '@/lib/display/feeder';

interface Rendered {
  uid: number;
  entry: FeedEntry;
  pad: number;
  reported: boolean;
}

export function ScrollTicker({
  feeder,
  speed,
  playing,
  gap,
  catchUp = false,
  renderItem,
  onShown,
  onExit,
  emptyText,
  seqsRef,
}: {
  feeder: QueueFeeder;
  speed: number; // px/초 (1920×1080 무대 기준)
  playing: boolean;
  gap: number;
  catchUp?: boolean; // 채팅: 대기열이 쌓이면 최대 4배까지 빨라져 실시간에 가깝게 유지
  renderItem: (entry: FeedEntry) => ReactNode;
  onShown: (entry: FeedEntry) => void;
  onExit?: (entry: FeedEntry) => void;
  emptyText?: string;
  seqsRef?: MutableRefObject<number[]>; // 화면에 붙어 있는 항목 seq (숨김 확인용)
}) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const trackRef = useRef<HTMLDivElement>(null);
  const [rendered, setRendered] = useState<Rendered[]>([]);
  const renderedRef = useRef<Rendered[]>([]);
  const elsRef = useRef(new Map<number, HTMLDivElement>());
  const yRef = useRef<number | null>(null);
  const uidRef = useRef(0);
  const appendPendingRef = useRef(false);
  const removePendingRef = useRef(false);
  const anchorRef = useRef<{ uid: number; screenTop: number } | null>(null);

  // 최신 props를 rAF 루프에서 읽기 위한 ref
  const propsRef = useRef({ speed, playing, gap, catchUp, onShown, onExit });
  propsRef.current = { speed, playing, gap, catchUp, onShown, onExit };

  const applyTransform = () => {
    if (trackRef.current && yRef.current !== null) {
      trackRef.current.style.transform = `translate3d(0, ${yRef.current}px, 0)`;
    }
  };

  // 렌더 후: 앵커 항목의 화면 위치를 유지하도록 y 보정
  useLayoutEffect(() => {
    renderedRef.current = rendered;
    if (seqsRef) seqsRef.current = rendered.map((r) => r.entry.seq);
    appendPendingRef.current = false;
    removePendingRef.current = false;
    const anchor = anchorRef.current;
    if (anchor) {
      const el = elsRef.current.get(anchor.uid);
      if (el) yRef.current = anchor.screenTop - el.offsetTop;
      anchorRef.current = null;
    }
    applyTransform();
  }, [rendered]);

  // 숨김/삭제된 항목을 화면에서 제거
  useEffect(() => {
    feeder.onInvalid = (valid, checked) => {
      const checkedSet = new Set(checked);
      const current = renderedRef.current;
      const keep = current.filter((r) => !checkedSet.has(r.entry.seq) || valid.has(r.entry.seq));
      if (keep.length === current.length) return;
      const firstKept = keep[0];
      const el = firstKept ? elsRef.current.get(firstKept.uid) : null;
      if (firstKept && el && yRef.current !== null) {
        anchorRef.current = { uid: firstKept.uid, screenTop: yRef.current + el.offsetTop };
      }
      setRendered(keep);
    };
    return () => {
      feeder.onInvalid = null;
    };
  }, [feeder]);

  useEffect(() => {
    let raf = 0;
    let last = performance.now();

    const step = (now: number) => {
      raf = requestAnimationFrame(step);
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;

      const viewport = viewportRef.current;
      const track = trackRef.current;
      if (!viewport || !track) return;
      const H = viewport.clientHeight;
      if (H === 0) return;
      const p = propsRef.current;
      const items = renderedRef.current;

      // 비어 있으면 다음 항목이 화면 아래에서 시작하도록
      if (items.length === 0 && !appendPendingRef.current) yRef.current = H;
      if (yRef.current === null) yRef.current = H;

      if (p.playing && items.length > 0) {
        const mult = p.catchUp ? 1 + Math.min(3, feeder.backlog() / 8) : 1;
        yRef.current -= p.speed * mult * dt;
      }
      const y = yRef.current;
      const bottom = y + track.offsetHeight;

      // 다음 항목 붙이기: 트랙 끝이 화면 아래 근처까지 올라오면 (측정 여유 200px)
      if (p.playing && !appendPendingRef.current && bottom < H + 200) {
        const entry = feeder.next();
        if (entry) {
          appendPendingRef.current = true;
          const pad = items.length === 0 ? 0 : Math.max(p.gap, H - bottom);
          const uid = ++uidRef.current;
          setRendered((r) => [...r, { uid, entry, pad, reported: false }]);
        }
      }

      // 끝까지 다 보인 항목 보고
      for (const r of items) {
        if (r.reported) continue;
        const el = elsRef.current.get(r.uid);
        if (!el) continue;
        if (y + el.offsetTop + el.offsetHeight <= H) {
          r.reported = true;
          if (!r.entry.repeat) p.onShown(r.entry);
        } else {
          break; // 순서대로 올라오므로 뒤 항목은 아직
        }
      }

      // 위로 완전히 사라진 첫 항목 제거
      if (!removePendingRef.current && items.length > 0) {
        const first = items[0];
        const el = elsRef.current.get(first.uid);
        if (el && y + el.offsetTop + el.offsetHeight < -8) {
          removePendingRef.current = true;
          const second = items[1];
          const el2 = second ? elsRef.current.get(second.uid) : null;
          if (second && el2) anchorRef.current = { uid: second.uid, screenTop: y + el2.offsetTop };
          p.onExit?.(first.entry);
          setRendered((r) => r.slice(1));
        }
      }

      applyTransform();
    };

    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [feeder]);

  return (
    <div ref={viewportRef} className="relative h-full w-full overflow-hidden">
      <div ref={trackRef} className="absolute inset-x-0 top-0 will-change-transform">
        {rendered.map((r) => (
          <div
            key={r.uid}
            ref={(el) => {
              if (el) elsRef.current.set(r.uid, el);
              else elsRef.current.delete(r.uid);
            }}
            style={{ paddingTop: r.pad }}
          >
            {renderItem(r.entry)}
          </div>
        ))}
      </div>
      {rendered.length === 0 && emptyText && (
        <div className="absolute inset-0 flex items-center justify-center text-[34px] text-warm-300/60">{emptyText}</div>
      )}
    </div>
  );
}
