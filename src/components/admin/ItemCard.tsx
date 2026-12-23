'use client';

import { formatKst } from '@/lib/admin/api';
import { statusLabel } from '@/lib/admin/labels';
import type { AdminItem } from '@/types/admin';
import { Btn } from '@/components/admin/ui';

export type ItemAction = 'approve' | 'hide' | 'delete' | 'block';

/** 기도/채팅 한 건 카드: 선택 체크 + 내용 + 공개 여부 + 플래그 사유 + 동작 버튼 */
export function ItemCard({
  kind,
  item,
  selected,
  onSelect,
  onAction,
  busy,
  changed,
}: {
  kind: 'prayer' | 'chat';
  item: AdminItem;
  selected: boolean;
  onSelect: (checked: boolean) => void;
  onAction: (action: ItemAction, item: AdminItem) => void;
  busy?: boolean;
  changed?: boolean; // 승인하려는 사이 성도가 고친 글 (다시 읽어야 함)
}) {
  const label = statusLabel(kind, item.status, item.display_status);
  const canApprove = item.status === 'pending' || item.status === 'hidden';
  const canHide = item.status !== 'hidden' && item.status !== 'deleted';
  return (
    <li
      className={`rounded-ui border p-4 ${changed ? 'border-2 border-amber-500 bg-amber-50' : item.flagged ? 'border-danger bg-[#FBF1F0]' : 'border-line bg-white'}`}
    >
      {changed && <p className="mb-2 text-[16px] font-bold text-amber-900">글이 고쳐졌어요. 다시 확인해 주세요</p>}
      <div className="flex items-start gap-3">
        <input
          type="checkbox"
          checked={selected}
          onChange={(e) => onSelect(e.target.checked)}
          aria-label={`${item.seq}번 선택`}
          className="mt-1 h-6 w-6 shrink-0 accent-[#3A4D39]"
        />
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[15px]">
            <span className="font-bold text-ink">{item.author_name}</span>
            {!item.name_public && <Tag>익명 요청</Tag>}
            {kind === 'prayer' && item.content_public === false && <Tag tone="accent">담당자만 보기</Tag>}
            {kind === 'prayer' && item.edited_at && <Tag tone="warn">본인이 고침 {formatKst(item.edited_at)}</Tag>}
            <Tag tone={item.status === 'pending' ? 'warn' : 'plain'}>{label}</Tag>
            <span className="text-ink-sub">
              #{item.seq} · {formatKst(item.created_at)}
            </span>
          </div>
          {item.flagged && item.flag_reasons.length > 0 && (
            <div className="mt-2 text-[15px] font-bold text-danger">⚠ 확인 필요: {item.flag_reasons.join(', ')}</div>
          )}
          <p className="prewrap mt-2 text-[17px] leading-relaxed text-ink">{item.content}</p>
          <div className="mt-3 flex flex-wrap gap-2">
            {canApprove && (
              <Btn variant="primary" disabled={busy} onClick={() => onAction('approve', item)} className="min-w-[96px]">
                {item.status === 'hidden' ? '다시 보이기' : '승인'}
              </Btn>
            )}
            {canHide && (
              <Btn disabled={busy} onClick={() => onAction('hide', item)} className="min-w-[80px]">
                숨김
              </Btn>
            )}
            {item.status !== 'deleted' && (
              <Btn variant="ghost" disabled={busy} onClick={() => onAction('delete', item)}>
                삭제
              </Btn>
            )}
            <Btn variant="ghost" disabled={busy} onClick={() => onAction('block', item)}>
              이 사용자 차단
            </Btn>
          </div>
        </div>
      </div>
    </li>
  );
}

function Tag({ children, tone = 'plain' }: { children: React.ReactNode; tone?: 'plain' | 'accent' | 'warn' }) {
  const cls =
    tone === 'accent' ? 'bg-accent text-accent-fg' : tone === 'warn' ? 'bg-[#F6E7C8] text-ink' : 'bg-paper-2 text-ink';
  return <span className={`rounded-full px-2 py-[2px] text-[14px] font-semibold ${cls}`}>{children}</span>;
}
