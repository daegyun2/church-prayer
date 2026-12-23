'use client';

// LED 화면 구성 요소 (시안 docs/design/pastor-main.png, pastor-live.png)
// 1920×1080 무대 좌표를 그대로 쓴다 (Stage가 실제 화면 크기에 맞춰 scale)

import { ReactNode, useEffect, useState } from 'react';
import { ChatBubbleIcon, ChurchMark, DocumentIcon, PhoneIcon, PrayingHandsIcon } from '@/components/display/DisplayIcons';
import { PrayerTree } from '@/components/display/PrayerTree';
import { QrSvg } from '@/components/display/QrSvg';
import { GoldLine, Grass, Sky, Sun } from '@/components/display/Scenery';
import { churchName, eventTitle } from '@/lib/eventText';
import type { DisplayState } from '@/types/display';

export const YELLOW = '#ffd84a';

/** 나무 미리보기: /display?tree=180 (리허설·확인용. 실제 승인 수 대신 이 숫자로 불빛을 켠다) */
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

/** 붓글씨 제목: '빛'은 노란색으로 크게 (시안) */
export function BrushTitle({ text, size, glow = true }: { text: string; size: number; glow?: boolean }) {
  return (
    <h1
      className="whitespace-nowrap font-brush leading-none text-white"
      style={{
        fontSize: size,
        WebkitTextStroke: `${Math.max(1, Math.round(size / 70))}px currentColor`,
        textShadow: glow ? '0 4px 18px rgba(0,0,0,0.45)' : undefined,
      }}
    >
      {Array.from(text).map((ch, i) =>
        ch === '빛' ? (
          <span key={i} style={{ color: YELLOW, fontSize: '1.22em', textShadow: '0 0 28px rgba(255,200,70,0.55)' }}>
            {ch}
          </span>
        ) : (
          <span key={i}>{ch}</span>
        )
      )}
    </h1>
  );
}

/** 표어 한 줄: 강조 부분만 노란색 + 성경 구절 작게 */
export function SloganLine({ state, size }: { state: DisplayState; size: number }) {
  const s = state.settings;
  const slogan = state.slogan ?? '';
  const hi = (s.slogan_highlight ?? '').trim();
  const idx = hi ? slogan.indexOf(hi) : -1;
  return (
    <p className="whitespace-nowrap font-extrabold text-white" style={{ fontSize: size, lineHeight: 1.2, textShadow: '0 3px 12px rgba(0,0,0,0.4)' }}>
      {idx >= 0 ? (
        <>
          {slogan.slice(0, idx)}
          <span style={{ color: YELLOW }}>{hi}</span>
          {slogan.slice(idx + hi.length)}
        </>
      ) : (
        slogan
      )}
      {s.slogan_verse && (
        <span className="ml-4 font-bold" style={{ fontSize: Math.round(size * 0.62) }}>
          {s.slogan_verse}
        </span>
      )}
    </p>
  );
}

function Logo({ size }: { size: number }) {
  const [ok, setOk] = useState(true);
  // 로고는 public/brand/logo.png 교체 방식 (없으면 기본 마크)
  if (!ok) return <ChurchMark size={size} />;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src="/brand/logo.png" alt="" style={{ height: size, width: 'auto' }} onError={() => setOk(false)} />;
}

/** 하단 교회 이름 (접속 안내·마무리) */
export function ChurchFooter({ state, top }: { state: DisplayState; top: number }) {
  return (
    <>
      <GoldLine x={60} y={top + 52} w={620} />
      <GoldLine x={1240} y={top + 52} w={620} />
      <div className="absolute inset-x-0 flex items-center justify-center gap-5" style={{ top, height: 104 }}>
        <Logo size={78} />
        <div className="text-left">
          {state.settings.church_tagline && <div className="text-[24px] font-semibold text-[#e9e4ff]">{state.settings.church_tagline}</div>}
          <div className="text-[46px] font-extrabold leading-tight text-white">{churchName(state)}</div>
        </div>
      </div>
    </>
  );
}

