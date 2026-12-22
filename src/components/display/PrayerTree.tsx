'use client';

// 기도의 나무 (SVG). 송출 PC에서 끊기지 않게: 움직이는 것은 새로 켜진 불빛의 짧은 연출뿐이고,
// 나머지는 정적인 SVG라 한 번 그린 뒤에는 다시 그리지 않는다.
// variant: silhouette(접속 안내 — 빛 없는 그림자) | lights(실시간 — 기도 1건마다 불빛 1개)

import { memo, useEffect, useMemo, useRef, useState } from 'react';
import { MAIN_BRANCHES, TREE_VIEW, treeGeometry, treeLights } from '@/lib/display/treeGeometry';

const NEW_LIGHT_MS = 1600;

function PrayerTreeImpl({
  size,
  lit = 0,
  every = 50,
  fullAt = 300,
  variant = 'lights',
  trunkColor = '#0a0710',
  lightScale = 1,
}: {
  size: number;
  lit?: number;
  every?: number;
  fullAt?: number;
  variant?: 'silhouette' | 'lights';
  trunkColor?: string;
  lightScale?: number; // 나무를 작게 그릴 때 불빛이 너무 작아지지 않게
}) {
  const g = treeGeometry();
  const showLights = variant === 'lights';
  const { lights, glowingBranches, full } = useMemo(
    () => (showLights ? treeLights(lit, every, fullAt) : { lights: [], glowingBranches: new Set<number>(), full: false }),
    [showLights, lit, every, fullAt]
  );

  // 새로 켜진 불빛만 짧게 연출 (처음 그릴 때는 연출 없음)
  const prevLit = useRef<number | null>(null);
  const [newFrom, setNewFrom] = useState<number>(Infinity);
  useEffect(() => {
    if (!showLights) return;
    const prev = prevLit.current;
    prevLit.current = lights.length;
    if (prev === null || lights.length <= prev) return;
    setNewFrom(prev);
    const t = setTimeout(() => setNewFrom(Infinity), NEW_LIGHT_MS);
    return () => clearTimeout(t);
  }, [lights.length, showLights]);

  const glowPaths = g.paths.filter((p) => full || (p.branch >= 0 && glowingBranches.has(p.branch)));
  const k = lightScale;

  return (
    <svg width={size} height={size} viewBox={`0 0 ${TREE_VIEW} ${TREE_VIEW}`} aria-hidden="true" style={{ overflow: 'visible' }}>
      <defs>
        <radialGradient id="tree-light" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#fffbe8" />
          <stop offset="45%" stopColor="#ffd27a" />
          <stop offset="100%" stopColor="#ff9d2e" stopOpacity="0" />
        </radialGradient>
        <radialGradient id="tree-aura" cx="50%" cy="50%" r="50%">
          <stop offset="0%" stopColor="#ffc35c" stopOpacity="0.55" />
          <stop offset="60%" stopColor="#ff9a3c" stopOpacity="0.18" />
          <stop offset="100%" stopColor="#ff9a3c" stopOpacity="0" />
        </radialGradient>
        <filter id="tree-glow" x="-20%" y="-20%" width="140%" height="140%">
          <feGaussianBlur stdDeviation="9" />
        </filter>
      </defs>

      {/* 나무 전체가 빛날 때: 수관 뒤 은은한 빛 */}
      {full && <ellipse cx={500} cy={430} rx={470} ry={360} fill="url(#tree-aura)" />}

      {/* 빛나는 가지: 흐린 금빛 + 선명한 금빛 선 */}
      {glowPaths.length > 0 && (
        <g stroke="#ffb547" strokeLinecap="round" fill="none" filter="url(#tree-glow)" opacity={0.9}>
          {glowPaths.map((p, i) => (
            <path key={i} d={p.d} strokeWidth={p.w + 10} />
          ))}
        </g>
      )}

      {/* 나무 (그림자) */}
      <g stroke={trunkColor} strokeLinecap="round" fill="none">
        {g.paths.map((p, i) => (
          <path key={i} d={p.d} strokeWidth={p.w} />
        ))}
      </g>

      {glowPaths.length > 0 && (
        <g stroke="#ffd98a" strokeLinecap="round" fill="none" opacity={0.85}>
          {glowPaths.map((p, i) => (
            <path key={i} d={p.d} strokeWidth={Math.max(1, p.w * 0.45)} />
          ))}
        </g>
      )}

      {/* 불빛 */}
      {showLights && (
        <g>
          {lights.map((l) =>
            l.i >= newFrom ? (
              <g key={l.i} className="tree-light-new" style={{ transformOrigin: `${l.x}px ${l.y}px` }}>
                <circle cx={l.x} cy={l.y} r={30 * k} fill="url(#tree-light)" />
                <circle cx={l.x} cy={l.y} r={7 * k} fill="#fffbe8" />
              </g>
            ) : (
              <g key={l.i}>
                <circle cx={l.x} cy={l.y} r={17 * k} fill="url(#tree-light)" opacity={0.75} />
                <circle cx={l.x} cy={l.y} r={5.5 * k} fill="#fff3c4" />
              </g>
            )
          )}
        </g>
      )}
    </svg>
  );
}

export const PrayerTree = memo(PrayerTreeImpl);

/** 접속 안내 등에서 가지 수 확인용 */
export const TREE_MAIN_BRANCHES = MAIN_BRANCHES;
