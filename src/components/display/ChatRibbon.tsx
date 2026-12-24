'use client';

// 응원 댓글 리본 (2026-12-24 사용자 요청)
// 댓글이 리본이 되어 화면 아래에서 크게 들어와 나무 앞을 지나고, 줄기 뒤로 한 바퀴 감아 돈 뒤
// 점점 멀어지며 하늘로 사라진다. 길은 두 개(좌우 대칭, src/lib/display/ribbonPath.ts).
// - 같은 길에서는 앞 리본의 꼬리가 지나가야 다음 리본이 들어온다 → 글이 겹치지 않고 나무도 보인다
// - 기다리는 댓글 중 같은 글은 한 리본으로 묶는다: "김은혜 외 3명  아멘🙏" → 빠른 응원이 몰려도 모두 담긴다
// - 리본이 없을 때는 아무것도 그리지 않는다

import { MutableRefObject, memo, useEffect, useRef } from 'react';
import { CHAT_FIRST, type ChatTail } from '@/lib/display/chatTail';
import { PATH_STEP, RIBBON_PATHS, TRUNK_OUTLINE, type RibbonPath } from '@/lib/display/ribbonPath';
import type { QueueItem } from '@/types/display';

const BOX = { x: 944, y: 0, w: 976, h: 1080 }; // 기도 카드 오른쪽만
const SPEED = 280; // 리본 px/초
const SPEED_BUSY = 440; // 밀렸을 때
const BUSY_FROM = 4; // 기다리는 리본이 이보다 많으면 빨라짐
const GAP = 90; // 같은 길의 앞뒤 리본 사이
const LAUNCH_GAP_MS = 900; // 두 길이 동시에 출발하지 않게
const FRAME_MS = 1000 / 30;
const RES = 1.5; // 글 그림 해상도 (가까울 때 커지므로)
const PAD = 44;
const TAIL = 20; // 양 끝 제비꼬리 깊이
const WAVE = 6; // 살랑이는 높이
const MAX_TEXT_W = 900;
const SKY_FADE_FROM = 380; // 이 높이부터 흐려져
const SKY_FADE_TO = 235; // 여기서 사라짐

interface Ribbon {
  items: QueueItem[];
  path: RibbonPath;
  head: number;
  tex: HTMLCanvasElement;
  w: number;
  h: number;
}

function wrapText(g: CanvasRenderingContext2D, text: string, max: number): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    const next = line ? `${line} ${word}` : word;
    if (g.measureText(next).width <= max) {
      line = next;
      continue;
    }
    if (line) lines.push(line);
    line = '';
    for (const ch of word) {
      if (g.measureText(line + ch).width > max) {
        lines.push(line);
        line = '';
      }
      line += ch;
    }
  }
  if (line) lines.push(line);
  return lines.length ? lines : [''];
}

/** 이름 + 글을 투명 바탕에 미리 그려 둔다 (리본 바탕은 화면에서 따로 칠함) */
function makeTexture(items: QueueItem[], family: string): { tex: HTMLCanvasElement; w: number; h: number } {
  const tex = document.createElement('canvas');
  const g = tex.getContext('2d')!;
  const text = items[0].content;
  const name = items.length > 1 ? `${items[0].name} 외 ${items.length - 1}명` : items[0].name;
  const nameFont = `700 24px ${family}`;
  // 짧은 글은 한 줄 크게, 긴 글은 두세 줄로
  let size = 38;
  let lines: string[] = [];
  for (const [px, max, count] of [[38, 560, 1], [32, 760, 2], [28, MAX_TEXT_W, 4]] as const) {
    size = px;
    g.font = `700 ${px}px ${family}`;
    lines = wrapText(g, text, max);
    if (lines.length <= count) break;
  }
  const textW = Math.max(...lines.map((l) => g.measureText(l).width));
  g.font = nameFont;
  const nameW = g.measureText(name).width;
  const w = Math.ceil(PAD * 2 + nameW + 16 + textW);
  const lineH = size * 1.3;
  const h = Math.ceil(lines.length * lineH + 18);
  tex.width = Math.ceil(w * RES);
  tex.height = Math.ceil(h * RES);
  g.scale(RES, RES);
  g.textBaseline = 'middle';
  g.shadowColor = 'rgba(6,5,16,0.9)';
  g.shadowBlur = 6;
  g.font = nameFont;
  g.fillStyle = '#FFD98A';
  g.fillText(name, PAD, 9 + lineH / 2 + 2);
  g.font = `700 ${size}px ${family}`;
  g.fillStyle = '#FFFAF0';
  lines.forEach((l, i) => g.fillText(l, PAD + nameW + 16, 9 + lineH * (i + 0.5) + 1));
  return { tex, w, h };
}

