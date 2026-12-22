// 나의 기도카드 이미지 (E) — 폰 브라우저 안에서 canvas로 그린다 (서버 요청 없음)
// 세로 1170×2532 (아이폰 잠금화면 비율). 위쪽 35%는 잠금화면 시계 자리로 비운다 (하늘·별만)
// 구성: 2027 표어 → "나의 기도제목" → 내 기도 (자동 줄바꿈·글자 크기 조절) → 기도 문구 → 빛나는 기도의 나무
// 저장 버튼을 누를 때만 불러온다 (dynamic import) → 성도 페이지 첫 로딩 크기에 영향 없음

import { TREE_VIEW, treeGeometry, treeLights } from '@/lib/display/treeGeometry';

export const CARD_W = 1170;
export const CARD_H = 2532;
const CLOCK_ZONE = Math.round(CARD_H * 0.35); // 886px: 시계·날짜 자리
const PAD = 110;
const YELLOW = '#ffd84a';
const FALLBACK_SANS = "Pretendard, 'Apple SD Gothic Neo', 'Noto Sans KR', sans-serif";
// next/font는 글꼴 이름을 바꿔 붙이므로, 페이지에 실제로 적용된 이름을 그대로 쓴다
let SANS = FALLBACK_SANS;

export interface CardImageInput {
  content: string;
  name: string | null; // 실명이면 이름, 익명이면 null
  sloganLabel: string; // 2027년 표어
  slogan: string; // 복음의 능력이 나타나는 교회!
  sloganHighlight: string; // 복음의 능력
  sloganVerse: string; // (롬 1:16)
  title: string; // 복음의 빛, 기도의 빛
  footer: string; // 교회 이름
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

function drawBackground(ctx: CanvasRenderingContext2D) {
  const g = ctx.createLinearGradient(0, 0, 0, CARD_H);
  g.addColorStop(0, '#070a24');
  g.addColorStop(0.35, '#121445');
  g.addColorStop(0.7, '#2a1f5c');
  g.addColorStop(0.88, '#6b3d6e');
  g.addColorStop(1, '#c46a4a');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, CARD_W, CARD_H);

  // 지평선 빛
  const glow = ctx.createRadialGradient(CARD_W / 2, CARD_H + 120, 40, CARD_W / 2, CARD_H + 120, 900);
  glow.addColorStop(0, 'rgba(255,190,110,0.75)');
  glow.addColorStop(1, 'rgba(255,190,110,0)');
  ctx.fillStyle = glow;
  ctx.fillRect(0, CARD_H - 1000, CARD_W, 1000);

