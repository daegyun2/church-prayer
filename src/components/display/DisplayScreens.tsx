'use client';

// LED 화면 글씨 층 (2026-12-24 그림 나무 개편)
// 기준: docs/design/led-guide-reference.html(접속 안내), led-live-reference.html(실시간)
// 1920×1080 무대 좌표를 그대로 쓴다 (Stage가 실제 화면 크기에 맞춰 scale). 배경 나무는 TreeScene

import { useEffect, useState } from 'react';
import { QrSvg } from '@/components/display/QrSvg';
import { churchName, eventTitle, yearEvent } from '@/lib/eventText';
import type { DisplayState } from '@/types/display';

export const GOLD = '#F2C76B';
const TITLE_GOLD = '#F6C65B';

/** 나무 미리보기: /display?tree=240 (리허설·확인용. 실제 불빛 수 대신 이 숫자로 켠다) */
export function treePreview(): number | null {
  if (typeof window === 'undefined') return null;
  const v = new URLSearchParams(window.location.search).get('tree');
  const n = v === null ? NaN : Number(v);
  return Number.isInteger(n) && n >= 0 ? n : null;
}

export function useJoinUrl() {
  const [url, setUrl] = useState('');
  useEffect(() => setUrl(`${window.location.origin}/`), []);
  return url;
}

/** 큰 제목: '빛'만 금색 */
function GlowTitle({ text, size }: { text: string; size: number }) {
  return (
    <h1 className="m-0 whitespace-nowrap font-serif font-bold text-white" style={{ fontSize: size, lineHeight: 1.12, textShadow: '0 2px 30px rgba(6,5,16,0.7)' }}>
      {Array.from(text).map((ch, i) =>
        ch === '빛' ? (
          <span key={i} style={{ color: TITLE_GOLD, textShadow: '0 0 34px rgba(255,196,100,0.65)' }}>
            {ch}
          </span>
        ) : (
          <span key={i}>{ch}</span>
        )
      )}
    </h1>
  );
}

/** 표어: 강조 부분만 금색 + 성경 구절 작게 */
function Slogan({ state }: { state: DisplayState }) {
  const s = state.settings;
  const slogan = state.slogan ?? '';
  const hi = (s.slogan_highlight ?? '').trim();
  const idx = hi ? slogan.indexOf(hi) : -1;
  return (
    <p className="m-0 text-[44px] font-bold text-white">
      {idx >= 0 ? (
        <>
          {slogan.slice(0, idx)}
          <span style={{ color: GOLD }}>{hi}</span>
          {slogan.slice(idx + hi.length)}
        </>
      ) : (
        slogan
      )}
      {s.slogan_verse && <span className="ml-3 text-[26px] font-medium text-[#D8D0EE]">{s.slogan_verse}</span>}
    </p>
  );
}

/** 접속 안내: 위 가운데 행사·제목, 왼쪽 아래 표어·교회, 오른쪽 아래 큰 QR */
export function GuideOverlay({ state }: { state: DisplayState }) {
  const url = useJoinUrl();
  return (
    <div className="led-fade absolute inset-0">
      <div className="absolute flex flex-col items-center gap-[6px]" style={{ left: 260, top: 44, width: 1400 }}>
        <p className="m-0 text-[24px] font-medium tracking-[0.12em] text-[#CFC6E8]">{yearEvent(state)}</p>
        <GlowTitle text={eventTitle(state)} size={96} />
      </div>

      <div className="absolute flex flex-col gap-2" style={{ left: 80, top: 820 }}>
        {state.settings.slogan_label && <p className="m-0 text-[20px] font-medium tracking-[0.08em] text-[#C8BFE4]">{state.settings.slogan_label}</p>}
        {state.slogan && <Slogan state={state} />}
        <p className="m-0 mt-2 text-[28px] font-bold text-[#E6DFF5]">{churchName(state)}</p>
      </div>

      <div className="absolute flex items-center gap-7" style={{ right: 80, top: 780 }}>
        <div className="flex flex-col items-end gap-[10px] text-right">
          <p className="m-0 text-[34px] font-bold leading-[1.3] text-white">
            휴대폰 카메라로
            <br />
            QR을 비춰 주세요
          </p>
          <p className="m-0 text-[22px] leading-[1.4] text-[#D8D0EE]">
            기도제목과 응원을
            <br />
            함께 나눌 수 있어요
          </p>
        </div>
        <div className="rounded-[20px] bg-white p-[14px]" style={{ boxShadow: '0 0 36px rgba(255,200,120,0.4)' }}>
          {url && <QrSvg text={url} size={232} bg="#ffffff" fg="#0B0A18" quiet={1} />}
        </div>
      </div>
    </div>
  );
}

