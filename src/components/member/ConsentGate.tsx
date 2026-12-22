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
  onDone,
}: {
  deviceId: string;
  title: string;
  slogan: string;
  caption: string; // "{church_name} · {year} {event_name}"
  churchName: string;
  initialName: string;
  onDone: (name: string) => void;
}) {
  const [agreed, setAgreed] = useState(false);
  const [name, setName] = useState(initialName);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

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
      setError('인터넷 연결을 확인한 뒤 다시 눌러 주세요.');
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
        <p className="mt-3 text-body text-ink-sub">기도제목과 응원을 함께 나눠요</p>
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
          <p className="mt-2 text-sub text-ink-sub">기도제목과 채팅에 같은 이름이 쓰여요. 나중에 바꿀 수 있어요.</p>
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
            <span className="text-body font-semibold text-ink">개인정보 수집·이용·공개에 동의합니다</span>
          </label>
          <details className="group mt-1">
            <summary className="flex min-h-touch cursor-pointer items-center gap-1 text-sub-lg text-ink-sub">
              자세히 보기
              <ChevronDownIcon size={18} className="transition-transform duration-seg group-open:rotate-180" />
            </summary>
            <ul className="mt-1 list-disc space-y-1 pb-2 pl-5 text-sub-lg text-ink-sub">
              <li>모으는 항목: 이름, 기도제목, 채팅 내용, 보낸 시각</li>
              <li>쓰는 곳: 예배 중 본당 화면 송출, 성도 화면 &apos;함께 기도하기&apos;, 한 해 동안 함께 기도하는 일</li>
              <li>
                공개 범위: <b className="text-ink">공개를 고른 글만</b> 본당 화면과 &apos;함께 기도하기&apos;에 보여요(익명을 고르면
                이름 대신 &apos;익명&apos;). 담당자만 보도록 고른 기도는 어디에도 나오지 않아요.
              </li>
              <li>보관: <b className="text-ink">2027년 12월 31일</b>까지 보관한 뒤 삭제해요.</li>
              <li>
                &apos;기도응답 기록&apos;(선택)을 쓰면 휴대폰 번호(암호화)와 직접 정한 4자리 비밀번호(복원 불가 방식)를 본인 확인에만
                써요. 응답 기록은 <b className="text-ink">본인만</b> 볼 수 있어요.
              </li>
              <li>동의하지 않으면 참여할 수 없어요.</li>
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
