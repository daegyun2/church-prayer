'use client';

// /my — 기도응답 기록 (2027년 한 해). 휴대폰 번호 + 직접 정한 4자리 비밀번호로 본인 확인
// - 로그인 유지: HttpOnly 쿠키 (같은 휴대폰에서는 다시 입력하지 않음)
// - 행사 날 이 휴대폰으로 보낸 기도는 로그인하면 자동으로 내 계정에 연결
// - 응답 기록은 본인만 (담당자 화면에도 나오지 않음)
// 행사 당일 부하와 무관: 이 화면을 열 때만 요청, 반복 요청 없음

import Link from 'next/link';
import { useCallback, useEffect, useState } from 'react';
import { CheckCircleIcon, ChevronDownIcon, ClockIcon } from '@/components/member/icons';
import { STORAGE_KEYS, readStorage, writeStorage } from '@/lib/member/storage';

interface Item {
  seq: number;
  content: string;
  created_at: string;
  name_public: boolean;
  content_public: boolean;
  answered: boolean;
  answered_on: string | null;
  note: string;
}

type Phase = { kind: 'loading' } | { kind: 'auth' } | { kind: 'list'; name: string; items: Item[] } | { kind: 'error' } | { kind: 'off' };

function kstDate(iso: string): string {
  const d = new Date(new Date(iso).getTime() + 9 * 3600_000);
  return `${d.getUTCFullYear()}.${String(d.getUTCMonth() + 1).padStart(2, '0')}.${String(d.getUTCDate()).padStart(2, '0')}`;
}
function todayKst(): string {
  return new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
}

async function post(path: string, body: unknown): Promise<{ status: number; data: Record<string, unknown> }> {
  const res = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    cache: 'no-store',
  });
  let data: Record<string, unknown> = {};
  try {
    data = (await res.json()) as Record<string, unknown>;
  } catch {
    // 본문 없음
  }
  return { status: res.status, data };
}

function authMessage(code: string, data: Record<string, unknown>): string {
  switch (code) {
    case 'invalid_phone':
      return '휴대폰 번호를 확인해 주세요. (예: 010-1234-5678)';
    case 'invalid_pin':
      return '비밀번호는 숫자 4자리로 정해 주세요.';
    case 'invalid_name':
      return '이름은 1~20자로 적어 주세요.';
    case 'exists':
      return "이미 등록된 번호예요. '로그인'에서 비밀번호를 넣어 주세요.";
    case 'not_found':
      return "등록되지 않은 번호예요. '처음 등록'을 눌러 주세요.";
    case 'wrong_pin':
      return `비밀번호가 맞지 않아요.${typeof data.remaining === 'number' ? ` (${data.remaining}번 더 틀리면 15분 동안 잠겨요)` : ''}`;
    case 'locked': {
      const min = typeof data.retryAfter === 'number' ? Math.ceil(data.retryAfter / 60) : 15;
      return `비밀번호를 여러 번 틀려 잠시 잠겼어요. ${min}분 뒤에 다시 해 주세요.`;
    }
    case 'needs_reset':
      return '비밀번호를 너무 많이 틀려 잠겼어요. 교회 담당자에게 비밀번호 초기화를 부탁해 주세요.';
    default:
      return '잠시 후 다시 시도해 주세요.';
  }
}

