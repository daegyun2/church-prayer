// 기도의 나무 LED 그림 자료 만들기 (2026-12-24 새 그림 세트)
// 실행: node scripts/tree-assets.mjs   (public/brand/의 원본 그림·전구 자리를 바꾸면 다시 실행)
//
// 원본 (2688×1512, 픽셀 단위로 서로 맞춰져 있음 — 다시 정렬하지 않는다)
//   public/brand/tree-night.png        기본 그림 (뿌리 있는 나무, 빛 없음)
//   public/brand/tree-night-glow.png   같은 구도, 뿌리·줄기·가지가 금빛으로 빛남
//   public/brand/tree-night-bulbs.png  같은 구도, 잎에 작은 전구
//   public/brand/tree-light-points.json 전구 자리 [x, y, 종류(p 그림 속 전구 / c 코드로 그림), 반지름(2688 기준)], 0~1 비율
//
// 만드는 것 (모두 무대 1920×1080 기준 → LED는 원본 대신 이것만 한 번 불러온다)
//   public/brand/tree-base.jpg         기본 그림
//   public/brand/tree-glow-layer.png   빛나는 그림에서 '빛나는 부분'만 (RGB = 빛나는 그림, A = 빛 마스크, 가장자리 부드럽게). 상자만 잘라 저장
//   public/brand/tree-glow-dist.png    같은 상자의 거리 지도 (R·G = 16비트, 뿌리 끝 0 → 가지 끝 65535)
//   public/brand/tree-bulbs-atlas.png  그림 속 전구(p) 자리의 작은 원 조각들 (한 칸 CELL px, 가로 ATLAS_COLS칸)
//   public/brand/tree-card.jpg         성도 폰 기도카드 이미지용: 줄기 빛 + 전구를 모두 켠 그림의 가운데
//   src/lib/display/tree-assets.json   위 자료의 상자 위치·밑동 자리·하늘색 등 숫자
//
// 빛 마스크 = (빛나는 그림 밝기 − 기본 그림 밝기)를 6~40 사이에서 0~1로. 30 이상인 곳이 '빛의 뼈대'(가지·뿌리)
// 거리: 뼈대 안에서 뿌리 끝들(밑동에서 가장 먼 끝들)에서 출발한 측지 거리(8방향 다익스트라).
//       뼈대 둘레의 옅은 빛(번짐·잎)은 가장 가까운 뼈대의 거리를 이어받는다(40px까지)

import sharp from 'sharp';
import { readFileSync, writeFileSync } from 'node:fs';

const W = 1920;
const H = 1080;
const K = W / 2688; // 원본 px → 무대 px
const B = 'public/brand/';
const CELL = 20; // 전구 조각 한 칸
const ATLAS_COLS = 32;

const load = async (f) => sharp(B + f).resize(W, H, { kernel: 'lanczos3' }).removeAlpha().raw().toBuffer();
const base = await load('tree-night.png');
const glow = await load('tree-night-glow.png');
const bulbs = await load('tree-night-bulbs.png');
const N = W * H;
const lum = (d, i) => 0.299 * d[i * 3] + 0.587 * d[i * 3 + 1] + 0.114 * d[i * 3 + 2];
const smooth = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ── 1. 기본 그림 ──
await sharp(base, { raw: { width: W, height: H, channels: 3 } }).jpeg({ quality: 90, mozjpeg: true }).toFile(B + 'tree-base.jpg');

// ── 2. 빛 마스크 ──
const m = new Float32Array(N);
const core = new Uint8Array(N);
for (let i = 0; i < N; i++) {
  const d = lum(glow, i) - lum(base, i);
  m[i] = smooth(6, 40, d);
  core[i] = d >= 30 ? 1 : 0;
}

