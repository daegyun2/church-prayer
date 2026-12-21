'use client';

import { useMemo } from 'react';
import { generateQrMatrix } from '@/lib/qrcode';

/** 순수 SVG QR (외부 서비스 미사용, church-cafe qrcode.ts) */
export function QrSvg({ text, size, fg = '#05070f', bg = '#fbf7ee', quiet = 4 }: { text: string; size: number; fg?: string; bg?: string; quiet?: number }) {
  const matrix = useMemo(() => (text ? generateQrMatrix(text) : []), [text]);
  if (!matrix.length) return null;
  const n = matrix.length + quiet * 2;
  let d = '';
  matrix.forEach((row, y) =>
    row.forEach((on, x) => {
      if (on) d += `M${x + quiet} ${y + quiet}h1v1h-1z`;
    })
  );
  return (
    <svg width={size} height={size} viewBox={`0 0 ${n} ${n}`} shapeRendering="crispEdges" role="img" aria-label={`접속 QR 코드: ${text}`}>
      <rect width={n} height={n} fill={bg} />
      <path d={d} fill={fg} />
    </svg>
  );
}
