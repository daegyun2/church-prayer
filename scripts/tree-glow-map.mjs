// 기도의 나무 '줄기·가지 빛' 지도 만들기 (2026-12-24, 뿌리·원본 해상도판)
// 실행: node scripts/tree-glow-map.mjs   (나무 그림 public/brand/tree-night.png를 바꾸면 다시 실행)
// 결과: public/brand/tree-glow-map.png — 무대 해상도(1920×1080)에서 빛이 있는 상자만 잘라 저장. 상자 위치는 실행 결과로 출력 →
//       src/components/display/TreeGlow.tsx의 MAP_BOX에 적는다
//   R·G = 뿌리 끝에서 나무 안쪽을 따라간 거리(측지 거리, 16비트, 0~65535 = 0~가장 먼 곳)
//   B   = 빛 세기 0~255 (가장자리의 부드러운 덮임 비율까지 곱함 → 윤곽이 계단처럼 보이지 않음)
//   A   = 255 (빛 없는 곳은 0)
// 방법
//   1) 나무: 그림의 어두운 부분을 '부드러운 덮임'(밝기 12~22 사이를 1~0으로)으로. 수관 타원 + 줄기 상자 안, 언덕 선 위까지만
//   2) 뿌리 6갈래를 그린다: 밑동에서 좌우로 퍼지며 살짝 아래로 휘고, 끝으로 갈수록 가늘어지며 한두 번 갈라진다 (150~380px).
//      뿌리는 화면에 따로 그리지 않는다(언덕과 같은 어두운 색이라 원래 안 보임) → 빛이 지나갈 때만 드러남
//   3) 뿌리 끝들에서 다익스트라(8방향) → 뿌리 → 밑동 → 줄기 → 가지 순서의 거리
//   4) 빛 세기: 줄기·뿌리는 세게, 하늘 사이로 뻗은 가지는 세게, 잎 덩어리(주변이 빽빽)는 약하게. 가장자리일수록 밝게(금빛 윤곽)

import sharp from 'sharp';

const SRC = 'public/brand/tree-night.png';
const OUT = 'public/brand/tree-glow-map.png';
const W = 1920;
const H = 1080;

const CROWN = { cx: 962, cy: 470, rx: 600, ry: 320 };
const TRUNK = { x0: 840, x1: 1100, y0: 560, y1: 852 }; // 언덕 선(밑동 근처 y≈858) 바로 위에서 끊고, 그 아래는 뿌리가 잇는다
const LUM_LO = 12;
const LUM_HI = 22;
const DENS_R = 22; // 잎 덩어리 판단 반지름
const EDGE_R = 3; // 가장자리 판단 반지름

// ── 그림 읽기 ──
const { data } = await sharp(SRC).resize(W, H, { kernel: 'lanczos3' }).removeAlpha().raw().toBuffer({ resolveWithObject: true });
const N = W * H;
const cov = new Float32Array(N); // 0~1 덮임
for (let y = 0; y < H; y++) {
  for (let x = 0; x < W; x++) {
    const inCrown = ((x - CROWN.cx) / CROWN.rx) ** 2 + ((y - CROWN.cy) / CROWN.ry) ** 2 <= 1 && y <= TRUNK.y1;
    const inTrunk = x >= TRUNK.x0 && x <= TRUNK.x1 && y >= TRUNK.y0 && y <= TRUNK.y1;
    if (!inCrown && !inTrunk) continue;
    const i = y * W + x;
    const l = 0.299 * data[i * 3] + 0.587 * data[i * 3 + 1] + 0.114 * data[i * 3 + 2];
    cov[i] = Math.min(1, Math.max(0, (LUM_HI - l) / (LUM_HI - LUM_LO)));
  }
}

