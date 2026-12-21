'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChatPanel } from '@/components/member/ChatPanel';
import { ConsentGate } from '@/components/member/ConsentGate';
import { PrayerComposer } from '@/components/member/PrayerComposer';
import { messageForCode } from '@/lib/member/messages';
import { onOutboxResult, useOutbox } from '@/lib/member/outbox';
import { STORAGE_KEYS, charCount, getOrCreateDeviceId, readStorage, writeStorage } from '@/lib/member/storage';
import { useEventInfo } from '@/lib/member/useEventInfo';

export function MemberApp() {
  const [ready, setReady] = useState(false);
  const [deviceId, setDeviceId] = useState('');
  const [name, setName] = useState('');
  const [consented, setConsented] = useState(false);
  const [toast, setToast] = useState<string | null>(null);

  useEffect(() => {
    setDeviceId(getOrCreateDeviceId());
    setName(readStorage(STORAGE_KEYS.name) ?? '');
    setConsented(readStorage(STORAGE_KEYS.consented) === '1');
    setReady(true);
  }, []);

  const { info, offline } = useEventInfo(consented ? deviceId : null);
  const pending = useOutbox();

  // 미전송함이 백그라운드에서 전송되면 알림
  useEffect(
    () =>
      onOutboxResult((item, outcome, background) => {
        if (!background) return;
        const what = item.kind === 'prayer' ? '기도제목' : '채팅';
        if (outcome.type === 'ok') setToast(`미전송 ${what}이(가) 전송되었습니다 ✅`);
        else if (outcome.type === 'fail') setToast(`${what} 전송 실패: ${messageForCode(outcome.code, outcome)}`);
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

  if (!ready) {
    return <main className="min-h-dvh" />;
  }

  if (!consented) {
    return (
      <ConsentGate
        deviceId={deviceId}
        title={info?.title ?? ''}
        initialName={name}
        onDone={(n) => {
          writeStorage(STORAGE_KEYS.name, n);
          writeStorage(STORAGE_KEYS.consented, '1');
          setName(n);
          setConsented(true);
        }}
      />
    );
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col gap-4 px-4 pb-10 pt-5">
      <Header
        title={info?.title ?? ''}
        year={info?.year}
        slogan={info?.slogan ?? ''}
        name={name}
        deviceId={deviceId}
        onNameChanged={(n) => {
          writeStorage(STORAGE_KEYS.name, n);
          setName(n);
        }}
      />

      {offline && (
        <p className="rounded-xl bg-amber-900 p-3 text-center text-[17px] text-amber-50">
          인터넷 연결이 불안정합니다. 자동으로 다시 연결합니다.
        </p>
      )}
      {pending.prayer + pending.chat > 0 && (
        <p className="rounded-xl bg-night-700 p-3 text-center text-[16px] text-warm-100">
          보내지 못한 글 {pending.prayer + pending.chat}건 — 연결되면 자동으로 보냅니다
        </p>
      )}

      <PrayerComposer
        deviceId={deviceId}
        name={name}
        open={info?.prayer_open ?? false}
        maxLen={info?.prayer_max_len ?? 500}
        onNeedConsent={needConsent}
      />
      <ChatPanel
        eventId={info?.event_id ?? null}
        deviceId={deviceId}
        name={name}
        open={info?.chat_open ?? false}
        maxLen={info?.chat_max_len ?? 100}
        onNeedConsent={needConsent}
      />

      {toast && (
        <div
          role="status"
          className="fixed inset-x-4 bottom-4 z-50 mx-auto max-w-lg rounded-2xl bg-warm-100 p-4 text-center text-[18px] font-bold text-night-950 shadow-xl"
        >
          {toast}
        </div>
      )}
    </main>
  );
}

function Header({
  title,
  year,
  slogan,
  name,
  deviceId,
  onNameChanged,
}: {
  title: string;
  year?: number;
  slogan: string;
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
      setError('인터넷 연결을 확인해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <header className="text-center">
      <p className="text-[16px] text-warm-300">{year ? `${year} ` : ''}{title}</p>
      <h1 className="mt-1 text-[26px] font-extrabold leading-tight text-warm-50">{slogan || '복음의 빛, 기도의 빛'}</h1>
      <div className="mt-3 flex items-center justify-center gap-2">
        {editing ? (
          <>
            <input
              value={draft}
              onChange={(e) => setDraft(e.target.value)}
              maxLength={20}
              aria-label="이름"
              className="h-12 w-40 rounded-xl border-2 border-warm-300 bg-night-900 px-3 text-[18px] text-warm-50 focus:outline-none"
            />
            <button
              type="button"
              onClick={save}
              disabled={busy}
              className="h-12 rounded-xl bg-warm-300 px-4 text-[17px] font-bold text-night-950"
            >
              저장
            </button>
            <button type="button" onClick={() => setEditing(false)} className="h-12 px-2 text-[16px] text-warm-300">
              취소
            </button>
          </>
        ) : (
          <>
            <span className="text-[19px] text-warm-100">
              <b className="text-warm-50">{name}</b> 님
            </span>
            <button
              type="button"
              onClick={() => {
                setDraft(name);
                setEditing(true);
              }}
              className="min-h-[48px] px-2 text-[16px] text-warm-300 underline"
            >
              이름 수정
            </button>
          </>
        )}
      </div>
      {error && <p className="mt-1 text-[16px] text-red-300">{error}</p>}
    </header>
  );
}
