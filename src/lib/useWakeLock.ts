'use client';

import { useEffect, useState } from 'react';

interface WakeLockSentinelLike {
  released: boolean;
  release: () => Promise<void>;
  addEventListener?: (type: string, listener: () => void) => void;
}

interface NavigatorWithWakeLock {
  wakeLock?: {
    request: (type: 'screen') => Promise<WakeLockSentinelLike>;
  };
}

/**
 * 본당 LED 송출 화면이 예배 중 절전 모드로 꺼지지 않도록 유지하는 Screen Wake Lock 훅.
 * 탭이 백그라운드로 갔다가 다시 돌아올 때도 자동으로 잠금 방지를 재획득합니다.
 */
export function useWakeLock(enabled: boolean): { isWakeLockActive: boolean } {
  const [isWakeLockActive, setIsWakeLockActive] = useState(false);

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') {
      setIsWakeLockActive(false);
      return;
    }

    let sentinel: WakeLockSentinelLike | null = null;
    let isCancelled = false;

    const requestWakeLock = async () => {
      if (isCancelled || document.hidden) return;
      const nav = navigator as unknown as NavigatorWithWakeLock;
      if (!nav.wakeLock) return;

      try {
        sentinel = await nav.wakeLock.request('screen');
        if (isCancelled) {
          await sentinel.release();
          return;
        }
        setIsWakeLockActive(true);
        sentinel.addEventListener?.('release', () => {
          if (!isCancelled) setIsWakeLockActive(false);
        });
      } catch {
        // 배터리 절약 모드 또는 미지원 브라우저에서는 조용히 무시
        setIsWakeLockActive(false);
      }
    };

    requestWakeLock();

    const handleVisibilityChange = () => {
      if (!document.hidden) {
        requestWakeLock();
      }
    };

    document.addEventListener('visibilitychange', handleVisibilityChange);
    return () => {
      isCancelled = true;
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      if (sentinel && !sentinel.released) {
        sentinel.release().catch(() => {});
      }
      setIsWakeLockActive(false);
    };
  }, [enabled]);

  return { isWakeLockActive };
}