// ── 뿌리 ──
// 각도: 0 = 오른쪽, 180 = 왼쪽 (화면 좌표, y 아래가 +). bend = 끝까지 아래쪽으로 휘는 정도(도)
const ROOTS = [
  { x: 940, y: 852, ang: 168, len: 380, w: 24, bend: 16 },
  { x: 944, y: 854, ang: 146, len: 260, w: 19, bend: 16 },
  { x: 960, y: 858, ang: 118, len: 165, w: 14, bend: 10 },
  { x: 984, y: 858, ang: 66, len: 175, w: 14, bend: 10 },
  { x: 996, y: 856, ang: 34, len: 270, w: 19, bend: 16 },
  { x: 1002, y: 852, ang: 12, len: 370, w: 24, bend: 16 },
];
// 언덕 선(그림에서 잰 값, x→y). 뿌리는 언덕 선 아래로만 지나간다
const HILL = [[500, 919], [550, 915], [600, 905], [650, 895], [700, 891], [750, 877], [800, 874], [850, 870], [900, 857], [925, 852], [1000, 849], [1050, 867], [1100, 876], [1150, 881], [1200, 883], [1250, 893], [1300, 902], [1350, 916], [1400, 925], [1450, 935]];
function hillY(x) {
  if (x <= HILL[0][0]) return HILL[0][1];
  for (let k = 1; k < HILL.length; k++) {
    if (x <= HILL[k][0]) {
      const [x0, y0] = HILL[k - 1], [x1, y1] = HILL[k];
      return y0 + ((y1 - y0) * (x - x0)) / (x1 - x0);
    }
  }
  return HILL[HILL.length - 1][1];
}
const rootCov = new Float32Array(N);
const tips = [];
let seed = 7;
const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
function stamp(cx, cy, r) {
  const x0 = Math.max(0, Math.floor(cx - r - 1)), x1 = Math.min(W - 1, Math.ceil(cx + r + 1));
  const y0 = Math.max(0, Math.floor(cy - r - 1)), y1 = Math.min(H - 1, Math.ceil(cy + r + 1));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const c = Math.min(1, Math.max(0, r + 0.5 - Math.hypot(x + 0.5 - cx, y + 0.5 - cy)));
      const i = y * W + x;
      if (c > rootCov[i]) rootCov[i] = c;
    }
  }
}
function growRoot(x, y, ang, len, w, bend, depth) {
  const down = Math.cos((ang * Math.PI) / 180) < 0 ? -1 : 1; // 왼쪽 뿌리는 각도가 줄어야 아래로 휜다
  const ph = rnd() * 6.28;
  const forks = depth === 0 ? (len > 300 ? [0.42, 0.68] : [0.5]) : len > 140 ? [0.55] : [];
  let px = x, py = y;
  const steps = Math.ceil(len);
  for (let s = 0; s <= steps; s++) {
    const t = s / steps;
    const a = ((ang + down * bend * t * t + 9 * Math.sin(ph + t * 8) * t) * Math.PI) / 180;
    const r = (w / 2) * Math.pow(1 - t, 1.5) + 0.7;
    if (s > 0) {
      px += Math.cos(a);
      py += Math.sin(a);
    }
    // 언덕 위(하늘)로 올라가지 않게: 밑동(x 940~1000) 밖에서는 언덕 선 아래 (굵기 + 3px)
    if (px < 940 || px > 1000) py = Math.max(py, hillY(px) + r + 3);
    stamp(px, py, r);
    for (const f of forks) {
      if (Math.abs(t - f) < 0.5 / steps) {
        const side = rnd() > 0.5 ? 1 : -1;
        growRoot(px, py, (a * 180) / Math.PI + side * (22 + rnd() * 14), len * (1 - t) * (0.55 + rnd() * 0.2), r * 1.5, bend * 0.6, depth + 1);
      }
    }
  }
  tips.push([px, py]);
}
for (const r of ROOTS) growRoot(r.x, r.y, r.ang, r.len, r.w, r.bend, 0);
// 밑동이 뿌리로 이어지는 곳을 메워 언덕 선에서 잘린 경계가 보이지 않게
for (let x = 930; x <= 1012; x += 1) stamp(x, 847 + Math.abs(x - 971) * 0.06, 8);
for (let i = 0; i < N; i++) if (rootCov[i] > cov[i]) cov[i] = rootCov[i];

const mask = new Uint8Array(N);
for (let i = 0; i < N; i++) mask[i] = cov[i] >= 0.5 ? 1 : 0;

// ── 다익스트라 (뿌리 끝에서) ──
const dist = new Float64Array(N).fill(Infinity);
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
for (const [tx, ty] of tips) {
  for (let dy = -3; dy <= 3; dy++) {
    for (let dx = -3; dx <= 3; dx++) {
      const x = Math.round(tx) + dx, y = Math.round(ty) + dy;
      if (x < 0 || y < 0 || x >= W || y >= H) continue;
      const i = y * W + x;
      if (mask[i] && dist[i] > 0) {
        dist[i] = 0;
        push(0, i);
      }
    }
  }
}
const NB = [[1, 0, 1], [-1, 0, 1], [0, 1, 1], [0, -1, 1], [1, 1, Math.SQRT2], [1, -1, Math.SQRT2], [-1, 1, Math.SQRT2], [-1, -1, Math.SQRT2]];
const order = [];
while (heap.length) {
  const [d, i] = pop();
  if (d > dist[i]) continue;
  order.push(i);
  const x = i % W, y = (i - x) / W;
  for (const [dx, dy, c] of NB) {
    const nx = x + dx, ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
    const j = ny * W + nx;
    if (!mask[j]) continue;
    const nd = d + c;
    if (nd < dist[j]) {
      dist[j] = nd;
      push(nd, j);
    }
  }
}
let maxD = 0;
for (const i of order) if (dist[i] > maxD) maxD = dist[i];

