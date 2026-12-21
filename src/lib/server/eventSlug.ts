import 'server-only';
import { EVENT_SLUG } from '@/lib/publicEnv';

/** 현재 운영 중인 행사 slug (단일 행사 운영) */
export function currentEventSlug(): string {
  return EVENT_SLUG;
}
