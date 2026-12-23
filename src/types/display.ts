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
  // 2026-12-23 LED 개편
  slogan_label: string; // 예: 2027년 표어
  slogan_highlight: string; // 표어 중 금색으로 강조할 부분
  slogan_verse: string; // 예: (롬 1:16)
  church_tagline: string; // 예: 예수님의 생명이 약동하는
  prayer_page_sec: number; // 기도 카드 한 화면(4장) 보여 주는 시간
  tree_branch_every?: number; // 2026-12-24부터 쓰지 않음 (나무 그림 개편)
  tree_full_at: number; // 이 수에 이르면 후광 최대 + '나무를 가득 채웠습니다' (기본 500). 줄기 빛은 송출 수가 이 수에 이르면 나무 전체
  tree_glow_start?: number; // 줄기·가지 빛이 밑동에서 켜지기 시작하는 송출 수 (기본 30, 2026-12-24)
  amen_enabled?: boolean; // '함께 기도합니다' 켜짐
}

export interface DisplayState {
  event_id?: string;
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
  counts: { participants: number; prayers: number; approved: number; lit?: number; displayed?: number; chats: number };
}

export interface QueueItem {
  seq: number; // approved_seq
  name: string;
  content: string;
  private?: boolean;
  at?: string; // 접수 시각 (ISO)
  amen?: number; // '함께 기도합니다' 수
}