// ── 밀도 (적분 영상) ──
const integ = new Float64Array((W + 1) * (H + 1));
for (let y = 0; y < H; y++) {
  let row = 0;
  for (let x = 0; x < W; x++) {
    row += mask[y * W + x];
    integ[(y + 1) * (W + 1) + x + 1] = integ[y * (W + 1) + x + 1] + row;
  }
}
const density = (x, y, R) => {
  const x0 = Math.max(0, x - R), y0 = Math.max(0, y - R), x1 = Math.min(W, x + R + 1), y1 = Math.min(H, y + R + 1);
  return (integ[y1 * (W + 1) + x1] - integ[y0 * (W + 1) + x1] - integ[y1 * (W + 1) + x0] + integ[y0 * (W + 1) + x0]) / ((x1 - x0) * (y1 - y0));
};
const smooth = (a, b, v) => {
  const t = Math.min(1, Math.max(0, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// 마스크 경계의 반쯤 덮인 칸(cov 0~0.5)은 이웃 마스크 칸의 거리를 빌려 쓴다 → 윤곽이 매끄럽게
const reached = new Uint8Array(N);
for (const i of order) reached[i] = 1;
for (let i = 0; i < N; i++) {
  if (reached[i] || cov[i] <= 0.04) continue;
  const x = i % W, y = (i - x) / W;
  let best = Infinity;
  for (const [dx, dy, c] of NB) {
    const nx = x + dx, ny = y + dy;
    if (nx < 0 || ny < 0 || nx >= W || ny >= H) continue;
    const j = ny * W + nx;
    if (reached[j] && dist[j] + c < best) best = dist[j] + c;
  }
  if (best < Infinity) dist[i] = best;
}

// ── 빛 세기 → 잘라서 저장 ──
const out = new Uint8Array(N * 4);
let bx0 = W, by0 = H, bx1 = 0, by1 = 0, lit = 0;
for (let i = 0; i < N; i++) {
  if (!(dist[i] < Infinity) || cov[i] <= 0.04) continue;
  const x = i % W, y = (i - x) / W;
  const dn = Math.min(1, dist[i] / maxD);
  const isRoot = rootCov[i] > 0.04 && y > 836;
  const trunk = x >= TRUNK.x0 && x <= TRUNK.x1 ? smooth(560, 660, y) : 0; // 줄기는 세게 (위로 갈수록 가지 규칙으로 부드럽게 넘어감)
  const branch = 1 - smooth(0.3, 0.62, density(x, y, DENS_R)); // 하늘 사이로 뻗은 선일수록 1
  const edge = Math.min(1, (1 - density(x, y, EDGE_R)) * 2.4);
  let w = Math.max(trunk, branch, isRoot ? 1 : 0) * (1 - 0.3 * dn);
  w *= 0.2 + 0.8 * edge; // 안쪽은 은은하게, 가장자리는 금빛 윤곽
  w *= cov[i];
  const b = Math.round(Math.min(1, w) * 255);
  if (b < 5) continue;
  const dq = Math.round(dn * 65535);
  out[i * 4] = dq >> 8;
  out[i * 4 + 1] = dq & 255;
  out[i * 4 + 2] = b;
  out[i * 4 + 3] = 255;
  lit++;
  if (x < bx0) bx0 = x;
  if (y < by0) by0 = y;
  if (x > bx1) bx1 = x;
  if (y > by1) by1 = y;
}
const M = 8; // 번짐 여백
bx0 = Math.max(0, bx0 - M); by0 = Math.max(0, by0 - M); bx1 = Math.min(W - 1, bx1 + M); by1 = Math.min(H - 1, by1 + M);
const bw = bx1 - bx0 + 1, bh = by1 - by0 + 1;
await sharp(Buffer.from(out.buffer), { raw: { width: W, height: H, channels: 4 } })
  .extract({ left: bx0, top: by0, width: bw, height: bh })
  .png({ compressionLevel: 9 })
  .toFile(OUT);
console.log(JSON.stringify({ tips: tips.length, reached: order.length, lit, maxD: Math.round(maxD), box: { x: bx0, y: by0, w: bw, h: bh } }));