export function MyAnswersApp() {
  const [phase, setPhase] = useState<Phase>({ kind: 'loading' });
  const [linkNote, setLinkNote] = useState<string | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/member/me', { cache: 'no-store' });
      if (res.status === 401) {
        setPhase({ kind: 'auth' });
        return;
      }
      if (res.status === 404) {
        // 기도응답 기록이 꺼져 있음 (설정 member_enabled)
        setPhase({ kind: 'off' });
        return;
      }
      const data = (await res.json()) as { ok: boolean; name?: string; items?: Item[] };
      if (!data.ok) throw new Error('me');
      setPhase({ kind: 'list', name: data.name ?? '', items: data.items ?? [] });
    } catch {
      setPhase({ kind: 'error' });
    }
  }, []);

  /** 이 휴대폰(행사 날 쓴 기기)의 기도를 내 계정에 연결 */
  const linkDevice = useCallback(async () => {
    const deviceId = readStorage(STORAGE_KEYS.deviceId);
    if (!deviceId || readStorage(STORAGE_KEYS.memberLinked) === deviceId) return;
    try {
      const { status, data } = await post('/api/member/link', { participantId: deviceId });
      if (status === 200) writeStorage(STORAGE_KEYS.memberLinked, deviceId);
      else if (data.code === 'linked_other') setLinkNote('이 휴대폰의 기도는 이미 다른 번호에 연결되어 있어요.');
    } catch {
      // 다음에 다시
    }
  }, []);

  useEffect(() => {
    (async () => {
      const res = await fetch('/api/member/me', { cache: 'no-store' }).catch(() => null);
      if (res?.ok) await linkDevice();
      await load();
    })();
  }, [load, linkDevice]);

  async function logout() {
    await post('/api/member/logout', {}).catch(() => null);
    writeStorage(STORAGE_KEYS.memberLinked, null);
    setPhase({ kind: 'auth' });
  }

  return (
    <main className="mx-auto min-h-dvh max-w-[560px] px-gutter pb-16">
      <header className="flex items-center justify-between border-b border-line py-4">
        <Link href="/" className="flex h-touch items-center text-label font-bold text-accent">
          ← 기도·응원 화면
        </Link>
        {phase.kind === 'list' && (
          <button type="button" onClick={logout} className="h-touch px-2 text-label font-semibold text-ink-sub">
            로그아웃
          </button>
        )}
      </header>

      <div className="pt-8">
        <h1 className="font-serif text-title font-bold text-ink">기도응답 기록</h1>
        <p className="mt-2 text-body text-ink-sub">2027년 한 해 동안 기도제목을 기억하고, 응답하신 일을 적어 두세요. 기록은 나만 볼 수 있어요.</p>
      </div>

      {phase.kind === 'off' && (
        <p className="mt-section rounded-ui bg-paper-2 p-4 text-body text-ink">지금은 기도응답 기록을 쓰지 않아요.</p>
      )}
      {phase.kind === 'loading' && <p className="mt-section text-body text-ink-sub">불러오는 중…</p>}
      {phase.kind === 'error' && (
        <div className="mt-section">
          <p className="text-body text-danger">불러오지 못했어요. 인터넷 연결을 확인해 주세요.</p>
          <button type="button" onClick={load} className="mt-item h-btn w-full rounded-ui border border-accent text-label-lg font-bold text-accent">
            다시 시도
          </button>
        </div>
      )}
      {phase.kind === 'auth' && (
        <AuthForm
          onDone={async () => {
            await linkDevice();
            await load();
          }}
        />
      )}
      {phase.kind === 'list' && (
        <AnswerList
          name={phase.name}
          items={phase.items}
          note={linkNote}
          onSaved={(seq, patch) =>
            setPhase((p) => (p.kind === 'list' ? { ...p, items: p.items.map((i) => (i.seq === seq ? { ...i, ...patch } : i)) } : p))
          }
        />
      )}
    </main>
  );
}

