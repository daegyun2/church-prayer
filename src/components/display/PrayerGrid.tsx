'use client';

// 기도 카드 2×2 (2026-12-24, 기준 docs/design/led-live-reference.html 왼쪽)
// - 카드 최대 4장을 한 화면으로, pageSec초마다 다음 화면. 승인 순서대로 전부 (QueueFeeder: 이어서 송출·반복 규칙 그대로)
// - 카드 한 칸에 안 들어가는 긴 글(대략 4줄 넘음)은 그 카드만 글자를 줄이고, 그래도 넘치면 그 카드 혼자 한 화면(큰 카드)
// - 화면에 올린 순간 송출 완료(onShown), 다음 화면으로 넘어가며 지나간 마지막 항목을 이어서 송출 위치(onExit)로 보고

import { MutableRefObject, memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FeedEntry, QueueFeeder } from '@/lib/display/feeder';

const GAP = 24;
const PAD_Y = 26;
const PAD_X = 28;
const INNER_GAP = 10;
const NAME_PX = 30;
const NAME_H = Math.ceil(NAME_PX * 1.3);
const FOOT_H = 36;
const LINE = 1.34;
const BASE_PX = 40;
const MIN_HALF_PX = 30; // 칸 카드에서 이보다 작아져야 하면 혼자 한 화면
const SOLO_MAX_PX = 48;
const MIN_SOLO_PX = 20;

interface Card {
  e: FeedEntry;
  font: number;
}
interface Page {
  id: number;
  solo: boolean;
  cards: Card[];
}

function PrayerGridImpl({
  feeder,
  playing,
  pageSec,
  width,
  height,
  amens,
  onShown,
  onExit,
  onPage,
  seqsRef,
  emptyText,
}: {
  feeder: QueueFeeder;
  playing: boolean;
  pageSec: number;
  width: number;
  height: number;
  amens?: Map<number, number>;
  onShown: (e: FeedEntry) => void;
  onExit: (e: FeedEntry) => void;
  /** 새 화면에 올린 카드 장수 (성도 폰 '내 순서' 예상 시간용) */
  onPage?: (n: number) => void;
  seqsRef: MutableRefObject<number[]>;
  emptyText: string;
}) {
  const [page, setPage] = useState<Page | null>(null);
  const pageRef = useRef<Page | null>(null);
  const shownAt = useRef(0);
  const probe = useRef<HTMLDivElement>(null);

  const cellW = (width - GAP) / 2;
  const cellH = (height - GAP) / 2;
  // 테두리 1px×2 + 줄 높이 반올림 여유 4px를 빼서 잰다 (재는 상자가 실제보다 넓으면 마지막 줄이 잘림)
  const textBox = (w: number, h: number) => ({ w: w - PAD_X * 2 - 2 - 4, h: h - PAD_Y * 2 - 2 - NAME_H - FOOT_H - INNER_GAP * 2 - 4 });
  const half = textBox(cellW, cellH);
  const solo = textBox(width, height);

  const propsRef = useRef({ playing, pageSec, onShown, onExit, onPage, half, solo });
  propsRef.current = { playing, pageSec, onShown, onExit, onPage, half, solo };

  useLayoutEffect(() => {
    pageRef.current = page;
    seqsRef.current = page ? page.cards.map((c) => c.e.seq) : [];
  }, [page, seqsRef]);

  /** 상자(w×h)에 들어가는 가장 큰 글자 크기 (from → min). 안 들어가면 null */
  const fit = useCallback((text: string, box: { w: number; h: number }, from: number, min: number): number | null => {
    const el = probe.current;
    if (!el) return from;
    el.style.width = `${box.w}px`;
    el.textContent = text;
    for (let f = from; f >= min; f -= 1) {
      el.style.fontSize = `${f}px`;
      if (el.scrollHeight <= box.h && el.scrollWidth <= box.w + 1) return f;
    }
    return null;
  }, []);

  const nextPage = useCallback(() => {
    const p = propsRef.current;
    const cands: FeedEntry[] = [];
    while (cands.length < 4) {
      const e = feeder.next();
      if (!e) break;
      cands.push(e);
    }
    if (!cands.length) return false; // 새로 보여 줄 것이 없으면 지금 화면 유지
    let next: Page;
    const cards: Card[] = [];
    for (const e of cands) {
      const f = fit(e.content, p.half, BASE_PX, MIN_HALF_PX);
      if (f === null) break;
      cards.push({ e, font: f });
    }
    if (cards.length === 0) {
      // 첫 카드부터 칸에 안 들어가는 긴 글 → 혼자 한 화면 (그래도 넘치면 더 줄임, 자르지 않음)
      const e = cands[0];
      const f = fit(e.content, p.solo, SOLO_MAX_PX, MIN_SOLO_PX) ?? MIN_SOLO_PX;
      next = { id: 0, solo: true, cards: [{ e, font: f }] };
    } else {
      next = { id: 0, solo: false, cards };
    }
    feeder.pushFront(cands.slice(next.cards.length));
    const prev = pageRef.current;
    if (prev && prev.cards.length) p.onExit(prev.cards[prev.cards.length - 1].e);
    for (const c of next.cards) if (!c.e.repeat) p.onShown(c.e);
    // 후보가 꽉 찼을 때만(대기열이 밀려 있을 때) 한 화면 장수로 센다
    if (cands.length === 4) p.onPage?.(next.cards.length);
    shownAt.current = performance.now();
    next.id = (prev?.id ?? 0) + 1;
    setPage(next);
    return true;
  }, [feeder, fit]);

  // 0.25초마다 확인: 화면이 비었으면 바로, 아니면 pageSec초 지나면 다음 화면
  useEffect(() => {
    const t = setInterval(() => {
      const p = propsRef.current;
      if (!p.playing) return;
      const cur = pageRef.current;
      if (!cur || cur.cards.length === 0 || performance.now() - shownAt.current >= p.pageSec * 1000) nextPage();
    }, 250);
    return () => clearInterval(t);
  }, [nextPage]);

  // 숨김·삭제된 항목은 지금 화면에서도 뺀다
  useEffect(() => {
    feeder.onInvalid = (valid, checked) => {
      const checkedSet = new Set(checked);
      setPage((cur) => {
        if (!cur) return cur;
        const keep = cur.cards.filter((c) => !checkedSet.has(c.e.seq) || valid.has(c.e.seq));
        return keep.length === cur.cards.length ? cur : { ...cur, cards: keep };
      });
    };
    return () => {
      feeder.onInvalid = null;
    };
  }, [feeder]);

  return (
    <section aria-label="기도제목" className="relative" style={{ width, height }}>
      {/* 글자 크기 맞추기용 (보이지 않음) */}
      <div aria-hidden="true" className="pointer-events-none invisible absolute left-0 top-0">
        <div ref={probe} className="prewrap led-emoji font-bold" style={{ lineHeight: LINE, wordBreak: 'keep-all', overflowWrap: 'anywhere' }} />
      </div>

      {page && page.cards.length > 0 ? (
        <div
          key={page.id}
          className="led-fade-in grid"
          style={
            page.solo
              ? { gridTemplateColumns: '1fr', gridTemplateRows: `${height}px` }
              : { gridTemplateColumns: `repeat(2, ${cellW}px)`, gridTemplateRows: `repeat(2, ${cellH}px)`, gap: GAP }
          }
        >
          {page.cards.map((c) => (
            <PrayerCard key={c.e.seq} card={c} amen={amens ? amens.get(c.e.seq) ?? 0 : undefined} />
          ))}
        </div>
      ) : (
        <div className="flex h-full items-center justify-center text-center text-[36px] font-medium text-[#CFC6E8]/75">{emptyText}</div>
      )}
    </section>
  );
}

