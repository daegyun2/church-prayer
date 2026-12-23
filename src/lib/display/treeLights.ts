// 기도의 나무 (2026-12-24 새 그림 세트: 뿌리 있는 나무 + 빛나는 그림 + 전구 그림)
// - 원본 2688×1512 세 장(public/brand/tree-night*.png)은 픽셀 단위로 맞춰져 있다. LED는 원본 대신
//   scripts/tree-assets.mjs가 무대 크기(1920×1080)로 만든 자료만 불러온다 (tree-base.jpg, tree-glow-*.png, tree-bulbs-atlas.png)
// - 전구 자리: public/brand/tree-light-points.json [x, y, 종류, 반지름(2688 기준)], 0~1 비율. 순서대로 기도 1건 = 1자리
//   종류 p = 전구 그림에 실제로 그려진 전구(그 자리를 그림에서 드러냄), c = 그림에 없는 추가 자리(코드로 비슷하게 그림)
// - 화면마다 나무 그림 전체를 옮기고 줄인다(TREE_VIEWS). 오른쪽 아래 생성 도구 표시(✦)는 QR·카드가 가리거나 화면 밖

import data from '../../../public/brand/tree-light-points.json';
import assets from './tree-assets.json';

export const TREE_IMAGE = '/brand/tree-base.jpg';
export const TREE_GLOW_LAYER = '/brand/tree-glow-layer.png';
export const TREE_GLOW_DIST = '/brand/tree-glow-dist.png';
export const TREE_BULB_ATLAS = '/brand/tree-bulbs-atlas.png';
export const TREE_W = 1920;
export const TREE_H = 1080;
const K = TREE_W / 2688; // 원본 px → 무대 px

/** 화면별 나무 그림 위치: 무대 좌표 (x, y)에 s배로 (왼쪽 위 기준) */
export interface TreeView {
  x: number;
  y: number;
  s: number;
}
/**
 * - 접속 안내: 가운데, 제목 아래로 살짝 줄임. ✦(그림 x 1806~1873, y 966~1033)는 오른쪽 아래 QR 상자 안
 * - 실시간: 카드(x 56~940) 오른쪽에 나무 전체(수관 양 끝 x 290~1644, 뿌리)가 들어오게. ✦는 화면 밖
 * - 합심기도: 카드가 넓어(x 56~1176) 더 작게. ✦는 화면 밖
 * - 마무리: 가운데, 뿌리가 화면 맨 아래. ✦는 오른쪽 아래 통계 카드 안
 */
export const TREE_VIEWS = {
  guide: { x: 109, y: 130, s: 0.88 },
  live: { x: 651, y: 259, s: 0.76 },
  full: { x: 984, y: 475, s: 0.56 },
  closing: { x: 148, y: 177, s: 0.84 },
} satisfies Record<string, TreeView>;

/** 새 불빛이 떠오르는 자리 (나무 밑동, 그림 안 px) */
export const TRUNK_BASE = { x: assets.trunkBase.x, y: assets.trunkBase.y + 40 };
/** 빛나는 그림 상자 (그림 안 px) */
export const GLOW_BOX = assets.glowBox;
export const BULB_CELL = assets.bulbCell;
export const ATLAS_COLS = assets.atlasCols;

export interface LightPoint {
  x: number; // 그림 안 px (0~1920)
  y: number; // 그림 안 px (0~1080)
  r: number; // 전구 반지름 (그림 안 px)
  painted: boolean; // 그림 속 전구(p)인지
  cell: number; // painted일 때 전구 조각 번호
  tw: boolean; // 짧게 반짝이는지 (3개 중 1개)
  d: number; // 반짝임 주기(초)
  ph: number; // 반짝임 위상 0~1
}

const raw = data as unknown as { count: number; points: [number, number, string, number][] };

/** 고정 시드: 새로고침해도 반짝임이 그대로 */
function makeLights(): LightPoint[] {
  let seed = 7531;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  let cell = 0;
  return raw.points.map(([x, y, kind, r], i) => ({
    x: x * TREE_W,
    y: y * TREE_H,
    r: r * K,
    painted: kind === 'p',
    cell: kind === 'p' ? cell++ : -1,
    tw: i % 3 === 0,
    d: 2.6 + rand() * 3.2,
    ph: rand(),
  }));
}

