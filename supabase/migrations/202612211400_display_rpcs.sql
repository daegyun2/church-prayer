-- LED 송출용 RPC: 비공개 기도 처리를 DB 안에서 끝내고, 송출 가능한 필드만 반환한다
-- (비공개 기도내용이 API 응답에 섞일 여지를 없앰 — CLAUDE.md 6장)

-- 송출 대기열/반복 목록 + 화면에 떠 있는 항목의 유효성 확인
-- p_after: 이 approved_seq 이후 항목, p_check: 화면에 있는 항목 seq들 → 아직 송출 가능한 것만 valid로 반환
CREATE OR REPLACE FUNCTION public.get_display_queue(
  p_event_slug TEXT,
  p_kind TEXT,
  p_after BIGINT,
  p_limit INTEGER DEFAULT 50,
  p_check BIGINT[] DEFAULT '{}'
)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_id UUID;
  v_settings JSONB;
  v_limit INTEGER := LEAST(GREATEST(COALESCE(p_limit, 50), 1), 200);
  v_items JSONB;
  v_valid JSONB;
BEGIN
  SELECT g.event_id, g.settings INTO v_event_id, v_settings FROM public.get_event_with_settings(p_event_slug) g;
  IF v_event_id IS NULL THEN
    RETURN NULL;
  END IF;

  IF p_kind = 'prayer' THEN
    SELECT COALESCE(jsonb_agg(x ORDER BY (x->>'seq')::BIGINT), '[]'::JSONB) INTO v_items
    FROM (
      SELECT jsonb_build_object(
        'seq', p.approved_seq,
        'name', CASE WHEN p.name_public THEN p.author_name ELSE '익명' END,
        'content', CASE
          WHEN p.content_public THEN p.content
          ELSE CASE WHEN p.name_public THEN p.author_name || '님의 기도제목이 올려졌습니다' ELSE '익명의 기도제목이 올려졌습니다' END
        END,
        'private', NOT p.content_public
      ) AS x
      FROM public.prayers p
      WHERE p.event_id = v_event_id
        AND p.status = 'approved'
        AND p.display_status IN ('waiting', 'displayed')
        AND (p.content_public OR v_settings->>'private_content_display' = 'name_only')
        AND p.approved_seq > COALESCE(p_after, 0)
      ORDER BY p.approved_seq
      LIMIT v_limit
    ) q;

    SELECT COALESCE(jsonb_agg(p.approved_seq), '[]'::JSONB) INTO v_valid
    FROM public.prayers p
    WHERE p.event_id = v_event_id
      AND p.approved_seq = ANY(COALESCE(p_check, '{}'))
      AND p.status = 'approved'
      AND p.display_status IN ('waiting', 'displayed')
      AND (p.content_public OR v_settings->>'private_content_display' = 'name_only');
  ELSIF p_kind = 'chat' THEN
    SELECT COALESCE(jsonb_agg(x ORDER BY (x->>'seq')::BIGINT), '[]'::JSONB) INTO v_items
    FROM (
      SELECT jsonb_build_object(
        'seq', c.approved_seq,
        'name', CASE WHEN c.name_public THEN c.author_name ELSE '익명' END,
        'content', c.content
      ) AS x
      FROM public.chats c
      WHERE c.event_id = v_event_id
        AND c.status = 'visible'
        AND c.approved_seq > COALESCE(p_after, 0)
      ORDER BY c.approved_seq
      LIMIT v_limit
    ) q;

    SELECT COALESCE(jsonb_agg(c.approved_seq), '[]'::JSONB) INTO v_valid
    FROM public.chats c
    WHERE c.event_id = v_event_id
      AND c.approved_seq = ANY(COALESCE(p_check, '{}'))
      AND c.status = 'visible';
  ELSE
    RAISE EXCEPTION 'invalid kind: %', p_kind;
  END IF;

  RETURN jsonb_build_object('items', v_items, 'valid', v_valid);
END;
$$;

-- LED 화면 상태: 행사 문구 + 송출 설정 + 커서 + 접수 건수 (비공개 데이터 없음)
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

REVOKE ALL ON FUNCTION public.get_display_queue(TEXT, TEXT, BIGINT, INTEGER, BIGINT[]) FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.get_display_state(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_display_queue(TEXT, TEXT, BIGINT, INTEGER, BIGINT[]) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_display_state(TEXT) TO service_role;
