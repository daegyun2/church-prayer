'use client';

import { useEffect, useRef, useState } from 'react';
import type { DisplayMode, EventSettings } from '@/types/db';
import { Btn, OnOff, Panel, Stepper } from '@/components/admin/ui';

const MODES: { value: DisplayMode; label: string; desc: string }[] = [
  { value: 'guide', label: '접속 안내', desc: 'QR·참여 방법' },
  { value: 'live', label: '실시간 소통', desc: '기도 70% + 채팅 30%' },
  { value: 'prayer_full', label: '합심기도', desc: '채팅 숨김, 기도 전체' },
  { value: 'closing', label: '마무리', desc: '참여 인원·마무리 인사' },
];

/** 송출 제어: LED 모드, 송출 방식, 접수 시작/마감, 재생/일시정지, 글자 크기·속도, 함께 기도하기(맨 아래, 송출 방식과 떨어뜨림) */
export function DisplayControls({
  settings,
  onPatch,
  busy,
}: {
  settings: EventSettings;
  onPatch: (patch: Partial<EventSettings>, confirmText?: string) => void;
  busy: boolean;
}) {
  const s = settings;
  const [askAuto, setAskAuto] = useState(false);
  return (
    <div className="flex flex-col gap-4">
      {askAuto && (
        <ConfirmAutoDialog
          onCancel={() => setAskAuto(false)}
          onConfirm={() => {
            setAskAuto(false);
            onPatch({ prayer_moderation: 'auto' });
          }}
        />
      )}
      <Panel title="LED 화면 모드">
        <div className="grid grid-cols-2 gap-2 md:grid-cols-4">
          {MODES.map((m) => {
            const active = s.display_mode === m.value;
            return (
              <button
                key={m.value}
                type="button"
                disabled={busy}
                aria-pressed={active}
                onClick={() => !active && onPatch({ display_mode: m.value })}
                className={`min-h-[76px] rounded-ui border px-3 py-2 text-left ${
                  active ? 'border-accent bg-accent text-accent-fg' : 'border-field-line bg-white text-ink'
                }`}
              >
                <div className="text-[18px] font-bold">{m.label}</div>
                <div className={`text-[14px] ${active ? 'text-white/80' : 'text-ink-sub'}`}>{m.desc}</div>
              </button>
            );
          })}
        </div>
      </Panel>

      <Panel title="송출 방식">
        <div className="grid gap-3 md:grid-cols-2">
          <OnOff
            label="기도제목"
            value={s.prayer_moderation === 'approval'}
            onLabel="승인 후 송출"
            offLabel="자동 송출"
            disabled={busy}
            onChange={(v) => {
              if (v === (s.prayer_moderation === 'approval')) return;
              if (v) onPatch({ prayer_moderation: 'approval' });
              else setAskAuto(true);
            }}
          />
          <OnOff
            label="채팅"
            value={s.chat_moderation === 'approval'}
            onLabel="승인 후 송출"
            offLabel="자동 송출"
            disabled={busy}
            onChange={(v) => {
              if (v === (s.chat_moderation === 'approval')) return;
              onPatch({ chat_moderation: v ? 'approval' : 'auto' });
            }}
          />
        </div>
        {s.prayer_moderation === 'auto' && (
          <p className="mt-2 rounded-ui border border-amber-500 bg-amber-50 px-3 py-2 text-[15px] font-semibold text-amber-900">
            ⚠ 기도제목 자동 송출 중: 승인 없이 바로 LED에 나갑니다.
          </p>
        )}
      </Panel>

      <Panel title="접수">
        <div className="grid gap-3 md:grid-cols-2">
          <OnOff
            label="기도제목 접수"
            value={s.prayer_open}
            onLabel="접수 중"
            offLabel="마감"
            disabled={busy}
            onChange={(v) => onPatch({ prayer_open: v }, v ? undefined : '기도제목 접수를 마감할까요?')}
          />
          <OnOff
            label="채팅 접수"
            value={s.chat_open}
            onLabel="접수 중"
            offLabel="마감"
            disabled={busy}
            onChange={(v) => onPatch({ chat_open: v }, v ? undefined : '채팅 접수를 마감할까요?')}
          />
        </div>
      </Panel>

      <Panel
        title="송출"
        right={
          <Btn
            variant="danger"
            disabled={busy || (!s.prayer_playing && !s.chat_playing)}
            onClick={() => onPatch({ prayer_playing: false, chat_playing: false }, '기도·채팅 송출을 모두 멈출까요?\n(송출 위치는 유지되어 재생하면 이어서 나갑니다)')}
          >
            송출 종료
          </Btn>
        }
      >
        <div className="grid gap-4 md:grid-cols-2">
          <div className="flex flex-col gap-3">
            <OnOff label="기도제목 송출" value={s.prayer_playing} onLabel="재생" offLabel="일시정지" disabled={busy} onChange={(v) => onPatch({ prayer_playing: v })} />
            <OnOff label="기도제목 반복 송출" value={s.prayer_repeat} onLabel="반복" offLabel="한 번만" disabled={busy} onChange={(v) => onPatch({ prayer_repeat: v })} />
            <div className="flex flex-wrap gap-6">
              <Stepper label="기도 카드 글자 크기" value={s.prayer_font_px} step={4} min={24} max={96} unit="px" onChange={(v) => onPatch({ prayer_font_px: v })} />
              <Stepper label="카드 넘김 (4장씩)" value={s.prayer_page_sec} step={1} min={3} max={30} unit="초" onChange={(v) => onPatch({ prayer_page_sec: v })} />
            </div>
          </div>
          <div className="flex flex-col gap-3">
            <OnOff label="채팅 송출" value={s.chat_playing} onLabel="재생" offLabel="일시정지" disabled={busy} onChange={(v) => onPatch({ chat_playing: v })} />
            <OnOff label="채팅창" value={s.chat_visible} onLabel="표시" offLabel="숨김" disabled={busy} onChange={(v) => onPatch({ chat_visible: v })} />
            <div className="flex flex-wrap gap-6">
              <Stepper label="채팅 글자 크기" value={s.chat_font_px} step={2} min={18} max={64} unit="px" onChange={(v) => onPatch({ chat_font_px: v })} />

            </div>
          </div>
        </div>
      </Panel>

      <Panel title="함께 기도해요 목록">
        <OnOff
          label="성도 폰의 '함께 기도해요' 기도 카드 목록"
          value={s.amen_enabled !== false}
          onLabel="켜짐"
          offLabel="꺼짐"
          disabled={busy}
          onChange={(v) =>
            onPatch(
              { amen_enabled: v },
              v ? undefined : "'함께 기도해요' 목록을 끌까요?\n(성도 폰에서 다른 성도의 기도 카드 목록이 사라지고, 목록 확인 요청도 멈춥니다)"
            )
          }
        />
        <p className="mt-2 text-[14px] text-ink-sub">서버가 느려지면 먼저 이것을 끄세요. 공감('함께 기도합니다') 버튼은 2026-12-24에 뺐습니다.</p>
      </Panel>

    </div>
  );
}

