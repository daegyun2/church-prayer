'use client';

import { useEffect, useState } from 'react';
import { QrSvg } from '@/components/display/QrSvg';
import { Btn, OnOff, Panel } from '@/components/admin/ui';
import { AdminApiError, adminFetch } from '@/lib/admin/api';
import type { AdminEvent } from '@/types/admin';
import type { EventSettings } from '@/types/db';

const input = 'h-12 w-full rounded-ui border border-field-line bg-white px-3 text-[16px]';

export function SettingsPanel({
  event,
  onPatch,
  onMeta,
  busy,
}: {
  event: AdminEvent;
  onPatch: (patch: Partial<EventSettings>, confirmText?: string) => void;
  onMeta: (meta: Partial<Pick<AdminEvent, 'title' | 'year' | 'slogan' | 'closing_message'>>) => Promise<void>;
  busy: boolean;
}) {
  return (
    <div className="flex flex-col gap-4">
      <ExportPanel />
      <MetaForm event={event} onMeta={onMeta} onPatch={onPatch} busy={busy} />
      <Panel title="송출 세부 설정">
        <div className="grid gap-4 md:grid-cols-2">
          <OnOff
            label="'담당자만' 기도의 LED 표시"
            value={event.settings.private_content_display === 'hide'}
            onLabel="표시 안 함"
            offLabel="이름만 알림"
            disabled={busy}
            onChange={(v) => onPatch({ private_content_display: v ? 'hide' : 'name_only' })}
          />
          <ChatMaxLen value={event.settings.chat_max_len} onSave={(v) => onPatch({ chat_max_len: v })} busy={busy} />
        </div>
        <p className="mt-2 text-[14px] text-ink-sub">
          &apos;이름만 알림&apos;이면 내용 없이 &quot;OOO님의 기도제목이 올려졌습니다&quot;만 송출됩니다. 내용은 관리자만 봅니다.
        </p>
      </Panel>
      <TreeSettings event={event} onPatch={onPatch} busy={busy} />
      <BannedWords />
      <BlockedUsers />
      <Panel title="기도응답 기록 (/my)">
        <OnOff
          label="성도 화면의 기도응답 기록"
          value={event.settings.member_enabled === true}
          onLabel="켜짐"
          offLabel="꺼짐 (이번 행사)"
          disabled={busy}
          onChange={(v) =>
            onPatch(
              { member_enabled: v },
              v ? '기도응답 기록(/my)을 켤까요?\n성도 화면에 링크가 생기고 휴대폰 번호 등록을 받습니다.' : undefined
            )
          }
        />
        <p className="mt-2 text-[14px] text-ink-sub">2026-12-24 결정: 이번 행사에서는 끔. 끄면 /my 화면과 등록·로그인이 모두 닫힙니다.</p>
      </Panel>
      {event.settings.member_enabled === true && <MemberPinReset />}
      <QrPanel />
      <RetentionPanel event={event} onPatch={onPatch} busy={busy} />
    </div>
  );
}

