// 상태 라벨 (관리자 화면·엑셀 공용)

export function statusLabel(kind: 'prayer' | 'chat', status: string, displayStatus: string): string {
  if (status === 'pending') return '승인 대기';
  if (status === 'hidden') return '숨김';
  if (status === 'deleted') return '삭제됨';
  if (status === 'approved' || status === 'visible') {
    if (displayStatus === 'displayed') return '송출 완료';
    if (displayStatus === 'skipped') return '비공개(미송출)';
    return '송출 대기';
  }
  return status;
}
