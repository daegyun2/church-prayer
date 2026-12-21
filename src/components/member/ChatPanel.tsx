'use client';

// 응원 채팅 — docs/DESIGN.md 5-6, 5-7
// 피드(폴링)와 입력. 기도 입력과 상태를 공유하지 않는다.

import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { SendIcon } from '@/components/member/icons';
import { FeedItem } from '@/lib/member/rest';
import { messageForCode } from '@/lib/member/messages';
import { submitViaOutbox } from '@/lib/member/outbox';
import {
  STORAGE_KEYS,
  addMyChatSeq,
  charCount,
  formatKstTime,
  newUuid,
  readMyChatSeqs,
  readStorage,
  writeStorage,
} from '@/lib/member/storage';
import { useChatFeed } from '@/lib/member/useChatFeed';

const FeedList = memo(function FeedList({ items, mine }: { items: FeedItem[]; mine: Set<number> }) {
  const boxRef = useRef<HTMLDivElement>(null);
  const stickRef = useRef(true);

  // 사용자가 맨 아래를 보고 있을 때만 새 메시지로 자동 스크롤
  useLayoutEffect(() => {
    const box = boxRef.current;
    if (box && stickRef.current) box.scrollTop = box.scrollHeight;
  }, [items]);

  return (
    <div
      ref={boxRef}
      onScroll={(e) => {
        const el = e.currentTarget;
        stickRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < 60;
      }}
      className="h-[44dvh] min-h-[240px] overflow-y-auto border-y border-line"
      aria-label="응원 채팅 목록"
    >
      {items.length === 0 ? (
        <p className="pt-12 text-center text-body text-ink-sub">첫 응원 메시지를 남겨 주세요</p>
      ) : (
        <ul>
          {items.map((m) => {
            const isMine = mine.has(m.chat_seq);
            return (
              <li key={m.feed_seq} className={`border-b border-line px-3 py-3 last:border-b-0 ${isMine ? 'bg-paper-2' : ''}`}>
                <div className="flex items-baseline gap-2">
                  <span className={`text-label font-bold ${isMine ? 'text-accent' : 'text-ink'}`}>
                    {m.display_name}
                    {isMine ? ' (나)' : ''}
                  </span>
                  <span className="text-time text-ink-sub">{formatKstTime(m.created_at)}</span>
                </div>
                <p className="prewrap mt-1 text-body text-ink">{m.content}</p>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
});

function ChatPanelImpl({
  eventId,
  deviceId,
  name,
  open,
  maxLen,
  onNeedConsent,
}: {
  eventId: string | null;
  deviceId: string;
  name: string;
  open: boolean;
  maxLen: number;
  onNeedConsent: () => void;
}) {
  const { items, refreshSoon } = useChatFeed(eventId);
  const [text, setText] = useState('');
  const [anon, setAnon] = useState(false);
  const [mine, setMine] = useState<Set<number>>(() => new Set());
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const sendingRef = useRef(false);

  useEffect(() => {
    setAnon(readStorage(STORAGE_KEYS.namePublic) === 'anon');
    setMine(readMyChatSeqs());
  }, []);

  const count = charCount(text);
  const over = count > maxLen;
  const empty = text.trim().length === 0;

  async function send() {
    if (sendingRef.current || empty || over) return;
    sendingRef.current = true;
    setSending(true);
    setNotice(null);
    const outcome = await submitViaOutbox('chat', newUuid(), {
      participantId: deviceId,
      name,
      content: text,
      namePublic: !anon,
    });
    if (outcome.type === 'ok') {
      setText('');
      if (typeof outcome.seq === 'number') setMine(addMyChatSeq(outcome.seq));
      setNotice(outcome.status === 'pending' ? '담당자 확인 후 보여요.' : null);
      refreshSoon();
    } else if (outcome.type === 'retry') {
      setText('');
      setNotice(outcome.reason === 'rate_limited' ? '잠시 후 자동으로 보내요.' : '연결되면 자동으로 보내요.');
    } else {
      if (outcome.code === 'no_consent') onNeedConsent();
      setNotice(messageForCode(outcome.code, outcome));
    }
    sendingRef.current = false;
    setSending(false);
  }

  return (
    <section aria-labelledby="chat-title" className="py-section">
      <div className="mb-item flex items-center justify-between">
        <h2 id="chat-title" className="text-section font-bold text-ink">
          응원 채팅
        </h2>
        <span className="flex items-center gap-2 text-sub font-semibold text-accent">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-accent" />
          실시간
        </span>
      </div>

      <FeedList items={items} mine={mine} />

      {open ? (
        <form
          className="mt-item flex flex-col gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void send();
          }}
        >
          <label htmlFor="chat-text" className="sr-only">
            응원 메시지
          </label>
          <div className="flex items-center gap-2">
            <input
              id="chat-text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              enterKeyHint="send"
              autoComplete="off"
              placeholder="격려와 축복을 한마디로"
              className="h-field min-w-0 flex-1 rounded-full border border-field-line bg-white px-5 text-body text-ink placeholder:text-placeholder"
            />
            <button
              type="submit"
              aria-label="응원 보내기"
              disabled={sending || empty || over}
              className="flex h-field w-field shrink-0 items-center justify-center rounded-full bg-accent text-accent-fg disabled:bg-track disabled:text-placeholder"
            >
              <SendIcon size={24} />
            </button>
          </div>
          <div className="flex items-center justify-between">
            <label className="flex min-h-touch cursor-pointer items-center gap-2 text-label text-ink">
              <input
                type="checkbox"
                checked={anon}
                onChange={(e) => {
                  setAnon(e.target.checked);
                  writeStorage(STORAGE_KEYS.namePublic, e.target.checked ? 'anon' : null);
                }}
                className="h-5 w-5 accent-[#3A4D39]"
              />
              익명으로 보내기
            </label>
            <span className={`text-time ${over ? 'font-bold text-danger' : 'text-ink-sub'}`}>
              {count}/{maxLen}
            </span>
          </div>
          {notice && (
            <p role="status" className="text-sub-lg text-ink-sub">
              {notice}
            </p>
          )}
        </form>
      ) : (
        <p className="mt-item rounded-ui bg-paper-2 p-4 text-body text-ink">지금은 채팅 접수 시간이 아니에요.</p>
      )}
    </section>
  );
}

export const ChatPanel = memo(ChatPanelImpl);
