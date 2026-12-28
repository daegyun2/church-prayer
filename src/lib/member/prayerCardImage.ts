// 나의 기도카드 이미지 (E) — 폰 브라우저 안에서 canvas로 그린다 (서버 요청 없음)
// 세로 1170×2532 (아이폰 잠금화면 비율). 위쪽 35%는 잠금화면 시계 자리로 비운다 (하늘·별만)
// 구성: 2027 표어 → "나의 기도제목" → 내 기도 (자동 줄바꿈·글자 크기 조절) → 빛나는 기도의 나무
// 이름·기도 문구·맨 아래 제목과 교회 이름은 넣지 않는다 (2026-12-27 사용자 요청)
// 나무는 LED와 같은 그림(2026-12-24 새 그림 세트): public/brand/tree-card.jpg = 기본 그림에 줄기 빛과 전구를 모두 켠 그림의
//   가운데(수관 양 끝·뿌리 포함)를 카드 폭으로 줄인 것. scripts/tree-assets.mjs가 만든다(나무를 가득 채운 기도)
// 저장 버튼을 누를 때만 불러온다 (dynamic import) → 성도 페이지 첫 로딩 크기에 영향 없음

import assets from '@/lib/display/tree-assets.json';

const TREE_CARD_IMAGE = '/brand/tree-card.jpg';
const TREE_IMG_H = assets.card.imageH;
const TOP_COLOR = assets.card.topColor; // tree-card.jpg 맨 윗줄 색

export const CARD_W = 1170;
export const CARD_H = 2532;
const CLOCK_ZONE = Math.round(CARD_H * 0.35); // 886px: 시계·날짜 자리
const PAD = 110;
const YELLOW = '#F6C65B'; // LED와 같은 금색
const FALLBACK_SANS = "Pretendard, 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif";
// next/font는 글꼴 이름을 바꿔 붙이므로, 페이지에 실제로 적용된 이름을 그대로 쓴다
let SANS = FALLBACK_SANS;

export interface CardImageInput {
  content: string;
  sloganLabel: string; // 2027년 표어
  slogan: string; // 복음의 능력이 나타나는 교회!
  sloganHighlight: string; // 복음의 능력
  sloganVerse: string; // (롬 1:16)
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

/** 한 글자씩 재서 폭에 맞게 줄바꿈 (한글은 어절 단위가 아니어도 자연스러움, 줄바꿈 문자 유지) */
function wrap(ctx: CanvasRenderingContext2D, text: string, maxW: number): string[] {
  const out: string[] = [];
  for (const para of text.replace(/\r\n?/g, '\n').split('\n')) {
    if (!para.trim()) {
      out.push('');
      continue;
    }
    // 띄어쓰기 단위로 먼저 시도, 한 어절이 너무 길면 글자 단위
    const words = para.split(/(\s+)/);
    let line = '';
    for (const w of words) {
      const test = line + w;
      if (ctx.measureText(test).width <= maxW) {
        line = test;
        continue;
      }
      if (line.trim()) out.push(line.trimEnd());
      line = '';
      if (ctx.measureText(w).width <= maxW) {
        line = w.trimStart();
        continue;
      }
      for (const ch of Array.from(w)) {
        if (ctx.measureText(line + ch).width > maxW && line) {
          out.push(line);
          line = '';
        }
        line += ch;
      }
    }
    if (line.trim()) out.push(line.trimEnd());
  }
  while (out.length && out[out.length - 1] === '') out.pop();
  return out;
}

async function ensureFonts() {
  if (typeof document === 'undefined') return;
  const fam = getComputedStyle(document.body).fontFamily;
  if (fam) SANS = `${fam}, ${FALLBACK_SANS}`;
  if (!document.fonts) return;
  try {
    await Promise.all([
      document.fonts.load(`700 60px ${SANS}`, '기도'),
      document.fonts.load(`800 60px ${SANS}`, '기도'),
      document.fonts.load(`500 60px ${SANS}`, '기도'),
    ]);
  } catch {
    // 폰트를 못 불러와도 시스템 폰트로 그린다
  }
}

function loadImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null); // 그림을 못 불러와도 하늘·불빛으로 그린다
    img.src = src;
  });
}

