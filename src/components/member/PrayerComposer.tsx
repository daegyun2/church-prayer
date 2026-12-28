'use client';

// 기도제목 쓰기 + 보낸 뒤 내 기도 (2026-12-24 재구성: 줄 서서 한 손으로, 기기당 1개)
// - 아직 안 보냈으면: 큰 쓰기 칸. 실명/익명 + 보내기는 화면 아래 고정(엄지 위치, 자판이 올라오면 자판 위)
// - 보냈으면: 쓰기 칸 대신 내 기도 + 순서 + [고치기](접수 중이면 화면에 나온 뒤에도) + [화면에 한 번 더 보기](나온 뒤 1번) + [내 기도카드 저장]
// - 쓰던 글과 선택은 바뀔 때마다 바로 이 폰에 저장 → 화면을 끄거나 나갔다 와도 그대로
// 상태는 이 컴포넌트 안에만 둔다 → 댓글·기도 카드가 갱신돼도 다시 그려지지 않는다

import { memo, useEffect, useRef, useState } from 'react';
import { CheckCircleIcon, ClockIcon, DownloadIcon, PencilIcon } from '@/components/member/icons';
import { MyPrayer, addMyPrayer, currentMyPrayer, forgetMissingPrayers, replaceWithServerPrayer, updateMyPrayer, useMyPrayers } from '@/lib/member/myPrayers';
import { messageForCode, prayerTooLong } from '@/lib/member/messages';
import { onOutboxResult, submitViaOutbox } from '@/lib/member/outbox';
import type { MyPrayerStatus, MyPrayersResult } from '@/lib/member/rest';
import { STORAGE_KEYS, charCount, newUuid, readStorage, writeStorage } from '@/lib/member/storage';
import { useMyPrayerStatus } from '@/lib/member/useMyPrayerStatus';
import { useKeyboardInset } from '@/lib/member/useOnScreen';

type NameChoice = 'public' | 'anon';
interface Choice {
  name: NameChoice;
  priv: boolean; // 담당자만 보기
  editSeq?: number; // 고치는 중인 기도 (쓰던 글 복원용)
}

const PLACEHOLDER = '가족, 건강, 일터… 마음에 있는 기도를 한 장에 담아 주세요';

function readChoice(): Choice {
  try {
    const c = JSON.parse(readStorage(STORAGE_KEYS.prayerChoice) ?? '{}') as Partial<Choice>;
    return { name: c.name === 'anon' ? 'anon' : 'public', priv: c.priv === true, editSeq: typeof c.editSeq === 'number' ? c.editSeq : undefined };
  } catch {
    return { name: 'public', priv: false };
  }
}
function saveChoice(c: Choice) {
  writeStorage(STORAGE_KEYS.prayerChoice, JSON.stringify(c));
}
function saveDraft(text: string) {
  writeStorage(STORAGE_KEYS.prayerDraft, text ? text : null);
}

/** page_sec = LED에서 카드 4장이 올라가는 시간 */
const CARDS_PER_PAGE = 4;

/** 이만큼 남으면 카드가 곧 올라온다 → 본당 화면을 보라고 알림 */
const SOON_AHEAD = 4;

/** 남은 시간 예상: ⌈(앞 N개 + 내 것) ÷ 4장⌉ × 4장이 올라가는 초, 넉넉하게 (×1.2, 5분 넘으면 'N분 이상') */
export function waitTime(ahead: number, pageSec: number): string {
  const min = Math.ceil((Math.ceil((ahead + 1) / CARDS_PER_PAGE) * pageSec * 1.2) / 60);
  if (min <= 1) return '1분 이내';
  if (min <= 4) return `약 ${min}분`;
  if (min < 10) return '5분 이상';
  if (min < 20) return '10분 이상';
  if (min < 30) return '20분 이상';
  return '30분 이상';
}

/** 내 기도 상태 상자: 작은 머리말 + 크게 보이는 한마디 + 설명 */
interface StatusView {
  label?: string;
  big: string;
  desc?: string;
  tone: 'wait' | 'soon' | 'plain'; // wait: 테두리 강조 / soon: 꽉 찬 색 / plain: 차분하게
  done?: boolean;
}

