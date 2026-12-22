// 기도의 나무 모양 (LED·기도카드 이미지 공용). 매번 같은 모양이 나오도록 고정 시드 난수로 만든다.
// 줄기 → 굵은 가지 3개 → 주 가지 6개(0~5, 왼쪽부터) → 잔가지.
// 불빛 자리: 주 가지마다 200개 (가지 바깥쪽 잔가지에 많이). 기도 1건 = 불빛 1개,
// branchEvery(기본 50)개씩 가지 하나를 채운다 → 50개가 차면 그 가지 전체가 빛난다.

export const TREE_VIEW = 1000; // viewBox 0 0 1000 1000, 땅(줄기 밑동)은 y=1000
export const MAIN_BRANCHES = 6;
/** 가지를 채우는 순서: 가운데 → 바깥 (한쪽으로 쏠려 보이지 않게) */
const FILL_ORDER = [2, 3, 1, 4, 0, 5];
const POINTS_PER_BRANCH = 200;

export interface Segment {
  x1: number;
  y1: number;
  x2: number;
  y2: number;
  w: number; // 굵기
  branch: number; // -1 = 줄기·굵은 가지, 0~5 = 주 가지
  depth: number;
}

export interface TreeGeometry {
  segments: Segment[];
  /** branch별 [depth별 path d] — 같은 굵기끼리 묶어 SVG 요소 수를 줄인다 */
  paths: { branch: number; w: number; d: string }[];
  points: { x: number; y: number }[][]; // [branch][i]
}

function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const DEG = Math.PI / 180;

let cached: TreeGeometry | null = null;

export function treeGeometry(): TreeGeometry {
  if (cached) return cached;
  const rand = rng(20261231);
  const segments: Segment[] = [];

  const add = (x: number, y: number, angle: number, len: number, w: number, branch: number, depth: number) => {
    const x2 = x + Math.sin(angle) * len;
    const y2 = y - Math.cos(angle) * len;
    segments.push({ x1: x, y1: y, x2, y2, w, branch, depth });
    return { x: x2, y: y2 };
  };

  // 잔가지: 2갈래(가끔 3갈래), 위로 갈수록 짧고 가늘게. 바깥으로 퍼지며 둥근 우산 모양이 되도록 각도를 바깥쪽으로 살짝 기울인다
  const grow = (x: number, y: number, angle: number, len: number, w: number, branch: number, depth: number) => {
    const end = add(x, y, angle, len, w, branch, depth);
    if (depth >= 7 || len < 14) return;
    const n = rand() < 0.3 && depth < 6 ? 3 : 2;
    const spread = (20 + rand() * 16) * DEG;
    for (let i = 0; i < n; i++) {
      const offset = n === 2 ? (i === 0 ? -spread : spread) : (i - 1) * spread;
      // 수평 쪽으로 너무 처지지 않게 (우산형 수관)
      let a = angle + offset + (rand() - 0.5) * 10 * DEG;
      a = Math.max(-100 * DEG, Math.min(100 * DEG, a));
      grow(end.x, end.y, a, len * (0.72 + rand() * 0.12), Math.max(1.2, w * 0.68), branch, depth + 1);
    }
  };

  // 줄기 (살짝 휜 두 마디)
  const t1 = add(500, 1000, -2 * DEG, 190, 30, -1, 0);
  const t2 = add(t1.x, t1.y, 3 * DEG, 120, 24, -1, 0);
  // 굵은 가지 3개 → 각각 2개의 주 가지
  const primaries = [-38, -4, 34];
  let branchId = 0;
  primaries.forEach((deg, pi) => {
    const p = add(t2.x, t2.y, deg * DEG + (rand() - 0.5) * 6 * DEG, pi === 1 ? 110 : 125, 17, -1, 1);
    const pair = pi === 1 ? [-22, 18] : [-20, 20];
    pair.forEach((d) => {
      grow(p.x, p.y, (deg + d) * DEG, 105 + rand() * 20, 11, branchId, 2);
      branchId += 1;
    });
  });

  // 같은 (branch, 굵기 반올림)끼리 path 하나로
  const groups = new Map<string, { branch: number; w: number; d: string }>();
  for (const s of segments) {
    const w = Math.round(s.w * 2) / 2;
    const key = `${s.branch}:${w}`;
    const g = groups.get(key) ?? { branch: s.branch, w, d: '' };
    g.d += `M${s.x1.toFixed(1)} ${s.y1.toFixed(1)}L${s.x2.toFixed(1)} ${s.y2.toFixed(1)}`;
    groups.set(key, g);
  }
  const paths = Array.from(groups.values()).sort((a, b) => b.w - a.w);

  // 불빛 자리: 바깥 잔가지(깊이 4 이상) 위의 점. 가지별 200개, 섞어서 가지 전체에 고르게 켜지도록
  const points: { x: number; y: number }[][] = [];
  for (let b = 0; b < MAIN_BRANCHES; b++) {
    const outer = segments.filter((s) => s.branch === b && s.depth >= 4);
    const list: { x: number; y: number }[] = [];
    for (let i = 0; i < POINTS_PER_BRANCH; i++) {
      const s = outer[Math.floor(rand() * outer.length)];
      const t = 0.35 + rand() * 0.65;
      list.push({ x: s.x1 + (s.x2 - s.x1) * t + (rand() - 0.5) * 8, y: s.y1 + (s.y2 - s.y1) * t + (rand() - 0.5) * 8 });
    }
    points.push(list);
  }

  cached = { segments, paths, points };
  return cached;
}

/**
 * 켜진 불빛 수 → 불빛 위치 목록과 빛나는 가지
 * - 불빛 i는 FILL_ORDER[floor(i / every) % 6] 가지에 놓인다 (가지 하나를 every개로 채움, 가운데 가지부터)
 * - k번째로 채우는 가지는 불빛이 every × (k+1)개 이상이면 전체가 빛남
 * - fullAt 이상이면 나무 전체가 빛남
 */
export function treeLights(lit: number, every: number, fullAt: number) {
  const g = treeGeometry();
  const e = Math.max(1, Math.floor(every));
  const cap = Math.max(1, Math.min(Math.floor(fullAt), MAIN_BRANCHES * POINTS_PER_BRANCH));
  const n = Math.max(0, Math.min(Math.floor(lit), cap));
  const used = new Array(MAIN_BRANCHES).fill(0);
  const lights: { x: number; y: number; i: number }[] = [];
  for (let i = 0; i < n; i++) {
    const b = FILL_ORDER[Math.floor(i / e) % MAIN_BRANCHES];
    const p = g.points[b][used[b] % POINTS_PER_BRANCH];
    used[b] += 1;
    lights.push({ x: p.x, y: p.y, i });
  }
  const glowingBranches = new Set<number>();
  for (let k = 0; k < MAIN_BRANCHES; k++) if (lit >= e * (k + 1)) glowingBranches.add(FILL_ORDER[k]);
  return { lights, glowingBranches, full: lit >= fullAt };
}
