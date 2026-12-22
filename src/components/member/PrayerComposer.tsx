'use client';

// 기도제목 입력 — docs/DESIGN.md 5장
// 상태(초안·토글·완료 화면)는 이 컴포넌트 안에만 둔다 → 채팅 피드가 갱신돼도 다시 그려지지 않는다.
// 초안은 localStorage에도 자동 저장.

import { memo, useEffect, useRef, useState } from 'react';
import { CheckCircleIcon, CloudOffIcon, MonitorIcon } from '@/components/member/icons';
import { Segmented } from '@/components/member/Segmented';
import { StepNumber } from '@/components/member/StepNumber';
import { addMyPrayer } from '@/lib/member/myPrayers';
import { messageForCode } from '@/lib/member/messages';
import { submitViaOutbox } from '@/lib/member/outbox';
import { STORAGE_KEYS, charCount, newUuid, readStorage, writeStorage } from '@/lib/member/storage';

type NameChoice = 'public' | 'anon';
type ContentChoice = 'public' | 'private';

interface SentState {
  kind: 'sent' | 'queued';
  content: string;
  nameChoice: NameChoice;
  contentChoice: ContentChoice;
  autoApproved: boolean;
  queuedReason?: 'network' | 'server' | 'rate_limited' | 'consent';
}

function previewText(name: string, nameChoice: NameChoice, contentChoice: ContentChoice): string {
  if (contentChoice === 'private') return '본당 화면과 기도 카드 목록에는 보이지 않고, 담당자만 보고 함께 기도해요';
  if (nameChoice === 'anon') return "이름이 표시되지 않아요. 본당 화면과 '함께 기도하기'에 '익명'으로 보여요";
  return `이름이 함께 표시돼요. 본당 화면과 '함께 기도하기'에 '${name}' 이름으로 보여요`;
}