function AuthForm({ onDone }: { onDone: () => Promise<void> }) {
  const [mode, setMode] = useState<'register' | 'login'>('register');
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [pin2, setPin2] = useState('');
  const [name, setName] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    setName(readStorage(STORAGE_KEYS.name) ?? '');
  }, []);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    if (!/^\d{4}$/.test(pin)) return setError('비밀번호는 숫자 4자리로 넣어 주세요.');
    if (mode === 'register') {
      if (pin !== pin2) return setError('비밀번호 확인이 맞지 않아요.');
      if (!consent) return setError('개인정보 수집·이용에 동의해 주세요.');
    }
    setBusy(true);
    try {
      const { status, data } =
        mode === 'register'
          ? await post('/api/member/register', { phone, pin, name, consent })
          : await post('/api/member/login', { phone, pin });
      if (status === 200 && data.ok) {
        await onDone();
        return;
      }
      setError(authMessage(String(data.code ?? ''), data));
      if (data.code === 'exists') setMode('login');
    } catch {
      setError('인터넷 연결을 확인해 주세요.');
    } finally {
      setBusy(false);
      setPin('');
      setPin2('');
    }
  }

  const field = 'h-btn w-full rounded-ui border border-field-line bg-white px-4 text-input text-ink placeholder:text-placeholder';

  return (
    <form onSubmit={submit} className="mt-section flex flex-col gap-item">
      <div className="grid grid-cols-2 gap-1 rounded-ui bg-track p-[3px]" role="tablist" aria-label="등록 또는 로그인">
        {(['register', 'login'] as const).map((m) => (
          <button
            key={m}
            type="button"
            role="tab"
            aria-selected={mode === m}
            onClick={() => {
              setMode(m);
              setError(null);
            }}
            className={`h-seg rounded-seg text-label-lg ${mode === m ? 'bg-accent font-bold text-accent-fg' : 'font-medium text-ink-sub'}`}
          >
            {m === 'register' ? '처음 등록' : '로그인'}
          </button>
        ))}
      </div>

      {mode === 'register' && (
        <p className="rounded-ui bg-paper-2 px-4 py-3 text-sub-lg text-ink">
          <b>행사 날 기도를 보낸 그 휴대폰</b>에서 등록하면, 보낸 기도제목이 자동으로 연결돼요.
        </p>
      )}

      <label className="flex flex-col gap-2">
        <span className="text-label font-semibold text-ink">휴대폰 번호</span>
        <input className={field} inputMode="tel" autoComplete="tel" placeholder="010-1234-5678" value={phone} onChange={(e) => setPhone(e.target.value)} maxLength={16} required />
      </label>
      {mode === 'register' && (
        <label className="flex flex-col gap-2">
          <span className="text-label font-semibold text-ink">이름</span>
          <input className={field} autoComplete="name" value={name} onChange={(e) => setName(e.target.value)} maxLength={20} required />
        </label>
      )}
      <label className="flex flex-col gap-2">
        <span className="text-label font-semibold text-ink">{mode === 'register' ? '비밀번호 (숫자 4자리, 직접 정해 주세요)' : '비밀번호 (숫자 4자리)'}</span>
        <input
          className={`${field} tracking-[0.5em]`}
          type="password"
          inputMode="numeric"
          autoComplete={mode === 'register' ? 'new-password' : 'current-password'}
          pattern="[0-9]*"
          maxLength={4}
          value={pin}
          onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
          required
        />
      </label>
      {mode === 'register' && (
        <label className="flex flex-col gap-2">
          <span className="text-label font-semibold text-ink">비밀번호 확인</span>
          <input
            className={`${field} tracking-[0.5em]`}
            type="password"
            inputMode="numeric"
            autoComplete="new-password"
            pattern="[0-9]*"
            maxLength={4}
            value={pin2}
            onChange={(e) => setPin2(e.target.value.replace(/\D/g, '').slice(0, 4))}
            required
          />
        </label>
      )}

      {mode === 'register' && (
        <div className="rounded-ui bg-paper-2 px-4 py-3">
          <label className="flex min-h-touch items-center gap-3">
            <input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="h-6 w-6 accent-accent" />
            <span className="text-body font-semibold text-ink">개인정보 수집·이용에 동의합니다</span>
          </label>
          <details className="group mt-1">
            <summary className="flex h-touch cursor-pointer list-none items-center gap-1 text-label font-semibold text-accent">
              자세히 보기
              <ChevronDownIcon size={18} className="transition-transform duration-seg group-open:rotate-180" />
            </summary>
            <ul className="mt-1 list-disc space-y-1 pb-2 pl-5 text-sub-lg text-ink-sub">
              <li>모으는 항목: 휴대폰 번호, 이름, 직접 정한 4자리 비밀번호, 기도응답 기록(응답 여부·날짜·내용)</li>
              <li>쓰는 곳: 본인 확인과 기도응답 기록 보관에만 써요. 문자나 광고를 보내지 않아요.</li>
              <li>휴대폰 번호는 암호화(해시)해 저장하고, 비밀번호는 복원할 수 없는 방식으로 저장해요.</li>
              <li>
                응답 기록은 <b className="text-ink">본인만</b> 볼 수 있어요. 교회 담당자 화면에도 나오지 않아요.
              </li>
              <li>
                보관: <b className="text-ink">2027년 12월 31일</b>까지 보관한 뒤 모두 삭제해요.
              </li>
              <li>동의하지 않아도 예배 중 기도·응원 보내기는 그대로 할 수 있어요.</li>
            </ul>
          </details>
        </div>
      )}

      {error && (
        <p role="alert" className="text-body font-semibold text-danger">
          {error}
        </p>
      )}

      <button type="submit" disabled={busy} className="h-btn w-full rounded-ui bg-accent text-label-lg font-bold text-accent-fg disabled:opacity-50">
        {busy ? '확인하는 중…' : mode === 'register' ? '등록하고 시작하기' : '로그인'}
      </button>
      {mode === 'login' && <p className="text-sub-lg text-ink-sub">비밀번호를 잊으셨으면 교회 담당자에게 초기화를 부탁해 주세요.</p>}
    </form>
  );
}

