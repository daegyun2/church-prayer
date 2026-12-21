'use client';

// 실시간 응원 채팅: 피드(폴링)와 입력. 기도 입력과 상태를 공유하지 않는다

import { memo, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { FeedItem } from '@/lib/member/rest';
import { messageForCode } from '@/lib/member/messages';
import { submitViaOutbox } from '@/lib/member/outbox';
import { STORAGE_KEYS, charCount, newUuid, readStorage, writeStorage } from '@/lib/member/storage';
import { useChatFeed } from '@/lib/member/useChatFeed';

const FeedList = memo(function FeedList({ items }: { items: FeedItem[] }) {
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
      className="h-[42dvh] min-h-[220px] overflow-y-auto rounded-xl bg-night-900 p-3"
      aria-live="polite"
    >
      {items.length === 0 ? (
        <p className="pt-10 text-center text-[17px] text-warm-300">첫 응원 메시지를 남겨 주세요 💬</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {items.map((m) => (
            <li key={m.feed_seq} className="text-[18px] leading-snug">
              <span className="mr-2 font-bold text-warm-300">{m.display_name}</span>
              <span className="prewrap text-warm-50">{m.content}</span>
            </li>
          ))}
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
  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const sendingRef = useRef(false);

  useEffect(() => {
    setAnon(readStorage(STORAGE_KEYS.namePublic) === 'anon');
  }, []);

  const count = charCount(text);
  const over = count > maxLen;

  async function send() {
    if (sendingRef.current || text.trim().length === 0 || over) return;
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
      setNotice(outcome.status === 'pending' ? '확인 후 표시됩니다.' : null);
      refreshSoon();
    } else if (outcome.type === 'retry') {
      setText('');
      setNotice(outcome.reason === 'rate_limited' ? '잠시 후 자동으로 보냅니다.' : '연결되면 자동으로 다시 보냅니다.');
    } else {
      if (outcome.code === 'no_consent') onNeedConsent();
      setNotice(messageForCode(outcome.code, outcome));
    }
    sendingRef.current = false;
    setSending(false);
  }

  return (
    <section className="rounded-2xl bg-night-800 p-4">
      <h2 className="mb-3 text-[21px] font-extrabold text-warm-50">응원 채팅</h2>
      <FeedList items={items} />

      {open ? (
        <div className="mt-3 flex flex-col gap-2">
          <div className="flex gap-2">
            <input
              value={text}
              onChange={(e) => setText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  void send();
                }
              }}
              enterKeyHint="send"
              placeholder="격려·축복 한마디"
              aria-label="채팅 메시지"
              className="h-14 min-w-0 flex-1 rounded-xl border-2 border-night-700 bg-night-900 px-4 text-[19px] text-warm-50 placeholder:text-night-700 focus:border-warm-300 focus:outline-none"
            />
            <button
              type="button"
              onClick={send}
              disabled={sending || text.trim().length === 0 || over}
              className="h-14 shrink-0 rounded-xl bg-warm-300 px-5 text-[19px] font-extrabold text-night-950 disabled:bg-night-700 disabled:text-warm-300"
            >
              {sending ? '…' : '보내기'}
            </button>
          </div>
          <div className="flex items-center justify-between">
            <label className="flex min-h-[48px] cursor-pointer items-center gap-2 text-[17px] text-warm-100">
              <input
                type="checkbox"
                checked={anon}
                onChange={(e) => {
                  setAnon(e.target.checked);
                  writeStorage(STORAGE_KEYS.namePublic, e.target.checked ? 'anon' : null);
                }}
                className="h-6 w-6 accent-amber-300"
              />
              익명으로 보내기
            </label>
            <span className={`text-[15px] ${over ? 'font-bold text-red-300' : 'text-warm-300'}`}>
              {count}/{maxLen}
            </span>
          </div>
          {notice && <p className="text-[16px] text-amber-200">{notice}</p>}
        </div>
      ) : (
        <p className="mt-3 text-center text-[17px] text-warm-300">지금은 채팅 접수 시간이 아닙니다.</p>
      )}
    </section>
  );
}

export const ChatPanel = memo(ChatPanelImpl);
