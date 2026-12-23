'use client';

// 첫 접속 — docs/DESIGN.md 5-11
// 이름 입력이 먼저. 동의는 paper-2 박스 하나에 체크박스 한 줄 + "자세히 보기" 아코디언(기본 접힘)

import { useState } from 'react';
import { ChevronDownIcon, LogoMark } from '@/components/member/icons';
import { messageForCode } from '@/lib/member/messages';
import { charCount } from '@/lib/member/storage';

export function ConsentGate({
  deviceId,
  title,
  slogan,
  caption,
  churchName,
  initialName,
  retentionUntil,
  onDone,
}: {
  deviceId: string;
  title: string;
  slogan: string;
  caption: string; // "{church_name} · {year} {event_name}"
  churchName: string;
  initialName: string;
  retentionUntil?: string | null; // 보관 기한 (관리자 설정, 없으면 2027-01-31)
  onDone: (name: string) => void;
}) {
  const [agreed, setAgreed] = useState(false);
  const [name, setName] = useState(initialName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const keepUntil = formatKstDate(retentionUntil) ?? '2027년 1월 31일';
  const trimmed = name.trim();
  const nameOk = charCount(trimmed) >= 1 && charCount(trimmed) <= 20;
  const canSubmit = agreed && nameOk && !busy;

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
      setError(messageForCode('network'));
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="mx-auto flex min-h-dvh max-w-phone flex-col px-gutter pb-10 pt-12">
      <header className="text-center">
        <LogoMark size={44} className="mx-auto text-accent" />
        <p className="mt-4 text-sub-lg text-ink-sub">{caption}</p>
        <h1 className="mt-2 font-serif text-title font-bold text-ink">{title}</h1>
        {slogan && <p className="mt-2 text-label-lg font-semibold text-accent">{slogan}</p>}
        <p className="mt-3 text-body text-ink-sub">기도제목을 한 장에 담아 함께 기도해요</p>
      </header>

      <form
        className="mt-10 flex flex-col gap-item"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <div>
          <label htmlFor="member-name" className="mb-2 block text-label-lg font-bold text-ink">
            이름을 알려 주세요
          </label>
          <input
            id="member-name"
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={20}
            autoComplete="name"
            placeholder="예: 김은혜"
            className="h-field w-full rounded-ui border border-field-line bg-white px-4 text-input text-ink placeholder:text-placeholder"
          />
          <p className="mt-2 text-sub text-ink-sub">기도와 응원 댓글에 이 이름이 쓰여요. 나중에 바꿀 수 있어요.</p>
        </div>

        <div className="rounded-ui bg-paper-2 px-4 py-3">
          <p className="pb-1 text-sub-lg text-ink-sub">
            수집 주체: <b className="font-semibold text-ink">{churchName}</b>
          </p>
          <label className="flex min-h-touch cursor-pointer items-center gap-3">
            <input
              type="checkbox"
              checked={agreed}
              onChange={(e) => setAgreed(e.target.checked)}
              className="h-6 w-6 shrink-0 accent-[#3A4D39]"
            />
            <span className="text-body font-semibold text-ink">이름과 글을 모으고 보여 주는 것에 동의해요</span>
          </label>
          <details className="group mt-1">
            <summary className="flex min-h-touch cursor-pointer items-center gap-1 text-sub-lg text-ink-sub">
              자세히 보기
              <ChevronDownIcon size={18} className="transition-transform duration-seg group-open:rotate-180" />
            </summary>
            <ul className="mt-1 list-disc space-y-1 pb-2 pl-5 text-sub-lg text-ink-sub">
              <li>모으는 것: 이름, 기도제목, 응원 댓글, 보낸 시각</li>
              <li>쓰는 곳: 예배 중 본당 화면, 이 화면의 &apos;함께 기도해요&apos;와 &apos;응원 댓글&apos;</li>
              <li>
                보이는 범위: 익명을 고르면 이름 대신 &apos;익명&apos;으로 보여요. &apos;담당자만 보기&apos;를 고른 기도는 담당자만 봐요.
              </li>
              <li>
                보관: <b className="text-ink">{keepUntil}</b>까지 보관한 뒤 지워요.
              </li>
              <li>동의하지 않으시면 참여하실 수 없어요.</li>
            </ul>
          </details>
        </div>

        {error && (
          <p role="alert" className="text-body font-semibold text-danger">
            {error}
          </p>
        )}

        <button
          type="submit"
          disabled={!canSubmit}
          className="mt-2 h-btn rounded-ui bg-accent text-[20px] font-bold text-accent-fg disabled:bg-track disabled:text-placeholder"
        >
          {busy ? '잠시만요…' : '시작하기'}
        </button>
      </form>
    </main>
  );
}

/** ISO 시각 → KST 'YYYY년 M월 D일' */
function formatKstDate(iso?: string | null): string | null {
  if (!iso) return null;
  const t = new Date(iso).getTime();
  if (Number.isNaN(t)) return null;
  const d = new Date(t + 9 * 3600_000);
  return `${d.getUTCFullYear()}년 ${d.getUTCMonth() + 1}월 ${d.getUTCDate()}일`;
}