/** 접속 안내 (시안 pastor-main): 표어, 붓글씨 제목, 해 앞의 나무 그림자(빛 없음), 오른쪽 QR 카드, 하단 교회 이름 */
export function GuideScreen({ state }: { state: DisplayState }) {
  const url = useJoinUrl();
  const s = state.settings;
  return (
    <div className="absolute inset-0">
      <Sky variant="sunset" glowX={860} />
      <Sun cx={860} cy={930} r={235} />
      <div className="absolute" style={{ left: 860 - 280, top: 918 - 560 }}>
        <PrayerTree size={560} variant="silhouette" trunkColor="#120b16" />
      </div>
      <Grass top={900} />

      {/* 표어 */}
      <div className="absolute left-[86px] top-[58px]">
        <div className="flex items-center gap-4 text-[32px] font-bold text-white">
          {s.slogan_label}
          <span className="inline-block h-[2px] w-[480px] bg-white/70" />
        </div>
        <div className="mt-2">
          <SloganLine state={state} size={54} />
        </div>
      </div>

      {/* 제목 + 금빛 호 + 별빛 */}
      <div className="absolute left-0 flex w-[1440px] justify-center" style={{ top: 238 }}>
        <BrushTitle text={eventTitle(state)} size={168} />
      </div>
      <svg className="absolute" style={{ left: 280, top: 420 }} width={1000} height={120} viewBox="0 0 1000 120" aria-hidden="true">
        <defs>
          <linearGradient id="arc" x1="0" x2="1">
            <stop offset="0" stopColor="#ffb547" stopOpacity="0" />
            <stop offset="0.45" stopColor="#ffd36a" />
            <stop offset="1" stopColor="#ffb547" stopOpacity="0" />
          </linearGradient>
        </defs>
        <path d="M20 110 Q500 -30 980 90" stroke="url(#arc)" strokeWidth="6" fill="none" style={{ filter: 'drop-shadow(0 0 10px rgba(255,190,80,0.8))' }} />
      </svg>
      <Sparkle x={1312} y={236} size={130} />

      {/* QR 카드 */}
      <div
        className="absolute flex flex-col items-center rounded-[34px] border-[3px] border-[#ffc94d] bg-[#1a1650]/70 px-10 py-9"
        style={{ left: 1440, top: 214, width: 430, boxShadow: '0 0 34px rgba(255,190,80,0.35), inset 0 0 30px rgba(255,190,80,0.08)' }}
      >
        <div className="flex items-center gap-4 self-start">
          <PhoneIcon size={66} />
          <div className="whitespace-nowrap text-[32px] font-extrabold leading-snug text-white">
            실시간
            <br />
            <span style={{ color: YELLOW }}>기도제목·응원댓글</span>
            <br />
            참여하기
          </div>
        </div>
        <div className="mt-6 rounded-[22px] bg-white p-4">{url && <QrSvg text={url} size={236} bg="#ffffff" fg="#0b0b16" quiet={1} />}</div>
        <p className="mt-5 text-center text-[31px] font-extrabold leading-snug text-white">
          QR코드를 스캔하여
          <br />
          지금 참여해 주세요!
        </p>
      </div>

      <ChurchFooter state={state} top={958} />
    </div>
  );
}

function Sparkle({ x, y, size }: { x: number; y: number; size: number }) {
  return (
    <svg className="absolute" style={{ left: x - size / 2, top: y - size / 2 }} width={size} height={size} viewBox="0 0 100 100" aria-hidden="true">
      <defs>
        <radialGradient id="sparkle" cx="50%" cy="50%" r="50%">
          <stop offset="0" stopColor="#fff" />
          <stop offset="0.25" stopColor="#ffe08a" stopOpacity="0.9" />
          <stop offset="1" stopColor="#ffb547" stopOpacity="0" />
        </radialGradient>
      </defs>
      <circle cx="50" cy="50" r="30" fill="url(#sparkle)" />
      <path d="M50 2 L53 47 L98 50 L53 53 L50 98 L47 53 L2 50 L47 47 Z" fill="#fff6d6" opacity="0.95" />
    </svg>
  );
}

/** 실시간·합심기도 공용 반투명 패널 + 제목 */
export function GlassPanel({
  x,
  y,
  w,
  h,
  icon,
  titleWhite,
  titleYellow,
  children,
}: {
  x: number;
  y: number;
  w: number;
  h: number;
  icon: ReactNode;
  titleWhite: string;
  titleYellow: string;
  children: ReactNode;
}) {
  return (
    <section
      className="absolute rounded-[38px] border-2 border-[#d9ccff]/50 bg-[#141240]/60"
      style={{ left: x, top: y, width: w, height: h, boxShadow: '0 0 30px rgba(190,170,255,0.18), inset 0 0 40px rgba(120,100,220,0.12)' }}
    >
      <div className="flex items-center justify-center gap-6 pt-6" style={{ height: 116 }}>
        {icon}
        <h2 className="text-[62px] font-black italic text-white" style={{ textShadow: '0 3px 14px rgba(0,0,0,0.4)' }}>
          {titleWhite} <span style={{ color: YELLOW }}>{titleYellow}</span>
        </h2>
      </div>
      <GoldLine x={70} y={128} w={w - 140} />
      <div className="absolute inset-x-[28px]" style={{ top: 152, bottom: 54 }}>
        {children}
      </div>
      <div className="absolute inset-x-0 bottom-[16px] flex justify-center gap-3" aria-hidden="true">
        <span className="h-[10px] w-[10px] rounded-full bg-white/80" />
        <span className="h-[10px] w-[10px] rounded-full bg-white/80" />
        <span className="h-[10px] w-[10px] rounded-full bg-white/80" />
      </div>
    </section>
  );
}

