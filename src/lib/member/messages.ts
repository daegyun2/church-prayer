// 서버 결과 코드 → 성도에게 보여줄 문구
export function messageForCode(code: string, extra?: { retryAfter?: number; maxLen?: number }): string {
  switch (code) {
    case 'closed':
      return '지금은 접수 시간이 아니에요.';
    case 'blocked':
      return '전송이 제한되었어요. 담당자에게 문의해 주세요.';
    case 'no_consent':
      return '처음 화면에서 이름과 동의를 먼저 해 주세요.';
    case 'rate_limited':
      return `조금만 천천히 보내 주세요.${extra?.retryAfter ? ` (${extra.retryAfter}초 후 가능)` : ''}`;
    case 'invalid_length':
      return extra?.maxLen ? `${extra.maxLen}자 안으로 써 주세요.` : '글자 수를 확인해 주세요.';
    case 'amen_off':
      return '지금은 함께 기도하기를 잠시 쉬고 있어요.';
    case 'not_found':
      return '이 기도제목은 지금 볼 수 없어요.';
    case 'invalid_name':
      return '이름은 1~20자로 적어 주세요.';
    default:
      return '잠시 후 다시 시도해 주세요.';
  }
}
