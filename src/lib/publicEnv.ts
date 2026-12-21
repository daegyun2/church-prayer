/**
 * 클라이언트에서도 쓰는 공개 환경 변수 (NEXT_PUBLIC_*만)
 */
export const PUBLIC_SUPABASE_URL = process.env.NEXT_PUBLIC_SUPABASE_URL || '';
export const PUBLIC_SUPABASE_ANON_KEY = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY || '';
export const EVENT_SLUG = process.env.NEXT_PUBLIC_EVENT_SLUG || 'newyear-2026';