const smooth = (t: number) => t * t * (3 - 2 * t);
const skyAlpha = (y: number) => smooth(Math.min(1, Math.max(0, (y - SKY_FADE_TO) / (SKY_FADE_FROM - SKY_FADE_TO))));

function drawRibbon(g: CanvasRenderingContext2D, r: Ribbon, now: number, colors: { front: CanvasGradient; back: CanvasGradient; edge: CanvasGradient }) {
  const p = r.path;
  const last = p.x.length - 1;
  const i0 = Math.max(0, Math.ceil((r.head - r.w) / PATH_STEP));
  const i1 = Math.min(last, Math.floor(r.head / PATH_STEP));
  if (i1 - i0 < 1) return;
  // 천이 살랑이듯 위아래로 조금 물결
  const Y = (i: number) => p.y[i] + Math.sin(i * 0.045 - now / 420) * WAVE * p.k[i];
  const isFront = (i: number) => (p.x[i + 1] - p.x[i]) * p.dir > 0;

  // 앞면·뒷면이 바뀌는 곳에서 나눔
  const runs: { a: number; b: number; front: boolean }[] = [];
  let a = i0;
  for (let i = i0 + 1; i <= i1; i++) {
    if (i === i1 || isFront(i) !== isFront(a)) {
      runs.push({ a, b: i, front: isFront(a) });
      a = i;
    }
  }
  runs.sort((m, n) => Number(m.front) - Number(n.front)); // 뒷면 먼저
  for (const run of runs) {
    g.save();
    if (!run.front) {
      // 줄기 뒤: 줄기 윤곽 안쪽은 그리지 않는다
      g.beginPath();
      g.rect(BOX.x, BOX.y, BOX.w, BOX.h);
      TRUNK_OUTLINE.forEach(([x, y], i) => (i ? g.lineTo(x, y) : g.moveTo(x, y)));
      g.closePath();
      g.clip('evenodd');
    }
    const edge = (side: 1 | -1) => {
      if (side === -1) for (let i = run.a; i <= run.b; i++) g.lineTo(p.x[i], Y(i) - (r.h / 2) * p.k[i]);
      else for (let i = run.b; i >= run.a; i--) g.lineTo(p.x[i], Y(i) + (r.h / 2) * p.k[i]);
    };
    const notch = Math.round(TAIL / PATH_STEP);
    g.beginPath();
    edge(-1);
    if (run.b === i1 && i1 < last && run.b - run.a > notch) g.lineTo(p.x[i1 - notch], Y(i1 - notch));
    edge(1);
    if (run.a === i0 && i0 > 0 && run.b - run.a > notch) g.lineTo(p.x[i0 + notch], Y(i0 + notch));
    g.closePath();
    g.fillStyle = run.front ? colors.front : colors.back;
    g.fill();
    g.strokeStyle = colors.edge;
    g.lineWidth = 1.6;
    for (const side of [-1, 1] as const) {
      g.beginPath();
      edge(side);
      g.stroke();
    }
    if (run.front) {
      const du = PATH_STEP;
      for (let i = run.a; i < run.b; i++) {
        const alpha = skyAlpha(p.y[i]);
        if (alpha <= 0.02) continue;
        // 머리에서 얼마나 떨어진 조각인지 → 글 그림의 가로 자리 (글은 언제나 왼쪽에서 오른쪽으로 읽힘)
        const back = r.head - i * PATH_STEP;
        const ux = p.dir === -1 ? back - du : r.w - back;
        if (ux < 0 || ux + du > r.w) continue;
        const l = p.dir === -1 ? i + 1 : i; // 왼쪽 끝 점
        const m = p.dir === -1 ? i : i + 1;
        const w = p.x[m] - p.x[l];
        if (w < 0.05) continue;
        g.globalAlpha = alpha;
        // 세로로 선 띠: 가로는 눌리고 세로는 그대로, 기울기는 위아래로만
        g.setTransform(w / du, (Y(m) - Y(l)) / du, 0, p.k[i], p.x[l] - BOX.x, Y(l) - BOX.y);
        g.drawImage(r.tex, ux * RES, 0, du * RES, r.h * RES, 0, -r.h / 2, du + 0.35, r.h);
      }
    }
    g.restore();
  }
}

