// 기도의 나무 '줄기·가지 빛' 지도 만들기 (2026-12-24)
// 실행: node scripts/tree-glow-map.mjs   (나무 그림 public/brand/tree-night.png를 바꾸면 다시 실행)
// 결과: public/brand/tree-glow-map.png (960×540 = 무대 1920×1080의 절반)
//   R·G = 밑동에서 나무 안쪽을 따라간 거리(측지 거리, 16비트, 0~65535 = 0~가장 먼 곳)
//   B   = 빛 세기 0~255 (줄기·굵은 가지는 세게, 잔가지·잎은 약하게)
//   A   = 255 (나무 아님 = R·G·B 0)
// 방법
//   1) 어두운 나무 부분 마스크: 밝기 < 기준, 수관 타원 + 줄기 상자 안만 (언덕은 제외)
//   2) 밑동에서 다익스트라(8방향) → 측지 거리
//   3) 빛 세기: 주변(반지름 11px)에 나무가 빽빽하면 잎 덩어리 → 약하게, 하늘 사이로 뻗은 선이면 가지 → 세게.
//      밑동 가까이(측지 거리 앞쪽 15%)는 굵은 줄기라 언제나 세게. 멀어질수록 조금씩 약하게
//   4) 가장자리(나무와 하늘 경계)는 더 밝게 → 금빛 윤곽, 안쪽은 은은하게
//   (처음에는 '최단 경로 하위 개수'로 가지를 골랐으나 잎 덩어리 안에 곧은 줄무늬가 생겨 바꿈)

import sharp from 'sharp';

const SRC = 'public/brand/tree-night.png';
const OUT = 'public/brand/tree-glow-map.png';
const W = 960;
const H = 540;
const K = W / 1920; // 무대 px → 지도 px

// 수관 타원 (불빛 자리 범위 x 428~1496, y 220~751 기준으로 넉넉히) + 줄기 상자, 무대 좌표
const CROWN = { cx: 962, cy: 470, rx: 600, ry: 320 };
const TRUNK = { x0: 840, x1: 1100, y0: 560, y1: 868 };
const SEED = { x: 0.503 * 1920, y: 0.8 * 1080, r: 70 };
const DARK = 18; // 밝기 기준 (이보다 어두우면 나무. 30이면 잎이 너무 많이 들어옴)
const DENS_R = 11; // 잎 덩어리 판단 반지름 (지도 px)

const { data, info } = await sharp(SRC).resize(W, H, { kernel: 'lanczos3' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const C = info.channels;
const N = W * H;
const mask = new Uint8Array(N);
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = y * W + x;
    const sx = x / K;
    const sy = y / K;
    const inCrown = ((sx - CROWN.cx) / CROWN.rx) ** 2 + ((sy - CROWN.cy) / CROWN.ry) ** 2 <= 1 && sy <= TRUNK.y1;
    const inTrunk = sx >= TRUNK.x0 && sx <= TRUNK.x1 && sy >= TRUNK.y0 && sy <= TRUNK.y1;
    if (!inCrown && !inTrunk) continue;
    const l = 0.299 * data[i * C] + 0.587 * data[i * C + 1] + 0.114 * data[i * C + 2];
    if (l < DARK) mask[i] = 1;
  }
}

// 다익스트라 (이진 힙)
const dist = new Float64Array(N).fill(Infinity); // Float32면 반올림 때문에 힙 비교가 어긋남
const parent = new Int32Array(N).fill(-1);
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
      const l = 2 * k + 1;
      const r = l + 1;
      let m = k;
      if (l < heap.length && heap[l][0] < heap[m][0]) m = l;
      if (r < heap.length && heap[r][0] < heap[m][0]) m = r;
      if (m === k) break;
      [heap[m], heap[k]] = [heap[k], heap[m]];
      k = m;
    }
  }
  return top;
};
let seeds = 0;
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const i = y * W + x;
    if (!mask[i]) continue;
    if (Math.hypot(x / K - SEED.x, y / K - SEED.y) <= SEED.r) {
      dist[i] = 0;
      push(0, i);
      seeds++;
    }
  }
}
const NB = [
  [1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1],
  [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2],
];
const order = [];
while (heap.length) {
  const [d, i] = pop();
  if (d > dist[i]) continue;
  order.push(i);
  const x = i % W;
  const y = (i - x) / W;
  for (const [dx, dy, c] of NB) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
    const j = ny * W + nx;
    if (!mask[j]) continue;
    const nd = d + c;
    if (nd < dist[j]) {
      dist[j] = nd;
      parent[j] = i;
      push(nd, j);
    }
  }
}

let maxD = 0;
for (const i of order) if (dist[i] > maxD) maxD = dist[i];

// 주변 나무 밀도 (적분 영상으로 상자 평균)
const integ = new Float64Array((W + 1) * (H + 1));
for (let y = 0; y < H; y++) {
  let row = 0;
  for (let x = 0; x < W; x++) {
    row += mask[y * W + x];
    integ[(y + 1) * (W + 1) + x + 1] = integ[y * (W + 1) + x + 1] + row;
  }
}
const density = (x, y) => {
  const x0 = Math.max(0, x - DENS_R), y0 = Math.max(0, y - DENS_R);
  const x1 = Math.min(W, x + DENS_R + 1), y1 = Math.min(H, y + DENS_R + 1);
  const sum = integ[y1 * (W + 1) + x1] - integ[y0 * (W + 1) + x1] - integ[y1 * (W + 1) + x0] + integ[y0 * (W + 1) + x0];
  return sum / ((x1 - x0) * (y1 - y0));
};
const smooth = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

const out = Buffer.alloc(N * 4);
let lit = 0;
for (const i of order) {
  const x = i % W;
  const y = (i - x) / W;
  let edge = false;
  for (const [dx, dy] of NB.slice(0, 4)) {
    const nx = x + dx;
    const ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= W || ny >= H || !mask[ny * W + nx]) edge = true;
  }
  const dn = dist[i] / maxD;
  const trunk = 1 - smooth(0.12, 0.22, dn); // 밑동~줄기
  const branch = 1 - smooth(0.3, 0.62, density(x, y)); // 하늘 사이로 뻗은 선일수록 1
  let w = Math.max(trunk, branch) * (1 - 0.35 * dn);
  w *= edge ? 1 : 0.3; // 안쪽은 은은하게, 가장자리는 금빛 윤곽
  const b = Math.round(Math.min(1, w) * 255);
  if (b < 6) continue;
  const dq = Math.round(dn * 65535);
  out[i * 4] = dq >> 8;
  out[i * 4 + 1] = dq & 255;
  out[i * 4 + 2] = b;
  out[i * 4 + 3] = 255;
  lit++;
}
await sharp(out, { raw: { width: W, height: H, channels: 4 } }).png({ compressionLevel: 9 }).toFile(OUT);
console.log(JSON.stringify({ mask: mask.reduce((a, b) => a + b, 0), seeds, reached: order.length, lit, maxD: Math.round(maxD) }));
