'use client';

// 기도 카드 세로 4줄, 위로 계속 흐름 (2026-12-25 사용자 요청. 이전: 2×2 카드를 4장씩 화면 교체)
// - 카드 크기는 언제나 같다(2026-12-24 목사님 피드백). 긴 글은 글자만 줄이고(40px → 30px), 줄을 많이 바꿔 쓴 글은
//   LED에서만 줄을 이어 붙여 칸 안에 다 보이게 한다 (폰·엑셀에는 쓴 그대로)
// - 속도: pageSec = 카드 4장이 올라가는 시간(초). 관리자 화면에서 조절
// - 처음에는 위에서부터 채우고, 4장이 넘으면 흐르기 시작. 새로 올릴 것이 없으면 마지막 4장이 보이는 채로 멈춰 기다린다
// - 카드가 완전히 보이면 송출 완료(onShown), 위로 완전히 지나가면 이어서 송출 위치(onExit)로 보고
// - 순서·반복·이어서 송출 규칙은 QueueFeeder 그대로

import { MutableRefObject, memo, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FeedEntry, QueueFeeder } from '@/lib/display/feeder';

const ROWS = 4;
const GAP = 22;
const PAD_Y = 14;
const PAD_X = 28;
const INNER_GAP = 2;
const NAME_PX = 28;
const NAME_H = 36;
const LINE = 1.34;
const BASE_PX = 40;
const KEEP_BREAKS_PX = 30; // 줄바꿈을 살렸을 때 이보다 작아져야 하면 줄을 이어 붙인다
const MIN_PX = 22;
const FADE_TOP = 20; // 위아래 가장자리에서 부드럽게 사라지는 폭 (GAP보다 작아야 5장일 때도 이어서 흐름)
const FADE_BOTTOM = 40;
const RETRY_MS = 250;

interface Card {
  id: number;
  e: FeedEntry;
  text: string;
  font: number;
}

