'use client';

// 기도제목 입력. 상태(초안·토글·접기)는 이 컴포넌트 안에만 둔다
// → 채팅 피드가 갱신되어도 다시 그려지지 않고, 초안은 localStorage에도 자동 저장

import { memo, useEffect, useRef, useState } from 'react';
import { Segmented } from '@/components/member/Segmented';
import { messageForCode } from '@/lib/member/messages';
import { submitViaOutbox } from '@/lib/member/outbox';
import { STORAGE_KEYS, charCount, newUuid, readStorage, writeStorage } from '@/lib/member/storage';

type Notice = { kind: 'success' | 'queued' | 'error'; text: string } | null;

function PrayerComposerImpl({
  deviceId,
  name,
  open,
  maxLen,
  onNeedConsent,
}: {
  deviceId: string;
  name: string;
  open: boolean;
  maxLen: number;
  onNeedConsent: () => void;
}) {
  const [text, setText] = useState('');
  const [namePublic, setNamePublic] = useState<'public' | 'anon'>('public');
  const [contentPublic, setContentPublic] = useState<'public' | 'private'>('public');
  const [sending, setSending] = useState(false);
  const [collapsed, setCollapsed] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const sendingRef = useRef(false);

  // 초안 복원
  useEffect(() => {
    const draft = readStorage(STORAGE_KEYS.prayerDraft);
    if (draft) setText(draft);
  }, []);

  // 초안 자동 저장 (0.4초 디바운스)
  useEffect(() => {
    const t = setTimeout(() => writeStorage(STORAGE_KEYS.prayerDraft, text ? text : null), 400);
    return () => clearTimeout(t);
  }, [text]);

  const count = charCount(text);
  const trimmedCount = charCount(text.trim());
  const over = count > maxLen;

  async function send() {
    // 중복 클릭 방지: ref로 즉시 잠금 (state 반영 전 연타도 차단)
    if (sendingRef.current || trimmedCount === 0 || over) return;
    sendingRef.current = true;
    setSending(true);
    setNotice(null);
    const requestId = newUuid();
    const outcome = await submitViaOutbox('prayer', requestId, {
      participantId: deviceId,
      name,
      content: text,
      namePublic: namePublic === 'public',
      contentPublic: contentPublic === 'public',
    });

    if (outcome.type === 'ok') {
      setText('');
      writeStorage(STORAGE_KEYS.prayerDraft, null);
      setNotice({
        kind: 'success',
        text:
          contentPublic === 'private'
            ? '기도제목이 전달되었습니다 🙏\n(비공개 — 담당 교역자만 봅니다)'
            : outcome.status === 'approved'
              ? '기도제목이 전달되었습니다 🙏\n곧 화면에 올라갑니다.'
              : '기도제목이 전달되었습니다 🙏\n확인 후 화면에 올라갑니다.',
      });
      setCollapsed(true);
    } else if (outcome.type === 'retry') {
      // 미전송함에 보관됨 → 자동 재전송. 입력란은 비워 같은 글을 또 보내지 않게
      setText('');
      writeStorage(STORAGE_KEYS.prayerDraft, null);
      setNotice({
        kind: 'queued',
        text:
          outcome.reason === 'rate_limited'
            ? '잠시 후 자동으로 보내 드립니다.'
            : '인터넷 연결이 불안정합니다.\n연결되면 자동으로 다시 보내 드립니다.',
      });
      setCollapsed(true);
    } else {
      if (outcome.code === 'no_consent') onNeedConsent();
      setNotice({ kind: 'error', text: messageForCode(outcome.code, outcome) });
    }
    sendingRef.current = false;
    setSending(false);
  }

  if (!open && !notice) {
    return (
      <section className="rounded-2xl bg-night-800 p-5 text-center text-[19px] text-warm-100">
        지금은 기도제목 접수 시간이 아닙니다.
        <br />
        <span className="text-[16px] text-warm-300">접수가 시작되면 이 자리에 입력란이 나타납니다.</span>
      </section>
    );
  }

  return (
    <section className="rounded-2xl bg-night-800 p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-[21px] font-extrabold text-warm-50">기도제목</h2>
        {collapsed && open && (
          <button
            type="button"
            onClick={() => {
              setCollapsed(false);
              setNotice(null);
            }}
            className="min-h-[48px] rounded-xl bg-warm-300 px-4 text-[17px] font-bold text-night-950"
          >
            ✏️ 기도제목 더 쓰기
          </button>
        )}
        {!collapsed && notice === null && text.length === 0 && (
          <button
            type="button"
            onClick={() => setCollapsed(true)}
            className="min-h-[48px] px-2 text-[16px] text-warm-300 underline"
          >
            접기
          </button>
        )}
      </div>

      {notice && (
        <div
          role="status"
          className={`prewrap mb-3 rounded-xl p-4 text-center text-[20px] font-bold leading-snug ${
            notice.kind === 'success'
              ? 'bg-emerald-800 text-emerald-50'
              : notice.kind === 'queued'
                ? 'bg-amber-800 text-amber-50'
                : 'bg-red-900 text-red-50'
          }`}
        >
          {notice.text}
        </div>
      )}

      {!collapsed && open && (
        <div className="flex flex-col gap-4">
          <div>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={5}
              placeholder="기도제목을 적어 주세요. 줄바꿈도 됩니다."
              className="w-full resize-y rounded-xl border-2 border-night-700 bg-night-900 p-4 text-[19px] leading-relaxed text-warm-50 placeholder:text-night-700 focus:border-warm-300 focus:outline-none"
              aria-label="기도제목"
            />
            <div className={`mt-1 text-right text-[16px] ${over ? 'font-bold text-red-300' : 'text-warm-300'}`}>
              {count} / {maxLen}자
            </div>
          </div>

          <Segmented
            label="이름 표시"
            value={namePublic}
            onChange={setNamePublic}
            options={[
              { value: 'public', label: `${name || '이름'} 공개` },
              { value: 'anon', label: '익명' },
            ]}
          />
          <Segmented
            label="기도내용 공개"
            value={contentPublic}
            onChange={setContentPublic}
            options={[
              { value: 'public', label: '화면에 공개' },
              { value: 'private', label: '비공개' },
            ]}
          />
          {contentPublic === 'private' && (
            <p className="-mt-2 text-[15px] text-warm-300">비공개 기도는 본당 화면에 나오지 않고 담당 교역자만 봅니다.</p>
          )}

          <button
            type="button"
            onClick={send}
            disabled={sending || trimmedCount === 0 || over}
            className="min-h-[60px] rounded-2xl bg-warm-300 text-[22px] font-extrabold text-night-950 disabled:bg-night-700 disabled:text-warm-300"
          >
            {sending ? '보내는 중…' : '🙏 기도제목 보내기'}
          </button>
        </div>
      )}
    </section>
  );
}

export const PrayerComposer = memo(PrayerComposerImpl);