function statusView(p: MyPrayer, st: MyPrayerStatus | undefined, r: MyPrayersResult | null): StatusView {
  if (p.seq === undefined) return { big: '보내는 중이에요', desc: '인터넷이 연결되면 자동으로 보내 드려요.', tone: 'plain' };
  if (!st || !r) return { big: '확인하고 있어요…', tone: 'plain' };
  const ahead = st.ahead ?? 0;
  const count = `내 앞에 ${ahead.toLocaleString('ko-KR')}개`;
  switch (st.state) {
    case 'pending':
      return { big: '담당자 확인 중', desc: '담당자가 확인한 뒤 본당 화면에 나와요.', tone: 'plain' };
    case 'waiting':
      if (!r.playing) return { big: '차례를 기다려요', desc: `${count} · 본당 화면이 잠시 쉬고 있어요`, tone: 'plain' };
      if (ahead <= SOON_AHEAD) return { label: '이제 곧 내 차례예요', big: '곧 나와요!', desc: '본당 화면을 봐 주세요', tone: 'soon' };
      return { label: '내 기도가 화면에 나오기까지', big: waitTime(ahead, r.page_sec), desc: `${count}가 남았어요`, tone: 'wait' };
    case 'displayed':
      return { big: '화면에 나왔어요 🙏', desc: r.repeat ? '다시 돌아올 때 또 나와요.' : undefined, tone: 'plain', done: true };
    case 'private':
      return { big: '담당자만 보는 기도예요', desc: '본당 화면에는 나오지 않고, 담당자가 함께 기도해요.', tone: 'plain', done: true };
    default:
      return { big: '담당자 확인 중이에요', tone: 'plain' };
  }
}

const TONE: Record<StatusView['tone'], string> = {
  wait: 'border-2 border-accent bg-white text-accent',
  soon: 'border-2 border-accent bg-accent text-accent-fg',
  plain: 'border border-line bg-white text-ink',
};