export const LIGHTS: LightPoint[] = makeLights();

/** 그림 왼쪽 끝 색 (그림을 오른쪽으로 옮기거나 줄였을 때 왼쪽 빈 곳을 잇는 세로 그라데이션) */
export const SKY_FILL = assets.skyLeft;
/** 그림 오른쪽 끝 색 (그림을 줄였을 때 오른쪽 빈 곳) */
export const SKY_FILL_RIGHT = assets.skyRight;
/** 그림 맨 윗줄 색 (그림을 아래로 내리거나 줄였을 때 위쪽 하늘을 잇는다) */
export const SKY_TOP = assets.skyTop;

/** 하늘의 별 (그림 기준 px, 기준 화면 led-guide-reference) */
export const STARS: { x: number; y: number; r: number; o: number; d: number; dl: number }[] = [
  { x: 232, y: 477, r: 1.8, o: 0.39, d: 6.2, dl: -4.2 },
  { x: 125, y: 425, r: 2.6, o: 0.64, d: 5.5, dl: -0.9 },
  { x: 1268, y: 50, r: 2.3, o: 0.5, d: 5.4, dl: -1.2 },
  { x: 1193, y: 130, r: 1.9, o: 0.73, d: 4.5, dl: -5.7 },
  { x: 147, y: 501, r: 1.9, o: 0.67, d: 4.7, dl: -3.4 },
  { x: 729, y: 109, r: 1.8, o: 0.36, d: 4.6, dl: -5.5 },
  { x: 278, y: 424, r: 1.9, o: 0.45, d: 4.1, dl: -5.8 },
  { x: 1685, y: 331, r: 2.6, o: 0.36, d: 3.7, dl: -6.0 },
  { x: 1272, y: 122, r: 1.5, o: 0.42, d: 4.8, dl: -0.1 },
  { x: 1740, y: 323, r: 1.9, o: 0.38, d: 3.8, dl: -3.8 },
  { x: 71, y: 397, r: 1.8, o: 0.55, d: 6.8, dl: -2.9 },
  { x: 1216, y: 158, r: 2.4, o: 0.43, d: 3.6, dl: -5.5 },
  { x: 1714, y: 275, r: 2.3, o: 0.42, d: 5.5, dl: -3.3 },
  { x: 1846, y: 514, r: 2.1, o: 0.54, d: 3.4, dl: -0.2 },
  { x: 1726, y: 522, r: 1.8, o: 0.43, d: 5.9, dl: -0.4 },
  { x: 1185, y: 95, r: 1.7, o: 0.76, d: 3.8, dl: -0.1 },
  { x: 228, y: 390, r: 1.6, o: 0.55, d: 4.3, dl: -4.4 },
  { x: 1248, y: 55, r: 2.5, o: 0.56, d: 4.4, dl: -1.9 },
  { x: 1265, y: 96, r: 2.0, o: 0.68, d: 4.3, dl: -6.0 },
  { x: 194, y: 483, r: 2.1, o: 0.68, d: 6.6, dl: -4.4 },
  { x: 1664, y: 369, r: 1.8, o: 0.66, d: 6.6, dl: -5.2 },
  { x: 1808, y: 531, r: 2.1, o: 0.63, d: 4.5, dl: -3.5 },
  { x: 1286, y: 93, r: 1.5, o: 0.64, d: 7.0, dl: -5.3 },
  { x: 101, y: 337, r: 2.1, o: 0.57, d: 3.9, dl: -4.2 },
  { x: 758, y: 61, r: 2.3, o: 0.78, d: 4.1, dl: -1.0 },
  { x: 1741, y: 443, r: 1.9, o: 0.58, d: 5.7, dl: -4.3 },
  { x: 1764, y: 483, r: 1.8, o: 0.72, d: 4.1, dl: -3.6 },
  { x: 1352, y: 159, r: 1.9, o: 0.44, d: 6.1, dl: -1.6 },
  { x: 1328, y: 138, r: 1.9, o: 0.63, d: 5.6, dl: -4.8 },
  { x: 199, y: 222, r: 1.6, o: 0.56, d: 3.7, dl: -0.1 },
];
