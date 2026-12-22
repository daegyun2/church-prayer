'use client';

// 응원댓글 (시안 pastor-live 오른쪽): 아바타 + 이름 + 말풍선, 아래에서 새 댓글이 올라온다.
// 최신 위주: ChatTail이 밀린 댓글을 건너뛰고, 여기서는 최근 MAX_ROWS개만 그린다(넘치는 위쪽은 흐리게 잘림).

import { MutableRefObject, memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { AvatarIcon } from '@/components/display/DisplayIcons';
import type { ChatTail } from '@/lib/display/chatTail';
import type { QueueItem } from '@/types/display';

const MAX_ROWS = 7;
const AVATAR_COLORS = ['#f5b82e', '#a26be8', '#5b8def', '#2fc0c0', '#ef7aa0', '#7cc36b'];

function colorFor(name: string) {
  let h = 0;
  for (const ch of name) h = (h * 31 + ch.codePointAt(0)!) >>> 0;
  return AVATAR_COLORS[h % AVATAR_COLORS.length];
}

function ChatStreamImpl({
  tail,
  playing,
  fontPx,
  height,
  onShown,
  seqsRef,
}: {
  tail: ChatTail;
  playing: boolean;
  fontPx: number;
  height: number;
  onShown: (seq: number) => void;
  seqsRef: MutableRefObject<number[]>;
}) {
  const [rows, setRows] = useState<QueueItem[]>([]);
  const propsRef = useRef({ playing, onShown });
  propsRef.current = { playing, onShown };

  useLayoutEffect(() => {
    seqsRef.current = rows.map((r) => r.seq);
  }, [rows, seqsRef]);

  // 새 댓글을 하나씩 (밀려 있으면 빠르게)
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout>;
    const tick = () => {
      const p = propsRef.current;
      let wait = 1600;
      if (p.playing) {
        const item = tail.next();
        if (item) {
          setRows((r) => [...r, item].slice(-MAX_ROWS));
          p.onShown(item.seq);
          if (tail.backlog() > 2) wait = 700;
        } else {
          wait = 400;
        }
      }
      timer = setTimeout(tick, wait);
    };
    timer = setTimeout(tick, 300);
    return () => clearTimeout(timer);
  }, [tail]);

  useEffect(() => {
    tail.onInvalid = (valid, checked) => {
      const checkedSet = new Set(checked);
      setRows((cur) => {
        const keep = cur.filter((r) => !checkedSet.has(r.seq) || valid.has(r.seq));
        return keep.length === cur.length ? cur : keep;
      });
    };
    return () => {
      tail.onInvalid = null;
    };
  }, [tail]);

  const f = Math.round(fontPx * 0.92);
  return (
    <div
      className="flex flex-col justify-end overflow-hidden"
      style={{ height, maskImage: 'linear-gradient(180deg, transparent 0, #000 70px)', WebkitMaskImage: 'linear-gradient(180deg, transparent 0, #000 70px)' }}
    >
      {rows.length === 0 ? (
        <div className="flex h-full items-center justify-center text-[34px] text-[#cfc8ef]/70">응원을 기다립니다</div>
      ) : (
        rows.map((r) => (
          <div key={r.seq} className="led-chat-in mt-[18px] flex items-center gap-5">
            <div className="shrink-0">
              <AvatarIcon size={Math.round(f * 2)} bg={colorFor(r.name)} />
            </div>
            <div className="w-[150px] shrink-0 font-bold text-white" style={{ fontSize: f, lineHeight: 1.25 }}>
              {r.name}
            </div>
            <div
              className="prewrap led-emoji min-w-0 flex-1 rounded-[26px] bg-[#e9e6f7] font-semibold text-[#1b1840]"
              style={{ fontSize: f, lineHeight: 1.38, padding: `${Math.round(f * 0.45)}px ${Math.round(f * 0.8)}px` }}
            >
              {r.content}
            </div>
          </div>
        ))
      )}
    </div>
  );
}

export const ChatStream = memo(ChatStreamImpl);