function AnswerList({
  name,
  items,
  note,
  onSaved,
}: {
  name: string;
  items: Item[];
  note: string | null;
  onSaved: (seq: number, patch: Partial<Item>) => void;
}) {
  const [filter, setFilter] = useState<'praying' | 'answered'>('praying');
  const praying = items.filter((i) => !i.answered);
  const answered = items.filter((i) => i.answered);
  const list = filter === 'praying' ? praying : answered;

  return (
    <section className="mt-section">
      <p className="text-label-lg font-bold text-ink">{name} 님의 기도제목</p>
      {note && <p className="mt-2 rounded-ui bg-paper-2 px-4 py-3 text-sub-lg text-ink">{note}</p>}

      <div className="mt-item grid grid-cols-2 gap-1 rounded-ui bg-track p-[3px]" role="tablist" aria-label="기도 구분">
        {(
          [
            ['praying', `기도 중 ${praying.length}`],
            ['answered', `응답 완료 ${answered.length}`],
          ] as const
        ).map(([v, label]) => (
          <button
            key={v}
            type="button"
            role="tab"
            aria-selected={filter === v}
            onClick={() => setFilter(v)}
            className={`h-seg rounded-seg text-label-lg ${filter === v ? 'bg-accent font-bold text-accent-fg' : 'font-medium text-ink-sub'}`}
          >
            {label}
          </button>
        ))}
      </div>

      {items.length === 0 ? (
        <p className="mt-item rounded-ui bg-paper-2 px-4 py-4 text-body text-ink">
          아직 연결된 기도제목이 없어요. 행사 날 기도를 보낸 휴대폰에서 이 화면을 열면 자동으로 연결돼요.
        </p>
      ) : list.length === 0 ? (
        <p className="mt-item text-body text-ink-sub">{filter === 'praying' ? '모든 기도에 응답을 기록하셨어요.' : '응답 완료로 표시한 기도가 아직 없어요.'}</p>
      ) : (
        <ul className="mt-item flex flex-col gap-item">
          {list.map((i) => (
            <AnswerCard key={i.seq} item={i} onSaved={onSaved} />
          ))}
        </ul>
      )}
    </section>
  );
}

