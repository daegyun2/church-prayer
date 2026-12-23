import type { EventSettings } from '@/types/db';

export interface AdminItem {
  seq: number;
  participant_id: string;
  author_name: string;
  content: string;
  name_public: boolean;
  content_public?: boolean; // 기도만
  status: string;
  approved_seq: number | null;
  display_status: string;
  displayed_at: string | null;
  flagged: boolean;
  flag_reasons: string[];
  created_at: string;
  edited_at?: string | null; // 기도만: 성도가 승인 전에 고친 시각 (2026-12-24)
  edit_count?: number; // 기도만: 고친 횟수 = 관리자가 본 버전. 승인할 때 함께 보내 그 사이 고쳐진 글은 서버가 거절
}

export interface AdminStats {
  online_now: number;
  participants_total: number;
  prayers_total: number;
  prayer_authors: number;
  prayers_displayed: number;
  prayers_waiting: number;
  prayers_pending: number;
  prayers_skipped: number;
  prayers_hidden: number;
  chats_total: number;
  chat_authors: number;
  chats_displayed: number;
  chats_waiting: number;
  chats_pending: number;
  chats_hidden: number;
  amens_total?: number; // '함께 기도합니다' 누적
}

export interface AdminEvent {
  slug: string;
  title: string;
  year: number;
  slogan: string;
  closing_message: string;
  settings: EventSettings;
}
