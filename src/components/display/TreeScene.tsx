'use client';

// 기도의 나무 배경 (모든 LED 모드 공용, 기준 docs/design/led-live-reference.html · led-guide-reference.html)
// - 나무 그림 한 장을 계속 띄워 두고 shift(px)만 바꾼다 → 접속 안내(가운데) → 실시간(오른쪽 480px)으로 부드럽게 이동
// - 불빛은 캔버스(2D) 하나에 그린다 (연출 중 30fps, 쉴 때는 반짝임이 바뀌는 순간에만)
//   · 기도 1건 = 작은 전구 1개 (접수 즉시, 숨김·삭제되면 빠짐). 2026-12-24: 크리스마스 트리 전구처럼 또렷한 점
//     지름 4~8px, 가장자리 선명(번짐 1~2px), 따뜻한 흰색 위주 + 금색 조금. 3개 중 1개는 밝기가 톡톡 바뀜(100% ↔ 55%), 최근 5개는 지름 10px
//   · 새 기도가 오면 빛이 나무 밑동에서 떠올라 제자리에 앉는다
//   · 불빛이 많을수록 나무 뒤 후광이 밝아진다 (fullAt에서 최대)

import { memo, useEffect, useRef } from 'react';
import { TreeGlow } from '@/components/display/TreeGlow';
import { LIGHTS, SKY_FILL, SKY_TOP, STARS, TREE_H, TREE_IMAGE, TREE_W, TRUNK_BASE } from '@/lib/display/treeLights';

// 캔버스는 불빛이 있는 수관 범위만 (전체 화면 캔버스를 매 프레임 올리는 비용을 줄임)
const PAD = 40;
const BOX = (() => {
  let x0 = TREE_W, y0 = TREE_H, x1 = 0, y1 = 0;
  for (const l of LIGHTS) {
    x0 = Math.min(x0, l.x);
    y0 = Math.min(y0, l.y);
    x1 = Math.max(x1, l.x);
    y1 = Math.max(y1, l.y);
  }
  x0 = Math.max(0, Math.floor(x0 - PAD));
  y0 = Math.max(0, Math.floor(y0 - PAD));
  x1 = Math.min(TREE_W, Math.ceil(Math.max(x1, TRUNK_BASE.x) + PAD));
  y1 = Math.min(TREE_H, Math.ceil(Math.max(y1, TRUNK_BASE.y) + PAD));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
})();

const FPS = 30; // 떠오르기·톡 켜지기 연출 중
const IDLE_FPS = 15; // 반짝임만 있을 때 (은은한 반짝임은 15fps로도 충분)
const FRESH = 5; // 최근 몇 개를 크게
const FRESH_SIZE = 10; // 최근 5개 전구 지름(px)
const POP_MS = 1800;
const RISE_MS = 3200;
const MAX_RISING = 8; // 한꺼번에 떠오르는 빛 수 (넘치면 바로 제자리에서 켜짐)
const SPRITE = 128;
// 전구는 또렷해야 해서 캔버스를 무대 해상도 그대로 쓴다 (대신 쉴 때는 반짝임이 바뀔 때만 다시 그림)
const RES = 1;
const BULB = 32; // 전구 그림 크기: 지름 24px 원 + 바깥 3px 옅은 번짐
const BULB_SCALE = BULB / 24; // 그릴 크기 = 전구 지름 × 이 배율
const WARM = '#FFF4D6';
const GOLD = '#F6C65B';
const bulbSize = (k: number) => 4 + k * 4; // 지름 4~8px
const isGold = (i: number) => i % 4 === 1; // 4개 중 1개는 금색

type Riser = { index: number; start: number };

/** 또렷한 전구: 가장자리 선명한 원 + 아주 얇은 번짐 */
function makeBulb(color: string): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = BULB;
  const g = c.getContext('2d')!;
  const m = BULB / 2;
  const halo = g.createRadialGradient(m, m, 11, m, m, m);
  halo.addColorStop(0, 'rgba(255,236,190,0.35)');
  halo.addColorStop(1, 'rgba(255,236,190,0)');
  g.fillStyle = halo;
  g.fillRect(0, 0, BULB, BULB);
  g.fillStyle = color;
  g.beginPath();
  g.arc(m, m, 12, 0, Math.PI * 2);
  g.fill();
  return c;
}

