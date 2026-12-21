import type { DisplayMode } from '@/types/db';

export interface DisplaySettings {
  display_mode: DisplayMode;
  prayer_playing: boolean;
  chat_playing: boolean;
  chat_visible: boolean;
  prayer_font_px: number;
  chat_font_px: number;
  prayer_speed: number;
  chat_speed: number;
  prayer_repeat: boolean;
  prayer_open: boolean;
  chat_open: boolean;
}

export interface DisplayState {
  title: string;
  year: number;
  slogan: string;
  closing_message: string;
  event_name: string;
  church_name: string;
  settings: DisplaySettings;
  prayer_cursor: number;
  prayer_resume: number | null; // 화면 위로 지나간 마지막 기도 (새로고침 시 여기부터 다시)
  chat_cursor: number;
  counts: { participants: number; prayers: number; chats: number };
}

export interface QueueItem {
  seq: number; // approved_seq
  name: string;
  content: string;
  private?: boolean;
}
