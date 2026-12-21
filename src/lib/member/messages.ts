// 서버 결과 코드 → 성도에게 보여줄 문구
export function messageForCode(code: string, extra?: { retryAfter?: number; maxLen?: number }): string {
  switch (code) {
    case 'closed':
      return '지금은 접수 시간이 아닙니다.';
    case 'blocked':
      return '전송이 제한되었습니다. 안내 위원에게 문의해 주세요.';
    case 'no_consent':
      return '처음 화면에서 동의와 이름 입력을 먼저 해 주세요.';
    case 'rate_limited':
      return `조금 천천히 보내 주세요.${extra?.retryAfter ? ` (${extra.retryAfter}초 후 가능)` : ''}`;
    case 'invalid_length':
      return extra?.maxLen ? `${extra.maxLen}자 이내로 써 주세요.` : '글자 수를 확인해 주세요.';
    case 'invalid_name':
      return '이름은 1~20자로 입력해 주세요.';
    default:
      return '잠시 후 다시 시도해 주세요.';
  }
}