export const PrayerGrid = memo(PrayerGridImpl);

function PrayerCard({ card, amen }: { card: Card; amen?: number }) {
  const { e, font } = card;
  return (
    <article
      className="flex min-h-0 flex-col rounded-[26px] border border-[rgba(255,220,150,0.18)] bg-[rgba(14,10,34,0.82)]"
      style={{ padding: `${PAD_Y}px ${PAD_X}px`, gap: INNER_GAP }}
    >
      <p className="truncate font-bold text-[#F2C76B]" style={{ fontSize: NAME_PX, lineHeight: 1.3, height: NAME_H }}>
        {e.name}
      </p>
      <p
        className={`prewrap led-emoji min-h-0 flex-1 overflow-hidden font-bold ${e.private ? 'text-[#CFC6E8]' : 'text-white'}`}
        style={{ fontSize: font, lineHeight: LINE, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}
      >
        {e.content}
      </p>
      <div className="flex items-center gap-2" style={{ height: FOOT_H }}>
        {amen !== undefined && (
          <>
            <PrayHands />
            <span className="text-[26px] font-medium text-[#DCD3F2]">함께 기도 {amen.toLocaleString('ko-KR')}</span>
          </>
        )}
      </div>
    </article>
  );
}

function PrayHands() {
  return (
    <svg width="26" height="26" viewBox="0 0 24 24" fill="none" stroke="#F2C76B" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M11.4 3.5 9 10l-3.5 4.5L4 18l4 2.5 3.4-4z" />
      <path d="M12.6 3.5 15 10l3.5 4.5L20 18l-4 2.5-3.4-4z" />
    </svg>
  );
}