function choiceSummary(nameChoice: NameChoice, contentChoice: ContentChoice): string {
  return `${nameChoice === 'public' ? '실명' : '익명'} · ${contentChoice === 'public' ? '모두와 함께' : '담당자만'}`;
}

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
  const [nameChoice, setNameChoice] = useState<NameChoice>('public');
  const [contentChoice, setContentChoice] = useState<ContentChoice>('public');
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<SentState | null>(null);
  const [error, setError] = useState<string | null>(null);
  const sendingRef = useRef(false);
  const statusRef = useRef<HTMLDivElement>(null);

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

  // 완료 화면이 나오면 그 위치로 스크롤
  useEffect(() => {
    if (sent) statusRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
  }, [sent]);

  const count = charCount(text);
  const empty = text.trim().length === 0;
  const over = count > maxLen;

  async function send() {
    // 중복 클릭 방지: ref로 즉시 잠금 (state 반영 전 연타도 차단) + 전송 1회당 requestId 1개
    if (sendingRef.current || empty || over) return;
    sendingRef.current = true;
    setSending(true);
    setError(null);
    const snapshot = { content: text.trim(), nameChoice, contentChoice };
    const requestId = newUuid();
    addMyPrayer({
      id: requestId,
      content: text.trim(),
      namePublic: nameChoice === 'public',
      contentPublic: contentChoice === 'public',
      at: Date.now(),
    });
    const outcome = await submitViaOutbox('prayer', requestId, {
      participantId: deviceId,
      name,
      content: text,
      namePublic: nameChoice === 'public',
      contentPublic: contentChoice === 'public',
    });

    if (outcome.type === 'ok' || outcome.type === 'retry') {
      // retry: 미전송함에 보관됨 → 자동 재전송. 입력란은 비워 같은 글을 또 보내지 않게
      setText('');
      writeStorage(STORAGE_KEYS.prayerDraft, null);
      setSent({
        kind: outcome.type === 'ok' ? 'sent' : 'queued',
        ...snapshot,
        autoApproved: outcome.type === 'ok' && outcome.status === 'approved',
        queuedReason: outcome.type === 'retry' ? outcome.reason : undefined,
      });
    } else {
      if (outcome.code === 'no_consent') onNeedConsent();
      setError(messageForCode(outcome.code, outcome));
    }
    sendingRef.current = false;
    setSending(false);
  }

  return (
    <section aria-labelledby="prayer-title" className="border-b border-line py-section">
      <h2 id="prayer-title" className="text-section font-bold text-ink">
        기도제목
      </h2>

      {sent ? (
        <div ref={statusRef} role="status" className="mt-6 flex scroll-mt-4 flex-col items-center text-center">
          {sent.kind === 'sent' ? (
            <>
              <CheckCircleIcon size={52} className="text-accent" />
              <p className="mt-4 font-serif text-done font-bold text-ink">기도제목을 보냈어요</p>
              <p className="mt-2 text-body text-ink-sub">
                {sent.contentChoice === 'private'
                  ? '담당자가 보고 함께 기도해요'
                  : sent.autoApproved
                    ? '곧 본당 화면에 올라가요'
                    : '확인을 거쳐 곧 본당 화면에 올라가요'}
              </p>
            </>
          ) : (
            <>
              <CloudOffIcon size={48} className="text-ink-sub" />
              <p className="mt-4 text-section font-bold text-ink">
                {sent.queuedReason === 'rate_limited' ? '잠시 후 자동으로 보내요' : '연결되면 자동으로 보내요'}
              </p>
              <p className="mt-2 text-body text-ink-sub">이 폰에 안전하게 보관해 두었어요.</p>
            </>
          )}

          <div className="mt-6 w-full rounded-ui bg-paper-2 p-4 text-left">
            <p className="prewrap line-clamp-6 text-body text-ink">{sent.content}</p>
            <p className="mt-2 text-sub text-ink-sub">{choiceSummary(sent.nameChoice, sent.contentChoice)}</p>
          </div>

          <button
            type="button"
            onClick={() => setSent(null)}
            className="mt-6 h-btn w-full rounded-ui border border-accent bg-transparent text-label-lg font-bold text-accent"
          >
            기도제목 하나 더 쓰기
          </button>
        </div>
      ) : !open ? (
        <p className="mt-item rounded-ui bg-paper-2 p-4 text-body text-ink">
          지금은 기도제목 접수 시간이 아니에요.
          <br />
          <span className="text-sub-lg text-ink-sub">접수가 시작되면 이 자리에 입력란이 나타나요.</span>
        </p>
      ) : (
        <div className="mt-item flex flex-col gap-item">
          <div>
            <label htmlFor="prayer-text" className="mb-2 flex items-center gap-2 text-label-lg font-bold text-ink">
              <StepNumber n={1} />
              기도제목을 적어 주세요
            </label>
            <textarea
              id="prayer-text"
              value={text}
              onChange={(e) => setText(e.target.value)}
              rows={5}
              placeholder={'가정, 건강, 일터, 새해 소망…\n줄을 바꿔 써도 괜찮아요.'}
              className="block w-full resize-y rounded-ui border border-field-line bg-white p-4 text-input text-ink placeholder:text-placeholder"
            />
            <div className={`mt-1 text-right text-sub ${over ? 'font-bold text-danger' : 'text-ink-sub'}`}>
              {count} / {maxLen}자
            </div>
          </div>

          <div className="flex flex-col gap-item">
            <div className="flex items-center gap-2 text-label-lg font-bold text-ink">
              <StepNumber n={2} />
              누구와 함께 기도할까요
            </div>
            <Segmented
              label="이름"
              value={nameChoice}
              onChange={setNameChoice}
              options={[
                { value: 'public', label: '실명' },
                { value: 'anon', label: '익명' },
              ]}
            />
            <Segmented
              label="기도내용"
              value={contentChoice}
              onChange={setContentChoice}
              options={[
                { value: 'public', label: '모두와 함께' },
                { value: 'private', label: '담당자만' },
              ]}
            />
            <p className="flex items-start gap-2 rounded-ui bg-paper-2 px-4 py-3 text-sub-lg text-ink">
              <MonitorIcon size={22} className="mt-[2px] shrink-0 text-accent" />
              <span>{previewText(name, nameChoice, contentChoice)}</span>
            </p>
          </div>

          {error && (
            <p role="alert" className="text-body font-semibold text-danger">
              {error}
            </p>
          )}

          <button
            type="button"
            onClick={send}
            disabled={sending || empty || over}
            className="h-btn rounded-ui bg-accent text-[20px] font-bold text-accent-fg disabled:bg-track disabled:text-placeholder"
          >
            {sending ? '보내는 중…' : '기도제목 보내기'}
          </button>
        </div>
      )}
    </section>
  );
}

export const PrayerComposer = memo(PrayerComposerImpl);
