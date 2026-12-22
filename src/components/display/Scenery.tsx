'use client';

// LED 배경 (시안 pastor-main / pastor-live): 밤하늘 → 보랏빛 → 지평선 노을, 해, 풀밭 실루엣.
// 전부 CSS 그라데이션과 정적인 SVG라 그리는 비용이 거의 없다.

import { memo, useMemo } from 'react';

export type SkyVariant = 'sunset' | 'night';

/** 하늘. sunset = 접속 안내(노을이 넓게), night = 실시간·합심기도(지평선만 은은하게) */
export const Sky = memo(function Sky({ variant, glowX = 960 }: { variant: SkyVariant; glowX?: number }) {
  const base =
    variant === 'sunset'
      ? 'linear-gradient(180deg, #0b0f3a 0%, #1b1a55 28%, #3d2a6e 50%, #7a3f7c 66%, #c4607a 78%, #f0955c 88%, #f7b866 93%)'
      : 'linear-gradient(180deg, #070a26 0%, #0d1240 35%, #1d1a55 62%, #3a2766 76%, #6b3a6e 84%, #b55a5f 90%)';
  const glow =
    variant === 'sunset'
      ? `radial-gradient(ellipse 900px 420px at ${glowX}px 960px, rgba(255,214,140,0.85) 0%, rgba(255,160,90,0.35) 45%, rgba(255,140,90,0) 75%)`
      : `radial-gradient(ellipse 620px 260px at ${glowX}px 900px, rgba(255,170,90,0.75) 0%, rgba(240,120,90,0.25) 50%, rgba(240,120,90,0) 80%)`;
  return <div className="absolute inset-0" style={{ background: `${glow}, ${base}` }} aria-hidden="true" />;
});

/** 지평선의 해 (접속 안내) */
export const Sun = memo(function Sun({ cx, cy, r }: { cx: number; cy: number; r: number }) {
  return (
    <div
      aria-hidden="true"
      className="absolute rounded-full"
      style={{
        left: cx - r,
        top: cy - r,
        width: r * 2,
        height: r * 2,
        background: 'radial-gradient(circle at 50% 55%, #fffbe6 0%, #ffe9a6 45%, #ffc96b 75%, #ffb257 100%)',
        boxShadow: '0 0 120px 50px rgba(255,190,110,0.45)',
      }}
    />
  );
});

function seeded(seed: number) {
  let s = seed;
  return () => {
    s = (s * 16807) % 2147483647;
    return (s - 1) / 2147483646;
  };
}

/** 풀밭 실루엣: top부터 아래로 채움. 풀잎 끝이 들쭉날쭉한 path 하나 */
export const Grass = memo(function Grass({ top, height = 1080 - top, color = '#05060c' }: { top: number; height?: number; color?: string }) {
  const d = useMemo(() => {
    const rand = seeded(1231);
    let path = `M0 ${height} L0 26`;
    for (let x = 0; x <= 1920; ) {
      const w = 3 + rand() * 6;
      const tip = 2 + rand() * 22;
      path += ` L${(x + w / 2).toFixed(1)} ${(26 - tip).toFixed(1)} L${(x + w).toFixed(1)} ${(22 + rand() * 6).toFixed(1)}`;
      x += w;
    }
    return `${path} L1920 ${height} Z`;
  }, [height]);
  return (
    <svg className="absolute left-0" style={{ top }} width={1920} height={height} viewBox={`0 0 1920 ${height}`} aria-hidden="true">
      <path d={d} fill={color} />
    </svg>
  );
});

/** 금빛 가로선 (시안의 장식선) */
export function GoldLine({ x, y, w, fadeLeft = true, fadeRight = true }: { x: number; y: number; w: number; fadeLeft?: boolean; fadeRight?: boolean }) {
  return (
    <div
      aria-hidden="true"
      className="absolute h-[3px]"
      style={{
        left: x,
        top: y,
        width: w,
        background: `linear-gradient(90deg, ${fadeLeft ? 'rgba(255,190,90,0)' : '#ffbf5a'} 0%, #ffcf6e 50%, ${fadeRight ? 'rgba(255,190,90,0)' : '#ffbf5a'} 100%)`,
        boxShadow: '0 0 12px rgba(255,190,90,0.6)',
      }}
    />
  );
}
