'use client';

// 기도의 나무 배경 (모든 LED 모드 공용) — 2026-12-24 새 그림 세트
// 층 (아래부터)
//   1. 기본 그림 tree-base.jpg (무대 크기로 한 번만 불러옴)
//   2. 줄기 빛: 빛나는 그림을 받은 기도 수만큼 드러냄 (TreeGlow, 바뀔 때만 다시 그림)
//   3. 잎 전구: 기도 1건 = 전구 1개 (접수 즉시, 숨김·삭제되면 빠짐), tree-light-points.json 순서대로
//      · p(그림 속 전구): 전구 그림에서 그 자리의 작은 원만 드러냄 (tree-bulbs-atlas.png 조각, 픽셀 자리 그대로)
//      · c(추가 자리): 그림 속 전구와 비슷하게 코드로 그림 (따뜻한 흰색, 선명한 중심, 아주 작은 번짐)
//      · 3개 중 1개는 짧게 반짝임, 최근 5개는 조금 더 밝게, 새 기도는 밑동에서 빛이 떠올라 제자리에 앉음
//   전구는 캔버스 두 장: '고정' 층(대부분의 전구, 켜진 수가 바뀔 때만 다시 그림) + '움직임' 층(반짝임·최근 5개·떠오르기)
//   움직임 층도 쉴 때는 반짝임 상태가 바뀌는 순간에만 다시 그림
// 화면마다 그림 전체를 옮기고 줄인다(view). 그림 밖으로 드러나는 곳은 그림 가장자리 색으로 잇는다

import { memo, useEffect, useRef } from 'react';
import { TreeGlow } from '@/components/display/TreeGlow';
import {
  ATLAS_COLS,
  BULB_CELL,
  LIGHTS,
  SKY_FILL,
  SKY_FILL_RIGHT,
  SKY_TOP,
  STARS,
  TREE_BULB_ATLAS,
  TREE_H,
  TREE_IMAGE,
  TREE_W,
  TRUNK_BASE,
  type LightPoint,
  type TreeView,
} from '@/lib/display/treeLights';

// 전구 캔버스는 전구 자리 + 밑동(떠오르는 빛 출발점) 범위만
const PAD = 24;
const BOX = (() => {
  let x0 = TRUNK_BASE.x, y0 = TRUNK_BASE.y, x1 = TRUNK_BASE.x, y1 = TRUNK_BASE.y;
  for (const l of LIGHTS) {
    x0 = Math.min(x0, l.x);
    y0 = Math.min(y0, l.y);
    x1 = Math.max(x1, l.x);
    y1 = Math.max(y1, l.y);
  }
  x0 = Math.max(0, Math.floor(x0 - PAD));
  y0 = Math.max(0, Math.floor(y0 - PAD));
  x1 = Math.min(TREE_W, Math.ceil(x1 + PAD));
  y1 = Math.min(TREE_H, Math.ceil(y1 + PAD));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
})();

const FPS = 30; // 떠오르기·톡 켜지기 연출 중
const IDLE_FPS = 15; // 반짝임만 있을 때 (상태가 바뀔 때만 실제로 그림)
const FRESH = 5; // 최근 몇 개를 조금 더 밝게
const POP_MS = 900;
const RISE_MS = 3200;
const MAX_RISING = 8; // 한꺼번에 떠오르는 빛 수 (넘치면 바로 제자리에서 켜짐)
const FLASH_S = 0.35; // 반짝임 길이(초)
const CODE_SPRITE = 32; // 코드 전구 그림: 중심 반지름 8px 기준

type Riser = { index: number; start: number };

