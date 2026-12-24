'use client';

// 기도 카드 2×2 (2026-12-24, 기준 docs/design/led-live-reference.html 왼쪽)
// - 카드 4장을 한 화면으로, pageSec초마다 다음 화면. 승인 순서대로 전부 (QueueFeeder: 이어서 송출·반복 규칙 그대로)
// - 2026-12-24 목사님 피드백: 카드 4칸은 언제나 같은 크기. 긴 글은 카드를 키우지 않고 글자만 줄인다(40px → 최소 26px).
//   '혼자 한 화면' 규칙은 없앰 → 언제나 4장씩 넘김 (기도는 100자 제한이라 26px이면 한 칸에 다 들어감)
// - 화면에 올린 순간 송출 완료(onShown), 다음 화면으로 넘어가며 지나간 마지막 항목을 이어서 송출 위치(onExit)로 보고

import { MutableRefObject, memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FeedEntry, QueueFeeder } from '@/lib/display/feeder';

const GAP = 24;
const PAD_Y = 26;
const PAD_X = 28;
const INNER_GAP = 10;
const NAME_PX = 30;
const NAME_H = Math.ceil(NAME_PX * 1.3);
const LINE = 1.34;
const BASE_PX = 40;
const MIN_PX = 26;

interface Card {
  e: FeedEntry;
  font: number;
}
interface Page {
  id: number;
  cards: Card[];
}

function PrayerGridImpl({
  feeder,
  playing,
  pageSec,
  width,
  height,
  onShown,
  onExit,
  seqsRef,
  emptyText,
}: {
  feeder: QueueFeeder;
  playing: boolean;
  pageSec: number;
  width: number;
  height: number;
  onShown: (e: FeedEntry) => void;
  onExit: (e: FeedEntry) => void;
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
  const textBox = (w: number, h: number) => ({ w: w - PAD_X * 2 - 2 - 4, h: h - PAD_Y * 2 - 2 - NAME_H - INNER_GAP - 4 });
  const cell = textBox(cellW, cellH);

  const propsRef = useRef({ playing, pageSec, onShown, onExit, cell });
  propsRef.current = { playing, pageSec, onShown, onExit, cell };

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
    // 4장 모두 같은 크기 칸에. 넘치면 글자만 줄임 (26px에서도 넘치면 26px 그대로, 칸 밖은 가림)
    const next: Page = { id: 0, cards: cands.map((e) => ({ e, font: fit(e.content, p.cell, BASE_PX, MIN_PX) ?? MIN_PX })) };
    const prev = pageRef.current;
    if (prev && prev.cards.length) p.onExit(prev.cards[prev.cards.length - 1].e);
    for (const c of next.cards) if (!c.e.repeat) p.onShown(c.e);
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
    // 성도가 고친 글은 떠 있는 카드에서도 바로 바꾼다 (글자 크기도 다시 맞춤)
    feeder.onUpdated = (updated) => {
      const cur = pageRef.current;
      if (!cur) return;
      let changed = false;
      const cards = cur.cards.map((c) => {
        const u = updated.get(c.e.seq);
        if (!u || (u.content === c.e.content && u.name === c.e.name && !!u.private === !!c.e.private)) return c;
        changed = true;
        return { e: { ...c.e, ...u }, font: fit(u.content, propsRef.current.cell, BASE_PX, MIN_PX) ?? MIN_PX };
      });
      if (!changed) return;
      const bySeq = new Map(cards.map((c) => [c.e.seq, c]));
      setPage((p) => (p && p.id === cur.id ? { ...p, cards: p.cards.map((c) => bySeq.get(c.e.seq) ?? c) } : p));
    };
    return () => {
      feeder.onInvalid = null;
      feeder.onUpdated = null;
    };
  }, [feeder, fit]);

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
          style={{ gridTemplateColumns: `repeat(2, ${cellW}px)`, gridTemplateRows: `repeat(2, ${cellH}px)`, gap: GAP }}
        >
          {page.cards.map((c) => (
            <PrayerCard key={c.e.seq} card={c} />
          ))}
        </div>
      ) : (
        <div className="flex h-full items-center justify-center text-center text-[36px] font-medium text-[#CFC6E8]/75">{emptyText}</div>
      )}
    </section>
  );
}

export const PrayerGrid = memo(PrayerGridImpl);

// 2026-12-24: 카드 아래 '함께 기도 N'(공감 수)은 뺐다 → 이름 + 기도만
function PrayerCard({ card }: { card: Card }) {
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
    </article>
  );
}