/** 하늘(그림 위쪽 색으로 이어지는 세로 그라데이션) + 별 */
function drawSky(ctx: CanvasRenderingContext2D, treeTop: number) {
  const g = ctx.createLinearGradient(0, 0, 0, treeTop);
  g.addColorStop(0, '#08091a');
  g.addColorStop(0.6, '#131430');
  g.addColorStop(1, TOP_COLOR); // tree-card.jpg 맨 윗줄 색
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CARD_W, treeTop + 2);
  ctx.fillStyle = 'rgb(7,10,20)'; // 그림 아래 끝 색 (그림을 못 불러왔을 때 대비)
  ctx.fillRect(0, treeTop, CARD_W, CARD_H - treeTop);

  const r = rng(2027);
  for (let i = 0; i < 120; i++) {
    const x = r() * CARD_W;
    const y = r() * treeTop;
    const s = r() * 2.2 + 0.6;
    ctx.globalAlpha = 0.2 + r() * 0.55;
    ctx.fillStyle = '#fff8e6';
    ctx.beginPath();
    ctx.arc(x, y, s, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
}

/** 나무 그림 (줄기 빛 + 전구를 모두 켠 그림, scripts/tree-assets.mjs가 만든 tree-card.jpg) */
function drawTree(ctx: CanvasRenderingContext2D, img: HTMLImageElement | null, treeTop: number) {
  if (img) ctx.drawImage(img, 0, treeTop, CARD_W, TREE_IMG_H);
  // 그림 위 경계를 하늘에 녹인다
  const fade = ctx.createLinearGradient(0, treeTop, 0, treeTop + 90);
  fade.addColorStop(0, TOP_COLOR);
  fade.addColorStop(1, TOP_COLOR.replace('rgb(', 'rgba(').replace(')', ',0)'));
  ctx.fillStyle = fade;
  ctx.fillRect(0, treeTop, CARD_W, 90);
}

function drawSlogan(ctx: CanvasRenderingContext2D, d: CardImageInput, top: number): number {
  ctx.textAlign = 'center';
  ctx.textBaseline = 'alphabetic';
  let y = top;
  if (d.sloganLabel) {
    ctx.font = `700 40px ${SANS}`;
    ctx.fillStyle = 'rgba(255,255,255,0.78)';
    ctx.fillText(d.sloganLabel, CARD_W / 2, y + 40);
    y += 76;
  }
  if (d.slogan || d.sloganVerse) {
    // 표어 + 성경 구절을 한 줄로 (2026-12-28 목사님 피드백). 표어 강조 부분만 노란색, 폭이 넘치면 함께 줄인다
    const idx = d.sloganHighlight ? d.slogan.indexOf(d.sloganHighlight) : -1;
    const main = idx >= 0
      ? [
          { t: d.slogan.slice(0, idx), c: '#ffffff' },
          { t: d.sloganHighlight, c: YELLOW },
          { t: d.slogan.slice(idx + d.sloganHighlight.length), c: '#ffffff' },
        ]
      : [{ t: d.slogan, c: '#ffffff' }];
    let size = 62;
    const sloganFont = () => `800 ${size}px ${SANS}`;
    const verseFont = () => `600 ${Math.round(size * 0.62)}px ${SANS}`;
    const gap = () => (d.slogan && d.sloganVerse ? size * 0.25 : 0);
    const widths = () => {
      ctx.font = sloganFont();
      const m = ctx.measureText(d.slogan).width;
      ctx.font = verseFont();
      return m + gap() + ctx.measureText(d.sloganVerse).width;
    };
    while (widths() > CARD_W - PAD * 2 && size > 36) size -= 2;
    let x = CARD_W / 2 - widths() / 2;
    ctx.textAlign = 'left';
    ctx.font = sloganFont();
    for (const p of main) {
      if (!p.t) continue;
      ctx.fillStyle = p.c;
      ctx.fillText(p.t, x, y + size);
      x += ctx.measureText(p.t).width;
    }
    if (d.sloganVerse) {
      ctx.font = verseFont();
      ctx.fillStyle = 'rgba(255,255,255,0.7)';
      ctx.fillText(d.sloganVerse, x + gap(), y + size);
    }
    ctx.textAlign = 'center';
    y += size + 24;
  }
  return y;
}

function roundRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.arcTo(x + w, y, x + w, y + h, r);
  ctx.arcTo(x + w, y + h, x, y + h, r);
  ctx.arcTo(x, y + h, x, y, r);
  ctx.arcTo(x, y, x + w, y, r);
  ctx.closePath();
}

