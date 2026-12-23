'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChatPanel } from '@/components/member/ChatPanel';
import { ConsentGate } from '@/components/member/ConsentGate';
import { LogoMark, PencilIcon } from '@/components/member/icons';
import { PrayerComposer } from '@/components/member/PrayerComposer';
import { PrayerCardSheet } from '@/components/member/PrayerCardSheet';
import { PrayerWall } from '@/components/member/PrayerWall';
import type { MyPrayer } from '@/lib/member/myPrayers';
import { messageForCode } from '@/lib/member/messages';
import { onOutboxResult, resumeAfterConsent, useOutbox } from '@/lib/member/outbox';
import { STORAGE_KEYS, charCount, getOrCreateDeviceId, readStorage, writeStorage } from '@/lib/member/storage';
import { useEventInfo } from '@/lib/member/useEventInfo';
import { captionLine, churchName, eventTitle, tabTitle } from '@/lib/eventText';

export function MemberApp() {
  const [ready, setReady] = useState(false);
  const [deviceId, setDeviceId] = useState('');
  const [name, setName] = useState('');
  const [consented, setConsented] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const [cardPrayer, setCardPrayer] = useState<MyPrayer | null>(null);

  useEffect(() => {
    setDeviceId(getOrCreateDeviceId());
    setName(readStorage(STORAGE_KEYS.name) ?? '');
    setConsented(readStorage(STORAGE_KEYS.consented) === '1');
    setReady(true);
  }, []);

  const { info, offline, registered } = useEventInfo(consented ? deviceId : null);
  const pending = useOutbox();

  // 브라우저 탭 제목: "{title} · {church_name}"
  useEffect(() => {
    if (info) document.title = tabTitle(info);
  }, [info]);

  // 미전송함이 백그라운드에서 전송되면 알림
  useEffect(
    () =>
      onOutboxResult((item, outcome, background) => {
        if (!background) return;
        const what = item.kind === 'prayer' ? '기도' : '응원 댓글';
        if (outcome.type === 'ok') setToast(`기다리던 ${what}를 보냈어요`);
        else if (outcome.type === 'fail' && outcome.code !== 'already_sent') setToast(messageForCode(outcome.code, outcome));
      }),
    []
  );
  useEffect(() => {
    if (!toast) return;
    const t = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(t);
  }, [toast]);

  const needConsent = useCallback(() => {
    writeStorage(STORAGE_KEYS.consented, null);
    setConsented(false);
  }, []);

  // 폰에는 동의 기록이 있는데 서버에 참가자가 없으면(행사 데이터 정리 등) 동의 화면을 다시 띄운다. 이름은 미리 채워 둠
  useEffect(() => {
    if (consented && registered === false) needConsent();
  }, [consented, registered, needConsent]);

  // 전송했는데 서버가 '동의 없음'이라고 하면 같은 처리 (글은 미전송함에 보관 → 동의 후 자동 전송)
  useEffect(
    () =>
      onOutboxResult((_item, outcome) => {
        if (outcome.type === 'retry' && outcome.reason === 'consent') needConsent();
      }),
    [needConsent]
  );

  if (!ready) {
    return <main className="min-h-dvh bg-paper" />;
  }

  if (!consented) {
    return (
      <ConsentGate
        deviceId={deviceId}
        title={eventTitle(info)}
        slogan={info?.slogan ?? ''}
        caption={captionLine(info)}
        churchName={churchName(info)}
        initialName={name}
        retentionUntil={info?.retention_until}
        onDone={(n) => {
          writeStorage(STORAGE_KEYS.name, n);
          writeStorage(STORAGE_KEYS.consented, '1');
          setName(n);
          setConsented(true);
          void resumeAfterConsent();
        }}
      />
    );
  }

  const pendingTotal = pending.prayer + pending.chat;

  return (
    <main className="mx-auto min-h-dvh max-w-phone px-gutter pb-16">
      <TopBar
        caption={captionLine(info)}
        name={name}
        deviceId={deviceId}
        onNameChanged={(n) => {
          writeStorage(STORAGE_KEYS.name, n);
          setName(n);
        }}
      />

      <header className="pb-2 pt-4 text-center">
        <h1 className="font-serif text-[26px] font-bold leading-tight text-ink">{eventTitle(info)}</h1>
        {info?.slogan && <p className="mt-1 text-label font-semibold text-accent">{info.slogan}</p>}
      </header>

      {(offline || pendingTotal > 0) && (
        <p role="status" className="mt-3 rounded-ui bg-paper-2 px-4 py-3 text-sub-lg text-ink">
          {offline ? '인터넷이 잠시 끊겼어요. 다시 연결되면 이어서 보여 드려요.' : ''}
          {offline && pendingTotal > 0 ? <br /> : null}
          {pendingTotal > 0 ? `보내지 못한 글 ${pendingTotal}개를 갖고 있어요. 인터넷이 연결되면 자동으로 보내 드려요.` : ''}
        </p>
      )}

      {/* 2026-12-24: 탭 없이 한 화면. ① 기도 쓰기(보낸 뒤에는 내 기도) ② 함께 기도해요 ③ 응원 댓글 */}
      <PrayerComposer
        deviceId={deviceId}
        name={name}
        open={info?.prayer_open ?? false}
        maxLen={info?.prayer_max_len ?? 500}
        onNeedConsent={needConsent}
        onToast={setToast}
        onSaveImage={setCardPrayer}
      />
      {info?.member_enabled && (
        <a href="/my" className="mb-section flex min-h-touch items-center justify-between rounded-ui border border-line bg-white px-4 py-3">
          <span className="text-label-lg font-bold text-ink">기도응답 기록</span>
          <span aria-hidden="true" className="text-label-lg font-bold text-accent">→</span>
        </a>
      )}
      {/* 함께 기도해요: 기도 접수 중이고 '함께 기도합니다'가 켜져 있을 때만 (마감하면 닫힘, 서버도 같은 기준) */}
      {info?.prayer_open && info.amen_enabled !== false && (
        <PrayerWall
          eventId={info.event_id ?? null}
          deviceId={deviceId}
          amenEnabled
          onNeedConsent={needConsent}
          onToast={setToast}
        />
      )}
      <ChatPanel
        eventId={info?.event_id ?? null}
        deviceId={deviceId}
        name={name}
        open={info?.chat_open ?? false}
        maxLen={info?.chat_max_len ?? 100}
        onNeedConsent={needConsent}
      />
      {cardPrayer && <PrayerCardSheet prayer={cardPrayer} name={name} info={info ?? null} onClose={() => setCardPrayer(null)} />}

      {toast && (
        <div
          role="status"
          className="fixed inset-x-gutter top-4 z-50 mx-auto max-w-[432px] rounded-ui border border-field-line bg-paper-2 px-4 py-3 text-center text-body font-semibold text-ink"
        >
          {toast}
        </div>
      )}
    </main>
  );
}

