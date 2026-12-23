'use client';

// 기도카드 이미지 저장 시트 (E): 폰 안에서 그림 생성 → 미리보기 → 공유(사진에 저장) 또는 내려받기
// 아이폰: 공유 시트의 '이미지 저장', 안 되면 이미지를 길게 눌러 '사진 앱에 저장'
// 안드로이드·PC: 공유 시트 또는 파일 내려받기

import { useEffect, useState } from 'react';
import { DownloadIcon } from '@/components/member/icons';
import type { MyPrayer } from '@/lib/member/myPrayers';
import type { PublicEventInfo } from '@/lib/member/rest';

function isIos() {
  if (typeof navigator === 'undefined') return false;
  return /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
}

export function PrayerCardSheet({
  prayer,
  name,
  info,
  onClose,
}: {
  prayer: MyPrayer;
  name: string;
  info: PublicEventInfo | null;
  onClose: () => void;
}) {
  const [blob, setBlob] = useState<Blob | null>(null);
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState(false);
  const [hint, setHint] = useState<string | null>(null);
  const ios = isIos();

  useEffect(() => {
    let cancelled = false;
    let made: string | null = null;
    (async () => {
      try {
        const { renderPrayerCard } = await import('@/lib/member/prayerCardImage');
        const b = await renderPrayerCard({
          content: prayer.content,
          name: prayer.namePublic ? name : null,
          sloganLabel: info?.slogan_label ?? '',
          slogan: info?.slogan ?? '',
          sloganHighlight: info?.slogan_highlight ?? '',
          sloganVerse: info?.slogan_verse ?? '',
          title: info?.title ?? '',
          footer: info?.church_name ?? '',
        });
        if (cancelled) return;
        made = URL.createObjectURL(b);
        setBlob(b);
        setUrl(made);
      } catch {
        if (!cancelled) setError(true);
      }
    })();
    return () => {
      cancelled = true;
      if (made) URL.revokeObjectURL(made);
    };
  }, [prayer, name, info]);

  // 뒤 화면 스크롤 막기
  useEffect(() => {
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = prev;
    };
  }, []);

  const fileName = `기도카드_${new Date(prayer.at).toISOString().slice(0, 10)}.png`;

  async function save() {
    if (!blob || !url) return;
    const file = new File([blob], fileName, { type: 'image/png' });
    const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
    if (nav.share && nav.canShare?.({ files: [file] })) {
      try {
        await nav.share({ files: [file] });
        return;
      } catch (e) {
        if ((e as Error)?.name === 'AbortError') return; // 사용자가 닫음
      }
    }
    if (ios) {
      setHint("위 그림을 손가락으로 길게 누른 뒤 '사진 앱에 저장'을 눌러 주세요.");
      return;
    }
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setHint("저장했어요. 사진(갤러리)에 없으면 '내 파일'의 다운로드에서 찾아 주세요.");
  }

  return (
    <div role="dialog" aria-modal="true" aria-labelledby="card-sheet-title" className="fixed inset-0 z-50 flex flex-col bg-black/70">
      <div className="mt-auto max-h-[94dvh] overflow-y-auto rounded-t-[20px] bg-paper px-gutter pb-8 pt-5">
        <div className="flex items-center justify-between">
          <h2 id="card-sheet-title" className="text-section font-bold text-ink">
            나의 기도카드
          </h2>
          <button type="button" onClick={onClose} className="h-touch px-3 text-label-lg font-bold text-ink-sub">
            닫기
          </button>
        </div>
        <p className="mt-1 text-body text-ink-sub">잠금화면 배경으로 두고 한 해 동안 함께 기도해요. 위쪽은 시계 자리로 비워 두었어요.</p>

        <div className="mt-item flex justify-center">
          {url ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={url} alt="나의 기도카드 이미지" className="h-auto w-[62%] max-w-[300px] rounded-[14px] shadow-lg" />
          ) : (
            <div className="flex aspect-[1170/2532] w-[62%] max-w-[300px] items-center justify-center rounded-[14px] bg-paper-2 text-body text-ink-sub">
              {error ? '그림을 만들지 못했어요. 닫고 다시 눌러 주세요.' : '그림을 만드는 중이에요…'}
            </div>
          )}
        </div>

        {hint && (
          <p role="status" className="mt-item rounded-ui bg-paper-2 px-4 py-3 text-sub-lg font-semibold text-ink">
            {hint}
          </p>
        )}

        <button
          type="button"
          disabled={!blob}
          onClick={save}
          className="mt-item flex h-btn w-full items-center justify-center gap-2 rounded-ui bg-accent text-label-lg font-bold text-accent-fg disabled:opacity-50"
        >
          <DownloadIcon size={22} />
          사진에 저장하기
        </button>
        {ios && <p className="mt-2 text-center text-sub text-ink-sub">저장이 안 되면 그림을 길게 눌러 &apos;사진 앱에 저장&apos;을 눌러 주세요.</p>}
      </div>
    </div>
  );
}