  // 별 (고정 시드)
  const r = rng(2027);
  for (let i = 0; i < 140; i++) {
    const x = r() * CARD_W;
    const y = r() * CARD_H * 0.62;
    const s = r() * 2.4 + 0.6;
    ctx.globalAlpha = 0.25 + r() * 0.6;
    ctx.fillStyle = '#fff8e6';
    ctx.beginPath();
    ctx.arc(x, y, s, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.globalAlpha = 1;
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
  if (d.slogan) {
    // 강조 부분만 노란색. 폭이 넘치면 글자를 줄인다
    let size = 62;
    ctx.font = `800 ${size}px ${SANS}`;
    while (ctx.measureText(d.slogan).width > CARD_W - PAD * 2 && size > 36) {
      size -= 2;
      ctx.font = `800 ${size}px ${SANS}`;
    }
    const total = ctx.measureText(d.slogan).width;
    let x = CARD_W / 2 - total / 2;
    const idx = d.sloganHighlight ? d.slogan.indexOf(d.sloganHighlight) : -1;
    const parts =
      idx >= 0
        ? [
            { t: d.slogan.slice(0, idx), c: '#ffffff' },
            { t: d.sloganHighlight, c: YELLOW },
            { t: d.slogan.slice(idx + d.sloganHighlight.length), c: '#ffffff' },
          ]
        : [{ t: d.slogan, c: '#ffffff' }];
    ctx.textAlign = 'left';
    for (const p of parts) {
      if (!p.t) continue;
      ctx.fillStyle = p.c;
      ctx.fillText(p.t, x, y + size);
      x += ctx.measureText(p.t).width;
    }
    ctx.textAlign = 'center';
    y += size + 24;
  }
  if (d.sloganVerse) {
    ctx.font = `600 38px ${SANS}`;
    ctx.fillStyle = 'rgba(255,255,255,0.7)';
    ctx.fillText(d.sloganVerse, CARD_W / 2, y + 38);
    y += 62;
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

function drawTree(ctx: CanvasRenderingContext2D, cx: number, baseY: number, size: number) {
  const g = treeGeometry();
  const k = size / TREE_VIEW;
  const left = cx - size / 2;
  const top = baseY - size;
  ctx.save();
  ctx.translate(left, top);
  ctx.scale(k, k);

  // 나무 전체가 빛나는 모습 (기도가 가득 찬 나무)
  const aura = ctx.createRadialGradient(500, 430, 20, 500, 430, 520);
  aura.addColorStop(0, 'rgba(255,195,92,0.55)');
  aura.addColorStop(0.6, 'rgba(255,154,60,0.16)');
  aura.addColorStop(1, 'rgba(255,154,60,0)');
  ctx.fillStyle = aura;
  ctx.fillRect(-40, -60, 1080, 1000);

  ctx.lineCap = 'round';
  // 금빛 번짐
  ctx.strokeStyle = 'rgba(255,181,71,0.55)';
  ctx.filter = 'blur(8px)';
  for (const p of g.paths) {
    ctx.lineWidth = p.w + 10;
    ctx.stroke(new Path2D(p.d));
  }
  ctx.filter = 'none';
  // 가지
  for (const p of g.paths) {
    ctx.strokeStyle = p.branch < 0 ? '#2a1a12' : '#ffcf7a';
    ctx.lineWidth = p.w;
    ctx.stroke(new Path2D(p.d));
  }
  // 불빛
  const { lights } = treeLights(300, 50, 300);
  for (const l of lights) {
    const rad = 13;
    const lg = ctx.createRadialGradient(l.x, l.y, 0, l.x, l.y, rad);
    lg.addColorStop(0, '#fffbe8');
    lg.addColorStop(0.45, '#ffd27a');
    lg.addColorStop(1, 'rgba(255,157,46,0)');
    ctx.fillStyle = lg;
    ctx.beginPath();
    ctx.arc(l.x, l.y, rad, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

/** 기도카드 이미지를 그려 PNG Blob으로 */
export async function renderPrayerCard(d: CardImageInput): Promise<Blob> {
  await ensureFonts();
  const canvas = document.createElement('canvas');
  canvas.width = CARD_W;
  canvas.height = CARD_H;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('canvas');

  drawBackground(ctx);

  // 아래: 풀밭 위 빛나는 나무 (먼저 그려 글 패널이 위에 오게)
  const treeSize = 620;
  drawTree(ctx, CARD_W / 2, CARD_H - 120, treeSize);
  // 풀밭 실루엣
  const r = rng(16);
  ctx.fillStyle = '#07050c';
  ctx.beginPath();
  ctx.moveTo(0, CARD_H);
  for (let x = 0; x <= CARD_W; x += 9) {
    ctx.lineTo(x, CARD_H - 120 - r() * 34);
    ctx.lineTo(x + 4, CARD_H - 104);
  }
  ctx.lineTo(CARD_W, CARD_H);
  ctx.closePath();
  ctx.fill();

  // 표어 (시계 자리 아래부터)
  let y = drawSlogan(ctx, d, CLOCK_ZONE);

  // 기도 패널: 표어 아래 ~ 나무 수관 위쪽 일부까지 (반투명)
  const panelTop = y + 28;
  const panelBottomMax = CARD_H - 120 - treeSize * 0.68; // 나무 꼭대기와 살짝만 겹치게
  const panelX = PAD - 30;
  const panelW = CARD_W - panelX * 2;
  const innerW = panelW - 120;

  // 글자 크기: 64px부터 줄여 가며 패널 안에 들어가는 크기 (최소 30px, 그래도 넘치면 패널을 아래로 늘림)
  const headH = 130; // "나의 기도제목" + 구분선
  const prayerLineH = 90; // 기도 문구
  const nameH = d.name ? 70 : 0;
  const maxTextH = panelBottomMax - panelTop - headH - prayerLineH - nameH - 110;
  let size = 64;
  let lines: string[] = [];
  for (; size >= 30; size -= 2) {
    ctx.font = `500 ${size}px ${SANS}`;
    lines = wrap(ctx, d.content, innerW);
    if (lines.length * size * 1.5 <= maxTextH) break;
  }
  size = Math.max(size, 30);
  ctx.font = `500 ${size}px ${SANS}`;
  lines = wrap(ctx, d.content, innerW);
  const textH = lines.length * size * 1.5;
  const panelH = headH + textH + nameH + prayerLineH + 110;

  ctx.save();
  roundRect(ctx, panelX, panelTop, panelW, panelH, 44);
  ctx.fillStyle = 'rgba(20, 18, 60, 0.55)';
  ctx.fill();
  ctx.strokeStyle = 'rgba(200, 190, 255, 0.35)';
  ctx.lineWidth = 3;
  ctx.stroke();
  ctx.restore();

  // 제목
  ctx.textAlign = 'center';
  ctx.font = `800 54px ${SANS}`;
  ctx.fillStyle = YELLOW;
  ctx.fillText('나의 기도제목', CARD_W / 2, panelTop + 92);
  const lineG = ctx.createLinearGradient(panelX + 80, 0, panelX + panelW - 80, 0);
  lineG.addColorStop(0, 'rgba(255,216,74,0)');
  lineG.addColorStop(0.5, 'rgba(255,216,74,0.8)');
  lineG.addColorStop(1, 'rgba(255,216,74,0)');
  ctx.fillStyle = lineG;
  ctx.fillRect(panelX + 80, panelTop + 124, panelW - 160, 3);

  // 기도 내용
  y = panelTop + headH + 40;
  ctx.font = `500 ${size}px ${SANS}`;
  ctx.fillStyle = '#ffffff';
  ctx.textAlign = lines.length <= 3 ? 'center' : 'left';
  const tx = lines.length <= 3 ? CARD_W / 2 : panelX + 60;
  for (const line of lines) {
    ctx.fillText(line, tx, y + size);
    y += size * 1.5;
  }
  if (d.name) {
    ctx.textAlign = 'right';
    ctx.font = `700 40px ${SANS}`;
    ctx.fillStyle = 'rgba(255,255,255,0.8)';
    ctx.fillText(`— ${d.name}`, panelX + panelW - 60, y + 56);
    y += nameH;
  }
  ctx.textAlign = 'center';
  ctx.font = `600 36px ${SANS}`;
  ctx.fillStyle = 'rgba(255, 230, 170, 0.92)';
  ctx.fillText('주님, 이 기도를 기억해 주시고 응답하여 주옵소서.', CARD_W / 2, y + 80);

  // 맨 아래: 제목 · 교회 이름
  ctx.font = `700 34px ${SANS}`;
  ctx.fillStyle = 'rgba(255,255,255,0.75)';
  ctx.fillText([d.title, d.footer].filter(Boolean).join('  ·  '), CARD_W / 2, CARD_H - 46);

  return await new Promise<Blob>((resolve, reject) =>
    canvas.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/png')
  );
}
