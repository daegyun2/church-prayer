'use client';

import type { DisplayMode, EventSettings } from '@/types/db';
import { ClearPrayersPanel } from '@/components/admin/ClearPrayersPanel';
import { DemoPanel } from '@/components/admin/DemoPanel';
import type { Demo } from '@/components/admin/useDemo';
import { Btn, OnOff, Panel, Stepper } from '@/components/admin/ui';

const MODES: { value: DisplayMode; label: string; desc: string }[] = [
  { value: 'guide', label: '접속 안내', desc: 'QR·참여 방법' },
  { value: 'live', label: '실시간 소통', desc: '기도 카드·나무·응원 댓글' },
  { value: 'closing', label: '마무리', desc: '참여 인원·마무리 인사' },
];

const SPEEDS = [
  { label: '느리게', sec: 20 },
  { label: '보통', sec: 12 },
  { label: '빠르게', sec: 8 },
];

/** 기도 카드가 위로 올라가는 속도 (값 = 카드 4장이 올라가는 시간) */
function FlowSpeed({ value, busy, onChange }: { value: number; busy: boolean; onChange: (v: number) => void }) {
  return (
    <div>
      <div className="mb-1 text-[15px] font-semibold text-ink-sub">기도 카드 올라가는 속도</div>
      <div className="mb-3 grid grid-cols-3 gap-2">
        {SPEEDS.map((p) => (
          <Btn key={p.sec} variant={value === p.sec ? 'primary' : 'outline'} aria-pressed={value === p.sec} disabled={busy} className="px-1" onClick={() => value !== p.sec && onChange(p.sec)}>
            {p.label}
          </Btn>
        ))}
      </div>
      <Stepper label="직접 맞추기: 4장이 올라가는 시간" value={value} step={1} min={4} max={60} unit="초" onChange={onChange} />
      <p className="mt-2 text-[14px] text-ink-sub">숫자가 클수록 천천히 올라갑니다. 지금 속도면 기도 100개에 약 {Math.max(1, Math.round((25 * value) / 60))}분</p>
    </div>
  );
}

/** 송출 제어: LED 모드, 송출 방식, 접수 시작/마감, 재생/일시정지, 기도 카드 올라가는 속도, 함께 기도해요 목록(맨 아래, 송출 방식과 떨어뜨림) */
export function DisplayControls({
  settings,
  onPatch,
  busy,
  demo,
}: {
  settings: EventSettings;
  onPatch: (patch: Partial<EventSettings>, confirmText?: string) => void;
  busy: boolean;
  demo: Demo;
}) {
  const s = settings;
  return (
    <div className="flex flex-col gap-4">
      <Panel title="LED 화면 모드">
        <div className="grid gap-2 md:grid-cols-3">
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
              onPatch(
                { prayer_moderation: v ? 'approval' : 'auto' },
                v
                  ? '기도제목을 승인 후 송출로 바꿀까요?\n(담당자가 하나씩 승인해야 LED에 나옵니다)'
                  : '기도제목을 자동 송출로 바꿀까요?\n(이미 승인 대기 중인 글은 직접 승인해야 합니다)'
              );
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
        <p className="mt-2 text-[15px] text-ink-sub">
          자동 송출에서도 금칙어나 전화번호 같은 개인정보가 있는 글은 승인 대기에 남습니다.
        </p>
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
            <FlowSpeed value={s.prayer_page_sec} busy={busy} onChange={(v) => onPatch({ prayer_page_sec: v })} />
          </div>
          <div className="flex flex-col gap-3">
            <OnOff label="채팅 송출" value={s.chat_playing} onLabel="재생" offLabel="일시정지" disabled={busy} onChange={(v) => onPatch({ chat_playing: v })} />
            <OnOff label="채팅창" value={s.chat_visible} onLabel="표시" offLabel="숨김" disabled={busy} onChange={(v) => onPatch({ chat_visible: v })} />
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
        <p className="mt-2 text-[14px] text-ink-sub">서버가 느려지면 먼저 이것을 끄세요.</p>
      </Panel>

      <DemoPanel demo={demo} />
      <ClearPrayersPanel disabled={!!demo.run || demo.clearing} onCleared={() => void demo.refresh()} />
    </div>
  );
}
