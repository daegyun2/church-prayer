// 응원 리본이 지나는 길 (2026-12-24)
// 화면 아래 가까운 곳(크게) → 나무 앞 → 줄기 뒤 → 다시 줄기 앞 → 멀어지며 하늘(작게)
// 리본은 세로로 선 띠라서, 길 위의 점마다 (화면 x, y, 배율)만 있으면 세로 조각으로 그릴 수 있다.
// 앞면은 언제나 글이 바로 읽히는 쪽이고, 줄기 뒤를 돌아갈 때는 뒷면(글 없음)이 보인다.

import { TREE_VIEWS } from '@/lib/display/treeLights';

const V = TREE_VIEWS.live;
const sx = (x: number) => V.x + x * V.s;
const sy = (y: number) => V.y + y * V.s;

/** 줄기 윤곽 (그림 px, tree-night.png에서 잰 값) → 실시간 화면 무대 px */
export const TRUNK_OUTLINE: [number, number][] = (
  [
    [893, 700], [901, 720], [922, 740], [936, 760], [941, 780], [942, 820], [936, 840], [925, 860], [880, 885],
    [1110, 885], [1039, 860], [1027, 840], [1026, 820], [1022, 780], [1026, 760], [1041, 740], [1063, 720], [1090, 700],
  ] as [number, number][]
).map(([x, y]) => [sx(x), sy(y)]);

const AXIS_X = sx(982); // 줄기 가운데
const FOCAL = 1400;

/** 길의 기준점: 줄기 축을 도는 각도(도, 0=바로 앞, 180=바로 뒤), 반지름, 화면 높이, 기본 크기 */
type Key = { a: number; r: number; y: number; b: number };
const WRAP: Key[] = [
  { a: -100, r: 640, y: 1046, b: 1.05 },
  { a: -50, r: 520, y: 1030, b: 1.02 },
  { a: 0, r: 430, y: 1012, b: 0.98 },
  { a: 50, r: 390, y: 992, b: 0.95 },
  { a: 100, r: 330, y: 945, b: 0.9 },
  { a: 140, r: 260, y: 900, b: 0.86 },
  { a: 180, r: 210, y: 868, b: 0.83 },
  { a: 220, r: 205, y: 845, b: 0.8 },
  { a: 260, r: 215, y: 815, b: 0.78 },
  { a: 310, r: 215, y: 768, b: 0.75 },
  { a: 360, r: 200, y: 705, b: 0.7 },
];
/** 왼쪽에서 들어오는 길을 WRAP 점마다 이만큼 위로: 앞을 지날 때는 넉넉히, 줄기 뒤에서는 줄기 높이 안에 남게 */
const UPPER_LIFT = [112, 112, 110, 106, 88, 52, 32, 32, 45, 65, 75];
/** 하늘로 멀어지는 끝 구간: 축에서 떨어진 거리, 높이, 기본 크기 */
const SKY: { d: number; y: number; b: number }[] = [
  { d: 140, y: 635, b: 0.63 },
  { d: 250, y: 545, b: 0.54 },
  { d: 340, y: 440, b: 0.44 },
  { d: 410, y: 330, b: 0.34 },
  { d: 460, y: 225, b: 0.26 },
];

export interface RibbonPath {
  /** 앞면에서 글이 흐르는 방향: -1이면 왼쪽으로(첫 글자가 앞), 1이면 오른쪽으로(끝 글자가 앞) */
  dir: 1 | -1;
  /** 전체 길이 (리본 글 그림의 px 단위) */
  length: number;
  /** STEP 간격으로 잰 점 */
  x: Float32Array;
  y: Float32Array;
  k: Float32Array;
}
export const PATH_STEP = 4;

function catmull(p0: number, p1: number, p2: number, p3: number, t: number) {
  const t2 = t * t;
  return 0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t2 + (3 * p1 - p0 - 3 * p2 + p3) * t2 * t);
}

function buildPath(dir: 1 | -1, lift: number[] | null): RibbonPath {
  // dir=-1: 오른쪽 아래에서 들어와 왼쪽으로. dir=1은 좌우 반대
  const pts = WRAP.map((w, i) => {
    const a = (w.a * Math.PI) / 180;
    return { x: dir * w.r * Math.sin(a), y: w.y - (lift ? lift[i] : 0), z: -w.r * Math.cos(a), b: w.b };
  });
  for (const [n, s] of SKY.entries()) pts.push({ x: dir * s.d * (dir === 1 ? 0.55 : 1), y: s.y, z: -200 + (n + 1) * 60, b: s.b });

  const xs: number[] = [], ys: number[] = [], ks: number[] = [], us: number[] = [];
  let prev: { x: number; y: number; z: number; b: number } | null = null;
  let u = 0;
  const at = (i: number) => pts[Math.max(0, Math.min(pts.length - 1, i))];
  for (let i = 0; i < pts.length - 1; i++) {
    for (let j = 0; j < 60; j++) {
      const t = j / 60;
      const f = (k: 'x' | 'y' | 'z' | 'b') => catmull(at(i - 1)[k], at(i)[k], at(i + 1)[k], at(i + 2)[k], t);
      const c = { x: f('x'), y: f('y'), z: f('z'), b: f('b') };
      if (prev) u += Math.hypot(c.x - prev.x, c.y - prev.y, c.z - prev.z) / c.b;
      prev = c;
      const p = FOCAL / (FOCAL + c.z);
      xs.push(AXIS_X + c.x * p);
      ys.push(c.y);
      ks.push(c.b * p);
      us.push(u);
    }
  }
  const n = Math.floor(u / PATH_STEP) + 1;
  const out: RibbonPath = { dir, length: u, x: new Float32Array(n), y: new Float32Array(n), k: new Float32Array(n) };
  let q = 0;
  for (let i = 0; i < n; i++) {
    const target = i * PATH_STEP;
    while (q < us.length - 2 && us[q + 1] < target) q++;
    const t = Math.min(1, Math.max(0, (target - us[q]) / Math.max(1e-6, us[q + 1] - us[q])));
    out.x[i] = xs[q] + (xs[q + 1] - xs[q]) * t;
    out.y[i] = ys[q] + (ys[q + 1] - ys[q]) * t;
    out.k[i] = ks[q] + (ks[q + 1] - ks[q]) * t;
  }
  return out;
}

/** 두 길: 오른쪽에서 들어오는 길(아래)과 왼쪽에서 들어오는 길(조금 위). 높이를 달리해 앞에서 마주쳐도 글이 겹치지 않게 */
export const RIBBON_PATHS: RibbonPath[] = [buildPath(-1, null), buildPath(1, UPPER_LIFT)];
