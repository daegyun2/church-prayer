-- 2026-12-23 E. 기도카드 이미지에 2027 표어(머리말·강조·성경 구절)를 넣기 위해 heartbeat 응답에 추가 (짧은 문자열 3개)
CREATE OR REPLACE FUNCTION public.touch_participant(p_event_slug TEXT, p_participant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event public.events%ROWTYPE;
  v_settings JSONB;
  v_registered BOOLEAN := NULL;
BEGIN
  SELECT * INTO v_event FROM public.events WHERE slug = p_event_slug;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  -- 기존 참가자만 갱신, 60초 이내 재호출은 UPDATE 생략 (2026-12-22: 20초 → 60초, 현재 접속 기준은 120초)
  -- registered: 이 기기가 서버에 동의한 참가자로 있는지. 폰에 동의 기록만 남고 서버에서 지워졌으면 false → 앱이 동의 화면을 다시 띄움
  IF p_participant_id IS NOT NULL THEN
    UPDATE public.participants
    SET last_seen_at = NOW()
    WHERE event_id = v_event.id
      AND id = p_participant_id
      AND last_seen_at < NOW() - INTERVAL '60 seconds';
    v_registered := FOUND OR EXISTS (
      SELECT 1 FROM public.participants
      WHERE event_id = v_event.id AND id = p_participant_id AND consented_at IS NOT NULL
    );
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
    'chat_max_len', (v_settings->>'chat_max_len')::INTEGER,
    'amen_enabled', COALESCE((v_settings->>'amen_enabled')::BOOLEAN, true),
    'slogan_label', COALESCE(v_settings->>'slogan_label', ''),
    'slogan_highlight', COALESCE(v_settings->>'slogan_highlight', ''),
    'slogan_verse', COALESCE(v_settings->>'slogan_verse', ''),
    'registered', v_registered
  );
END;
$$;

REVOKE ALL ON FUNCTION public.touch_participant(TEXT, UUID) FROM PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION public.touch_participant(TEXT, UUID) TO anon, service_role;
NOTIFY pgrst, 'reload schema';