// 밑동: 뼈대가 가장 좁아지는 언덕 근처 (x 850~1100, y 820~900에서 뼈대 폭이 가장 좁은 줄의 가운데)
let trunk = { x: 970, y: 870, w: Infinity };
for (let y = 820; y <= 900; y++) {
  let x0 = -1, x1 = -1;
  for (let x = 850; x <= 1100; x++) if (core[y * W + x]) {
    if (x0 < 0) x0 = x;
    x1 = x;
  }
  if (x0 >= 0 && x1 - x0 < trunk.w) trunk = { x: (x0 + x1) / 2, y, w: x1 - x0 };
}

// 다익스트라 (이진 힙)
function dijkstra(seeds, allow, init) {
  const dist = init ?? new Float64Array(N).fill(Infinity);
  const heap = [];
  const push = (d, i) => {
    heap.push([d, i]);
    let k = heap.length - 1;
    while (k > 0) {
      const p = (k - 1) >> 1;
      if (heap[p][0] <= heap[k][0]) break;
      [heap[p], heap[k]] = [heap[k], heap[p]];
      k = p;
    }
  };
  const pop = () => {
    const top = heap[0];
    const last = heap.pop();
    if (heap.length) {
      heap[0] = last;
      let k = 0;
      for (;;) {
        const l = 2 * k + 1, r = l + 1;
        let mm = k;
        if (l < heap.length && heap[l][0] < heap[mm][0]) mm = l;
        if (r < heap.length && heap[r][0] < heap[mm][0]) mm = r;
        if (mm === k) break;
        [heap[mm], heap[k]] = [heap[k], heap[mm]];
        k = mm;
      }
    }
    return top;
  };
  for (const [i, d] of seeds) {
    if (d < dist[i]) {
      dist[i] = d;
      push(d, i);
    }
  }
  const NB = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
  while (heap.length) {
    const [d, i] = pop();
    if (d > dist[i]) continue;
    const x = i % W, y = (i - x) / W;
    for (const [dx, dy, c] of NB) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx;
      if (!allow(j, d + c)) continue;
      if (d + c < dist[j]) {
        dist[j] = d + c;
        push(d + c, j);
      }
    }
  }
  return dist;
}

// 2-1. 밑동에서 뼈대를 따라간 거리 → 뿌리 끝 찾기
const trunkSeeds = [];
for (let dy = -6; dy <= 6; dy++) for (let dx = -40; dx <= 40; dx++) {
  const i = (trunk.y + dy) * W + Math.round(trunk.x + dx);
  if (core[i]) trunkSeeds.push([i, 0]);
}
const fromTrunk = dijkstra(trunkSeeds, (j) => core[j] === 1);
// 뿌리 = 밑동보다 아래(언덕) 뼈대. 끝 = 반지름 14px 안에서 밑동 거리가 가장 큰 칸(가지 끝처럼 멀리 뻗은 끝)
const ROOT_Y = trunk.y + 6;
const tips = [];
for (let y = ROOT_Y; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!core[i] || !(fromTrunk[i] < Infinity) || fromTrunk[i] < 60) continue;
    let best = true;
    for (let dy = -14; dy <= 14 && best; dy++) for (let dx = -14; dx <= 14; dx++) {
      const nx = x + dx, ny = y + dy;
      if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
      const j = ny * W + nx;
      if (core[j] && fromTrunk[j] > fromTrunk[i]) {
        best = false;
        break;
      }
    }
    if (best) tips.push(i);
  }
}