/** 상단 바: 로고 + 행사명 / 오른쪽 이름 칩 "김은혜 님 ✎" (docs/DESIGN.md 5-12) */
function TopBar({
  caption,
  name,
  deviceId,
  onNameChanged,
}: {
  caption: string;
  name: string;
  deviceId: string;
  onNameChanged: (name: string) => void;
}) {
  const [editing, setEditing] = useState(false);
  const [draft, setDraft] = useState(name);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function save() {
    const trimmed = draft.trim();
    if (charCount(trimmed) < 1 || charCount(trimmed) > 20) {
      setError(messageForCode('invalid_name'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const res = await fetch('/api/public/consent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ participantId: deviceId, name: trimmed }),
      });
      const data = (await res.json().catch(() => ({}))) as { ok?: boolean; code?: string; name?: string };
      if (res.ok && data.ok) {
        onNameChanged(data.name ?? trimmed);
        setEditing(false);
      } else {
        setError(messageForCode(data.code ?? 'server_error'));
      }
    } catch {
      setError(messageForCode('network'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="pt-4">
      <div className="flex min-h-touch items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <LogoMark size={28} className="shrink-0 text-accent" />
          <span className="truncate text-sub-lg font-semibold text-accent">{caption}</span>
        </div>
        {!editing && (
          <button
            type="button"
            onClick={() => {
              setDraft(name);
              setError(null);
              setEditing(true);
            }}
            aria-label={`이름 바꾸기 (지금: ${name})`}
            className="flex min-h-touch shrink-0 items-center gap-1 rounded-full bg-paper-2 px-4 text-label text-ink"
          >
            <span>
              <b className="font-bold">{name}</b> 님
            </span>
            <PencilIcon size={18} className="text-ink-sub" />
          </button>
        )}
      </div>

      {editing && (
        <form
          className="mt-3 rounded-ui bg-paper-2 p-4"
          onSubmit={(e) => {
            e.preventDefault();
            void save();
          }}
        >
          <label htmlFor="rename" className="mb-2 block text-label font-bold text-ink">
            새 이름
          </label>
          <div className="flex gap-2">
            <input
              id="rename"
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={20}
              autoFocus
              className="h-field min-w-0 flex-1 rounded-ui border border-field-line bg-white px-4 text-input text-ink"
            />
            <button type="submit" disabled={busy} className="h-field shrink-0 rounded-ui bg-accent px-5 text-label font-bold text-accent-fg">
              {busy ? '저장 중…' : '저장'}
            </button>
          </div>
          <p className="mt-2 text-sub text-ink-sub">이미 보낸 글의 이름은 그대로예요.</p>
          {error && <p className="mt-1 text-sub-lg font-semibold text-danger">{error}</p>}
          <button type="button" onClick={() => setEditing(false)} className="mt-1 min-h-touch text-sub-lg text-ink-sub underline">
            취소
          </button>
        </form>
      )}
    </div>
  );
}
