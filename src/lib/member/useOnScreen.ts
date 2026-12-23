'use client';

// 칸이 화면에 보이는지 (조금 앞서 미리: rootMargin). 보일 때만 폴링해 서버 요청을 줄인다
import { RefObject, useEffect, useState } from 'react';

export function useOnScreen(ref: RefObject<Element | null>, rootMargin = '200px'): boolean {
  const [on, setOn] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setOn(true);
      return;
    }
    const io = new IntersectionObserver(([e]) => setOn(e.isIntersecting), { rootMargin });
    io.observe(el);
    return () => io.disconnect();
  }, [ref, rootMargin]);
  return on;
}

/** 휴대폰 자판이 올라오면 그 높이만큼 (아래 버튼을 자판 위로)
 *  - 글 쓰는 칸에 커서가 있고, 줄어든 높이가 150px 넘을 때만 자판으로 본다
 *  - 스크롤할 때 주소창이 숨었다 나오며 생기는 높이 변화(50~100px)는 0으로 → 버튼이 따로 들썩이지 않음 */
export function useKeyboardInset(): number {
  const [inset, setInset] = useState(0);
  useEffect(() => {
    const vv = typeof window !== 'undefined' ? window.visualViewport : null;
    if (!vv) return;
    const update = () => {
      const a = document.activeElement;
      const typing = !!a && (a.tagName === 'TEXTAREA' || (a.tagName === 'INPUT' && (a as HTMLInputElement).type === 'text'));
      const gap = Math.round(window.innerHeight - vv.height - vv.offsetTop);
      setInset(typing && gap > 150 ? gap : 0);
    };
    update();
    vv.addEventListener('resize', update);
    vv.addEventListener('scroll', update);
    document.addEventListener('focusin', update);
    document.addEventListener('focusout', update);
    return () => {
      document.removeEventListener('focusin', update);
      document.removeEventListener('focusout', update);
      vv.removeEventListener('resize', update);
      vv.removeEventListener('scroll', update);
    };
  }, []);
  return inset;
}
