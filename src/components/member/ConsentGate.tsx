'use client';

import { useState } from 'react';
import { messageForCode } from '@/lib/member/messages';
import { charCount } from '@/lib/member/storage';

/** 최초 접속: 개인정보 수집·이용·공개 동의 + 이름 입력 (1회) */
export function ConsentGate({
  deviceId,
  title,
  initialName,
  onDone,
}: {
  deviceId: string;
  title: string;
  initialName: string;
  onDone: (name: string) => void;
}) {
  const [agreed, setAgreed] = useState(false);
  const [name, setName] = useState(initialName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const trimmed = name.trim();
  const canSubmit = agreed && charCount(trimmed) >= 1 && charCount(trimmed) <= 20 && !busy;

  async function submit() {
    if (!canSubmit) return;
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
        onDone(data.name ?? trimmed);
      } else {
        setError(messageForCode(data.code ?? 'server_error'));
      }
    } catch {
      setError('인터넷 연결을 확인한 뒤 다시 눌러 주세요.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-lg flex-col gap-6 px-5 py-8">
      <header className="text-center">
        <p className="text-[18px] text-warm-300">{title || '송구영신예배'}</p>
        <h1 className="mt-1 text-[28px] font-extrabold text-warm-50">함께 기도해요</h1>
      </header>

      <section className="rounded-2xl bg-night-800 p-5 text-[17px] leading-relaxed text-warm-100">
        <h2 className="mb-2 text-[19px] font-bold text-warm-50">개인정보 수집·이용·공개 동의</h2>
        <ul className="list-disc space-y-1 pl-5">
          <li>수집 항목: 이름, 기도제목, 채팅 내용, 접수 시각</li>
          <li>이용 목적: 예배 중 본당 화면 송출과 기도 사역</li>
          <li>공개 범위: <b>공개를 선택한 글만</b> 본당 화면에 표시됩니다. 비공개 기도는 담당 교역자만 봅니다.</li>
          <li>보관: 교회가 정한 기간 동안 보관 후 삭제합니다.</li>
        </ul>
        <p className="mt-3 text-[15px] text-warm-300">동의하지 않으시면 참여가 어렵습니다.</p>
      </section>

      <label className="flex min-h-[56px] cursor-pointer items-center gap-3 rounded-2xl border-2 border-night-700 bg-night-800 px-4">
        <input
          type="checkbox"
          checked={agreed}
          onChange={(e) => setAgreed(e.target.checked)}
          className="h-7 w-7 accent-amber-300"
        />
        <span className="text-[19px] font-bold text-warm-50">위 내용에 동의합니다</span>
      </label>

      <div>
        <label htmlFor="name" className="mb-2 block text-[19px] font-bold text-warm-50">
          이름
        </label>
        <input
          id="name"
          value={name}
          onChange={(e) => setName(e.target.value)}
          maxLength={20}
          autoComplete="name"
          placeholder="예: 홍길동"
          className="h-14 w-full rounded-xl border-2 border-night-700 bg-night-900 px-4 text-[20px] text-warm-50 placeholder:text-night-700 focus:border-warm-300 focus:outline-none"
          onKeyDown={(e) => {
            if (e.key === 'Enter') void submit();
          }}
        />
        <p className="mt-1 text-[15px] text-warm-300">한 번만 입력하면 다음부터 자동으로 쓰입니다.</p>
      </div>

      {error && <p className="rounded-xl bg-red-900/60 p-3 text-[17px] text-red-100">{error}</p>}

      <button
        type="button"
        onClick={submit}
        disabled={!canSubmit}
        className="min-h-[60px] rounded-2xl bg-warm-300 text-[22px] font-extrabold text-night-950 disabled:bg-night-700 disabled:text-warm-300"
      >
        {busy ? '잠시만요…' : '시작하기'}
      </button>
    </main>
  );
}
