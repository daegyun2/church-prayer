'use client';

// 기도제목 카드 넘김 (시안 pastor-live 왼쪽): 스크롤 대신 카드 최대 4장을 한 화면으로, pageSec초마다 다음 화면.
// - 승인 순서대로 다 보여 준다 (QueueFeeder: 새로고침 전 화면 → 새 항목 → 반복)
// - 한 화면에 들어갈 만큼만 담는다. 긴 기도는 혼자 한 화면을 쓰고, 그래도 넘치면 글자를 줄여 자르지 않는다
// - 화면에 올린 순간 송출 완료(onShown), 다음 화면으로 넘어가며 지나간 마지막 항목을 이어서 송출 위치(onExit)로 보고

import { MutableRefObject, memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { HeartIcon } from '@/components/display/DisplayIcons';
import type { FeedEntry, QueueFeeder } from '@/lib/display/feeder';

const PAD_Y = 20;
const PAD_X = 26;
const NAME_W = 128;
const TIME_W = 92;
const COL_GAP = 22;
const CARD_GAP = 16;
const MIN_FONT = 16;
const LINE = 1.42;

export function formatKst(iso?: string): string {
  if (!iso) return '';
  try {
    return new Intl.DateTimeFormat('ko-KR', { timeZone: 'Asia/Seoul', hour: '2-digit', minute: '2-digit', hour12: false }).format(new Date(iso));
  } catch {
    return '';
  }
}

interface Page {
  id: number;
  items: FeedEntry[];
  font: number;
}

function PrayerCardsImpl({
  feeder,
  playing,
  pageSec,
  fontPx,
  width,
  height,
  maxCards = 4,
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
  fontPx: number;
  width: number;
  height: number;
  maxCards?: number;
  amens?: Map<number, number>;
  onShown: (e: FeedEntry) => void;
  onExit: (e: FeedEntry) => void;
  /** 새 화면에 올린 카드 장수 (내 순서 예상 시간용) */
  onPage?: (n: number) => void;
  seqsRef: MutableRefObject<number[]>;
  emptyText: string;
}) {
  const [page, setPage] = useState<Page | null>(null);
  const pageRef = useRef<Page | null>(null);
  const shownAt = useRef(0);
  const textProbe = useRef<HTMLDivElement>(null);
  const nameProbe = useRef<HTMLDivElement>(null);
  const contentW = width - PAD_X * 2 - NAME_W - TIME_W - COL_GAP * 2 - 4;

  const propsRef = useRef({ playing, pageSec, fontPx, height, maxCards, onShown, onExit, onPage });
  propsRef.current = { playing, pageSec, fontPx, height, maxCards, onShown, onExit, onPage };

  useLayoutEffect(() => {
    pageRef.current = page;
    seqsRef.current = page ? page.items.map((i) => i.seq) : [];
  }, [page, seqsRef]);

  /** 카드 한 장 높이 (글자 크기 f) */
  const cardHeight = useCallback(
    (e: FeedEntry, f: number) => {
      const t = textProbe.current;
      const n = nameProbe.current;
      if (!t || !n) return f * 3;
      t.style.fontSize = `${f}px`;
      t.textContent = e.content;
      n.style.fontSize = `${Math.round(f * 0.95)}px`;
      n.textContent = e.name;
      const timeCol = f * 1.25 + f * 1.1;
      return Math.max(t.offsetHeight, n.offsetHeight, timeCol) + PAD_Y * 2 + 3;
    },
    []
  );

  /** 후보 중 앞에서부터 한 화면에 들어가는 만큼 + 글자 크기 */
  const pack = useCallback(
    (cands: FeedEntry[], base: number, maxH: number): { n: number; font: number } => {
      for (let n = cands.length; n >= 1; n--) {
        let total = CARD_GAP * (n - 1);
        for (let i = 0; i < n; i++) total += cardHeight(cands[i], base);
        if (total <= maxH) return { n, font: base };
      }
      // 한 장도 안 들어가는 긴 기도: 글자를 줄여서 (자르지 않음)
      for (let f = base - 1; f > MIN_FONT; f--) {
        if (cardHeight(cands[0], f) <= maxH) return { n: 1, font: f };
      }
      return { n: 1, font: MIN_FONT };
    },
    [cardHeight]
  );

  const nextPage = useCallback(() => {
    const p = propsRef.current;
    const cands: FeedEntry[] = [];
    while (cands.length < p.maxCards) {
      const e = feeder.next();
      if (!e) break;
      cands.push(e);
    }
    if (!cands.length) return false; // 보여 줄 새 항목이 없으면 지금 화면 유지
    const { n, font } = pack(cands, p.fontPx, p.height);
    const items = cands.slice(0, n);
    feeder.pushFront(cands.slice(n));
    const prev = pageRef.current;
    if (prev && prev.items.length) p.onExit(prev.items[prev.items.length - 1]);
    for (const e of items) if (!e.repeat) p.onShown(e);
    // 후보가 꽉 찼을 때만(대기열이 밀려 있을 때) 한 화면 장수로 센다. 대기열 끝의 덜 찬 화면은 빼서 예상이 짧아지지 않게
    if (cands.length === p.maxCards) p.onPage?.(n);
    shownAt.current = performance.now();
    setPage({ id: (prev?.id ?? 0) + 1, items, font });
    return true;
  }, [feeder, pack]);

  // 0.25초마다 확인: 화면이 비었으면 바로, 아니면 pageSec초 지나면 다음 화면
  useEffect(() => {
    const t = setInterval(() => {
      const p = propsRef.current;
      if (!p.playing) return;
      const cur = pageRef.current;
      if (!cur || cur.items.length === 0 || performance.now() - shownAt.current >= p.pageSec * 1000) nextPage();
    }, 250);
    return () => clearInterval(t);
  }, [nextPage]);

  // 숨김·삭제된 항목은 지금 화면에서도 뺀다
  useEffect(() => {
    feeder.onInvalid = (valid, checked) => {
      const checkedSet = new Set(checked);
      setPage((cur) => {
        if (!cur) return cur;
        const keep = cur.items.filter((r) => !checkedSet.has(r.seq) || valid.has(r.seq));
        return keep.length === cur.items.length ? cur : { ...cur, items: keep };
      });
    };
    return () => {
      feeder.onInvalid = null;
    };
  }, [feeder]);

  const f = page?.font ?? fontPx;
  return (
    <div className="relative" style={{ width, height }}>
      {/* 높이 측정용 (보이지 않음) */}
      <div aria-hidden="true" className="pointer-events-none invisible absolute left-0 top-0">
        <div ref={textProbe} className="prewrap" style={{ width: contentW, lineHeight: LINE }} />
        <div ref={nameProbe} className="font-bold" style={{ width: NAME_W, lineHeight: 1.25 }} />
      </div>

      {page && page.items.length > 0 ? (
        <div key={page.id} className="led-fade-in flex flex-col" style={{ gap: CARD_GAP }}>
          {page.items.map((e) => (
            <PrayerCard key={e.seq} e={e} f={f} contentW={contentW} amen={amens?.get(e.seq)} />
          ))}
        </div>
      ) : (
        <div className="flex h-full items-center justify-center text-center text-[34px] text-[#cfc8ef]/70">{emptyText}</div>
      )}
    </div>
  );
}

export const PrayerCards = memo(PrayerCardsImpl);

function PrayerCard({ e, f, contentW, amen }: { e: FeedEntry; f: number; contentW: number; amen?: number }) {
  return (
    <article
      className="flex items-center rounded-[22px] border-[1.5px] border-[#c9c0ff]/35 bg-[#1d1b55]/60"
      style={{ padding: `${PAD_Y}px ${PAD_X}px`, gap: COL_GAP }}
    >
      <div className="shrink-0 font-bold text-white" style={{ width: NAME_W, fontSize: Math.round(f * 0.95), lineHeight: 1.25 }}>
        {e.name}
      </div>
      <div className="shrink-0 self-stretch border-l-2 border-[#c9c0ff]/40" />
      <p
        className={`prewrap led-emoji shrink-0 ${e.private ? 'text-[#cfc8ef]' : 'text-[#fbf7ee]'}`}
        style={{ width: contentW, fontSize: f, lineHeight: LINE }}
      >
        {e.content}
      </p>
      <div className="flex shrink-0 flex-col items-end gap-1 text-right" style={{ width: TIME_W }}>
        <span className="text-[#d8d2f5]" style={{ fontSize: Math.round(f * 0.72) }}>
          {formatKst(e.at)}
        </span>
        {amen ? (
          <span className="flex items-center gap-1 font-bold text-[#ffb3c4]" style={{ fontSize: Math.round(f * 0.72) }}>
            <HeartIcon size={Math.round(f * 0.72)} />
            {amen.toLocaleString('ko-KR')}
          </span>
        ) : null}
      </div>
    </article>
  );
}