/** 코드로 그리는 전구 (c): 선명한 따뜻한 흰 중심 + 아주 작은 번짐. 중심 반지름 8px로 그려 두고 r에 맞춰 줄임 */
function makeCodeBulb(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = CODE_SPRITE;
  const g = c.getContext('2d')!;
  const m = CODE_SPRITE / 2;
  const halo = g.createRadialGradient(m, m, 6, m, m, m);
  halo.addColorStop(0, 'rgba(255,214,140,0.42)');
  halo.addColorStop(0.45, 'rgba(255,204,120,0.12)');
  halo.addColorStop(1, 'rgba(255,200,110,0)');
  g.fillStyle = halo;
  g.fillRect(0, 0, CODE_SPRITE, CODE_SPRITE);
  const core = g.createRadialGradient(m, m, 0, m, m, 8);
  core.addColorStop(0, '#FFFDF4');
  core.addColorStop(0.55, '#FFF1CF');
  core.addColorStop(0.85, '#FFD995');
  core.addColorStop(1, 'rgba(255,210,140,0)');
  g.fillStyle = core;
  g.beginPath();
  g.arc(m, m, 8, 0, Math.PI * 2);
  g.fill();
  return c;
}

/** 반짝임·최근 전구에 얹는 옅은 빛 (lighter로 더함) */
function makeFlare(): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = c.height = 64;
  const g = c.getContext('2d')!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, 'rgba(255,246,220,0.9)');
  grad.addColorStop(0.25, 'rgba(255,220,150,0.35)');
  grad.addColorStop(1, 'rgba(255,200,110,0)');
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}

const easeInOut = (t: number) => (t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2);
const easeOutBack = (t: number) => 1 + 2.2 * Math.pow(t - 1, 3) + 1.2 * Math.pow(t - 1, 2);

function bezier(p0: number, p1: number, p2: number, p3: number, t: number) {
  const u = 1 - t;
  return u * u * u * p0 + 3 * u * u * t * p1 + 3 * u * t * t * p2 + t * t * t * p3;
}

const flashing = (L: LightPoint, t: number) => ((t / L.d + L.ph) % 1) * L.d < FLASH_S;

