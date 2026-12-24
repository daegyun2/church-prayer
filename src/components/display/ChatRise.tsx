'use client';

// 응원 댓글 (2026-12-24 사용자 요청으로 변경: 유튜브 실시간 댓글처럼 모두, 바로)
// '이름 + 글' 알약이 나무 아래 아무 자리에서나 떠올라 위로 올라가다 사라진다.
// 들어온 댓글은 건너뛰지 않고 전부 보여 준다. 서로 겹쳐도 괜찮다(새 댓글이 위).
// 한꺼번에 받은 댓글은 약 1초에 걸쳐 나눠 띄워 뭉텅이로 튀지 않게 한다.

import { MutableRefObject, memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { CHAT_FIRST, type ChatTail } from '@/lib/display/chatTail';
import type { QueueItem } from '@/types/display';

const MAX = 80; // 송출 PC 보호용 상한. 넘치면 자리가 날 때까지 기다렸다가 나온다 (버리지 않음)
const LIFE_MIN_MS = 5200; // 떠올라 사라지기까지. 알약마다 조금씩 달라 줄 맞춰 오르지 않음
const LIFE_MAX_MS = 6800;
const TICK_MS = 80;
const SPREAD_MS = 1000; // 밀린 댓글을 이 시간 안에 나눠 띄움
const GAP_MAX_MS = 300;
const X_MIN = 960; // 기도 카드 오른쪽부터
const X_AWAY = 170; // 바로 앞 알약과는 이만큼 떨어진 자리에서 (좌우로 흩어지게)
const Y_MIN = 730; // 나무 아래쪽에서 출발 (한 줄 알약은 QR 위쪽)
const Y_MAX = 790;
const MAX_W = 760;
const RIGHT_LIMIT = 1890;

interface Pill {
  item: QueueItem;
  x: number;
  y: number;
  born: number;
  life: number;
}

const between = (a: number, b: number) => a + Math.random() * (b - a);

function estimateWidth(name: string, content: string) {
  return Math.min(MAX_W, 40 + name.length * 22 + 12 + content.length * 30);
}

/** 좌우 아무 자리. 바로 앞 알약과 가까우면 몇 번 다시 고른다 */
function pickX(width: number, lastX: number) {
  const max = Math.max(X_MIN, RIGHT_LIMIT - width);
  let x = between(X_MIN, max);
  for (let i = 0; i < 6 && Math.abs(x - lastX) < X_AWAY; i++) x = between(X_MIN, max);
  return Math.round(x);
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
  const lastX = useRef(-1000);
  const nextAt = useRef(0);

  useLayoutEffect(() => {
    pillsRef.current = pills;
    seqsRef.current = pills.map((p) => p.item.seq);
  }, [pills, seqsRef]);

  useEffect(() => {
    // 채팅창을 껐다 켜거나 다른 모드에서 돌아오면 그동안 쌓인 것은 최신 몇 개만
    tail.trim(CHAT_FIRST);
    const t = setInterval(() => {
      const now = performance.now();
      const alive = pillsRef.current.filter((p) => now - p.born < p.life);
      let changed = alive.length !== pillsRef.current.length;
      const p = propsRef.current;
      if (!p.playing) {
        tail.trim(CHAT_FIRST); // 멈춘 동안 쌓인 것도 최신 몇 개만
      } else {
        if (nextAt.current < now - TICK_MS * 4) nextAt.current = now; // 한동안 조용했으면 지금부터
        while (nextAt.current <= now && alive.length < MAX) {
          const gap = Math.min(GAP_MAX_MS, SPREAD_MS / Math.max(1, tail.backlog()));
          const item = tail.next();
          if (!item) break;
          const x = pickX(estimateWidth(item.name, item.content), lastX.current);
          lastX.current = x;
          alive.push({ item, x, y: Math.round(between(Y_MIN, Y_MAX)), born: now, life: Math.round(between(LIFE_MIN_MS, LIFE_MAX_MS)) });
          nextAt.current += gap * between(0.5, 1.5);
          p.onShown(item.seq);
          changed = true;
        }
      }
      if (changed) {
        pillsRef.current = alive; // 다시 그리기 전에 다음 틱이 와도 빠지지 않게
        setPills(alive);
      }
    }, TICK_MS);
    return () => clearInterval(t);
  }, [tail]);

  // 숨김·삭제된 댓글은 바로 뺀다
  useEffect(() => {
    tail.onInvalid = (valid, checked) => {
      const checkedSet = new Set(checked);
      const keep = pillsRef.current.filter((r) => !checkedSet.has(r.item.seq) || valid.has(r.item.seq));
      if (keep.length === pillsRef.current.length) return;
      pillsRef.current = keep;
      setPills(keep);
    };
    return () => {
      tail.onInvalid = null;
    };
  }, [tail]);

  return (
    <div aria-live="off" className="pointer-events-none absolute inset-0">
      {pills.map((p) => (
        <div
          key={p.item.seq}
          className="led-climb absolute flex items-baseline gap-3 rounded-[28px] bg-[rgba(10,8,26,0.5)] px-5 py-2"
          style={{ left: p.x, top: p.y, maxWidth: MAX_W, textShadow: '0 0 12px rgba(6,5,16,0.95)', animationDuration: `${p.life}ms` }}
        >
          <span className="shrink-0 whitespace-nowrap text-[22px] font-bold text-[#F2C76B]">{p.item.name}</span>
          <span className="led-emoji text-[30px] font-bold leading-snug text-[#F7F2FF]" style={{ wordBreak: 'keep-all', overflowWrap: 'anywhere' }}>
            {p.item.content}
          </span>
        </div>
      ))}
    </div>
  );
}

export const ChatRise = memo(ChatRiseImpl);
