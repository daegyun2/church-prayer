-- LED 새로고침 시 이어서 송출 (2026-12-22)
-- 원인: prayer_cursor는 항목이 화면 아래에서 '끝까지 보이는 순간' 올라간다. 화면에 4~5건이 동시에 떠 있으므로
--       새로고침하면 화면에 있던 항목이 모두 이미 송출된 것으로 처리되고, 새 항목이 없으면 반복 재생이 처음(1번)부터 시작됐다.
-- 해결: 화면 위로 완전히 지나간 마지막 기도(prayer_resume)를 따로 저장. 새로고침하면 (resume, cursor] 구간을 먼저 다시 보여 준다.
-- 데이터 삭제 없음.

ALTER TABLE public.display_state ADD COLUMN IF NOT EXISTS prayer_resume BIGINT;

-- 이어서 송출할 위치 보고 (기도만). 반복 재생 중에는 값이 작아질 수 있으므로 그대로 덮어쓴다
CREATE OR REPLACE FUNCTION public.set_display_resume(p_event_slug TEXT, p_seq BIGINT)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_id UUID;
  v_result BIGINT;
BEGIN
  SELECT id INTO v_event_id FROM public.events WHERE slug = p_event_slug;
  IF v_event_id IS NULL THEN RETURN NULL; END IF;
  INSERT INTO public.display_state (event_id) VALUES (v_event_id) ON CONFLICT (event_id) DO NOTHING;
  UPDATE public.display_state
  SET prayer_resume = GREATEST(COALESCE(p_seq, 0), 0), updated_at = NOW()
  WHERE event_id = v_event_id
  RETURNING prayer_resume INTO v_result;
  RETURN v_result;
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
    'prayer_resume', v_state.prayer_resume,
    'chat_cursor', COALESCE(v_state.chat_cursor, 0),
    'counts', jsonb_build_object(
      'participants', v_stats->'participants_total',
      'prayers', v_stats->'prayers_total',
      'chats', v_stats->'chats_total'
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.set_display_resume(TEXT, BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_display_resume(TEXT, BIGINT) TO service_role;