/** 실시간·합심기도 위쪽: 왼쪽 큰 숫자, 오른쪽 QR. 아래 한 줄 안내 */
export function LiveOverlay({ state, lit, full, wallOpen }: { state: DisplayState; lit: number; full: boolean; wallOpen: boolean }) {
  const url = useJoinUrl();
  const fullAt = state.settings.tree_full_at || 500;
  return (
    <div className="led-fade absolute inset-0">
      <div className="absolute flex items-baseline gap-[18px]" style={{ left: 56, top: 40 }}>
        <p className="m-0 font-serif text-[96px] font-bold leading-[1.1] text-[#FFE6AC]" style={{ textShadow: '0 0 34px rgba(255,196,110,0.6)' }}>
          {lit.toLocaleString('ko-KR')}
        </p>
        <p className="m-0 text-[32px] font-medium text-[#EAE4F7]">
          {lit >= fullAt ? '개의 기도가 나무를 가득 채웠습니다' : '개의 기도가 빛이 되었습니다'}
          {full && <span className="ml-5 rounded-full border border-[rgba(255,220,150,0.35)] px-4 py-1 text-[26px] text-[#F2C76B]">합심기도</span>}
        </p>
      </div>

      <div className="absolute flex items-center gap-[22px]" style={{ right: 56, top: 44 }}>
        <p className="m-0 text-right text-[28px] font-bold leading-[1.3] text-white">
          QR을 찍고
          <br />
          기도를 올려 주세요
        </p>
        <div className="rounded-2xl bg-white p-3" style={{ boxShadow: '0 0 28px rgba(255,200,120,0.35)' }}>
          {url && <QrSvg text={url} size={144} bg="#ffffff" fg="#0B0A18" quiet={1} />}
        </div>
      </div>

      {wallOpen && (
        <p className="absolute m-0 text-[26px] font-medium text-[#CFC6E8]" style={{ left: 56, top: 962 }}>
          모든 기도는 휴대폰의 &lsquo;함께 기도해요&rsquo;에서 볼 수 있어요
        </p>
      )}
    </div>
  );
}

/** 마무리: 나무 불빛 전부 + "오늘 N개의 기도가 빛이 되었습니다" + 마무리 메시지 */
export function ClosingOverlay({ state, lit }: { state: DisplayState; lit: number }) {
  const c = state.counts;
  return (
    <div className="led-fade absolute inset-0">
      <div className="absolute flex flex-col items-center gap-3" style={{ left: 160, top: 40, width: 1600 }}>
        <p className="m-0 text-[24px] font-medium tracking-[0.12em] text-[#CFC6E8]">{yearEvent(state)}</p>
        <p className="m-0 whitespace-nowrap font-serif text-[72px] font-bold leading-[1.15] text-white" style={{ textShadow: '0 2px 30px rgba(6,5,16,0.7)' }}>
          오늘{' '}
          <span className="text-[#FFE6AC]" style={{ textShadow: '0 0 34px rgba(255,196,110,0.6)' }}>
            {lit.toLocaleString('ko-KR')}개
          </span>
          의 기도가 <span style={{ color: TITLE_GOLD }}>빛</span>이 되었습니다
        </p>
        {state.closing_message && <p className="prewrap m-0 mt-1 text-center text-[34px] font-medium leading-snug text-[#EAE4F7]">{state.closing_message}</p>}
      </div>

      <div className="absolute flex flex-col gap-2" style={{ left: 80, top: 900 }}>
        <p className="m-0 font-serif text-[40px] font-bold text-white">{eventTitle(state)}</p>
        <p className="m-0 text-[28px] font-bold text-[#E6DFF5]">{churchName(state)}</p>
      </div>
      <div className="absolute flex gap-12 text-right" style={{ right: 80, top: 912 }}>
        <Stat label="함께한 성도" value={c.participants} unit="명" />
        <Stat label="응원 댓글" value={c.chats} unit="개" />
      </div>
    </div>
  );
}

function Stat({ label, value, unit }: { label: string; value: number; unit: string }) {
  return (
    <div>
      <p className="m-0 text-[22px] font-medium text-[#C8BFE4]">{label}</p>
      <p className="m-0 text-[52px] font-bold leading-none text-white">
        {value.toLocaleString('ko-KR')}
        <span className="ml-1 text-[26px] text-[#F2C76B]">{unit}</span>
      </p>
    </div>
  );
}
