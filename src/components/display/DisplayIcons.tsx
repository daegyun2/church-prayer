// LED 화면 라인 아이콘 (인라인 SVG, 장식용이라 aria-hidden)

type P = { size: number; className?: string; color?: string };

export function PrayingHandsIcon({ size, color = '#fff' }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" stroke={color} strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      {/* 맞댄 두 손 */}
      <path d="M31 18 C27 22 25 30 24 38 L17 46 C15 48 15 51 17 53 L25 60" />
      <path d="M33 18 C37 22 39 30 40 38 L47 46 C49 48 49 51 47 53 L39 60" />
      <path d="M31 18 V50 M33 18 V50" />
      <path d="M24 38 C26 40 27 44 27 48 M40 38 C38 40 37 44 37 48" />
      <g stroke="#ffd34d">
        <path d="M32 2 V10" />
        <path d="M17 7 L21 13" />
        <path d="M47 7 L43 13" />
        <path d="M7 19 L13 21" />
        <path d="M57 19 L51 21" />
      </g>
    </svg>
  );
}

export function ChatBubbleIcon({ size, color = '#fff' }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M32 10 C47 10 58 19 58 30 C58 41 47 50 32 50 C28 50 25 49.5 22 48.5 L11 55 L14 44 C9 40 6 35 6 30 C6 19 17 10 32 10 Z" />
      <circle cx="21" cy="30" r="2.4" fill={color} />
      <circle cx="32" cy="30" r="2.4" fill={color} />
      <circle cx="43" cy="30" r="2.4" fill={color} />
    </svg>
  );
}

export function PhoneIcon({ size, color = '#fff' }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <rect x="17" y="5" width="30" height="54" rx="6" />
      <path d="M17 14 H47 M17 49 H47" />
      <circle cx="32" cy="54" r="1.6" fill={color} />
    </svg>
  );
}

export function DocumentIcon({ size, color = '#fff' }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" fill="none" stroke={color} strokeWidth={3} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 6 H40 L50 16 V58 H14 Z" />
      <path d="M40 6 V16 H50" />
      <path d="M22 28 H42 M22 37 H42 M22 46 H36" />
    </svg>
  );
}

export function HeartIcon({ size, color = '#ff7a9a' }: P) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 21 C12 21 3 15.2 3 8.9 C3 6 5.2 4 7.8 4 C9.6 4 11.1 5 12 6.4 C12.9 5 14.4 4 16.2 4 C18.8 4 21 6 21 8.9 C21 15.2 12 21 12 21 Z"
        fill={color}
      />
    </svg>
  );
}

/** 사람 아바타 (응원댓글 왼쪽 동그라미) */
export function AvatarIcon({ size, bg }: { size: number; bg: string }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <circle cx="32" cy="32" r="31" fill={bg} stroke="rgba(255,255,255,0.85)" strokeWidth="2" />
      <circle cx="32" cy="25" r="10" fill="#fff" />
      <path d="M14 50 C16 40 23 36 32 36 C41 36 48 40 50 50 Z" fill="#fff" />
    </svg>
  );
}

/** 교회 로고 대체 마크: 금색 십자가 + 잎 두 장. public/brand/logo.png가 있으면 그 이미지를 쓴다 */
export function ChurchMark({ size }: { size: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 64 64" aria-hidden="true">
      <path d="M29 4 H35 V16 H46 V22 H35 V36 H29 V22 H18 V16 H29 Z" fill="#ffd34d" />
      <path d="M31 58 C22 58 10 52 6 38 C16 38 27 42 31 58 Z" fill="#3aa0e8" />
      <path d="M33 58 C42 58 54 52 58 38 C48 38 37 42 33 58 Z" fill="#59c06a" />
    </svg>
  );
}
