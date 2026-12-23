'use client';

// 응원 댓글 — docs/DESIGN.md 5-6, 5-7
// 피드(폴링)와 입력. 기도 입력과 상태를 공유하지 않는다.
// 2026-12-24: 빠른 응원 버튼(한 번 누르면 바로 보냄, 여러 번 가능) + 직접 쓰기. 칸이 화면에 보일 때만 새 댓글 확인. 쓰던 댓글은 이 폰에 저장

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
import { useOnScreen } from '@/lib/member/useOnScreen';

const QUICK = ['아멘🙏', '함께 기도해요', '할렐루야', '새해 복 많이 받으세요'];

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
      className="h-[38dvh] min-h-[220px] overflow-y-auto rounded-ui border border-line bg-white"
      aria-label="응원 댓글 목록"
    >
      {items.length === 0 ? (
        <p className="pt-12 text-center text-body text-ink-sub">첫 응원을 남겨 주세요</p>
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
  const sectionRef = useRef<HTMLElement>(null);
  const onScreen = useOnScreen(sectionRef, '300px');
  const { items, refreshSoon } = useChatFeed(eventId, onScreen);
  const [text, setText] = useState('');
  const [quickBusy, setQuickBusy] = useState(false);
  const [anon, setAnon] = useState(false);
  const [mine, setMine] = useState<Set<number>>(() => new Set());
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const sendingRef = useRef(false);

  useEffect(() => {
    setAnon(readStorage(STORAGE_KEYS.namePublic) === 'anon');
    setMine(readMyChatSeqs());
    setText(readStorage(STORAGE_KEYS.chatDraft) ?? '');
  }, []);

  const count = charCount(text);
  const over = count > maxLen;
  const empty = text.trim().length === 0;

  function changeText(v: string) {
    setText(v);
    writeStorage(STORAGE_KEYS.chatDraft, v ? v : null);
  }

  async function send(quick?: string) {
    if (sendingRef.current || (!quick && (empty || over))) return;
    sendingRef.current = true;
    setSending(true);
    if (quick) setQuickBusy(true);
    setNotice(null);
    const outcome = await submitViaOutbox('chat', newUuid(), {
      participantId: deviceId,
      name,
      content: quick ?? text,
      namePublic: !anon,
    });
    const clear = () => {
      if (!quick) changeText('');
    };
    if (outcome.type === 'ok') {
      clear();
      if (typeof outcome.seq === 'number') setMine(addMyChatSeq(outcome.seq));
      setNotice(outcome.status === 'pending' ? '담당자가 확인한 뒤 보여요.' : quick ? `'${quick}' 응원을 보냈어요.` : null);
      refreshSoon();
    } else if (outcome.type === 'retry') {
      clear();
      setNotice(outcome.reason === 'rate_limited' ? '잠시 뒤에 자동으로 보내 드려요.' : '인터넷이 연결되면 자동으로 보내 드려요.');
    } else {
      if (outcome.code === 'no_consent') onNeedConsent();
      setNotice(messageForCode(outcome.code, outcome));
    }
    sendingRef.current = false;
    setSending(false);
    // 빠른 응원은 1.5초 쉬었다가 다시 누를 수 있게 (연달아 눌러도 너무 빨리 쌓이지 않게)
    if (quick) setTimeout(() => setQuickBusy(false), 1500);
  }

  return (
    <section ref={sectionRef} aria-labelledby="chat-title" className="scroll-mt-4 border-t border-line py-section">
      <div className="mb-item flex items-center justify-between">
        <h2 id="chat-title" className="text-section font-bold text-ink">
          응원 댓글
        </h2>
        <span className="flex items-center gap-2 text-sub font-semibold text-accent">
          <span aria-hidden="true" className="h-2 w-2 rounded-full bg-accent" />
          실시간
        </span>
      </div>

      {open && (
        <div className="mb-item grid grid-cols-2 gap-2" aria-label="빠른 응원">
          {QUICK.map((q) => (
            <button
              key={q}
              type="button"
              disabled={quickBusy}
              onClick={() => void send(q)}
              className="min-h-[60px] rounded-ui border border-accent bg-white px-2 py-2 text-label-lg leading-tight font-bold text-accent disabled:opacity-50"
            >
              {q}
            </button>
          ))}
        </div>
      )}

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
            응원 댓글
          </label>
          <div className="flex items-center gap-2">
            <input
              id="chat-text"
              value={text}
              onChange={(e) => changeText(e.target.value)}
              enterKeyHint="send"
              autoComplete="off"
              placeholder="직접 쓰기: 격려와 축복을 한마디로"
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
        <p className="mt-item rounded-ui bg-paper-2 p-4 text-body text-ink">지금은 응원 댓글을 받는 시간이 아니에요.</p>
      )}
    </section>
  );
}

export const ChatPanel = memo(ChatPanelImpl);