function AnswerCard({ item, onSaved }: { item: Item; onSaved: (seq: number, patch: Partial<Item>) => void }) {
  const [open, setOpen] = useState(false);
  const [answered, setAnswered] = useState(item.answered);
  const [date, setDate] = useState(item.answered_on ?? todayKst());
  const [noteText, setNoteText] = useState(item.note);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);

  async function save() {
    setBusy(true);
    setMsg(null);
    try {
      const { status } = await post('/api/member/answer', { seq: item.seq, answered, answeredOn: answered ? date : null, note: noteText });
      if (status === 200) {
        onSaved(item.seq, { answered, answered_on: answered ? date : null, note: noteText });
        setOpen(false);
      } else setMsg(status === 401 ? '로그인이 풀렸어요. 다시 로그인해 주세요.' : '저장하지 못했어요. 다시 눌러 주세요.');
    } catch {
      setMsg('인터넷 연결을 확인해 주세요.');
    } finally {
      setBusy(false);
    }
  }

  return (
    <li className="rounded-[16px] border border-line bg-white p-4">
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
        <span className={`flex items-center gap-1 whitespace-nowrap text-label font-bold ${item.answered ? 'text-accent' : 'text-ink-sub'}`}>
          {item.answered ? <CheckCircleIcon size={20} /> : <ClockIcon size={20} />}
          {item.answered ? `응답 완료${item.answered_on ? ` · ${item.answered_on.replace(/-/g, '.')}` : ''}` : '기도 중'}
        </span>
        <span className="whitespace-nowrap text-time text-ink-sub">
          {kstDate(item.created_at)}
          {!item.content_public ? ' · 담당자만' : !item.name_public ? ' · 익명' : ''}
        </span>
      </div>
      <p className="prewrap mt-3 text-body text-ink">{item.content}</p>
      {item.answered && item.note && !open && <p className="prewrap mt-3 rounded-ui bg-paper-2 px-4 py-3 text-body text-ink">{item.note}</p>}

      {!open ? (
        <button
          type="button"
          onClick={() => setOpen(true)}
          className="mt-3 h-touch rounded-ui border border-accent bg-white px-4 text-label font-bold text-accent"
        >
          {item.answered ? '응답 기록 고치기' : '응답 기록하기'}
        </button>
      ) : (
        <div className="mt-4 flex flex-col gap-3 border-t border-line pt-4">
          <label className="flex min-h-touch items-center gap-3">
            <input type="checkbox" checked={answered} onChange={(e) => setAnswered(e.target.checked)} className="h-6 w-6 accent-accent" />
            <span className="text-body font-semibold text-ink">응답 완료</span>
          </label>
          {answered && (
            <label className="flex flex-col gap-2">
              <span className="text-label font-semibold text-ink">응답 날짜</span>
              <input
                type="date"
                value={date}
                onChange={(e) => setDate(e.target.value)}
                className="h-btn rounded-ui border border-field-line bg-white px-4 text-input text-ink"
              />
            </label>
          )}
          <label className="flex flex-col gap-2">
            <span className="text-label font-semibold text-ink">{answered ? '어떻게 응답하셨나요?' : '기도하며 드는 마음 (선택)'}</span>
            <textarea
              value={noteText}
              onChange={(e) => setNoteText(e.target.value.slice(0, 1000))}
              rows={4}
              className="rounded-ui border border-field-line bg-white px-4 py-3 text-input text-ink"
            />
            <span className="text-right text-time text-ink-sub">{noteText.length} / 1000자</span>
          </label>
          {msg && (
            <p role="alert" className="text-body font-semibold text-danger">
              {msg}
            </p>
          )}
          <div className="flex gap-2">
            <button type="button" onClick={() => setOpen(false)} className="h-btn flex-1 rounded-ui border border-field-line text-label-lg font-bold text-ink">
              취소
            </button>
            <button type="button" disabled={busy} onClick={save} className="h-btn flex-[2] rounded-ui bg-accent text-label-lg font-bold text-accent-fg disabled:opacity-50">
              {busy ? '저장하는 중…' : '저장'}
            </button>
          </div>
        </div>
      )}
    </li>
  );
}
