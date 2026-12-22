'use client';

import type { AdminStats } from '@/types/admin';

/** 실시간 현황 (get_stats) */
export function StatsBar({ stats }: { stats: AdminStats | null }) {
  const s = stats;
  const cell = (label: string, value: number | undefined, sub?: string) => (
    <div className="rounded-ui bg-white px-3 py-2">
      <div className="text-[13px] font-semibold text-ink-sub">{label}</div>
      <div className="text-[22px] font-bold leading-tight text-ink">{value === undefined ? '–' : value.toLocaleString('ko-KR')}</div>
      {sub && <div className="text-[13px] text-ink-sub">{sub}</div>}
    </div>
  );
  return (
    <div className="grid grid-cols-3 gap-2 md:grid-cols-6">
      {cell('현재 접속', s?.online_now, '최근 2분 화면 켬')}
      {cell('누적 참여', s?.participants_total, '동의한 기기')}
      {cell('기도제목', s?.prayers_total, s ? `작성 ${s.prayer_authors}명 · 공감 ${(s.amens_total ?? 0).toLocaleString('ko-KR')}` : undefined)}
      {cell('채팅', s?.chats_total, s ? `참여 ${s.chat_authors}명` : undefined)}
      {cell('기도 송출', s?.prayers_displayed, s ? `대기 ${s.prayers_waiting} · 승인대기 ${s.prayers_pending}` : undefined)}
      {cell('채팅 송출', s?.chats_displayed, s ? `대기 ${s.chats_waiting} · 승인대기 ${s.chats_pending}` : undefined)}
    </div>
  );
}