function PrayerFlowImpl({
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
  const [cards, setCards] = useState<Card[]>([]);
  const probe = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLDivElement>(null);
  const cardH = (height - GAP * (ROWS - 1)) / ROWS;
  const pitch = cardH + GAP;
  // 테두리 1px×2 + 줄 높이 반올림 여유 4px를 빼서 잰다
  const boxW = width - PAD_X * 2 - 6;
  const boxH = cardH - PAD_Y * 2 - NAME_H - INNER_GAP - 4;

  const propsRef = useRef({ playing, pageSec, onShown, onExit });
  propsRef.current = { playing, pageSec, onShown, onExit };
  /** list[0]의 자리는 first번째 줄. pos: 지금까지 올라간 px */
  const flow = useRef({ list: [] as Card[], first: 0, pos: 0, v: 0, nextId: 1, shown: new Set<number>() });

  const fit = useCallback(
    (raw: string): { text: string; font: number } => {
      const el = probe.current;
      if (!el) return { text: raw, font: BASE_PX };
      el.style.width = `${boxW}px`;
      const size = (text: string, min: number) => {
        el.textContent = text;
        for (let f = BASE_PX; f >= min; f -= 1) {
          el.style.fontSize = `${f}px`;
          if (el.scrollHeight <= boxH && el.scrollWidth <= boxW + 1) return f;
        }
        return null;
      };
      const kept = size(raw, KEEP_BREAKS_PX);
      if (kept) return { text: raw, font: kept };
      const joined = raw.replace(/\s*\n\s*/g, ' ').trim();
      return { text: joined, font: size(joined, MIN_PX) ?? MIN_PX };
    },
    [boxW, boxH]
  );

  const commit = useCallback(() => {
    const f = flow.current;
    seqsRef.current = f.list.map((c) => c.e.seq);
    setCards([...f.list]);
  }, [seqsRef]);

  useLayoutEffect(() => {
    const f = flow.current;
    let raf = 0;
    let last = performance.now();
    let retryAt = 0;

    /** 아래에 한 장 더 붙인다. 반복 항목이 아직 화면에 있으면 지나갈 때까지 미룬다 */
    const pull = (): boolean => {
      const e = feeder.next();
      if (!e) return false;
      if (f.list.some((c) => c.e.seq === e.seq)) {
        feeder.pushFront([e]);
        return false;
      }
      f.list.push({ id: f.nextId++, e, ...fit(e.content) });
      return true;
    };

    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.min(100, now - last) / 1000;
      last = now;
      const p = propsRef.current;
      let changed = false;
      // 아래로 한 장 앞서 준비
      if (p.playing && now >= retryAt) {
        while ((f.first + f.list.length) * pitch - f.pos < height + pitch) {
          if (!pull()) {
            retryAt = now + RETRY_MS;
            break;
          }
          changed = true;
        }
      }
      // 마지막 카드가 맨 아래 칸에 딱 맞는 곳까지만 흐른다. 가까워지면 천천히 멈추고, 새 카드가 오면 천천히 출발
      const max = (f.first + f.list.length) * pitch - GAP - height;
      const room = Math.max(0, max - f.pos);
      const want = p.playing && room > 0 ? Math.min((pitch * ROWS) / Math.max(1, p.pageSec), room * 2 + 4) : 0;
      f.v += (want - f.v) * Math.min(1, dt * 4);
      if (room > 0) f.pos = Math.min(max, f.pos + f.v * dt);
      // 위로 완전히 지나간 카드
      while (f.list.length && f.first * pitch + cardH <= f.pos - FADE_TOP) {
        const gone = f.list.shift()!;
        f.first += 1;
        f.shown.delete(gone.id);
        p.onExit(gone.e);
        changed = true;
      }
      f.list.forEach((c, i) => {
        if (f.shown.has(c.id) || (f.first + i) * pitch + cardH > f.pos + height + 1) return;
        f.shown.add(c.id);
        if (!c.e.repeat) p.onShown(c.e);
      });
      if (track.current) track.current.style.transform = `translate3d(0, ${(-f.pos).toFixed(2)}px, 0)`;
      if (changed) commit();
    };
    raf = requestAnimationFrame(frame);

    // 숨김·삭제된 글은 바로 빼고 아래 카드를 당긴다
    feeder.onInvalid = (valid, checked) => {
      const gone = new Set(checked.filter((s) => !valid.has(s)));
      if (!f.list.some((c) => gone.has(c.e.seq))) return;
      f.list = f.list.filter((c) => !gone.has(c.e.seq));
      commit();
    };
    // 성도가 고친 글은 떠 있는 카드에서도 바로 바꾼다 (글자 크기도 다시 맞춤)
    feeder.onUpdated = (updated) => {
      let changed = false;
      f.list = f.list.map((c) => {
        const u = updated.get(c.e.seq);
        if (!u || (u.content === c.e.content && u.name === c.e.name && !!u.private === !!c.e.private)) return c;
        changed = true;
        return { ...c, e: { ...c.e, ...u }, ...fit(u.content) };
      });
      if (changed) commit();
    };
    return () => {
      cancelAnimationFrame(raf);
      feeder.onInvalid = null;
      feeder.onUpdated = null;
      // 다른 모드로 바뀌면 화면에 있던 카드를 되돌려 놓아, 돌아왔을 때 그 카드부터 이어진다
      feeder.pushFront(f.list.map((c) => c.e));
      f.list = [];
      f.first = 0;
      f.pos = 0;
      f.v = 0;
      f.shown.clear();
      seqsRef.current = [];
    };
  }, [feeder, fit, commit, height, pitch, cardH, seqsRef]);

  const first = flow.current.first;
  const mask = `linear-gradient(180deg, transparent 0, #000 ${FADE_TOP}px, #000 calc(100% - ${FADE_BOTTOM}px), transparent 100%)`;
  return (
    <section aria-label="기도제목" className="relative" style={{ width, height }}>
      {/* 글자 크기 맞추기용 (보이지 않음) */}
      <div aria-hidden="true" className="pointer-events-none invisible absolute left-0 top-0">
        <div ref={probe} className="prewrap led-emoji font-bold" style={{ lineHeight: LINE, wordBreak: 'keep-all', overflowWrap: 'anywhere' }} />
      </div>

      <div
        className="absolute inset-x-0 overflow-hidden"
        style={{ top: -FADE_TOP, height: height + FADE_TOP + FADE_BOTTOM, maskImage: mask, WebkitMaskImage: mask }}
      >
        <div ref={track} className="absolute inset-x-0 will-change-transform" style={{ top: FADE_TOP }}>
          {cards.map((c, i) => (
            <PrayerCard key={c.id} card={c} top={(first + i) * pitch} height={cardH} />
          ))}
        </div>
      </div>
      {cards.length === 0 && (
        <div className="flex h-full items-center justify-center text-center text-[36px] font-medium text-[#CFC6E8]/75">{emptyText}</div>
      )}
    </section>
  );
}

export const PrayerFlow = memo(PrayerFlowImpl);

const PrayerCard = memo(function PrayerCard({ card, top, height }: { card: Card; top: number; height: number }) {
  const { e, text, font } = card;
  return (
    <article
      className="led-fade-in absolute inset-x-0 flex flex-col rounded-[26px] border border-[rgba(255,220,150,0.18)] bg-[rgba(14,10,34,0.82)]"
      style={{ top, height, padding: `${PAD_Y}px ${PAD_X}px`, gap: INNER_GAP, transition: 'top 0.6s ease' }}
    >
      <p className="truncate font-bold text-[#F2C76B]" style={{ fontSize: NAME_PX, lineHeight: `${NAME_H}px`, height: NAME_H }}>
        {e.name}
      </p>
      <p
        className={`prewrap led-emoji min-h-0 flex-1 overflow-hidden font-bold ${e.private ? 'text-[#CFC6E8]' : 'text-white'}`}
        style={{ fontSize: font, lineHeight: LINE, wordBreak: 'keep-all', overflowWrap: 'anywhere' }}
      >
        {text}
      </p>
    </article>
  );
});