/** 기도제목 자동 송출 전환 확인 창. 기본 초점은 '취소' (실수로 두 번 바뀐 일이 있어 브라우저 기본 확인 창 대신 사용) */
function ConfirmAutoDialog({ onCancel, onConfirm }: { onCancel: () => void; onConfirm: () => void }) {
  const cancelRef = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    cancelRef.current?.focus();
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onCancel();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onCancel]);
  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4" onClick={onCancel}>
      <div
        role="alertdialog"
        aria-modal="true"
        aria-labelledby="auto-title"
        aria-describedby="auto-desc"
        className="w-full max-w-md rounded-ui border-2 border-amber-500 bg-white p-5 shadow-xl"
        onClick={(e) => e.stopPropagation()}
      >
        <h2 id="auto-title" className="text-[20px] font-bold text-amber-900">⚠ 기도제목을 자동 송출로 바꿀까요?</h2>
        <p id="auto-desc" className="mt-3 text-[17px] leading-relaxed text-ink">
          <b>확인 안 된 기도가 바로 LED에 나갑니다. 바꿀까요?</b>
        </p>
        <p className="mt-2 text-[15px] text-ink-sub">
          금칙어·개인정보가 감지된 글만 승인 대기로 남습니다. 이미 승인 대기 중인 글은 직접 승인해야 합니다.
        </p>
        <div className="mt-5 grid grid-cols-2 gap-2">
          <button
            ref={cancelRef}
            type="button"
            onClick={onCancel}
            className="min-h-[52px] rounded-ui bg-accent text-[17px] font-bold text-accent-fg"
          >
            취소 (승인 후 송출 유지)
          </button>
          <button
            type="button"
            onClick={onConfirm}
            className="min-h-[52px] rounded-ui border-2 border-amber-600 bg-white text-[17px] font-bold text-amber-800"
          >
            자동 송출로 바꾸기
          </button>
        </div>
      </div>
    </div>
  );
}
