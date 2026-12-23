'use client';

// 기도의 나무 '줄기·가지 빛' (2026-12-24 목사님 피드백, 같은 날 뿌리·부드러운 시작으로 개편)
// - 잎 불빛(접수 즉시, 1건 = 1개)과 별개의 층. 기준은 LED에 실제로 '송출된' 기도 수
// - 진행률 = 송출 수 / tree_full_at (시작 기준 없음, 송출 1개부터)
//   뿌리 끝 → 밑동 → 줄기 → 가지 순서(측지 거리)로 번져 올라간다. 처음엔 뿌리 끝이 아주 희미하게, 진행할수록 범위와 밝기가 함께 오른다
//   번지는 맨 앞은 조금 더 밝고, 경계는 부드럽게(띠 SOFT만큼 서서히 드러남)
// - 지도: public/brand/tree-glow-map.png (무대 해상도로 상자만 잘라 둠, scripts/tree-glow-map.mjs로 생성 → 출력된 box를 MAP_BOX에)
//   뿌리는 화면에 따로 그리지 않는다. 언덕과 같은 어두운 색이라 원래 안 보이고, 빛이 지나갈 때만 드러남
// - 성능: 진행률이 바뀔 때만 다시 그린다(바뀌면 1.5초 동안 초당 12번 따라감). 평소에는 아무것도 하지 않음

import { memo, useEffect, useRef } from 'react';

const MAP_SRC = '/brand/tree-glow-map.png';
/** 지도 상자 (무대 px). scripts/tree-glow-map.mjs 실행 결과의 box */
const MAP_BOX = { x: 417, y: 219, w: 1077, h: 820 };
const SOFT = 0.035; // 앞쪽 경계가 서서히 드러나는 폭 (진행률 단위)
const FRONT = 0.06; // 맨 앞의 조금 더 밝은 띠
const EASE_MS = 1500;
const STEP_MS = 83;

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
      const { w, h } = MAP_BOX;
      const c = document.createElement('canvas');
      c.width = w;
      c.height = h;
      const g = c.getContext('2d', { willReadFrequently: true });
      if (!g) return resolve(null);
      g.drawImage(img, 0, 0);
      const d = g.getImageData(0, 0, w, h).data;
      let n = 0;
      for (let i = 0; i < w * h; i++) if (d[i * 4 + 3] > 0 && d[i * 4 + 2] > 0) n++;
      const idx = new Int32Array(n);
      const dist = new Float32Array(n);
      const weight = new Float32Array(n);
      let k = 0;
      for (let i = 0; i < w * h; i++) {
        const b = d[i * 4 + 2];
        if (!b || d[i * 4 + 3] === 0) continue;
        idx[k] = i;
        dist[k] = ((d[i * 4] << 8) | d[i * 4 + 1]) / 65535;
        weight[k] = b / 255;
        k++;
      }
      resolve({ idx, dist, weight });
    };
    img.onerror = () => resolve(null);
    img.src = MAP_SRC;
  });
  return mapPromise;
}

const smooth = (a: number, b: number, v: number) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

function TreeGlowImpl({ progress, visible }: { progress: number; visible: boolean }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const st = useRef({ cur: -1, from: 0, to: 0, start: 0, raf: 0, last: 0, map: null as GlowMap | null });
  /** 목표 진행률이 바뀌면 부르는 함수 (그리기 준비가 끝난 뒤 채워짐) */
  const kick = useRef<() => void>(() => {});

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const { w, h } = MAP_BOX;
    const tmp = document.createElement('canvas');
    tmp.width = w;
    tmp.height = h;
    const tctx = tmp.getContext('2d');
    if (!ctx || !tctx) return;
    const out = tctx.createImageData(w, h);
    const px = out.data;
    const s = st.current;

    const paint = (p: number) => {
      const m = s.map;
      if (!m) return;
      px.fill(0);
      // 전체 밝기: 처음엔 아주 희미하게, 진행할수록 밝아짐
      const level = 0.18 + 0.82 * smooth(0, 0.45, p);
      if (p > 0) {
        for (let k = 0; k < m.idx.length; k++) {
          const gap = p - m.dist[k];
          if (gap <= 0) continue;
          const v = gap >= SOFT ? 1 : gap / SOFT;
          const front = gap < FRONT ? 1 - gap / FRONT : 0;
          const a = Math.min(1, m.weight[k] * v * level * (0.6 + 0.5 * front));
          const o = m.idx[k] * 4;
          px[o] = 255;
          px[o + 1] = 196 + 40 * front;
          px[o + 2] = 110 + 60 * front;
          px[o + 3] = a * 255;
        }
      }
      tctx.putImageData(out, 0, 0);
      ctx.clearRect(0, 0, w, h);
      if (p > 0) {
        // 은은한 발광(번짐) + 또렷한 윤곽
        ctx.globalCompositeOperation = 'lighter';
        ctx.filter = 'blur(4px)';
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
      if (s.cur < 0) s.cur = 0; // 처음에도 0에서부터 부드럽게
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
    st.current.to = Math.max(0, Math.min(1, progress));
    kick.current();
  }, [progress]);

  return (
    <canvas
      ref={canvasRef}
      width={MAP_BOX.w}
      height={MAP_BOX.h}
      className="absolute"
      style={{ left: MAP_BOX.x, top: MAP_BOX.y, width: MAP_BOX.w, height: MAP_BOX.h, opacity: visible ? 1 : 0, transition: visible ? 'opacity 1.4s ease 1.2s' : 'opacity 0.6s ease' }}
      aria-hidden="true"
    />
  );
}

export const TreeGlow = memo(TreeGlowImpl);

/** 송출된 기도 수 → 줄기 빛 진행률. 송출 1개부터 바로, fullAt개에서 나무 전체 (2026-12-24: 시작 기준 없앰) */
export function glowProgress(displayed: number, fullAt: number): number {
  return Math.min(1, Math.max(0, displayed) / Math.max(1, fullAt));
}
