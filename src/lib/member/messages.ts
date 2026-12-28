// 서버 결과 코드 → 성도에게 보여 줄 문구 (docs/COPY.md)
// 원칙: 기술 용어 없이, 무슨 일인지 + 지금 무엇을 하면 되는지만. 짧고 따뜻한 존댓말

/** 기도 글자 수 상한 (2026-12-24 목사님 피드백: 500 → 100자. 서버 submit_prayer·edit_prayer도 100자) */
export const PRAYER_MAX_LEN = 100;

/** 기도가 너무 길 때 (폰 안내·서버 거절 모두 같은 말) */
export function prayerTooLong(maxLen: number = PRAYER_MAX_LEN): string {
  return `기도는 ${maxLen}자까지 쓸 수 있어요.`;
}

export function messageForCode(code: string, extra?: { retryAfter?: number; maxLen?: number }): string {
  switch (code) {
    case 'closed':
      return '지금은 받는 시간이 아니에요. 시작되면 바로 쓰실 수 있어요.';
    case 'blocked':
      return '지금은 글을 보낼 수 없어요. 담당자에게 말씀해 주세요.';
    case 'no_consent':
      return '처음 화면에서 이름을 먼저 적어 주세요.';
    case 'rate_limited':
      return `잠시 뒤에 다시 눌러 주세요.${extra?.retryAfter ? ` (${extra.retryAfter}초 뒤)` : ''}`;
    case 'invalid_length':
      return extra?.maxLen ? `${extra.maxLen}자 안으로 적어 주세요.` : '글자 수를 확인해 주세요.';
    case 'already_sent':
      return '이미 보낸 기도가 있어요. 아래에서 보실 수 있어요.';
    case 'not_editable':
      return '담당자가 확인하고 있어 지금은 고칠 수 없어요.';
    case 'replay_used':
      return '한 번 더 보기는 한 번만 할 수 있어요.';
    case 'not_replayable':
      return '지금은 한 번 더 보여 드릴 수 없어요.';
    case 'amen_off':
      return "지금은 '함께 기도합니다'를 잠시 쉬고 있어요.";
    case 'not_found':
      return '이 기도는 지금 볼 수 없어요.';
    case 'invalid_name':
      return '이름은 1~20자로 적어 주세요.';
    case 'network':
      return '인터넷이 잠시 끊겼어요. 다시 눌러 주세요.';
    default:
      return '잠시 뒤에 다시 눌러 주세요.';
  }
}
