'use client';

// 나의 기도제목 (시안 pastor-features.png ② 나의 기도카드 순서)
// 이 폰에서 보낸 기도 + 서버 상태: 승인 대기 / 송출 대기(앞에 N개, 약 M분) / 송출됨 / 본당 화면 미송출
// 예상 시간 = ceil(N / 4) × 카드 넘김 초 (LED가 4장씩 넘김)

import { memo, useState } from 'react';
import { CheckCircleIcon, ClockIcon, DownloadIcon } from '@/components/member/icons';
import { MyPrayer, useMyPrayers } from '@/lib/member/myPrayers';
import type { MyPrayerStatus, MyPrayersResult } from '@/lib/member/rest';
import { formatKstTime } from '@/lib/member/storage';
import { useMyPrayerStatus } from '@/lib/member/useMyPrayerStatus';

const CARDS_PER_PAGE = 4;

function waitText(ahead: number, pageSec: number): string {
  const sec = Math.ceil(ahead / CARDS_PER_PAGE) * pageSec;
  if (ahead === 0) return '곧 본당 화면에 올라가요';
  const min = Math.ceil(sec / 60);
  return `앞에 ${ahead.toLocaleString('ko-KR')}개 · 약 ${min}분 뒤`;
}

function statusView(p: MyPrayer, st: MyPrayerStatus | undefined, r: MyPrayersResult | null) {
  if (p.seq === undefined) return { tone: 'sub', title: '보내는 중', desc: '인터넷이 연결되면 자동으로 보내요' };
  if (!st || !r) return { tone: 'sub', title: '확인하는 중…', desc: '' };
  switch (st.state) {
    case 'pending':
      return { tone: 'sub', title: '승인 대기', desc: '담당자 확인을 거쳐 본당 화면에 올라가요' };
    case 'waiting':
      return {
        tone: 'accent',
        title: '송출 대기',
        desc: r.playing ? waitText(st.ahead ?? 0, r.page_sec) : `앞에 ${(st.ahead ?? 0).toLocaleString('ko-KR')}개 · 지금은 본당 화면 송출을 잠시 쉬고 있어요`,
      };
    case 'displayed':
      return {
        tone: 'done',
        title: r.repeat ? '한 번 송출됨' : '송출됨',
        desc: r.repeat ? '본당 화면에 올라갔어요. 반복 송출 때 다시 나와요' : '본당 화면에 올라갔어요',
      };
    case 'private':
      return { tone: 'sub', title: '담당자만', desc: '본당 화면에는 올라가지 않고, 담당자가 함께 기도해요' };
    default:
      return { tone: 'sub', title: '본당 화면 미송출', desc: '이 기도제목은 본당 화면에 올라가지 않아요' };
  }
}

function MyPrayersImpl({ deviceId, onSaveImage }: { deviceId: string; onSaveImage: (p: MyPrayer) => void }) {
  const prayers = useMyPrayers();
  const result = useMyPrayerStatus(deviceId, prayers);
  const [showAll, setShowAll] = useState(false);
  if (prayers.length === 0) return null;

  const byseq = new Map((result?.items ?? []).map((i) => [i.seq, i]));
  const list = showAll ? prayers : prayers.slice(0, 3);

  return (
    <section aria-labelledby="my-title" className="scroll-mt-20 border-b border-line py-section">
      <h2 id="my-title" className="text-section font-bold text-ink">
        나의 기도제목
      </h2>
      <p className="mt-2 text-body text-ink-sub">이 휴대폰에서 보낸 기도제목이에요. 본당 화면 순서를 알려 드려요.</p>
      <ul className="mt-item flex flex-col gap-item">
        {list.map((p) => {
          const v = statusView(p, p.seq !== undefined ? byseq.get(p.seq) : undefined, result);
          return (
            <li key={p.id} className="rounded-ui bg-paper-2 p-4">
              <div className="flex items-center justify-between gap-3">
                <span
                  className={`flex items-center gap-1 text-label font-bold ${
                    v.tone === 'accent' ? 'text-accent' : v.tone === 'done' ? 'text-accent' : 'text-ink-sub'
                  }`}
                >
                  {v.tone === 'done' ? <CheckCircleIcon size={20} /> : <ClockIcon size={20} />}
                  {v.title}
                </span>
                <span className="shrink-0 text-time text-ink-sub">{formatKstTime(new Date(p.at).toISOString())}</span>
              </div>
              {v.desc && <p className="mt-1 text-sub-lg font-semibold text-ink">{v.desc}</p>}
              <p className="prewrap mt-3 line-clamp-3 text-body text-ink">{p.content}</p>
              <button
                type="button"
                onClick={() => onSaveImage(p)}
                className="mt-3 flex h-touch items-center gap-2 rounded-ui border border-accent bg-white px-4 text-label font-bold text-accent"
              >
                <DownloadIcon size={20} />
                기도카드 이미지 저장
              </button>
            </li>
          );
        })}
      </ul>
      <a href="/my" className="mt-item flex min-h-touch items-center justify-between rounded-ui border border-line bg-white px-4 py-3">
        <span>
          <b className="block text-label-lg text-ink">2027년 기도응답 기록</b>
          <span className="text-sub-lg text-ink-sub">한 해 동안 응답하신 일을 적어 두세요 (나만 보기)</span>
        </span>
        <span aria-hidden="true" className="text-label-lg font-bold text-accent">→</span>
      </a>
      {prayers.length > 3 && (
        <button type="button" onClick={() => setShowAll((v) => !v)} className="mt-item h-touch w-full text-label font-bold text-accent">
          {showAll ? '접기' : `모두 보기 (${prayers.length}개)`}
        </button>
      )}
    </section>
  );
}

export const MyPrayers = memo(MyPrayersImpl);
