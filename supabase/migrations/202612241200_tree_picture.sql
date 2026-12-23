-- 2026-12-24 LED 나무 그림 개편: '가지 50개마다' 규칙 없앰, '나무 전체' 기준 기본 500
-- 불빛 자리는 public/brand/tree-light-points.json (640곳)
CREATE OR REPLACE FUNCTION public.default_event_settings()
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT '{
    "prayer_open": false, "chat_open": false,
    "prayer_moderation": "approval", "chat_moderation": "auto",
    "private_content_display": "hide",
    "display_mode": "guide",
    "prayer_playing": true, "chat_playing": true, "chat_visible": true,
    "prayer_font_px": 44, "chat_font_px": 30,
    "prayer_speed": 40, "chat_speed": 60,
    "prayer_repeat": true,
    "prayer_max_len": 500, "chat_max_len": 100,
    "retention_until": null,
    "event_name": "송구영신예배", "church_name": "첨단겨자씨교회",
    "slogan_label": "2027년 표어", "slogan_highlight": "복음의 능력", "slogan_verse": "(롬 1:16)",
    "church_tagline": "예수님의 생명이 약동하는",
    "prayer_page_sec": 5,
    "tree_full_at": 500, "amen_enabled": true,
    "member_enabled": false }'::jsonb
$$;

-- 기존 행사: 가지 기준 지우고 나무 전체 기준을 500으로 (300 그대로였던 경우만)
UPDATE public.events
SET settings = (settings - 'tree_branch_every')
  || CASE WHEN COALESCE((settings->>'tree_full_at')::INT, 300) = 300 THEN '{"tree_full_at": 500}'::JSONB ELSE '{}'::JSONB END;
