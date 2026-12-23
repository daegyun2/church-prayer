'use client';

// 기도의 나무 '줄기·가지 빛' (2026-12-24 목사님 피드백)
// - 잎 불빛(접수 즉시, 1건 = 1개)과 별개의 층. 기준은 LED에 실제로 '송출된' 기도 수
// - progress 0~1: 밑동에서부터 나무 안쪽을 따라간 거리(측지 거리)가 짧은 곳부터 금빛 윤곽·은은한 발광
//   빛이 번지는 맨 앞은 조금 더 밝게. 줄기·굵은 가지 위주(잎 덩어리는 약하게)는 지도를 만들 때 정해 둠
// - 지도: public/brand/tree-glow-map.png (960×540, scripts/tree-glow-map.mjs로 생성)
// - 성능: 진행률이 바뀔 때만 다시 그린다(바뀌면 2.5초 동안 부드럽게 따라가며 초당 15번). 평소에는 아무것도 하지 않음

import { memo, useEffect, useRef } from 'react';
import { TREE_W } from '@/lib/display/treeLights';

const MAP_SRC = '/brand/tree-glow-map.png';
const MW = 960;
const MH = 540;
// 캔버스는 빛이 있는 곳(지도 x 214~730, y 114~434)에 번짐 여백만 더한 상자만큼만 (화면 전체의 35%). 방송 PC가 매 화면 합성하는 넓이를 줄인다
const BX = 204;
const BY = 104;
const BW = 536;
const BH = 340;
const SCALE = TREE_W / MW; // 지도 1px = 무대 2px
const FRONT = 0.045; // 번지는 맨 앞 띠 (진행률 단위)
const EASE_MS = 2500;
const STEP_MS = 66;

interface GlowMap {
  idx: Int32Array;
  dist: Float32Array;
  weight: Float32Array;
}

let mapPromise: Promise<GlowMap | null> | null = null;
function loadMap(): Promise<GlowMap | null> {
  if (mapPromise) return mapPromise;
  mapPromise = new Promise((resolve) => {
    const img = new Image();
    img.onload = () => {
      const c = document.createElement('canvas');
      c.width = MW;
      c.height = MH;
      const g = c.getContext('2d', { willReadFrequently: true });
      if (!g) return resolve(null);
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, MW, MH).data;
      let n = 0;
      for (let i = 0; i < MW * MH; i++) if (d[i * 4 + 2] > 0) n++;
      const idx = new Int32Array(n);
      const dist = new Float32Array(n);
      const weight = new Float32Array(n);
      let k = 0;
      for (let i = 0; i < MW * MH; i++) {
        const b = d[i * 4 + 2];
        if (!b) continue;
        const x = (i % MW) - BX;
        const y = Math.floor(i / MW) - BY;
        if (x < 0 || y < 0 || x >= BW || y >= BH) continue;
        idx[k] = y * BW + x;
        dist[k] = ((d[i * 4] << 8) | d[i * 4 + 1]) / 65535;
        weight[k] = b / 255;
        k++;
      }
      resolve({ idx: idx.subarray(0, k), dist: dist.subarray(0, k), weight: weight.subarray(0, k) });
    };
    img.onerror = () => resolve(null);
    img.src = MAP_SRC;
  });
  return mapPromise;
}

function TreeGlowImpl({ progress, visible }: { progress: number; visible: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const st = useRef({ cur: -1, from: 0, to: 0, start: 0, raf: 0, last: 0, map: null as GlowMap | null });
  /** 목표 진행률이 바뀌면 부르는 함수 (그리기 준비가 끝난 뒤 채워짐) */
  const kick = useRef<() => void>(() => {});

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const tmp = document.createElement('canvas');
    tmp.width = BW;
    tmp.height = BH;
    const tctx = tmp.getContext('2d');
    if (!ctx || !tctx) return;
    const out = tctx.createImageData(BW, BH);
    const px = out.data;
    const s = st.current;

    const paint = (p: number) => {
      const m = s.map;
      if (!m) return;
      px.fill(0);
      if (p > 0) {
        for (let k = 0; k < m.idx.length; k++) {
          const d = m.dist[k];
          if (d > p) continue;
          const front = Math.max(0, 1 - (p - d) / FRONT);
          const a = Math.min(1, m.weight[k] * (0.55 + 0.45 * front));
          const o = m.idx[k] * 4;
          px[o] = 255;
          px[o + 1] = 196 + 40 * front;
          px[o + 2] = 110 + 60 * front;
          px[o + 3] = a * 255;
        }
      }
      tctx.putImageData(out, 0, 0);
      ctx.clearRect(0, 0, BW, BH);
      if (p > 0) {
        // 은은한 발광(번짐) + 또렷한 윤곽
        ctx.globalCompositeOperation = 'lighter';
        ctx.filter = 'blur(3px)';
        ctx.drawImage(tmp, 0, 0);
        ctx.filter = 'none';
        ctx.globalCompositeOperation = 'source-over';
        ctx.drawImage(tmp, 0, 0);
      }
      s.cur = p;
    };

    const tick = (now: number) => {
      const t = Math.min(1, (now - s.start) / EASE_MS);
      if (now - s.last >= STEP_MS || t >= 1) {
        s.last = now;
        const e = 1 - Math.pow(1 - t, 3);
        paint(s.from + (s.to - s.from) * e);
      }
      s.raf = t < 1 ? requestAnimationFrame(tick) : 0;
    };
    kick.current = () => {
      if (!s.map) return;
      if (s.cur < 0) {
        // 처음에는 연출 없이 바로
        paint(s.to);
        return;
      }
      if (Math.abs(s.to - s.cur) < 0.0005) return;
      s.from = s.cur;
      s.start = performance.now();
      s.last = 0;
      if (!s.raf) s.raf = requestAnimationFrame(tick);
    };
    let alive = true;
    loadMap().then((m) => {
      if (!alive || !m) return;
      s.map = m;
      kick.current();
    });
    return () => {
      alive = false;
      if (s.raf) cancelAnimationFrame(s.raf);
      s.raf = 0;
    };
  }, []);

  useEffect(() => {
    const s = st.current;
    s.to = Math.max(0, Math.min(1, progress));
    kick.current();
  }, [progress]);

  return (
    <canvas
      ref={canvasRef}
      width={BW}
      height={BH}
      className="absolute"
      style={{ left: BX * SCALE, top: BY * SCALE, width: BW * SCALE, height: BH * SCALE, opacity: visible ? 1 : 0, transition: visible ? 'opacity 1.4s ease 1.2s' : 'opacity 0.6s ease' }}
      aria-hidden="true"
    />
  );
}

export const TreeGlow = memo(TreeGlowImpl);

/** 송출된 기도 수 → 줄기 빛 진행률. start개에서 밑동이 켜지기 시작해 fullAt개에서 나무 전체 */
export function glowProgress(displayed: number, start: number, fullAt: number): number {
  if (displayed < start) return 0;
  const span = Math.max(1, fullAt - start);
  return Math.min(1, 0.04 + 0.96 * ((displayed - start) / span));
}
