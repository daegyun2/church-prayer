'use client';

// 응원 댓글 (2026-12-24, 기준 docs/design/led-live-reference.html)
// 박스 없이 '이름 + 글' 알약이 나무 아래에서 위로 하나씩 차례로 올라가다 사라진다.
// 온 순서대로 건너뛰지 않고, 동시에 최대 MAX개. 밀리면 같은 글은 "김은혜 외 3명 아멘🙏"처럼 한 알약으로 묶는다(ChatTail).

import { MutableRefObject, memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CHAT_FIRST, type ChatTail } from '@/lib/display/chatTail';
import type { QueueItem } from '@/types/display';

const MAX = 5;
const LIFE_MS = 10_000; // 떠올라 사라지기까지
const GAP_MS = 2200; // 새 알약 사이 최소 간격 (같은 속도로 오르므로 한 줄 알약은 위아래로 75px씩 떨어짐 → 겹치지 않음)
const LANES = [1000, 1150, 1300, 1450, 1600]; // 시작 x (무대 px)
const START_Y = 700; // 나무 아래쪽에서 출발
const MAX_W = 760;
const RIGHT_LIMIT = 1890;

interface Pill {
  /** 보통 1개. 묶인 알약이면 같은 글을 쓴 사람 수만큼 */
  items: QueueItem[];
  x: number;
  y: number;
  born: number;
}

const pillName = (items: QueueItem[]) => (items.length > 1 ? `${items[0].name} 외 ${items.length - 1}명` : items[0].name);

function estimateWidth(name: string, content: string) {
  return Math.min(MAX_W, 40 + name.length * 22 + 12 + content.length * 30);
}

function ChatRiseImpl({
  tail,
  playing,
  onShown,
  seqsRef,
}: {
  tail: ChatTail;
  playing: boolean;
  onShown: (seq: number) => void;
  seqsRef: MutableRefObject<number[]>;
}) {
  const [pills, setPills] = useState<Pill[]>([]);
  const pillsRef = useRef<Pill[]>([]);
  const propsRef = useRef({ playing, onShown });
  propsRef.current = { playing, onShown };
  const lastLane = useRef<number[]>([]);
  const lastSpawn = useRef(0);

  useLayoutEffect(() => {
    pillsRef.current = pills;
    seqsRef.current = pills.flatMap((p) => p.items.map((i) => i.seq));
  }, [pills, seqsRef]);

  useEffect(() => {
    tail.trim(CHAT_FIRST); // 다른 화면에서 돌아오면 그동안 쌓인 것은 최신 몇 개만
    const t = setInterval(() => {
      const now = performance.now();
      const alive = pillsRef.current.filter((p) => now - p.born < LIFE_MS);
      let changed = alive.length !== pillsRef.current.length;
      const p = propsRef.current;
      if (p.playing && alive.length < MAX && now - lastSpawn.current >= GAP_MS) {
        const items = tail.next();
        if (items.length) {
          // 최근 두 번 쓴 자리는 피해서
          const lanes = LANES.map((_, i) => i).filter((i) => !lastLane.current.includes(i));
          const lane = lanes[Math.floor(Math.random() * lanes.length)];
          lastLane.current = [...lastLane.current, lane].slice(-2);
          const w = estimateWidth(pillName(items), items[0].content);
          const x = Math.min(LANES[lane] + Math.round(Math.random() * 40 - 20), RIGHT_LIMIT - w);
          alive.push({ items, x, y: START_Y, born: now });
          lastSpawn.current = now;
          p.onShown(Math.max(...items.map((i) => i.seq)));
          changed = true;
        }
      }
      if (changed) setPills(alive);
    }, 250);
    return () => clearInterval(t);
  }, [tail]);

  // 숨김·삭제된 댓글은 바로 뺀다
  useEffect(() => {
    tail.onInvalid = (valid, checked) => {
      const checkedSet = new Set(checked);
      setPills((cur) => {
        let changed = false;
        const keep = cur.flatMap((r) => {
          const items = r.items.filter((i) => !checkedSet.has(i.seq) || valid.has(i.seq));
          if (items.length === r.items.length) return [r];
          changed = true;
          return items.length ? [{ ...r, items }] : [];
        });
        return changed ? keep : cur;
      });
    };
    return () => {
      tail.onInvalid = null;
    };
  }, [tail]);

  return (
    <div aria-live="off" className="pointer-events-none absolute inset-0">
      {pills.map((p) => (
        <div
          key={`${p.items[0].content}|${p.born}`}
          className="led-climb absolute flex items-baseline gap-3 rounded-[28px] bg-[rgba(10,8,26,0.5)] px-5 py-2"
          style={{ left: p.x, top: p.y, maxWidth: MAX_W, textShadow: '0 0 12px rgba(6,5,16,0.95)', animationDuration: `${LIFE_MS}ms` }}
        >
          <span className="shrink-0 whitespace-nowrap text-[22px] font-bold text-[#F2C76B]">{pillName(p.items)}</span>
          <span className="led-emoji text-[30px] font-bold leading-snug text-[#F7F2FF]" style={{ wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
            {p.items[0].content}
          </span>
        </div>
      ))}
    </div>
  );
}

export const ChatRise = memo(ChatRiseImpl);