function MetaForm({
  event,
  onMeta,
  onPatch,
  busy,
}: {
  event: AdminEvent;
  onMeta: (m: Partial<AdminEvent>) => Promise<void>;
  onPatch: (patch: Partial<EventSettings>) => void | Promise<void>;
  busy: boolean;
}) {
  const [churchName, setChurchName] = useState(event.settings.church_name);
  const [eventName, setEventName] = useState(event.settings.event_name);
  const [title, setTitle] = useState(event.title);
  const [year, setYear] = useState(String(event.year));
  const [slogan, setSlogan] = useState(event.slogan);
  const [closing, setClosing] = useState(event.closing_message);
  const [sloganLabel, setSloganLabel] = useState(event.settings.slogan_label);
  const [sloganHighlight, setSloganHighlight] = useState(event.settings.slogan_highlight);
  const [sloganVerse, setSloganVerse] = useState(event.settings.slogan_verse);
  const [tagline, setTagline] = useState(event.settings.church_tagline);
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    setSloganLabel(event.settings.slogan_label);
    setSloganHighlight(event.settings.slogan_highlight);
    setSloganVerse(event.settings.slogan_verse);
    setTagline(event.settings.church_tagline);
  }, [event.settings.slogan_label, event.settings.slogan_highlight, event.settings.slogan_verse, event.settings.church_tagline]);
  useEffect(() => {
    setTitle(event.title);
    setYear(String(event.year));
    setSlogan(event.slogan);
    setClosing(event.closing_message);
    setChurchName(event.settings.church_name);
    setEventName(event.settings.event_name);
  }, [event.title, event.year, event.slogan, event.closing_message, event.settings.church_name, event.settings.event_name]);

  return (
    <Panel title="행사 문구">
      <form
        className="grid gap-3 md:grid-cols-2"
        onSubmit={async (e) => {
          e.preventDefault();
          if (churchName.trim() !== event.settings.church_name || eventName.trim() !== event.settings.event_name) {
            if (!churchName.trim() || !eventName.trim()) return;
            await onPatch({ church_name: churchName.trim(), event_name: eventName.trim() });
          }
          const s = event.settings;
          const textPatch: Partial<EventSettings> = {};
          if (sloganLabel.trim() !== s.slogan_label) textPatch.slogan_label = sloganLabel.trim();
          if (sloganHighlight.trim() !== s.slogan_highlight) textPatch.slogan_highlight = sloganHighlight.trim();
          if (sloganVerse.trim() !== s.slogan_verse) textPatch.slogan_verse = sloganVerse.trim();
          if (tagline.trim() !== s.church_tagline) textPatch.church_tagline = tagline.trim();
          if (Object.keys(textPatch).length) await onPatch(textPatch);
          await onMeta({ title, year: Number(year), slogan, closing_message: closing });
          setSaved(true);
          setTimeout(() => setSaved(false), 2000);
        }}
      >
        <label className="flex flex-col gap-1 text-[14px] text-ink-sub">
          교회 이름 (개인정보 수집 주체)
          <input className={input} value={churchName} maxLength={30} required onChange={(e) => setChurchName(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-[14px] text-ink-sub">
          예배 이름
          <input className={input} value={eventName} maxLength={30} required onChange={(e) => setEventName(e.target.value)} placeholder="송구영신예배" />
        </label>
        <label className="flex flex-col gap-1 text-[14px] text-ink-sub md:col-span-2">
          큰 제목
          <input className={input} value={title} maxLength={60} onChange={(e) => setTitle(e.target.value)} placeholder="복음의 빛, 기도의 빛" />
        </label>
        <label className="flex flex-col gap-1 text-[14px] text-ink-sub">
          연도
          <input className={input} type="number" min={2000} max={2100} value={year} onChange={(e) => setYear(e.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-[14px] text-ink-sub">
          표어 머리말 (LED 왼쪽 위)
          <input className={input} value={sloganLabel} maxLength={30} onChange={(e) => setSloganLabel(e.target.value)} placeholder="2027년 표어" />
        </label>
        <label className="flex flex-col gap-1 text-[14px] text-ink-sub md:col-span-2">
          교회 표어
          <input className={input} value={slogan} maxLength={80} onChange={(e) => setSlogan(e.target.value)} placeholder="복음의 능력이 나타나는 교회!" />
        </label>
        <label className="flex flex-col gap-1 text-[14px] text-ink-sub">
          표어 중 노란색으로 강조할 부분
          <input className={input} value={sloganHighlight} maxLength={40} onChange={(e) => setSloganHighlight(e.target.value)} placeholder="복음의 능력" />
        </label>
        <label className="flex flex-col gap-1 text-[14px] text-ink-sub">
          성경 구절
          <input className={input} value={sloganVerse} maxLength={30} onChange={(e) => setSloganVerse(e.target.value)} placeholder="(롬 1:16)" />
        </label>
        <label className="flex flex-col gap-1 text-[14px] text-ink-sub md:col-span-2">
          교회 이름 위 소개 문구 (LED 아래)
          <input className={input} value={tagline} maxLength={40} onChange={(e) => setTagline(e.target.value)} placeholder="예수님의 생명이 약동하는" />
        </label>
        <label className="flex flex-col gap-1 text-[14px] text-ink-sub md:col-span-2">
          마무리 메시지 (마무리 모드)
          <textarea className="min-h-[96px] rounded-ui border border-field-line bg-white p-3 text-[16px]" value={closing} maxLength={300} onChange={(e) => setClosing(e.target.value)} />
        </label>
        <p className="text-[14px] text-ink-sub md:col-span-2">
          화면 맨 위 작은 줄: &quot;{churchName || '교회 이름'} · {year} {eventName || '예배 이름'}&quot; / 탭 제목: &quot;{title} · {churchName}&quot;
        </p>
        <div className="flex items-center gap-3">
          <Btn variant="primary" type="submit" disabled={busy}>
            저장
          </Btn>
          {saved && <span className="text-[15px] text-accent">저장했습니다</span>}
        </div>
      </form>
    </Panel>
  );
}

function ChatMaxLen({ value, onSave, busy }: { value: number; onSave: (v: number) => void; busy: boolean }) {
  const [v, setV] = useState(String(value));
  useEffect(() => setV(String(value)), [value]);
  const n = Number(v);
  const valid = Number.isInteger(n) && n >= 10 && n <= 300;
  return (
    <div>
      <div className="mb-1 text-[15px] font-semibold text-ink-sub">채팅 최대 글자 수 (10~300)</div>
      <div className="flex gap-2">
        <input className={`${input} max-w-[120px]`} type="number" min={10} max={300} value={v} onChange={(e) => setV(e.target.value)} />
        <Btn disabled={busy || !valid || n === value} onClick={() => onSave(n)}>
          적용
        </Btn>
      </div>
    </div>
  );
}

function BannedWords() {
  const [words, setWords] = useState<string[]>([]);
  const [draft, setDraft] = useState('');
  const load = () =>
    adminFetch<{ words: string[] }>('/api/admin/banned-words')
      .then((d) => setWords(d.words))
      .catch(() => {});
  useEffect(() => {
    void load();
  }, []);
  return (
    <Panel title="금칙어">
      <p className="mb-3 text-[14px] text-ink-sub">
        금칙어나 개인정보(휴대폰·주민번호·이메일·계좌번호)가 들어간 글은 자동 송출되지 않고 승인 대기로 갑니다.
      </p>
      <form
        className="flex gap-2"
        onSubmit={async (e) => {
          e.preventDefault();
          const w = draft.trim();
          if (!w) return;
          await adminFetch('/api/admin/banned-words', { body: { word: w } }).catch(() => {});
          setDraft('');
          void load();
        }}
      >
        <input className={`${input} max-w-xs`} value={draft} maxLength={50} onChange={(e) => setDraft(e.target.value)} placeholder="추가할 단어" />
        <Btn type="submit" variant="primary" disabled={!draft.trim()}>
          추가
        </Btn>
      </form>
      <ul className="mt-3 flex flex-wrap gap-2">
        {words.map((w) => (
          <li key={w} className="flex items-center gap-1 rounded-full bg-paper-2 py-1 pl-3 pr-1 text-[15px]">
            {w}
            <button
              type="button"
              aria-label={`${w} 삭제`}
              className="h-9 w-9 rounded-full text-ink-sub hover:bg-track"
              onClick={async () => {
                await adminFetch('/api/admin/banned-words', { body: { word: w, remove: true } }).catch(() => {});
                void load();
              }}
            >
              ×
            </button>
          </li>
        ))}
        {words.length === 0 && <li className="text-[15px] text-ink-sub">등록된 금칙어가 없습니다.</li>}
      </ul>
    </Panel>
  );
}

function BlockedUsers() {
  const [list, setList] = useState<{ id: string; name: string }[]>([]);
  const load = () =>
    adminFetch<{ blocked: { id: string; name: string }[] }>('/api/admin/block')
      .then((d) => setList(d.blocked))
      .catch(() => {});
  useEffect(() => {
    void load();
  }, []);
  return (
    <Panel title="차단된 사용자" right={<Btn onClick={() => void load()}>새로고침</Btn>}>
      {list.length === 0 ? (
        <p className="text-[15px] text-ink-sub">차단된 사용자가 없습니다.</p>
      ) : (
        <ul className="flex flex-col gap-2">
          {list.map((p) => (
            <li key={p.id} className="flex items-center justify-between gap-2 rounded-ui bg-paper-2 px-3 py-2">
              <span className="text-[16px]">
                {p.name} <span className="text-[13px] text-ink-sub">({p.id.slice(0, 8)})</span>
              </span>
              <Btn
                onClick={async () => {
                  await adminFetch('/api/admin/block', { body: { participantId: p.id, blocked: false } }).catch(() => {});
                  void load();
                }}
              >
                차단 해제
              </Btn>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

/** 기도응답 기록(/my) 비밀번호 초기화: 본인 확인 후 새 임시 비밀번호를 정해 직접 알려 줌. 응답 기록은 볼 수 없음 */
function MemberPinReset() {
  const [phone, setPhone] = useState('');
  const [pin, setPin] = useState('');
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const valid = /^01\d{8,9}$/.test(phone.replace(/\D/g, '')) && /^\d{4}$/.test(pin);
  return (
    <Panel title="기도응답 기록 비밀번호 초기화">
      <p className="mb-3 text-[15px] text-ink-sub">
        비밀번호를 잊었거나 10번 넘게 틀려 잠긴 성도: <b>본인인지 확인한 뒤</b> 새 4자리 비밀번호를 정해 직접 알려 주세요. 응답 기록 내용은 담당자도 볼 수 없습니다.
      </p>
      <div className="flex flex-wrap items-end gap-2">
        <label className="flex flex-col gap-1">
          <span className="text-[14px] font-semibold">휴대폰 번호</span>
          <input value={phone} onChange={(e) => setPhone(e.target.value)} inputMode="tel" placeholder="010-1234-5678" className="h-12 w-48 rounded-ui border border-field-line px-3 text-[17px]" />
        </label>
        <label className="flex flex-col gap-1">
          <span className="text-[14px] font-semibold">새 비밀번호</span>
          <input value={pin} onChange={(e) => setPin(e.target.value.replace(/\D/g, '').slice(0, 4))} inputMode="numeric" placeholder="4자리" className="h-12 w-28 rounded-ui border border-field-line px-3 text-[17px]" />
        </label>
        <Btn
          disabled={busy || !valid}
          onClick={async () => {
            if (!window.confirm(`${phone} 번호의 비밀번호를 ${pin}(으)로 바꿀까요?\n(그 번호로 로그인된 다른 휴대폰은 모두 로그아웃됩니다)`)) return;
            setBusy(true);
            setMsg(null);
            try {
              const r = await adminFetch<{ name?: string }>('/api/admin/member-reset', { body: { phone, pin } });
              setMsg(`${r.name ?? ''} 님의 비밀번호를 바꿨습니다. 새 비밀번호를 직접 알려 주세요.`);
              setPhone('');
              setPin('');
            } catch (e) {
              setMsg(e instanceof AdminApiError && e.code === 'not_found' ? '등록되지 않은 번호입니다.' : '바꾸지 못했습니다. 번호와 비밀번호를 확인해 주세요.');
            } finally {
              setBusy(false);
            }
          }}
        >
          초기화
        </Btn>
      </div>
      {msg && <p className="mt-2 text-[15px] font-semibold">{msg}</p>}
    </Panel>
  );
}

function QrPanel() {
  const [url, setUrl] = useState('');
  useEffect(() => setUrl(`${window.location.origin}/`), []);
  return (
    <Panel title="접속 QR" right={<Btn onClick={() => window.print()}>인쇄</Btn>}>
      <div className="print-area flex flex-col items-center gap-3 md:flex-row md:items-center md:gap-8">
        {url && <QrSvg text={url} size={240} fg="#222220" bg="#FFFFFF" />}
        <div className="text-center md:text-left">
          <div className="text-[18px] font-bold text-ink">휴대폰 카메라로 QR을 비춰 주세요</div>
          <div className="mt-1 break-all text-[16px] text-ink-sub">{url}</div>
        </div>
      </div>
    </Panel>
  );
}

function RetentionPanel({ event, onPatch, busy }: { event: AdminEvent; onPatch: (p: Partial<EventSettings>) => void; busy: boolean }) {
  const current = event.settings.retention_until;
  const [date, setDate] = useState(current ? current.slice(0, 10) : '');
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [msg, setMsg] = useState<string | null>(null);

  return (
    <Panel title="데이터 보관·삭제">
      <div className="flex flex-col gap-4">
        <div>
          <div className="mb-1 text-[15px] font-semibold text-ink-sub">
            보관 기한 {current ? `(현재: ${current.slice(0, 10)}까지)` : '(설정 안 됨)'}
          </div>
          <div className="flex flex-wrap gap-2">
            <input type="date" className={`${input} max-w-[200px]`} value={date} onChange={(e) => setDate(e.target.value)} />
            <Btn disabled={busy || !date} onClick={() => onPatch({ retention_until: new Date(`${date}T23:59:59+09:00`).toISOString() })}>
              기한 저장
            </Btn>
            {current && (
              <Btn variant="ghost" disabled={busy} onClick={() => onPatch({ retention_until: null })}>
                기한 해제
              </Btn>
            )}
          </div>
          <p className="mt-1 text-[14px] text-ink-sub">기한이 지나면 매일 자정(UTC) 점검 때 이 행사의 기도·채팅·참가자 데이터가 자동 삭제됩니다.</p>
        </div>

        <form
          className="rounded-ui border border-danger p-4"
          onSubmit={async (e) => {
            e.preventDefault();
            setMsg(null);
            if (!window.confirm('이 행사의 기도제목·채팅·참가자 데이터를 모두 영구 삭제합니다.\n되돌릴 수 없습니다. 엑셀로 백업하셨나요?')) return;
            try {
              const r = await adminFetch<{ result: { prayers: number; chats: number; participants: number } }>('/api/admin/purge', {
                body: { password, confirm },
              });
              setMsg(`삭제했습니다: 기도 ${r.result.prayers}건, 채팅 ${r.result.chats}건, 참가자 ${r.result.participants}명`);
              setPassword('');
              setConfirm('');
            } catch (err) {
              setMsg(err instanceof AdminApiError && err.code === 'wrong_password' ? '비밀번호가 맞지 않습니다.' : '삭제하지 못했습니다.');
            }
          }}
        >
          <div className="text-[17px] font-bold text-danger">행사 데이터 영구 삭제</div>
          <p className="mt-1 text-[14px] text-ink-sub">삭제 전에 반드시 엑셀을 내려받아 두세요. 행사 설정과 금칙어는 남습니다.</p>
          <div className="mt-3 grid gap-2 md:grid-cols-3">
            <input type="password" autoComplete="current-password" className={input} placeholder="관리자 비밀번호" value={password} onChange={(e) => setPassword(e.target.value)} />
            <input className={input} placeholder="'영구 삭제' 라고 입력" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
            <Btn variant="danger" type="submit" disabled={!password || confirm !== '영구 삭제'}>
              영구 삭제
            </Btn>
          </div>
          {msg && <p className="mt-2 text-[15px] font-semibold text-ink">{msg}</p>}
        </form>
      </div>
    </Panel>
  );
}

function ExportPanel() {
  const link = (href: string, label: string, primary = false) => (
    <a
      href={href}
      className={`inline-flex min-h-[48px] items-center rounded-ui border px-4 text-[16px] font-semibold ${
        primary ? 'border-accent bg-accent text-accent-fg' : 'border-field-line bg-white text-ink'
      }`}
    >
      {label}
    </a>
  );
  return (
    <Panel title="내려받기">
      <div className="flex flex-wrap gap-2">
        {link('/api/admin/export?scope=all&format=xlsx', '전체 엑셀 (3개 시트)', true)}
        {link('/api/admin/export?scope=prayer&format=xlsx', '기도제목만 엑셀')}
        {link('/api/admin/export?scope=chat&format=xlsx', '채팅만 엑셀')}
        {link('/api/admin/export?scope=prayer&format=csv', '기도제목 CSV')}
        {link('/api/admin/export?scope=chat&format=csv', '채팅 CSV')}
      </div>
      <p className="mt-2 text-[14px] text-ink-sub">검색 결과만 받으려면 &apos;전체 목록&apos; 탭에서 필터를 적용한 뒤 &apos;이 결과 엑셀&apos;을 누르세요. 삭제한 글은 빠집니다.</p>
    </Panel>
  );
}

/** 기도의 나무 기준 숫자 (LED 나무 그림, 2026-12-24 개편) */
function TreeSettings({ event, onPatch, busy }: { event: AdminEvent; onPatch: (patch: Partial<EventSettings>) => void; busy: boolean }) {
  const curFull = event.settings.tree_full_at;
  const curStart = event.settings.tree_glow_start ?? 30;
  const [fullAt, setFullAt] = useState(String(curFull));
  const [start, setStart] = useState(String(curStart));
  useEffect(() => {
    setFullAt(String(curFull));
    setStart(String(curStart));
  }, [curFull, curStart]);
  const f = Number(fullAt);
  const g = Number(start);
  const valid = Number.isInteger(f) && f >= 1 && f <= 1200 && Number.isInteger(g) && g >= 0 && g < f;
  const changed = f !== curFull || g !== curStart;
  return (
    <Panel title="기도의 나무">
      <p className="mb-3 text-[14px] text-ink-sub">
        <b>잎 불빛</b>: 접수된 기도 1건마다 불빛이 하나 켜집니다(승인 전부터, 숨기거나 삭제하면 꺼짐). 불빛 자리는 640곳입니다.
        &lsquo;나무 전체&rsquo; 숫자에 이르면 나무 뒤 빛이 가장 밝아지고, LED 문구가 &lsquo;나무를 가득 채웠습니다&rsquo;로 바뀝니다.
        <br />
        <b>줄기·가지 빛</b>: LED에 실제로 <b>송출된</b> 기도 수를 따릅니다. &lsquo;줄기 빛 시작&rsquo; 수만큼 송출되면 밑동에서 빛이 켜지고,
        송출이 늘수록 가지를 따라 위로 번져 &lsquo;나무 전체&rsquo; 수에서 나무 전체 줄기·가지가 빛납니다.
        <br />
        미리 보기: LED 주소 뒤에 <code>?tree=240</code>(잎 불빛), <code>?glow=150</code>(줄기 빛, 송출 수)
      </p>
      <div className="flex flex-wrap items-end gap-3">
        <label className="flex flex-col gap-1 text-[14px] text-ink-sub">
          줄기 빛 시작 (송출 수)
          <input className={`${input} max-w-[120px]`} type="number" min={0} max={1199} value={start} onChange={(ev) => setStart(ev.target.value)} />
        </label>
        <label className="flex flex-col gap-1 text-[14px] text-ink-sub">
          나무 전체 (개)
          <input className={`${input} max-w-[120px]`} type="number" min={1} max={1200} value={fullAt} onChange={(ev) => setFullAt(ev.target.value)} />
        </label>
        <Btn disabled={busy || !valid || !changed} onClick={() => onPatch({ tree_full_at: f, tree_glow_start: g })}>
          적용
        </Btn>
      </div>
      {!valid && <p className="mt-2 text-[14px] text-danger">줄기 빛 시작은 나무 전체보다 작아야 해요.</p>}
    </Panel>
  );
}
