// 기도의 나무 (2026-12-24 그림 나무 개편, 기준 docs/design/led-live-reference.html)
// - 그림: public/brand/tree-night.png (불빛 없는 나무). 무대 1920×1080에 그대로 깔고, 실시간 화면에서는 오른쪽으로 480px 옮긴다
// - 불빛 자리: public/brand/tree-light-points.json (그림 기준 0~1 비율 좌표). 순서대로 기도 1건 = 1자리
//   앞의 visibleInLive개는 오른쪽으로 옮겨도 화면 안에 있는 자리 → 실시간 화면에서는 이 수까지 다 보인다

import data from '../../../public/brand/tree-light-points.json';

export const TREE_IMAGE = '/brand/tree-night.png';
export const TREE_W = 1920;
export const TREE_H = 1080;

/** 실시간·합심기도 화면에서 나무 그림을 오른쪽으로 옮기는 거리 */
export const TREE_SHIFT_LIVE = 480;
export const TREE_SHIFT_FULL = 640;
/** 마무리 화면에서 나무 그림을 아래로 내리는 거리 (언덕이 화면 맨 아래에 닿고, 위 문장과 나무 꼭대기 사이가 넉넉하게) */
export const TREE_DROP_CLOSING = 110;

/** 새 불빛이 떠오르는 자리 (나무 밑동, 그림 기준 좌표 → 무대 px) */
export const TRUNK_BASE = { x: 0.503 * TREE_W, y: 0.8 * TREE_H };

export interface LightPoint {
  x: number; // 그림 안 px (0~1920)
  y: number; // 그림 안 px (0~1080)
  k: number; // 크기 난수 0~1
  o: number; // 밝기 0.62~1
  tw: boolean; // 은은하게 반짝이는지 (3개 중 1개)
  d: number; // 반짝임 주기(초)
  ph: number; // 반짝임 위상
}

const raw = data as unknown as { count: number; visibleInLive: number; points: [number, number][] };

/** 고정 시드: 새로고침해도 불빛 크기·반짝임이 그대로 */
function makeLights(): LightPoint[] {
  let seed = 7531;
  const rand = () => {
    seed = (seed * 1664525 + 1013904223) % 4294967296;
    return seed / 4294967296;
  };
  return raw.points.map(([x, y], i) => ({
    x: x * TREE_W,
    y: y * TREE_H,
    k: rand(),
    o: 0.62 + rand() * 0.38,
    tw: i % 3 === 0,
    d: 2.6 + rand() * 3.2,
    ph: rand() * Math.PI * 2,
  }));
}

export const LIGHTS: LightPoint[] = makeLights();
export const LIGHTS_VISIBLE_IN_LIVE = raw.visibleInLive;

/**
 * 그림 왼쪽 끝 하늘색 (그림을 오른쪽으로 옮겼을 때 왼쪽 빈 곳을 채우는 세로 그라데이션).
 * tree-night.png 왼쪽 8px 평균에서 뽑음. 79.5% 부근이 언덕 경계
 */
export const SKY_FILL =
  'linear-gradient(180deg, rgb(21,22,42) 0%, rgb(16,17,35) 3%, rgb(16,17,37) 10%, rgb(19,22,41) 16%, rgb(21,23,43) 22.5%, rgb(24,23,44) 27.5%, rgb(24,26,47) 32.5%, rgb(29,30,51) 37.5%, rgb(30,31,53) 40%, rgb(40,37,64) 42.5%, rgb(46,42,67) 47.5%, rgb(52,47,70) 52.5%, rgb(58,50,73) 57.5%, rgb(68,58,75) 62.5%, rgb(78,65,80) 67.5%, rgb(87,71,82) 72.5%, rgb(96,76,85) 77.5%, rgb(90,72,82) 79%, rgb(41,37,48) 80%, rgb(20,20,33) 82.5%, rgb(18,18,30) 87.5%, rgb(9,11,22) 92.5%, rgb(8,10,22) 97.5%, rgb(14,14,24) 100%)';

/** 그림 맨 윗줄 색 (마무리 화면에서 나무를 아래로 내릴 때 위쪽 하늘을 이 색으로 잇는다) */
export const SKY_TOP = 'rgb(17,20,40)';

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