export const PANEL_INNER_OFFSET = { top: 152, bottom: 54, side: 28 };

export function PanelIcons() {
  return {
    prayer: <PrayingHandsIcon size={92} />,
    chat: <ChatBubbleIcon size={92} />,
  };
}

/** 하단 바: QR + 참여 안내 + 기도제목·응원댓글 건수 */
export function BottomBar({ state }: { state: DisplayState }) {
  const url = useJoinUrl();
  return (
    <div className="absolute inset-x-0 bottom-0" style={{ height: 186, background: 'linear-gradient(180deg, rgba(6,7,20,0.92), #04050d)' }}>
      <GoldLine x={240} y={0} w={1620} />
      <div className="absolute left-[70px] top-[14px] rounded-[18px] bg-white p-[8px]">{url && <QrSvg text={url} size={142} bg="#ffffff" fg="#0b0b16" quiet={1} />}</div>
      <div className="absolute left-[260px] top-[40px] flex items-center gap-6">
        <PhoneIcon size={88} />
        <p className="text-[38px] font-extrabold italic leading-snug text-white">
          QR코드를 스캔하여
          <br />
          <span style={{ color: YELLOW }}>기도제목</span>과 <span style={{ color: YELLOW }}>응원댓글</span>에 참여하세요!
        </p>
      </div>
      <div className="absolute right-[64px] top-[52px] flex items-center gap-10 text-[40px] font-bold text-white">
        <span className="h-[70px] w-[2px] bg-white/50" />
        <span className="flex items-center gap-4">
          <DocumentIcon size={60} />
          기도제목
          <span>
            <b className="text-[54px] font-black" style={{ color: YELLOW }}>
              {state.counts.prayers.toLocaleString('ko-KR')}
            </b>
            건
          </span>
        </span>
        <span className="h-[70px] w-[2px] bg-white/50" />
        <span className="flex items-center gap-4">
          <ChatBubbleIcon size={60} />
          응원댓글
          <span>
            <b className="text-[54px] font-black" style={{ color: YELLOW }}>
              {state.counts.chats.toLocaleString('ko-KR')}
            </b>
            건
          </span>
        </span>
      </div>
    </div>
  );
}

/** 마무리: 같은 테마, 빛나는 나무 + 참여 인원·건수 + 마무리 메시지 */
export function ClosingScreen({ state }: { state: DisplayState }) {
  const s = state.settings;
  const stat = (label: string, value: number, unit: string) => (
    <div className="text-center">
      <div className="text-[36px] font-bold text-[#e9e4ff]">{label}</div>
      <div className="mt-2 text-[104px] font-black leading-none text-white">
        {value.toLocaleString('ko-KR')}
        <span className="ml-2 text-[44px] font-bold" style={{ color: YELLOW }}>
          {unit}
        </span>
      </div>
    </div>
  );
  return (
    <div className="absolute inset-0">
      <Sky variant="night" glowX={960} />
      <div className="absolute" style={{ left: 960 - 300, top: 905 - 600 + 8 }}>
        <PrayerTree size={600} lit={treePreview() ?? state.counts.lit ?? state.counts.approved} every={s.tree_branch_every} fullAt={s.tree_full_at} lightScale={1.3} />
      </div>
      <Grass top={880} />
      <div className="absolute inset-x-0 top-[40px] flex justify-center">
        <BrushTitle text={eventTitle(state)} size={120} />
      </div>
      <div className="absolute left-[120px] top-[430px] w-[460px]">{stat('함께한 성도', state.counts.participants, '명')}</div>
      <div className="absolute right-[120px] top-[330px] flex w-[460px] flex-col gap-14">
        {stat('기도제목', state.counts.prayers, '건')}
        {stat('응원댓글', state.counts.chats, '건')}
      </div>
      {/* 2026-12-24: 불빛 수 = 접수된 기도(숨김·삭제 제외) */}
      <p
        className="absolute inset-x-0 top-[196px] text-center text-[52px] font-extrabold leading-none text-white"
        style={{ textShadow: '0 3px 14px rgba(0,0,0,0.5)' }}
      >
        오늘 <span style={{ color: YELLOW }}>{(state.counts.lit ?? state.counts.approved).toLocaleString('ko-KR')}개</span>의 기도가 빛이 되었습니다
      </p>
      {state.closing_message && (
        <p
          className="prewrap absolute inset-x-[300px] top-[278px] text-center text-[36px] font-bold leading-snug text-white"
          style={{ textShadow: '0 3px 14px rgba(0,0,0,0.5)' }}
        >
          {state.closing_message}
        </p>
      )}
      <ChurchFooter state={state} top={958} />
    </div>
  );
}