// 2-2. 뿌리 끝에서 출발한 거리 (뼈대 안)
const dist = dijkstra(tips.map((i) => [i, 0]), (j) => core[j] === 1);
let maxD = 0;
for (let i = 0; i < N; i++) if (core[i] && dist[i] < Infinity && dist[i] > maxD) maxD = dist[i];
// 2-3. 뼈대 둘레의 옅은 빛은 가장 가까운 뼈대의 거리를 이어받는다 (뼈대는 다시 고치지 않음, 40px까지)
const haloSeeds = [];
for (let i = 0; i < N; i++) if (core[i] && dist[i] < Infinity) haloSeeds.push([i, dist[i]]);
const halo = new Float64Array(N).fill(Infinity);
const near = dijkstra(haloSeeds, (j, nd) => !core[j] && m[j] > 0.02, halo);
// 뼈대인데 닿지 않은 곳(따로 떨어진 조각)과 닿지 않은 둘레는 빛 없음
const finalDist = new Float64Array(N).fill(Infinity);
for (let i = 0; i < N; i++) {
  if (core[i]) finalDist[i] = dist[i];
  else if (m[i] > 0.02 && near[i] < Infinity) {
    // 둘레까지 떨어진 만큼(최대 40px)만 이어받음
    finalDist[i] = near[i];
  }
}
// 둘레 길이 제한: 뼈대에서 40px 넘게 떨어진 곳은 버림 → 뼈대 거리 기준 거리 차이로 근사
const fromCore = dijkstra(haloSeeds.map(([i]) => [i, 0]), (j, nd) => !core[j] && m[j] > 0.02 && nd <= 40);
for (let i = 0; i < N; i++) if (!core[i] && !(fromCore[i] <= 40)) finalDist[i] = Infinity;

// 2-4. 상자 자르기 + 저장
let bx0 = W, by0 = H, bx1 = 0, by1 = 0, count = 0;
for (let i = 0; i < N; i++) {
  if (!(finalDist[i] < Infinity) || m[i] <= 0.02) continue;
  const x = i % W, y = (i - x) / W;
  if (x < bx0) bx0 = x;
  if (x > bx1) bx1 = x;
  if (y < by0) by0 = y;
  if (y > by1) by1 = y;
  count++;
}
const bw = bx1 - bx0 + 1, bh = by1 - by0 + 1;
const layer = Buffer.alloc(bw * bh * 4);
const dmap = Buffer.alloc(bw * bh * 4);
for (let y = by0; y <= by1; y++) {
  for (let x = bx0; x <= bx1; x++) {
    const i = y * W + x;
    if (!(finalDist[i] < Infinity) || m[i] <= 0.02) continue;
    const o = ((y - by0) * bw + (x - bx0)) * 4;
    layer[o] = glow[i * 3];
    layer[o + 1] = glow[i * 3 + 1];
    layer[o + 2] = glow[i * 3 + 2];
    layer[o + 3] = Math.max(1, Math.round(m[i] * 255));
    const dq = Math.round(Math.min(1, finalDist[i] / maxD) * 65535);
    dmap[o] = dq >> 8;
    dmap[o + 1] = dq & 255;
    dmap[o + 3] = 255;
  }
}
await sharp(layer, { raw: { width: bw, height: bh, channels: 4 } }).png({ compressionLevel: 9 }).toFile(B + 'tree-glow-layer.png');
await sharp(dmap, { raw: { width: bw, height: bh, channels: 4 } }).png({ compressionLevel: 9 }).toFile(B + 'tree-glow-dist.png');

// ── 3. 전구 조각 (그림 속 전구 p) ──
const pts = JSON.parse(readFileSync(B + 'tree-light-points.json', 'utf8')).points;
const painted = pts.filter((p) => p[2] === 'p');
const rows = Math.ceil(painted.length / ATLAS_COLS);
const atlas = Buffer.alloc(ATLAS_COLS * CELL * rows * CELL * 4);
const AW = ATLAS_COLS * CELL;
painted.forEach(([px, py, , pr], n) => {
  const cx = px * W, cy = py * H, r = pr * K;
  const ox = Math.floor(cx) - CELL / 2, oy = Math.floor(cy) - CELL / 2; // 그릴 때도 이 정수 자리에 그대로 → 그림과 픽셀이 맞음
  const ax = (n % ATLAS_COLS) * CELL, ay = Math.floor(n / ATLAS_COLS) * CELL;
  for (let y = 0; y < CELL; y++) {
    for (let x = 0; x < CELL; x++) {
      const sx = ox + x, sy = oy + y;
      if (sx < 0 || sy < 0 || sx >= W || sy >= H) continue;
      const a = Math.min(1, Math.max(0, (r + 0.75 - Math.hypot(sx + 0.5 - cx, sy + 0.5 - cy)) / 1.5)); // 가장자리 1.5px 부드럽게
      if (a <= 0) continue;
      const si = sy * W + sx, o = ((ay + y) * AW + ax + x) * 4;
      atlas[o] = bulbs[si * 3];
      atlas[o + 1] = bulbs[si * 3 + 1];
      atlas[o + 2] = bulbs[si * 3 + 2];
      atlas[o + 3] = Math.round(a * 255);
    }
  }
});
await sharp(atlas, { raw: { width: AW, height: rows * CELL, channels: 4 } }).png({ compressionLevel: 9 }).toFile(B + 'tree-bulbs-atlas.png');

