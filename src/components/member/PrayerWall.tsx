"use client";

// 함께 기도해요 — 다른 성도의 기도 카드 (읽으며 함께 기도)
// 승인된 공개 기도만 (비공개 '담당자만' 기도는 서버 prayer_cards에 아예 없다). 익명은 '익명'
// 2026-12-24: '함께 기도합니다'(공감) 버튼과 공감 수는 뺐다 (사용자 결정: 숫자가 쌓이는 것이 보기 좋지 않음). 서버 기능(amen_prayer)은 그대로 둠

import { memo, useRef, useState } from "react";
import { PersonIcon } from "@/components/member/icons";
import { PrayerCard } from "@/lib/member/rest";
import { formatKstTime } from "@/lib/member/storage";
import { usePrayerWall } from "@/lib/member/usePrayerWall";
import { useOnScreen } from "@/lib/member/useOnScreen";

function PrayerWallImpl({ eventId }: { eventId: string | null }) {
  // 이 칸이 화면에 보일 때만 새 카드를 확인한다 (2026-12-24: 탭 없이 한 화면). 공감 수는 받지 않는다
  const sectionRef = useRef<HTMLElement>(null);
  const onScreen = useOnScreen(sectionRef, "300px");
  const { cards, loaded, hasOlder, error, loadOlder } = usePrayerWall(eventId, onScreen, false);
  const [loadingOlder, setLoadingOlder] = useState(false);

  return (
    <section ref={sectionRef} aria-labelledby="wall-title" className="scroll-mt-4 border-t border-line py-section">
      <h2 id="wall-title" className="text-section font-bold text-ink">
        함께 기도해요
      </h2>
      <p className="mt-2 text-body text-ink-sub">성도님들의 기도예요. 읽으며 함께 기도해 주세요.</p>
      {!loaded ? (
        <p className="mt-item text-body text-ink-sub">
          {error ? "인터넷이 잠시 끊겼어요. 곧 다시 불러올게요." : "불러오는 중…"}
        </p>
      ) : cards.length === 0 ? (
        <p className="mt-item rounded-ui bg-paper-2 p-4 text-body text-ink">
          아직 올라온 기도가 없어요. 곧 하나씩 올라와요.
        </p>
      ) : (
        <ul className="mt-item flex flex-col gap-item">
          {cards.map((c) => (
            <WallCard key={c.prayer_seq} c={c} />
          ))}
        </ul>
      )}

      {loaded && hasOlder && (
        <button
          type="button"
          disabled={loadingOlder}
          onClick={async () => {
            setLoadingOlder(true);
            await loadOlder();
            setLoadingOlder(false);
          }}
          className="mt-item h-btn w-full rounded-ui border border-field-line bg-white text-label-lg font-bold text-ink"
        >
          {loadingOlder ? "불러오는 중…" : "기도 더 보기"}
        </button>
      )}
    </section>
  );
}

export const PrayerWall = memo(PrayerWallImpl);

const WallCard = memo(function WallCard({ c }: { c: PrayerCard }) {
  return (
    <li className="rounded-[16px] border border-line bg-white p-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex min-w-0 items-center gap-2">
          <span className="flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-paper-2 text-accent">
            <PersonIcon size={22} />
          </span>
          <b className="truncate text-label-lg font-bold text-ink">
            {c.display_name}
          </b>
        </div>
        <span className="shrink-0 text-time text-ink-sub">
          {formatKstTime(c.created_at)}
        </span>
      </div>
      <p className="prewrap mt-3 text-body text-ink">{c.content}</p>
    </li>
  );
});
