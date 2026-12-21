-- touch_participant가 공개 행사 정보를 함께 반환하도록 변경
-- 이유: 폰이 접수 오픈/마감 상태를 알기 위해 Vercel API를 반복 호출하지 않도록 (CLAUDE.md 2-3)
-- 반환값은 공개 가능한 필드만 (비공개 데이터·관리 설정 없음). anon 권한 범위는 그대로.
DROP FUNCTION IF EXISTS public.touch_participant(TEXT, UUID);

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
    'prayer_open', COALESCE((v_settings->>'prayer_open')::BOOLEAN, false),
    'chat_open', COALESCE((v_settings->>'chat_open')::BOOLEAN, false),
    'prayer_max_len', (v_settings->>'prayer_max_len')::INTEGER,
    'chat_max_len', (v_settings->>'chat_max_len')::INTEGER
  );
END;
$$;

REVOKE ALL ON FUNCTION public.touch_participant(TEXT, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.touch_participant(TEXT, UUID) TO anon, service_role;
