// DB 타입 정의 (supabase/schema.sql과 1:1로 맞춘다)

export type DisplayMode = 'guide' | 'live' | 'prayer_full' | 'closing';
export type Moderation = 'approval' | 'auto';
export type PrivateContentDisplay = 'hide' | 'name_only';

export interface EventSettings {
  prayer_open: boolean;
  chat_open: boolean;
  prayer_moderation: Moderation;
  chat_moderation: Moderation;
  private_content_display: PrivateContentDisplay;
  display_mode: DisplayMode;
  prayer_playing: boolean;
  chat_playing: boolean;
  chat_visible: boolean;
  prayer_font_px: number;
  chat_font_px: number;
  prayer_speed: number;
  chat_speed: number;
  prayer_repeat: boolean;
  prayer_max_len: number;
  chat_max_len: number;
  retention_until: string | null;
  event_name: string; // 예: 송구영신예배
  church_name: string; // 예: 첨단겨자씨교회 (개인정보 수집 주체)
  slogan_label: string;
  slogan_highlight: string;
  slogan_verse: string;
  church_tagline: string;
  prayer_page_sec: number;
  tree_branch_every?: number; // 2026-12-24부터 쓰지 않음
  tree_full_at: number;
  tree_glow_start?: number; // 쓰지 않음 (줄기 빛은 송출 1개부터, 2026-12-24)
  amen_enabled: boolean; // 2026-12-23 B. '함께 기도합니다' 켜기/끄기
  member_enabled?: boolean; // 2026-12-24 기도응답 기록(/my) 켜기 (기본 꺼짐)
}

export interface EventRow {
  id: string;
  slug: string;
  title: string;
  year: number;
  slogan: string;
  closing_message: string;
  settings: EventSettings;
  created_at: string;
}

export type PrayerStatus = 'pending' | 'approved' | 'hidden' | 'deleted';
export type ChatStatus = 'pending' | 'visible' | 'hidden' | 'deleted';
export type PrayerDisplayStatus = 'waiting' | 'displayed' | 'skipped';
export type ChatDisplayStatus = 'waiting' | 'displayed';

export interface PrayerRow {
  seq: number;
  event_id: string;
  participant_id: string;
  author_name: string;
  content: string;
  name_public: boolean;
  content_public: boolean;
  status: PrayerStatus;
  approved_seq: number | null;
  approved_at: string | null;
  display_status: PrayerDisplayStatus;
  displayed_at: string | null;
  flagged: boolean;
  flag_reasons: string[];
  client_request_id: string;
  created_at: string;
}

export interface ChatRow {
  seq: number;
  event_id: string;
  participant_id: string;
  author_name: string;
  name_public: boolean;
  content: string;
  status: ChatStatus;
  approved_seq: number | null;
  display_status: ChatDisplayStatus;
  displayed_at: string | null;
  flagged: boolean;
  flag_reasons: string[];
  client_request_id: string;
  created_at: string;
}

export interface ChatFeedRow {
  feed_seq: number;
  chat_seq: number;
  event_id: string;
  display_name: string;
  content: string;
  created_at: string;
}

export interface Stats {
  online_now: number;
  participants_total: number;
  prayers_total: number;
  prayer_authors: number;
  chats_total: number;
  chat_authors: number;
  prayers_displayed: number;
  prayers_waiting: number;
  prayers_pending: number;
  chats_displayed: number;
  chats_waiting: number;
  chats_pending: number;
}