// ── 4. 성도 기도카드용 그림: 기본 + (빛나는 − 기본) + (전구 − 기본), 가운데를 1170 폭으로 ──
const CARD = { x: 270, y: 96, w: 1400, h: 984 }; // 무대 px (수관 양 끝·뿌리 포함)
const lit = Buffer.alloc(N * 3);
for (let i = 0; i < N * 3; i++) lit[i] = Math.max(0, Math.min(255, glow[i] + bulbs[i] - base[i]));
const cardW = 1170, cardH = Math.round((CARD.h * cardW) / CARD.w);
await sharp(lit, { raw: { width: W, height: H, channels: 3 } })
  .extract({ left: CARD.x, top: CARD.y, width: CARD.w, height: CARD.h })
  .resize(cardW, cardH)
  .jpeg({ quality: 84, mozjpeg: true })
  .toFile(B + 'tree-card.jpg');
const topRow = [0, 0, 0];
for (let x = CARD.x; x < CARD.x + CARD.w; x++) for (let c = 0; c < 3; c++) topRow[c] += base[(CARD.y * W + x) * 3 + c] / CARD.w;

// ── 5. 하늘색 (그림을 줄이거나 옮길 때 드러나는 곳을 잇는다) ──
const colStops = [];
for (let y = 0; y < H; y += 27) {
  const c = [0, 0, 0];
  for (let x = 0; x < 6; x++) for (let k = 0; k < 3; k++) c[k] += base[(y * W + x) * 3 + k] / 6;
  colStops.push(`rgb(${c.map(Math.round).join(',')}) ${((y / (H - 1)) * 100).toFixed(1)}%`);
}
const colStopsRight = [];
for (let y = 0; y < H; y += 27) {
  const c = [0, 0, 0];
  for (let x = W - 6; x < W; x++) for (let k = 0; k < 3; k++) c[k] += base[(y * W + x) * 3 + k] / 6;
  colStopsRight.push(`rgb(${c.map(Math.round).join(',')}) ${((y / (H - 1)) * 100).toFixed(1)}%`);
}
const top = [0, 0, 0];
for (let x = 0; x < W; x++) for (let k = 0; k < 3; k++) top[k] += base[x * 3 + k] / W;

const out = {
  about: 'scripts/tree-assets.mjs가 만든 값. 손으로 고치지 말 것',
  glowBox: { x: bx0, y: by0, w: bw, h: bh },
  trunkBase: { x: Math.round(trunk.x), y: trunk.y },
  bulbCell: CELL,
  atlasCols: ATLAS_COLS,
  skyLeft: `linear-gradient(180deg, ${colStops.join(', ')})`,
  skyRight: `linear-gradient(180deg, ${colStopsRight.join(', ')})`,
  skyTop: `rgb(${top.map(Math.round).join(',')})`,
  card: { ...CARD, imageW: cardW, imageH: cardH, topColor: `rgb(${topRow.map(Math.round).join(',')})` },
};
writeFileSync('src/lib/display/tree-assets.json', JSON.stringify(out, null, 2) + '\n');
console.log(JSON.stringify({ trunk, tips: tips.length, maxD: Math.round(maxD), glowPixels: count, glowBox: out.glowBox, painted: painted.length, card: out.card }));