function makeRiserSprite(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = SPRITE;
  const g = c.getContext('2d')!;
  const r = SPRITE / 2;
  const grad = g.createRadialGradient(r, r, 0, r, r, r);
  grad.addColorStop(0, '#FFFBEF');
  grad.addColorStop(0.12, '#FFE3A0');
  grad.addColorStop(0.3, 'rgba(255,210,130,0.45)');
  grad.addColorStop(1, 'rgba(255,200,110,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, SPRITE, SPRITE);
  return c;
}

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const easeOutBack = (t: number) => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2);

function bezier(p0: number, p1: number, p2: number, p3: number, t: number) {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
}

const LEFT_MASK = {
  WebkitMaskImage: 'linear-gradient(90deg, transparent 0px, #000 280px)',
  maskImage: 'linear-gradient(90deg, transparent 0px, #000 280px)',
} as const;
// 마무리: 그림을 가운데에 두고 아래로 내리므로 왼쪽 가장자리는 화면 밖, 위 가장자리만 하늘색으로 부드럽게 잇는다
const CLOSING_MASK = {
  WebkitMaskImage: 'linear-gradient(180deg, transparent 0px, #000 60px)',
  maskImage: 'linear-gradient(180deg, transparent 0px, #000 60px)',
} as const;

function TreeSceneImpl({
  shift,
  drop = 0,
  glow = 0,
  lit,
  fullAt,
  showLights,
  dimLeft,
}: {
  /** 나무 그림을 오른쪽으로 옮기는 거리(px). 0 = 가운데 */
  shift: number;
  /** 나무 그림을 아래로 내리는 거리(px). 마무리 화면에서 언덕이 화면 맨 아래에 닿게 */
  drop?: number;
  /** 줄기·가지 빛 진행률 0~1 (송출된 기도 수 기준, TreeGlow) */
  glow?: number;
  /** 켜진 불빛 수 (접수된 기도 수) */
  lit: number;
  /** 이 수에서 후광이 가장 밝음 */
  fullAt: number;
  /** 접속 안내에서는 불빛 없이 그림만 */
  showLights: boolean;
  /** 왼쪽 글씨 영역을 어둡게 (실시간·합심기도) */
  dimLeft: boolean;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const state = useRef({ lit: 0, target: Math.min(lit, LIGHTS.length), born: new Map<number, number>(), risers: [] as Riser[], sizes: new Float32Array(LIGHTS.length), first: true, cleared: false, settleUntil: 0 });

  // 불빛 수 변화 → 새로 켜질 빛은 밑동에서 떠오르게, 줄어든 빛은 바로 끔
  useEffect(() => {
    const s = state.current;
    const target = Math.min(Math.max(0, lit), LIGHTS.length);
    const now = performance.now();
    if (s.first) {
      // 처음 그릴 때는 떠오르는 연출 없이 바로
      s.first = false;
      s.lit = target;
      s.target = target;
      return;
    }
    if (target > s.target) {
      for (let i = s.target; i < target; i++) {
        if (s.risers.length < MAX_RISING && showLights) s.risers.push({ index: i, start: now + (i - s.target) * 450 });
        else s.born.set(i, now + Math.min(i - s.target, 20) * 120);
      }
    } else if (target < s.target) {
      s.risers = s.risers.filter((r) => r.index < target);
      for (const k of [...s.born.keys()]) if (k >= target) s.born.delete(k);
    }
    s.target = target;
    s.lit = target;
    s.settleUntil = now + 4000;
  }, [lit, showLights]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const warm = makeBulb(WARM);
    const gold = makeBulb(GOLD);
    const riserSprite = makeRiserSprite();
    const s = state.current;
    for (let i = 0; i < LIGHTS.length; i++) s.sizes[i] = bulbSize(LIGHTS[i].k);
    /** 반짝임 켜짐/흐림 상태 (톡톡 바뀜) */
    const twOn = (L: (typeof LIGHTS)[number], t: number) => ((t / L.d + L.ph / (Math.PI * 2)) % 1) < 0.5;

    let raf = 0;
    let last = 0;
    let lastKey = -1;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const busy = s.risers.length > 0 || s.born.size > 0 || now < s.settleUntil;
      if (now - last < 1000 / (busy ? FPS : IDLE_FPS) - 2) return;
      last = now;
      if (!busy) {
        // 쉴 때: 반짝임 상태가 바뀐 경우에만 다시 그림
        const t0 = now / 1000;
        let key = s.lit * 7919;
        for (let i = 0; i < s.lit; i += 3) if (LIGHTS[i].tw && twOn(LIGHTS[i], t0)) key = (key * 31 + i) % 2147483647;
        if (key === lastKey) return;
        lastKey = key;
      } else lastKey = -1;
      // 불빛도 떠오르는 빛도 없으면 다시 그리지 않음 (한 번만 지움)
      if (s.lit === 0 && s.risers.length === 0) {
        if (!s.cleared) {
          ctx.setTransform(1, 0, 0, 1, 0, 0);
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          s.cleared = true;
        }
        return;
      }
      s.cleared = false;
      ctx.setTransform(RES, 0, 0, RES, -BOX.x * RES, -BOX.y * RES);
      ctx.clearRect(BOX.x, BOX.y, BOX.w, BOX.h);
      ctx.globalCompositeOperation = 'source-over';
      const t = now / 1000;
      const rising = new Set(s.risers.map((r) => r.index));
      const n = s.lit;
      for (let i = 0; i < n; i++) {
        if (rising.has(i)) continue;
        const L = LIGHTS[i];
        const fresh = i >= n - FRESH;
        // 크기는 부드럽게 (최근 5개 → 보통 크기로 줄어들 때)
        const want = fresh ? FRESH_SIZE : bulbSize(L.k);
        s.sizes[i] += (want - s.sizes[i]) * 0.08;
        if (Math.abs(want - s.sizes[i]) < 0.05) s.sizes[i] = want;
        let size = s.sizes[i];
        let alpha = fresh ? 1 : 0.8 + 0.2 * L.o;
        if (!fresh && L.tw && !twOn(L, t)) alpha = 0.55;
        const born = s.born.get(i);
        if (born !== undefined) {
          const p = (now - born) / POP_MS;
          if (p < 0) continue;
          if (p >= 1) s.born.delete(i);
          else {
            size *= 0.2 + 0.8 * easeOutBack(p);
            alpha *= Math.min(1, p * 2.5);
          }
        }
        ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
        const d = size * BULB_SCALE;
        ctx.drawImage(isGold(i) ? gold : warm, L.x - d / 2, L.y - d / 2, d, d);
      }
      // 떠오르는 빛: 밑동 → 제자리 (끝나면 그 자리에서 톡 켜짐)
      if (s.risers.length) {
        const keep: Riser[] = [];
        for (const r of s.risers) {
          const p = (now - r.start) / RISE_MS;
          if (p < 0) {
            keep.push(r);
            continue;
          }
          if (p >= 1) {
            s.born.set(r.index, now);
            continue;
          }
          keep.push(r);
          const L = LIGHTS[r.index];
          const e = easeInOut(p);
          const x = bezier(TRUNK_BASE.x, TRUNK_BASE.x, L.x, L.x, e);
          const y = bezier(TRUNK_BASE.y, TRUNK_BASE.y - 150, L.y + 240, L.y, e);
          const a = p < 0.1 ? p / 0.1 : 1;
          ctx.globalAlpha = a * 0.55;
          ctx.drawImage(riserSprite, x - 16, y - 16, 32, 32);
          ctx.globalAlpha = a;
          const d = FRESH_SIZE * BULB_SCALE;
          ctx.drawImage(warm, x - d / 2, y - d / 2, d, d);
        }
        s.risers = keep;
      }
      ctx.globalAlpha = 1;
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  const f = Math.min(1, Math.max(0, lit) / Math.max(1, fullAt));
  return (
    <div className="absolute inset-0 overflow-hidden" style={{ background: SKY_TOP }} aria-hidden="true">
      <div className="led-tree-layer absolute left-0 top-0" style={{ width: TREE_W, height: TREE_H, transform: `translate(${shift}px, ${drop}px)` }}>
        {/* 그림 왼쪽(오른쪽으로 옮길 때 드러나는 곳)과 위(아래로 내릴 때 드러나는 곳)를 그림과 같은 하늘색으로 잇는다. 그림과 함께 움직임 */}
        <div className="absolute" style={{ left: -1400, top: 0, width: 1680, height: TREE_H, background: SKY_FILL }} />
        <div className="absolute" style={{ left: -1400, top: -700, width: TREE_W + 2800, height: 760, background: `linear-gradient(180deg, #0A0C1C 0%, ${SKY_TOP} 92%)` }} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img
          src={TREE_IMAGE}
          alt=""
          width={TREE_W}
          height={TREE_H}
          className="absolute left-0 top-0"
          style={{
            width: TREE_W,
            height: TREE_H,
            // 마스크는 그리기 비용이 커서 필요한 화면에서만: 왼쪽 가장자리(옮길 때), 위 가장자리(마무리에서 내릴 때)
            ...(drop > 0 ? CLOSING_MASK : LEFT_MASK),
          }}
        />
        {STARS.map((st, i) => (
          <span
            key={i}
            className="led-twinkle absolute rounded-full bg-white"
            style={{ left: st.x, top: st.y, width: st.r, height: st.r, opacity: st.o, animationDuration: `${st.d}s`, animationDelay: `${st.dl}s` }}
          />
        ))}
        {/* 나무 뒤 후광: 불빛이 많을수록 밝게 */}
        <div
          className="absolute rounded-full"
          style={{
            left: 160,
            top: 120,
            width: 1600,
            height: 760,
            background: 'radial-gradient(ellipse at 50% 48%, rgba(255,198,112,0.30) 0%, rgba(255,186,96,0.12) 38%, rgba(255,186,96,0) 68%)',
            opacity: showLights ? 0.2 + 0.8 * f : 0,
            transition: 'opacity 2s ease',
          }}
        />
        {/* 빛이 없을 때는 캔버스 자체를 두지 않는다 (방송 PC 부담) */}
        {glow > 0 && <TreeGlow progress={glow} visible={showLights} />}
        <canvas
          ref={canvasRef}
          width={Math.round(BOX.w * RES)}
          height={Math.round(BOX.h * RES)}
          className="absolute"
          style={{ left: BOX.x, top: BOX.y, width: BOX.w, height: BOX.h, opacity: showLights ? 1 : 0, transition: showLights ? 'opacity 1.4s ease 1.2s' : 'opacity 0.6s ease' }}
        />
      </div>
      {/* 글씨가 잘 보이게 위·왼쪽을 살짝 어둡게 */}
      <div className="absolute inset-x-0 top-0" style={{ height: 280, background: 'linear-gradient(180deg, rgba(6,5,16,0.55) 0%, rgba(6,5,16,0) 100%)' }} />
      <div
        className="absolute left-0 top-0"
        style={{
          width: 1040,
          height: TREE_H,
          background: 'linear-gradient(90deg, rgba(6,5,16,0.55) 0%, rgba(6,5,16,0.35) 70%, rgba(6,5,16,0) 100%)',
          opacity: dimLeft ? 1 : 0,
          transition: 'opacity 1.6s ease',
        }}
      />
      <div
        className="absolute inset-x-0"
        style={{
          top: 660,
          height: 420,
          background: 'linear-gradient(180deg, rgba(6,5,16,0) 0%, rgba(6,5,16,0.5) 45%, rgba(6,5,16,0.85) 100%)',
          opacity: dimLeft ? 0 : 1,
          transition: 'opacity 1.6s ease',
        }}
      />
    </div>
  );
}

export const TreeScene = memo(TreeSceneImpl);