function ChatRibbonImpl({
  tail,
  playing,
  onShown,
  seqsRef,
}: {
  tail: ChatTail;
  playing: boolean;
  onShown: (seq: number) => void;
  seqsRef: MutableRefObject<number[]>;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const propsRef = useRef({ playing, onShown });
  propsRef.current = { playing, onShown };

  useEffect(() => {
    const canvas = canvasRef.current;
    const g = canvas?.getContext('2d');
    if (!canvas || !g) return;
    const family = `${getComputedStyle(canvas).fontFamily}, 'Apple Color Emoji', 'Segoe UI Emoji', 'Noto Color Emoji'`;
    const vertical = (rgb: string, a: number) => {
      const grad = g.createLinearGradient(0, SKY_FADE_TO, 0, SKY_FADE_FROM);
      for (let i = 0; i <= 4; i++) grad.addColorStop(i / 4, `rgba(${rgb},${a * smooth(i / 4)})`);
      return grad;
    };
    const colors = { front: vertical('62,30,40', 0.68), back: vertical('128,78,40', 0.6), edge: vertical('255,214,140', 0.85) };
    let ribbons: Ribbon[] = [];
    let turn = 0;
    let lastLaunch = -Infinity;
    let speed = SPEED;
    let raf = 0;
    let last = 0;
    const sync = () => {
      seqsRef.current = ribbons.flatMap((r) => r.items.map((i) => i.seq));
    };

    const launch = (now: number) => {
      if (now - lastLaunch < LAUNCH_GAP_MS || !tail.backlog()) return;
      for (let n = 0; n < RIBBON_PATHS.length; n++) {
        const path = RIBBON_PATHS[(turn + n) % RIBBON_PATHS.length];
        if (ribbons.some((r) => r.path === path && r.head - r.w < GAP)) continue;
        const items = tail.nextGroup();
        if (!items.length) return;
        ribbons.push({ items, path, head: 0, ...makeTexture(items, family) });
        turn = (turn + n + 1) % RIBBON_PATHS.length;
        lastLaunch = now;
        sync();
        propsRef.current.onShown(Math.max(...items.map((i) => i.seq)));
        return;
      }
    };

    const frame = (now: number) => {
      raf = 0;
      if (now - last >= FRAME_MS - 2) {
        const dt = Math.min(100, now - last) / 1000;
        last = now;
        if (propsRef.current.playing) launch(now);
        const want = tail.groups() > BUSY_FROM ? SPEED_BUSY : SPEED;
        speed += (want - speed) * Math.min(1, dt * 1.5); // 서서히 빨라지고 느려짐
        for (const r of ribbons) r.head += speed * dt;
        const alive = ribbons.filter((r) => r.head - r.w < r.path.length);
        if (alive.length !== ribbons.length) {
          ribbons = alive;
          sync();
        }
        g.setTransform(1, 0, 0, 1, 0, 0);
        g.clearRect(0, 0, BOX.w, BOX.h);
        g.setTransform(1, 0, 0, 1, -BOX.x, -BOX.y);
        for (const r of ribbons) drawRibbon(g, r, now, colors);
      }
      if (ribbons.length) raf = requestAnimationFrame(frame);
    };

    // 다른 모드에서 돌아오거나 채팅창을 다시 켜면 그동안 쌓인 것은 최신 몇 개만
    tail.trim(CHAT_FIRST);
    const t = setInterval(() => {
      if (!propsRef.current.playing) tail.trim(CHAT_FIRST); // 멈춘 동안 쌓인 것도
      else if (!raf && tail.backlog()) {
        last = performance.now() - FRAME_MS; // 첫 프레임에서 바로 출발하게
        raf = requestAnimationFrame(frame);
      }
    }, 200);

    // 숨김·삭제된 댓글은 바로 뺀다 (묶인 리본이면 그 사람만 빼고 다시 그림)
    tail.onInvalid = (valid, checked) => {
      const gone = new Set(checked.filter((s) => !valid.has(s)));
      if (!gone.size) return;
      ribbons = ribbons.flatMap((r) => {
        const items = r.items.filter((i) => !gone.has(i.seq));
        if (items.length === r.items.length) return [r];
        return items.length ? [{ ...r, items, ...makeTexture(items, family) }] : [];
      });
      sync();
    };
    return () => {
      clearInterval(t);
      if (raf) cancelAnimationFrame(raf);
      tail.onInvalid = null;
      seqsRef.current = [];
    };
  }, [tail, seqsRef]);

  return (
    <canvas
      ref={canvasRef}
      width={BOX.w}
      height={BOX.h}
      className="led-ribbons pointer-events-none absolute"
      style={{ left: BOX.x, top: BOX.y, width: BOX.w, height: BOX.h, fontFamily: 'var(--font-pretendard)' }}
      aria-hidden="true"
    />
  );
}

export const ChatRibbon = memo(ChatRibbonImpl);
