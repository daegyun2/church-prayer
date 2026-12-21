-- 제목 매핑 변경 + 교회 이름 + 개발용 행사 (2026-12-21)
-- 큰 세리프 제목 = events.title, accent 한 줄 = events.slogan(교회 표어),
-- 작은 줄 = "{church_name} · {year} {event_name}" (settings.event_name / settings.church_name)
-- 데이터 삭제 없음. newyear-2026의 title/slogan은 예전 기본값 그대로일 때만 바꾼다.

CREATE OR REPLACE FUNCTION public.default_event_settings()
RETURNS jsonb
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
    "event_name": "송구영신예배", "church_name": "첨단겨자씨교회"
  }'::jsonb
$$;

CREATE OR REPLACE FUNCTION public.touch_participant(p_event_slug TEXT, p_participant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event public.events%ROWTYPE;
  v_settings JSONB;
BEGIN
  SELECT * INTO v_event FROM public.events WHERE slug = p_event_slug;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  -- 기존 참가자만 갱신, 20초 이내 재호출은 UPDATE 생략
  IF p_participant_id IS NOT NULL THEN
    UPDATE public.participants
    SET last_seen_at = NOW()
    WHERE event_id = v_event.id
      AND id = p_participant_id
      AND last_seen_at < NOW() - INTERVAL '20 seconds';
  END IF;

  v_settings := public.default_event_settings() || v_event.settings;
  RETURN jsonb_build_object(
    'event_id', v_event.id,
    'title', v_event.title,
    'year', v_event.year,
    'slogan', v_event.slogan,
    'event_name', v_settings->>'event_name',
    'church_name', v_settings->>'church_name',
    'prayer_open', COALESCE((v_settings->>'prayer_open')::BOOLEAN, false),
    'chat_open', COALESCE((v_settings->>'chat_open')::BOOLEAN, false),
    'prayer_max_len', (v_settings->>'prayer_max_len')::INTEGER,
    'chat_max_len', (v_settings->>'chat_max_len')::INTEGER
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.get_display_state(p_event_slug TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event public.events%ROWTYPE;
  v_settings JSONB;
  v_state public.display_state%ROWTYPE;
  v_stats JSONB;
BEGIN
  SELECT * INTO v_event FROM public.events WHERE slug = p_event_slug;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;
  v_settings := public.default_event_settings() || v_event.settings;
  SELECT * INTO v_state FROM public.display_state WHERE event_id = v_event.id;
  v_stats := public.get_stats(p_event_slug);

  RETURN jsonb_build_object(
    'title', v_event.title,
    'year', v_event.year,
    'slogan', v_event.slogan,
    'closing_message', v_event.closing_message,
    'event_name', v_settings->>'event_name',
    'church_name', v_settings->>'church_name',
    'settings', jsonb_build_object(
      'display_mode', v_settings->'display_mode',
      'prayer_playing', v_settings->'prayer_playing',
      'chat_playing', v_settings->'chat_playing',
      'chat_visible', v_settings->'chat_visible',
      'prayer_font_px', v_settings->'prayer_font_px',
      'chat_font_px', v_settings->'chat_font_px',
      'prayer_speed', v_settings->'prayer_speed',
      'chat_speed', v_settings->'chat_speed',
      'prayer_repeat', v_settings->'prayer_repeat',
      'prayer_open', v_settings->'prayer_open',
      'chat_open', v_settings->'chat_open'
    ),
    'prayer_cursor', COALESCE(v_state.prayer_cursor, 0),
    'chat_cursor', COALESCE(v_state.chat_cursor, 0),
    'counts', jsonb_build_object(
      'participants', v_stats->'participants_total',
      'prayers', v_stats->'prayers_total',
      'chats', v_stats->'chats_total'
    )
  );
END;
$$;

-- 실제 행사: 예전 시드값이면 새 매핑으로
UPDATE public.events
SET title = '복음의 빛, 기도의 빛', slogan = '[올해 교회 표어]'
WHERE slug = 'newyear-2026' AND title = '송구영신예배' AND slogan = '복음의 빛, 기도의 빛';

-- 개발·테스트 전용 행사
INSERT INTO public.events (slug, title, year, slogan, closing_message, settings)
VALUES ('dev', '복음의 빛, 기도의 빛', 2026, '[올해 교회 표어]', '함께 기도해 주셔서 감사합니다. (개발용 행사)',
        public.default_event_settings() || '{"prayer_open": true, "chat_open": true, "event_name": "송구영신예배 (개발)"}'::jsonb)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.display_state (event_id)
SELECT id FROM public.events WHERE slug = 'dev'
ON CONFLICT (event_id) DO NOTHING;