function PrayerComposerImpl({
  deviceId,
  name,
  open,
  maxLen,
  onNeedConsent,
  onToast,
  onSaveImage,
}: {
  deviceId: string;
  name: string;
  open: boolean;
  maxLen: number;
  onNeedConsent: () => void;
  onToast: (msg: string) => void;
  onSaveImage: (p: MyPrayer) => void;
}) {
  const prayers = useMyPrayers();
  const mine = currentMyPrayer(prayers);
  const [editCount, setEditCount] = useState(0);
  const status = useMyPrayerStatus(deviceId, prayers, editCount);
  const myStatus = mine?.seq !== undefined ? status?.items.find((i) => i.seq === mine.seq) : undefined;

  const [text, setText] = useState('');
  const [choice, setChoice] = useState<Choice>({ name: 'public', priv: false });
  const [editing, setEditing] = useState(false);
  const [sending, setSending] = useState(false);
  const [replaying, setReplaying] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [justSent, setJustSent] = useState(false);
  const sendingRef = useRef(false);
  const sectionRef = useRef<HTMLElement>(null);
  const kb = useKeyboardInset();

  // 쓰던 글·선택 복원 (고치던 중이었으면 고치기 화면으로)
  useEffect(() => {
    setText(readStorage(STORAGE_KEYS.prayerDraft) ?? '');
    const c = readChoice();
    setChoice(c);
    if (c.editSeq !== undefined) setEditing(true);
  }, []);

  // 이 폰에 저장된 내 기도가 없으면 한 번만 서버에서 되찾는다 (저장이 지워진 경우, 기기당 1개)
  const restoredRef = useRef(false);
  useEffect(() => {
    if (restoredRef.current || mine || !deviceId) return;
    restoredRef.current = true;
    fetch('/api/public/prayer/mine', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ participantId: deviceId }),
    })
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { prayer?: { seq: number; content: string; namePublic: boolean; contentPublic: boolean; createdAt: string } | null } | null) => {
        const p = d?.prayer;
        if (!p) return;
        replaceWithServerPrayer('', {
          id: `seq-${p.seq}`,
          seq: p.seq,
          content: p.content,
          namePublic: p.namePublic,
          contentPublic: p.contentPublic,
          at: new Date(p.createdAt).getTime(),
        });
      })
      .catch(() => {});
  }, [mine, deviceId]);

  // 서버에 없는 기도(행사 데이터가 지워짐)는 이 폰에서도 잊는다 → 쓰기 칸으로 돌아감, 기도카드 저장도 사라짐
  useEffect(() => {
    if (status) forgetMissingPrayers(new Set(status.items.map((i) => i.seq)));
  }, [status]);

  // 고치던 기도가 숨김·삭제되어 더는 고칠 수 없으면 고치기 화면을 닫는다
  useEffect(() => {
    if (!editing || !myStatus) return;
    if (myStatus.state === 'hidden') {
      setEditing(false);
      setError(null);
      saveDraft('');
      setText('');
      const c = { ...choice, editSeq: undefined };
      setChoice(c);
      saveChoice(c);
      onToast(messageForCode('not_editable'));
    }
  }, [editing, myStatus, choice, onToast]);

  // 백그라운드에서 '이미 보낸 기도가 있어요'가 오면 알림
  useEffect(
    () =>
      onOutboxResult((item, outcome) => {
        if (item.kind === 'prayer' && outcome.type === 'fail' && outcome.code === 'already_sent') onToast(messageForCode('already_sent'));
      }),
    [onToast]
  );

  const count = charCount(text);
  const empty = text.trim().length === 0;
  const over = count > maxLen;
  const composing = open && (!mine || (editing && mine.seq !== undefined));

  function changeText(v: string) {
    setText(v);
    saveDraft(v); // 바로 저장 (화면을 꺼도 남게)
  }
  function changeChoice(c: Choice) {
    setChoice(c);
    saveChoice(c);
  }

  async function send() {
    if (sendingRef.current || empty || over) return;
    sendingRef.current = true;
    setSending(true);
    setError(null);
    const content = text.trim();
    const requestId = newUuid();
    addMyPrayer({ id: requestId, content, namePublic: choice.name === 'public', contentPublic: !choice.priv, at: Date.now() });
    const outcome = await submitViaOutbox('prayer', requestId, {
      participantId: deviceId,
      name,
      content: text,
      namePublic: choice.name === 'public',
      contentPublic: !choice.priv,
    });
    if (outcome.type === 'ok' || outcome.type === 'retry' || outcome.code === 'already_sent') {
      // retry: 이 폰에 보관됨 → 자동으로 다시 보냄. already_sent: 이미 보낸 기도로 바뀜
      changeText('');
      setJustSent(outcome.type !== 'fail');
      if (outcome.type === 'fail') onToast(messageForCode('already_sent'));
      sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
    } else {
      if (outcome.code === 'no_consent') onNeedConsent();
      setError(outcome.code === 'invalid_length' ? prayerTooLong(maxLen) : messageForCode(outcome.code, outcome));
    }
    sendingRef.current = false;
    setSending(false);
  }

  async function saveEdit() {
    if (!mine || mine.seq === undefined || sendingRef.current || empty || over) return;
    sendingRef.current = true;
    setSending(true);
    setError(null);
    try {
      const res = await fetch('/api/public/prayer/edit', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ participantId: deviceId, seq: mine.seq, content: text, namePublic: choice.name === 'public', contentPublic: !choice.priv }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; code?: string; status?: string; again?: boolean; retryAfter?: number; maxLen?: number };
      if (res.ok && data.ok) {
        updateMyPrayer(mine.id, { content: text.trim(), namePublic: choice.name === 'public', contentPublic: !choice.priv });
        stopEditing();
        setEditCount((n) => n + 1);
        onToast(data.status === 'pending' ? '고친 기도를 보냈어요. 담당자가 확인한 뒤 화면에 나와요.' : data.again ? '기도를 고쳤어요. 화면에 한 번 더 나와요.' : '기도를 고쳤어요.');
      } else {
        if (data.code === 'no_consent') onNeedConsent();
        if (data.code === 'not_editable') stopEditing();
        setError(data.code === 'invalid_length' ? prayerTooLong(maxLen) : messageForCode(data.code ?? 'server_error', data));
        if (data.code === 'not_editable') onToast(messageForCode('not_editable'));
      }
    } catch {
      setError(messageForCode('network'));
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  }

  /** 화면에 한 번 더 보기: 맨 뒤에 다시 줄을 선다 (기도 하나에 1번) */
  async function replay() {
    if (!mine || mine.seq === undefined || replaying) return;
    setReplaying(true);
    try {
      const res = await fetch('/api/public/prayer/replay', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ participantId: deviceId, seq: mine.seq }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; code?: string };
      if (data.code === 'no_consent') onNeedConsent();
      onToast(res.ok && data.ok ? '한 번 더 보여 드릴게요. 순서를 확인해 주세요.' : messageForCode(data.code ?? 'server_error'));
      setEditCount((n) => n + 1); // 순서 다시 확인
    } catch {
      onToast(messageForCode('network'));
    } finally {
      setReplaying(false);
    }
  }

  function startEditing() {
    if (!mine || mine.seq === undefined) return;
    setError(null);
    changeText(mine.content);
    changeChoice({ name: mine.namePublic ? 'public' : 'anon', priv: !mine.contentPublic, editSeq: mine.seq });
    setEditing(true);
    setTimeout(() => sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' }), 50);
  }
  function stopEditing() {
    setEditing(false);
    changeText('');
    changeChoice({ name: choice.name, priv: choice.priv });
  }

  const line = mine ? statusView(mine, myStatus, status) : null;
  const canEdit = open && mine?.seq !== undefined && !!myStatus && myStatus.state !== 'hidden';
  const hidden = myStatus?.state === 'hidden';
  const canReplay = canEdit && myStatus?.can_replay === true;

  return (
    <section ref={sectionRef} aria-labelledby="prayer-title" className="scroll-mt-4 pb-section pt-6">
      {composing ? (
        <>
          <h2 id="prayer-title" className="text-section font-bold text-ink">
            {editing ? '기도제목 고치기' : '기도제목 쓰기'}
          </h2>
          <label htmlFor="prayer-text" className="sr-only">
            기도제목
          </label>
          <textarea
            id="prayer-text"
            value={text}
            onChange={(e) => changeText(e.target.value)}
            onBlur={(e) => saveDraft(e.target.value)}
            rows={5}
            placeholder={PLACEHOLDER}
            className="mt-item block w-full resize-y rounded-ui border border-field-line bg-white p-4 text-input leading-relaxed text-ink placeholder:text-placeholder"
          />
          <div className="mt-2 flex items-start justify-between gap-3">
            <p className={`text-sub-lg ${over ? 'font-bold text-danger' : 'text-ink-sub'}`} aria-live="polite">
              {over ? `${prayerTooLong(maxLen)} 조금 줄여 주세요.` : `${maxLen}자까지 쓸 수 있어요`}
            </p>
            <span className={`shrink-0 text-sub ${over ? 'font-bold text-danger' : 'text-ink-sub'}`}>
              {count}/{maxLen}
            </span>
          </div>
          <label className="mt-3 flex min-h-touch cursor-pointer items-center gap-3 rounded-ui bg-paper-2 px-4 py-2">
            <input
              type="checkbox"
              checked={choice.priv}
              onChange={(e) => changeChoice({ ...choice, priv: e.target.checked })}
              className="h-6 w-6 shrink-0 accent-[#3A4D39]"
            />
            <span className="text-body text-ink">
              담당자만 보기 <span className="text-sub-lg text-ink-sub">(본당 화면에 나오지 않아요)</span>
            </span>
          </label>
          {editing && (
            <button type="button" onClick={stopEditing} className="mt-2 min-h-touch text-label font-semibold text-ink-sub underline">
              고치지 않고 돌아가기
            </button>
          )}
          {error && (
            <p role="alert" className="mt-3 text-body font-semibold text-danger">
              {error}
            </p>
          )}

          {/* 아래 붙임: 실명/익명 + 보내기
              - sticky라서 쓰기 칸이 화면에 있는 동안만 화면 아래에 붙고, 칸이 지나가면 글과 함께 자연스럽게 올라간다
              - 자판이 열렸을 때만 자판 높이만큼 올린다 (주소창이 숨었다 나올 때의 높이 변화는 무시 → 스크롤 중 들썩임 없음) */}
          {(
            <div
              className="sticky z-30 -mx-gutter mt-4 border-t border-line bg-paper px-gutter pb-[max(12px,env(safe-area-inset-bottom))] pt-3"
              style={{ bottom: kb }}
            >
              <div className="mx-auto max-w-phone">
                <div className="grid grid-cols-2 gap-1 rounded-ui bg-track p-[3px]" role="radiogroup" aria-label="이름 표시">
                  {(['public', 'anon'] as const).map((v) => {
                    const active = choice.name === v;
                    return (
                      <button
                        key={v}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => changeChoice({ ...choice, name: v })}
                        className={`h-seg truncate rounded-seg px-2 text-label transition-colors duration-seg ${
                          active ? 'bg-accent font-bold text-accent-fg' : 'font-medium text-ink-sub'
                        }`}
                      >
                        {v === 'public' ? `실명 (${name})` : '익명'}
                      </button>
                    );
                  })}
                </div>
                <button
                  type="button"
                  onClick={editing ? saveEdit : send}
                  disabled={sending || empty || over}
                  className="mt-2 h-btn w-full rounded-ui bg-accent text-[21px] font-bold text-accent-fg disabled:bg-track disabled:text-placeholder"
                >
                  {sending ? '보내는 중…' : editing ? '고친 기도 보내기' : '기도 보내기'}
                </button>
              </div>
            </div>
          )}
        </>
      ) : mine && line ? (
        <div role="status">
          <div className="flex flex-col items-center text-center">
            <CheckCircleIcon size={48} className={hidden ? 'text-ink-sub' : 'text-accent'} />
            <h2 id="prayer-title" className="mt-3 font-serif text-done font-bold text-ink">
              {hidden ? '기도를 잘 받았어요' : '기도의 나무에 빛이 켜졌어요'}
            </h2>
            {justSent && !hidden && <p className="mt-1 text-body text-ink-sub">함께 기도할게요.</p>}
          </div>

          {/* 언제 나오는지: 내 기도 글과 따로, 가장 크게 (2026-12-28 목사님 피드백: 얼핏 보면 모르고 넘어감) */}
          <div className={`mt-item rounded-ui px-4 py-4 text-center ${TONE[line.tone]}`}>
            {line.label && (
              <p className="flex items-center justify-center gap-2 text-label-lg font-bold">
                <ClockIcon size={22} />
                {line.label}
              </p>
            )}
            <p className={`font-bold ${line.label ? 'mt-1 text-[40px] leading-[1.25]' : 'flex items-center justify-center gap-2 text-section'} ${line.done ? 'text-accent' : ''}`}>
              {!line.label && (line.done ? <CheckCircleIcon size={24} className="shrink-0" /> : <ClockIcon size={24} className="shrink-0" />)}
              {line.big}
            </p>
            {line.desc && <p className={`mt-1 text-body font-semibold ${line.tone === 'soon' ? '' : 'text-ink'}`}>{line.desc}</p>}
          </div>

          <div className="mt-item rounded-ui border border-line bg-white p-4">
            <p className="prewrap text-body text-ink">{mine.content}</p>
            <p className="mt-2 text-sub text-ink-sub">
              {mine.namePublic ? `실명 (${name})` : '익명'}
              {mine.contentPublic ? '' : ' · 담당자만 보기'}
            </p>
          </div>

          <div className="mt-item flex flex-col gap-2">
            {canReplay && (
              <button
                type="button"
                onClick={replay}
                disabled={replaying}
                className="flex h-btn items-center justify-center gap-2 rounded-ui border border-accent bg-white text-label-lg font-bold text-accent disabled:opacity-50"
              >
                <ClockIcon size={20} />
                {replaying ? '보내는 중…' : '화면에 한 번 더 보기'}
              </button>
            )}
            {canEdit && (
              <button
                type="button"
                onClick={startEditing}
                className="flex h-btn items-center justify-center gap-2 rounded-ui border border-accent bg-white text-label-lg font-bold text-accent"
              >
                <PencilIcon size={20} />
                고치기
              </button>
            )}
            <button
              type="button"
              onClick={() => onSaveImage(mine)}
              className="flex h-btn items-center justify-center gap-2 rounded-ui bg-accent text-label-lg font-bold text-accent-fg"
            >
              <DownloadIcon size={22} />내 기도카드 저장
            </button>
            {canEdit && <p className="text-center text-sub text-ink-sub">기도를 받는 동안 언제든 고칠 수 있어요.</p>}
          </div>
        </div>
      ) : (
        <>
          <h2 id="prayer-title" className="text-section font-bold text-ink">
            기도제목 쓰기
          </h2>
          <p className="mt-item rounded-ui bg-paper-2 p-4 text-body text-ink">
            지금은 기도제목을 받는 시간이 아니에요.
            <br />
            <span className="text-sub-lg text-ink-sub">시작되면 이 자리에 쓰는 칸이 나타나요.</span>
          </p>
        </>
      )}
    </section>
  );
}

export const PrayerComposer = memo(PrayerComposerImpl);