function TreeSceneImpl({
  view,
  glow = 0,
  lit,
  fullAt,
  showLights,
  dimLeft,
}: {
  /** 화면별 그림 위치·크기 (TREE_VIEWS) */
  view: TreeView;
  /** 줄기 빛 진행률 0~1 (받은 기도 수 / tree_full_at) */
  glow?: number;
  /** 켜진 전구 수 (접수된 기도 수) */
  lit: number;
  /** 이 수에서 후광이 가장 밝음 */
  fullAt: number;
  /** 접속 안내에서는 빛 없이 그림만 */
  showLights: boolean;
  /** 왼쪽 글씨 영역을 어둡게 (실시간) */
  dimLeft: boolean;
}) {
  const staticRef = useRef<HTMLCanvasElement>(null);
  const liveRef = useRef<HTMLCanvasElement>(null);
  const state = useRef({ lit: 0, target: Math.min(lit, LIGHTS.length), born: new Map<number, number>(), risers: [] as Riser[], first: true, settleUntil: 0, dirty: true });

  // 켜진 수 변화 → 새 전구는 밑동에서 떠오르게, 줄어든 전구는 바로 끔
  useEffect(() => {
    const s = state.current;
    const target = Math.min(Math.max(0, lit), LIGHTS.length);
    const now = performance.now();
    if (s.first) {
      // 처음 그릴 때는 떠오르는 연출 없이 바로
      s.first = false;
      s.lit = target;
      s.target = target;
      s.dirty = true;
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
    s.settleUntil = now + 2000;
    s.dirty = true;
  }, [lit, showLights]);

  useEffect(() => {
    const sc = staticRef.current;
    const lc = liveRef.current;
    if (!sc || !lc) return;
    const sctx = sc.getContext('2d');
    const lctx = lc.getContext('2d');
    if (!sctx || !lctx) return;
    const codeBulb = makeCodeBulb();
    const flare = makeFlare();
    const atlas = new Image();
    let atlasReady = false;
    const s = state.current;

    /** 전구 하나 (scale: 크기 배율, 떠오르기·톡 켜지기용) */
    const drawBulb = (ctx: CanvasRenderingContext2D, L: LightPoint, x: number, y: number, scale = 1) => {
      if (L.painted && atlasReady && scale === 1 && x === L.x && y === L.y) {
        // 그림 속 전구: 픽셀 자리 그대로 (scripts/tree-assets.mjs와 같은 정수 자리)
        const ax = (L.cell % ATLAS_COLS) * BULB_CELL;
        const ay = Math.floor(L.cell / ATLAS_COLS) * BULB_CELL;
        ctx.drawImage(atlas, ax, ay, BULB_CELL, BULB_CELL, Math.floor(L.x) - BULB_CELL / 2 - BOX.x, Math.floor(L.y) - BULB_CELL / 2 - BOX.y, BULB_CELL, BULB_CELL);
        return;
      }
      const d = CODE_SPRITE * ((Math.max(1.6, L.r) * scale) / 8);
      ctx.drawImage(codeBulb, x - d / 2 - BOX.x, y - d / 2 - BOX.y, d, d);
    };
    const drawFlare = (ctx: CanvasRenderingContext2D, L: LightPoint, k: number) => {
      const d = Math.max(9, L.r * 4.5);
      ctx.globalCompositeOperation = 'lighter';
      ctx.globalAlpha = k;
      ctx.drawImage(flare, L.x - d / 2 - BOX.x, L.y - d / 2 - BOX.y, d, d);
      ctx.globalAlpha = 1;
      ctx.globalCompositeOperation = 'source-over';
    };

    /** 고정 층: 반짝이지 않고, 최근 5개도 아니고, 연출 중도 아닌 전구 */
    const inMotion = (i: number, n: number, rising: Set<number>) => LIGHTS[i].tw || i >= n - FRESH || rising.has(i) || s.born.has(i);
    let staticKey = '';
    const drawStatic = (rising: Set<number>) => {
      const n = s.lit;
      const key = `${n}|${atlasReady}|${s.born.size}|${rising.size}`;
      if (key === staticKey && !s.dirty) return;
      staticKey = key;
      s.dirty = false;
      sctx.clearRect(0, 0, BOX.w, BOX.h);
      for (let i = 0; i < n; i++) if (!inMotion(i, n, rising)) drawBulb(sctx, LIGHTS[i], LIGHTS[i].x, LIGHTS[i].y);
    };

    let raf = 0;
    let last = 0;
    let lastKey = '';
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const busy = s.risers.length > 0 || s.born.size > 0 || now < s.settleUntil;
      if (now - last < 1000 / (busy ? FPS : IDLE_FPS) - 2) return;
      last = now;
      const t = now / 1000;
      const n = s.lit;
      const rising = new Set(s.risers.map((r) => r.index));
      drawStatic(rising);
      if (!busy) {
        // 쉴 때: 반짝이는 전구 목록이 바뀐 경우에만 다시 그림
        let key = `${n}`;
        for (let i = 0; i < n; i += 3) if (LIGHTS[i].tw && flashing(LIGHTS[i], t)) key += `,${i}`;
        if (key === lastKey) return;
        lastKey = key;
      } else lastKey = '';

      lctx.clearRect(0, 0, BOX.w, BOX.h);
      for (let i = 0; i < n; i++) {
        if (!inMotion(i, n, rising) || rising.has(i)) continue;
        const L = LIGHTS[i];
        const born = s.born.get(i);
        if (born !== undefined) {
          const p = (now - born) / POP_MS;
          if (p < 0) continue;
          if (p >= 1) {
            s.born.delete(i);
            s.dirty = true;
          } else {
            lctx.globalAlpha = Math.min(1, p * 2.5);
            drawBulb(lctx, L, L.x, L.y, 0.4 + 0.6 * easeOutBack(p));
            lctx.globalAlpha = 1;
            drawFlare(lctx, L, 0.6 * (1 - p));
            continue;
          }
        }
        drawBulb(lctx, L, L.x, L.y);
        if (i >= n - FRESH) drawFlare(lctx, L, 0.5); // 최근 5개: 조금 더 밝게
        else if (L.tw && flashing(L, t)) drawFlare(lctx, L, 0.75); // 짧게 반짝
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
          lctx.globalAlpha = p < 0.1 ? p / 0.1 : 1;
          const fake = { ...L, x, y };
          drawFlare(lctx, fake, 0.8);
          lctx.globalAlpha = p < 0.1 ? p / 0.1 : 1;
          drawBulb(lctx, fake, x, y, 1.3);
          lctx.globalAlpha = 1;
        }
        s.risers = keep;
      }
    };
    atlas.onload = () => {
      atlasReady = true;
      s.dirty = true;
    };
    atlas.src = TREE_BULB_ATLAS;
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, []);

  const f = Math.min(1, Math.max(0, lit) / Math.max(1, fullAt));
  const lightsStyle = { left: BOX.x, top: BOX.y, width: BOX.w, height: BOX.h, opacity: showLights ? 1 : 0, transition: showLights ? 'opacity 1.4s ease 1.2s' : 'opacity 0.6s ease' };
  return (
    <div className="absolute inset-0 overflow-hidden" style={{ background: SKY_TOP }} aria-hidden="true">
      <div
        className="led-tree-layer absolute left-0 top-0"
        style={{ width: TREE_W, height: TREE_H, transformOrigin: '0 0', transform: `translate(${view.x}px, ${view.y}px) scale(${view.s})` }}
      >
        {/* 그림을 옮기거나 줄일 때 드러나는 왼쪽·오른쪽·위를 그림 가장자리 색으로 잇는다 (그림과 함께 움직임) */}
        <div className="absolute" style={{ left: -2400, top: 0, width: 2402, height: TREE_H, background: SKY_FILL }} />
        <div className="absolute" style={{ left: TREE_W - 2, top: 0, width: 2400, height: TREE_H, background: SKY_FILL_RIGHT }} />
        <div className="absolute" style={{ left: -2400, top: -1400, width: TREE_W + 4800, height: 1402, background: `linear-gradient(180deg, #0A0B1A 0%, ${SKY_TOP} 100%)` }} />
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={TREE_IMAGE} alt="" width={TREE_W} height={TREE_H} className="absolute left-0 top-0" style={{ width: TREE_W, height: TREE_H }} />
        {STARS.map((st, i) => (
          <span
            key={i}
            className="led-twinkle absolute rounded-full bg-white"
            style={{ left: st.x, top: st.y, width: st.r, height: st.r, opacity: st.o, animationDuration: `${st.d}s`, animationDelay: `${st.dl}s` }}
          />
        ))}
        {/* 나무 뒤 후광: 전구가 많을수록 조금 밝게 (그림의 빛을 해치지 않게 약하게) */}
        <div
          className="absolute rounded-full"
          style={{
            left: 220,
            top: 120,
            width: 1500,
            height: 760,
            background: 'radial-gradient(ellipse at 50% 50%, rgba(255,198,112,0.18) 0%, rgba(255,186,96,0.07) 40%, rgba(255,186,96,0) 68%)',
            opacity: showLights ? 0.15 + 0.85 * f : 0,
            transition: 'opacity 2s ease',
          }}
        />
        {/* 줄기 빛 (빛이 없을 때는 캔버스 자체를 두지 않는다) */}
        {glow > 0 && <TreeGlow progress={glow} visible={showLights} />}
        <canvas ref={staticRef} width={BOX.w} height={BOX.h} className="absolute" style={lightsStyle} />
        <canvas ref={liveRef} width={BOX.w} height={BOX.h} className="absolute" style={lightsStyle} />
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
      {/* 접속 안내·마무리: 아래 글씨가 잘 보이게 아래쪽을 살짝 어둡게 */}
      <div
        className="absolute inset-x-0"
        style={{
          top: 700,
          height: 380,
          background: 'linear-gradient(180deg, rgba(6,5,16,0) 0%, rgba(6,5,16,0.35) 55%, rgba(6,5,16,0.6) 100%)',
          opacity: dimLeft ? 0 : 1,
          transition: 'opacity 1.6s ease',
        }}
      />
    </div>
  );
}

export const TreeScene = memo(TreeSceneImpl);
