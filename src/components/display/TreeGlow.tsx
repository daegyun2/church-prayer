'use client';

// 기도의 나무 '줄기 빛' (2026-12-24 새 그림 세트)
// - 빛나는 그림(tree-night-glow.png)을 기본 그림 위에 조금씩 드러낸다. 자료는 scripts/tree-assets.mjs가 만든 두 장
//   tree-glow-layer.png: RGB = 빛나는 그림, A = 빛 마스크(빛나는 그림 − 기본 그림, 가장자리 부드럽게)
//   tree-glow-dist.png : 뿌리 끝(0) → 밑동 → 줄기 → 가지 끝(65535) 거리
// - 진행률 = 받은 기도 수 / tree_full_at (전구·왼쪽 위 숫자와 같은 기준, 1개부터). 거리가 짧은 곳부터 드러나고,
//   맨 앞 경계는 부드러운 그라데이션(SOFT) + 조금 더 밝게(FRONT)
// - 기도 1개가 늘 같은 양의 빛을 더한다: 거리 순서는 그대로 두고, 자리를 '거기까지의 빛의 양(0~1)'으로 바꿔 쓴다
// - 숫자가 바뀌면 다음 숫자가 올 때까지(3초) 일정한 속도로 따라간다 → 뭉텅이로 뛰지 않고 이어서 차오름
// - 성능: 정렬해 둔 픽셀 중 '이번에 바뀌는 구간'만 고치고, 바뀐 상자만 캔버스에 올린다. 그 밖의 때에는 아무것도 하지 않음

import { memo, useEffect, useRef } from 'react';
import { GLOW_BOX, TREE_GLOW_DIST, TREE_GLOW_LAYER } from '@/lib/display/treeLights';

const SOFT = 0.03; // 드러나는 경계의 부드러운 폭 (진행률 단위)
const FRONT = 0.05; // 맨 앞의 조금 더 밝은 띠
const FRONT_LIFT = 0.3; // 맨 앞 밝기 (흰빛 쪽으로 30%)
const FOLLOW_MS = 3000; // 접수 건수를 다시 읽는 간격(DisplayApp counts 3초)과 같게
/** 진행률 1에서 맨 끝 가지까지 완전히 켜지도록 경계 폭만큼 더 간다 */
const OVERSHOOT = 1 + SOFT + FRONT;
const STEP_MS = 83;

interface GlowData {
  /** 거리순으로 정렬한 픽셀 (상자 안 번호) */
  idx: Int32Array;
  /** 뿌리 끝부터 이 픽셀까지 쌓인 빛의 양 (0~1, idx 순서로 커짐) */
  at: Float32Array;
  rgb: Uint8Array; // idx 순서
  alpha: Uint8Array; // 마스크, idx 순서
  xs: Uint16Array;
  ys: Uint16Array;
}

function loadImageData(src: string, w: number, h: number): Promise<Uint8ClampedArray | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d', { willReadFrequently: true });
      if (!g) return resolve(null);
      g.drawImage(img, 0, 0);
      resolve(g.getImageData(0, 0, w, h).data);
    };
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

let dataPromise: Promise<GlowData | null> | null = null;
function loadGlow(): Promise<GlowData | null> {
  if (dataPromise) return dataPromise;
  const { w, h } = GLOW_BOX;
  dataPromise = Promise.all([loadImageData(TREE_GLOW_LAYER, w, h), loadImageData(TREE_GLOW_DIST, w, h)]).then(([L, D]) => {
    if (!L || !D) return null;
    const list: number[] = [];
    for (let i = 0; i < w * h; i++) if (L[i * 4 + 3] > 0 && D[i * 4 + 3] > 0) list.push(i);
    const d = (i: number) => ((D[i * 4] << 8) | D[i * 4 + 1]) / 65535;
    list.sort((a, b) => d(a) - d(b));
    const n = list.length;
    const out: GlowData = {
      idx: new Int32Array(n),
      at: new Float32Array(n),
      rgb: new Uint8Array(n * 3),
      alpha: new Uint8Array(n),
      xs: new Uint16Array(n),
      ys: new Uint16Array(n),
    };
    let total = 0;
    for (const i of list) total += L[i * 4 + 3];
    let sum = 0;
    for (let k = 0; k < n; k++) {
      const i = list[k];
      out.idx[k] = i;
      sum += L[i * 4 + 3];
      out.at[k] = sum / total;
      out.rgb[k * 3] = L[i * 4];
      out.rgb[k * 3 + 1] = L[i * 4 + 1];
      out.rgb[k * 3 + 2] = L[i * 4 + 2];
      out.alpha[k] = L[i * 4 + 3];
      out.xs[k] = i % w;
      out.ys[k] = Math.floor(i / w);
    }
    return out;
  });
  return dataPromise;
}

