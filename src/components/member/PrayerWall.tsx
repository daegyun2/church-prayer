"use client";

// 함께 기도하기 — 다른 성도의 기도 카드 + '함께 기도합니다' (시안 pastor-features.png ①)
// 승인된 공개 기도만 (비공개 '담당자만' 기도는 서버 prayer_cards에 아예 없다). 익명은 '익명'
// 같은 기기는 한 카드에 한 번만 (서버 UNIQUE). 누른 카드는 이 폰에도 기억해 버튼을 '함께 기도했어요'로

import { memo, useCallback, useEffect, useState } from "react";
import { HeartIcon, PersonIcon } from "@/components/member/icons";
import { messageForCode } from "@/lib/member/messages";
import { PrayerCard, amenPrayer } from "@/lib/member/rest";
import { addMyAmen, formatKstTime, readMyAmens } from "@/lib/member/storage";
import { usePrayerWall } from "@/lib/member/usePrayerWall";
import { EVENT_SLUG } from "@/lib/publicEnv";

function PrayerWallImpl({
  eventId,
  deviceId,
  amenEnabled,
  onNeedConsent,
  onToast,
}: {
  eventId: string | null;
  deviceId: string;
  amenEnabled: boolean;
  onNeedConsent: () => void;
  onToast: (msg: string) => void;
}) {
  const { cards, loaded, hasOlder, error, loadOlder, setCount } = usePrayerWall(
    eventId,
    true,
    amenEnabled,
  );
  const [mine, setMine] = useState<Set<number>>(new Set());
  const [busy, setBusy] = useState<number | null>(null);
  const [loadingOlder, setLoadingOlder] = useState(false);

  useEffect(() => setMine(readMyAmens()), []);

  const amen = useCallback(
    async (c: PrayerCard) => {
      if (busy !== null || mine.has(c.prayer_seq)) return;
      setBusy(c.prayer_seq);
      try {
        const r = await amenPrayer(EVENT_SLUG, deviceId, c.prayer_seq);
        if (r.ok) {
          setMine(addMyAmen(c.prayer_seq));
          if (typeof r.count === "number") setCount(c.prayer_seq, r.count);
        } else {
          if (r.code === "no_consent") onNeedConsent();
          onToast(messageForCode(r.code, { retryAfter: r.retry_after }));
        }
      } catch {
        onToast("인터넷 연결을 확인한 뒤 다시 눌러 주세요.");
      } finally {
        setBusy(null);
      }
    },
    [busy, mine, deviceId, setCount, onNeedConsent, onToast],
  );

  return (
    <section aria-labelledby="wall-title" className="scroll-mt-20 py-section">
      <h2 id="wall-title" className="text-section font-bold text-ink">
        함께 기도해요
      </h2>
      <p className="mt-2 text-body text-ink-sub">
        성도님들의 기도제목이에요.{" "}
        {amenEnabled
          ? "'함께 기도합니다'를 눌러 마음을 보태 주세요."
          : "읽으며 함께 기도해 주세요."}
      </p>

      {!loaded ? (
        <p className="mt-item text-body text-ink-sub">
          {error ? "인터넷 연결을 확인하고 있어요…" : "불러오는 중…"}
        </p>
      ) : cards.length === 0 ? (
        <p className="mt-item rounded-ui bg-paper-2 p-4 text-body text-ink">
          아직 올라온 기도제목이 없어요. 조금 뒤에 다시 볼게요.
        </p>
      ) : (
        <ul className="mt-item flex flex-col gap-item">
          {cards.map((c) => (
            <WallCard
              key={c.prayer_seq}
              c={c}
              done={mine.has(c.prayer_seq)}
              busy={busy === c.prayer_seq}
              amenEnabled={amenEnabled}
              onAmen={amen}
            />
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
          {loadingOlder ? "불러오는 중…" : "이전 기도제목 더 보기"}
        </button>
      )}
    </section>
  );
}

export const PrayerWall = memo(PrayerWallImpl);

const WallCard = memo(function WallCard({
  c,
  done,
  busy,
  amenEnabled,
  onAmen,
}: {
  c: PrayerCard;
  done: boolean;
  busy: boolean;
  amenEnabled: boolean;
  onAmen: (c: PrayerCard) => void;
}) {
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
      {amenEnabled && (
        <div className="mt-4 flex items-center gap-3">
          {
            <button
              type="button"
              onClick={() => onAmen(c)}
              disabled={done || busy}
              aria-pressed={done}
              className={`flex h-touch items-center gap-2 rounded-full px-5 text-label font-bold transition-colors duration-seg ${
                done
                  ? "border border-amen bg-amen-soft text-amen"
                  : "bg-amen text-amen-fg"
              } disabled:cursor-default`}
            >
              <HeartIcon size={20} filled />
              {done
                ? "함께 기도했어요"
                : busy
                  ? "보내는 중…"
                  : "함께 기도합니다"}
            </button>
          }
          <span
            className="flex items-center gap-1 text-label font-bold text-amen"
            aria-label={`함께 기도한 사람 ${c.amen_count}명`}
          >
            <HeartIcon size={18} filled />
            {c.amen_count.toLocaleString("ko-KR")}
          </span>
        </div>
      )}
    </li>
  );
});