/** 기도카드 이미지를 그려 PNG Blob으로 */
export async function renderPrayerCard(d: CardImageInput): Promise<Blob> {
  await ensureFonts();
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');

  const treeTop = CARD_H - TREE_IMG_H;
  const img = await loadImage(TREE_CARD_IMAGE);
  drawSky(ctx, treeTop);
  // 아래: 빛나는 기도의 나무 (먼저 그려 글 패널이 위에 오게)
  drawTree(ctx, img, treeTop);
  // 표어 (시계 자리 아래부터)
  let y = drawSlogan(ctx, d, CLOCK_ZONE);

  // 기도 패널: 표어 아래 ~ 나무 수관 위쪽 일부까지 (반투명)
  const panelTop = y + 28;
  const panelBottomMax = treeTop + (112 - assets.card.y) * (assets.card.imageW / assets.card.w); // 나무 꼭대기(무대 y≈124) 바로 위까지 → 나무를 가리지 않게
  const panelX = PAD - 30;
  const panelW = CARD_W - panelX * 2;
  const innerW = panelW - 120;

  // 글자 크기: 64px부터 줄여 가며 나무 위에 다 들어가는 크기로.
  // 줄바꿈이 많아 40px로도 안 들어가면 줄을 이어 붙여 다시 맞춘다 (100자면 언제나 들어감)
  const headH = 130; // "나의 기도제목" + 구분선
  const padTop = 40; // 구분선 아래
  const padBottom = 50;
  const maxTextH = panelBottomMax - panelTop - headH - padTop - padBottom;
  let size = 64;
  let lines: string[] = [];
  const fit = (text: string, min: number): boolean => {
    for (size = 64; size >= min; size -= 2) {
      ctx.font = `500 ${size}px ${SANS}`;
      lines = wrap(ctx, text, innerW);
      if (lines.length * size * 1.5 <= maxTextH) return true;
    }
    size = min;
    return false;
  };
  if (!fit(d.content, 40)) fit(d.content.replace(/\s*\n\s*/g, ' '), 30);
  const textH = lines.length * size * 1.5;
  const panelH = headH + padTop + textH + padBottom;

  ctx.save();
  roundRect(ctx, panelX, panelTop, panelW, panelH, 44);
  ctx.fillStyle = 'rgba(10, 8, 26, 0.58)'; // LED 기도 카드와 같은 어두운 반투명
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 214, 140, 0.28)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();

  // 제목
  ctx.textAlign = 'center';
  ctx.font = `800 54px ${SANS}`;
  ctx.fillStyle = YELLOW;
  ctx.fillText('나의 기도제목', CARD_W / 2, panelTop + 92);
  const lineG = ctx.createLinearGradient(panelX + 80, 0, panelX + panelW - 80, 0);
  lineG.addColorStop(0, 'rgba(246,198,91,0)');
  lineG.addColorStop(0.5, 'rgba(246,198,91,0.8)');
  lineG.addColorStop(1, 'rgba(246,198,91,0)');
  ctx.fillStyle = lineG;
  ctx.fillRect(panelX + 80, panelTop + 124, panelW - 160, 3);

  // 기도 내용
  y = panelTop + headH + padTop;
  ctx.font = `500 ${size}px ${SANS}`;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = lines.length <= 3 ? 'center' : 'left';
  const tx = lines.length <= 3 ? CARD_W / 2 : panelX + 60;
  for (const line of lines) {
    ctx.fillText(line, tx, y + size);
    y += size * 1.5;
  }
  return await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/png')
  );
}