/** 정렬된 배열에서 v 이상이 처음 나오는 자리 */
function lowerBound(a: Float32Array, v: number): number {
  let lo = 0;
  let hi = a.length;
  while (lo < hi) {
    const mid = (lo + hi) >> 1;
    if (a[mid] < v) lo = mid + 1;
    else hi = mid;
  }
  return lo;
}

function TreeGlowImpl({ progress, visible }: { progress: number; visible: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const st = useRef({ cur: 0, painted: 0, from: 0, to: 0, start: 0, raf: 0, last: 0, data: null as GlowData | null });
  const kick = useRef<() => void>(() => {});

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const { w, h } = GLOW_BOX;
    const img = ctx.createImageData(w, h);
    const px = img.data;
    const s = st.current;

    /** 진행률 p로 다시 칠한다. 이전에 칠한 진행률과의 사이 구간만 */
    const paint = (p: number) => {
      const g = s.data;
      if (!g) return;
      const lo = Math.min(p, s.painted) - SOFT - FRONT - 0.001;
      const hi = Math.max(p, s.painted) + 0.001;
      const k0 = lowerBound(g.at, lo);
      const k1 = lowerBound(g.at, hi);
      let x0 = w, y0 = h, x1 = -1, y1 = -1;
      for (let k = k0; k < k1; k++) {
        const gap = p - g.at[k];
        const o = g.idx[k] * 4;
        if (gap <= 0) {
          px[o + 3] = 0;
        } else {
          const v = gap >= SOFT ? 1 : gap / SOFT;
          const f = gap < FRONT ? (1 - gap / FRONT) * FRONT_LIFT : 0;
          const r = g.rgb[k * 3], gg = g.rgb[k * 3 + 1], b = g.rgb[k * 3 + 2];
          px[o] = r + (255 - r) * f;
          px[o + 1] = gg + (255 - gg) * f;
          px[o + 2] = b + (255 - b) * f;
          px[o + 3] = g.alpha[k] * v;
        }
        const x = g.xs[k], y = g.ys[k];
        if (x < x0) x0 = x;
        if (x > x1) x1 = x;
        if (y < y0) y0 = y;
        if (y > y1) y1 = y;
      }
      if (x1 >= x0) ctx.putImageData(img, 0, 0, x0, y0, x1 - x0 + 1, y1 - y0 + 1);
      s.painted = p;
    };

    const tick = (now: number) => {
      const t = Math.min(1, (now - s.start) / FOLLOW_MS);
      if (now - s.last >= STEP_MS || t >= 1) {
        s.last = now;
        s.cur = s.from + (s.to - s.from) * Math.max(0, t);
        paint(s.cur);
      }
      s.raf = t < 1 ? requestAnimationFrame(tick) : 0;
    };
    kick.current = () => {
      if (!s.data) return;
      if (Math.abs(s.to - s.cur) < 0.00001) return;
      s.from = s.cur;
      s.start = performance.now();
      s.last = 0;
      if (!s.raf) s.raf = requestAnimationFrame(tick);
    };
    let alive = true;
    loadGlow().then((g) => {
      if (!alive || !g) return;
      s.data = g;
      kick.current();
    });
    return () => {
      alive = false;
      if (s.raf) cancelAnimationFrame(s.raf);
      s.raf = 0;
    };
  }, []);

  useEffect(() => {
    st.current.to = Math.max(0, Math.min(1, progress)) * OVERSHOOT;
    kick.current();
  }, [progress]);

  return (
    <canvas
      ref={canvasRef}
      width={GLOW_BOX.w}
      height={GLOW_BOX.h}
      className="absolute"
      style={{ left: GLOW_BOX.x, top: GLOW_BOX.y, width: GLOW_BOX.w, height: GLOW_BOX.h, opacity: visible ? 1 : 0, transition: visible ? 'opacity 1.4s ease 1.2s' : 'opacity 0.6s ease' }}
      aria-hidden="true"
    />
  );
}

export const TreeGlow = memo(TreeGlowImpl);

/** 받은 기도 수 → 줄기 빛 진행률. 1개부터 바로, fullAt개에서 나무 전체 */
export function glowProgress(received: number, fullAt: number): number {
  return Math.min(1, Math.max(0, received) / Math.max(1, fullAt));
}
