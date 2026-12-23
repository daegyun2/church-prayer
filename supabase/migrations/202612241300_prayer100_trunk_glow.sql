-- 2026-12-24 목사님 피드백
-- 1) 기도 글자 수 100자 제한: 기본값·두 행사 설정을 100으로, submit_prayer·edit_prayer는 설정과 관계없이 100자 넘으면 거절(invalid_length)
-- 2) 기도의 나무 '줄기·가지 빛': LED에 실제로 송출된 기도 수(counts.displayed)와 시작 수 tree_glow_start(기본 30)를 LED에 넘김
--    (tree_branch_every는 2026-12-24에 없앴으므로 get_display_state에서도 뺌)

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
    "prayer_max_len": 100, "chat_max_len": 100,
    "retention_until": null,
    "event_name": "송구영신예배", "church_name": "첨단겨자씨교회",
    "slogan_label": "2027년 표어", "slogan_highlight": "복음의 능력", "slogan_verse": "(롬 1:16)",
    "church_tagline": "예수님의 생명이 약동하는",
    "prayer_page_sec": 5,
    "tree_full_at": 500, "tree_glow_start": 30, "amen_enabled": true,
    "member_enabled": false }'::jsonb
$$;

-- 기존 두 행사: 기도 100자, 줄기 빛 시작 30 (이미 정해 둔 시작 값은 그대로)
UPDATE public.events
SET settings = (settings || '{"prayer_max_len": 100}'::jsonb)
  || CASE WHEN settings ? 'tree_glow_start' THEN '{}'::jsonb ELSE '{"tree_glow_start": 30}'::jsonb END;

-- ---------------------------------------------------------------------
-- submit_prayer: 100자 상한 (202612240900_one_prayer와 같고 길이 상한만 바뀜)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.submit_prayer(
  p_event_slug TEXT, p_participant_id UUID, p_name TEXT, p_content TEXT,
  p_name_public BOOLEAN, p_content_public BOOLEAN, p_client_request_id UUID
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_id UUID;
  v_settings JSONB;
  v_participant public.participants%ROWTYPE;
  v_existing public.prayers%ROWTYPE;
  v_content TEXT := btrim(replace(COALESCE(p_content, ''), E'\r\n', E'\n'), E' \t\n');
  v_name TEXT := btrim(COALESCE(p_name, ''));
  v_len INTEGER;
  v_max_len INTEGER;
  v_flags TEXT[];
  v_status TEXT;
  v_approved_seq BIGINT;
  v_seq BIGINT;
BEGIN
  SELECT g.event_id, g.settings INTO v_event_id, v_settings FROM public.get_event_with_settings(p_event_slug) g;
  IF v_event_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'event_not_found');
  END IF;

  SELECT * INTO v_existing FROM public.prayers WHERE client_request_id = p_client_request_id;
  IF FOUND THEN
    RETURN jsonb_build_object('ok', true, 'code', 'duplicate', 'seq', v_existing.seq, 'status', v_existing.status);
  END IF;

  IF NOT COALESCE((v_settings->>'prayer_open')::BOOLEAN, false) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'closed');
  END IF;

  SELECT * INTO v_participant FROM public.participants
  WHERE event_id = v_event_id AND id = p_participant_id
  FOR UPDATE;
  IF NOT FOUND OR v_participant.consented_at IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'no_consent');
  END IF;
  -- 같은 요청 ID가 동시에 들어오면 앞 요청이 잠금을 풀 때 이미 저장되어 있다 → '중복(성공)'
  SELECT * INTO v_existing FROM public.prayers WHERE client_request_id = p_client_request_id;
  IF FOUND THEN
    RETURN jsonb_build_object('ok', true, 'code', 'duplicate', 'seq', v_existing.seq, 'status', v_existing.status);
  END IF;
  IF v_participant.is_blocked THEN
    RETURN jsonb_build_object('ok', false, 'code', 'blocked');
  END IF;

  -- 기기당 1개 (숨김·삭제된 것도 포함: 다시 쓰기 허용 안 함)
  SELECT * INTO v_existing FROM public.prayers
  WHERE event_id = v_event_id AND participant_id = p_participant_id
  ORDER BY seq LIMIT 1;
  IF FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'already_sent',
      'seq', v_existing.seq, 'status', v_existing.status,
      'content', v_existing.content, 'name_public', v_existing.name_public, 'content_public', v_existing.content_public,
      'created_at', v_existing.created_at);
  END IF;

  v_max_len := LEAST(COALESCE((v_settings->>'prayer_max_len')::INTEGER, 100), 100);
  v_len := char_length(v_content);
  IF v_len < 1 OR v_len > v_max_len THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_length', 'max_len', v_max_len);
  END IF;

  IF char_length(v_name) < 1 OR char_length(v_name) > 20 THEN
    v_name := v_participant.name;
  END IF;

  v_flags := public.detect_flags(v_content);
  IF v_settings->>'prayer_moderation' = 'auto' AND cardinality(v_flags) = 0 THEN
    v_status := 'approved';
    v_approved_seq := nextval('public.approval_seq');
  ELSE
    v_status := 'pending';
  END IF;

  INSERT INTO public.prayers (
    event_id, participant_id, author_name, content, name_public, content_public,
    status, approved_seq, approved_at, display_status, flagged, flag_reasons, client_request_id
  ) VALUES (
    v_event_id, p_participant_id, v_name, v_content, COALESCE(p_name_public, true), COALESCE(p_content_public, true),
    v_status, v_approved_seq, CASE WHEN v_approved_seq IS NULL THEN NULL ELSE NOW() END,
    public.prayer_display_status_for(COALESCE(p_content_public, true), v_settings),
    cardinality(v_flags) > 0, v_flags, p_client_request_id
  )
  ON CONFLICT (client_request_id) DO NOTHING
  RETURNING seq INTO v_seq;

  IF v_seq IS NULL THEN
    SELECT * INTO v_existing FROM public.prayers WHERE client_request_id = p_client_request_id;
    RETURN jsonb_build_object('ok', true, 'code', 'duplicate', 'seq', v_existing.seq, 'status', v_existing.status);
  END IF;

  UPDATE public.participants
  SET last_prayer_at = NOW(), last_seen_at = NOW(), name = v_name
  WHERE event_id = v_event_id AND id = p_participant_id;

  RETURN jsonb_build_object('ok', true, 'code', 'ok', 'seq', v_seq, 'status', v_status);
END;
$$;

-- ---------------------------------------------------------------------
-- edit_prayer: 100자 상한
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.edit_prayer(
  p_event_slug TEXT, p_participant_id UUID, p_seq BIGINT, p_content TEXT,
  p_name_public BOOLEAN, p_content_public BOOLEAN
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_id UUID;
  v_settings JSONB;
  v_participant public.participants%ROWTYPE;
  v_prayer public.prayers%ROWTYPE;
  v_content TEXT := btrim(replace(COALESCE(p_content, ''), E'\r\n', E'\n'), E' \t\n');
  v_len INTEGER;
  v_max_len INTEGER;
  v_flags TEXT[];
BEGIN
  SELECT g.event_id, g.settings INTO v_event_id, v_settings FROM public.get_event_with_settings(p_event_slug) g;
  IF v_event_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'event_not_found');
  END IF;
  IF NOT COALESCE((v_settings->>'prayer_open')::BOOLEAN, false) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'closed');
  END IF;

  SELECT * INTO v_participant FROM public.participants
  WHERE event_id = v_event_id AND id = p_participant_id
  FOR UPDATE;
  IF NOT FOUND OR v_participant.consented_at IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'no_consent');
  END IF;
  IF v_participant.is_blocked THEN
    RETURN jsonb_build_object('ok', false, 'code', 'blocked');
  END IF;

  SELECT * INTO v_prayer FROM public.prayers
  WHERE seq = p_seq AND event_id = v_event_id AND participant_id = p_participant_id
  FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_found');
  END IF;
  IF v_prayer.status <> 'pending' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_editable', 'status', v_prayer.status);
  END IF;

  v_max_len := LEAST(COALESCE((v_settings->>'prayer_max_len')::INTEGER, 100), 100);
  v_len := char_length(v_content);
  IF v_len < 1 OR v_len > v_max_len THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_length', 'max_len', v_max_len);
  END IF;

  IF v_prayer.edited_at IS NOT NULL AND v_prayer.edited_at > NOW() - INTERVAL '3 seconds' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'rate_limited', 'retry_after', 3);
  END IF;

  v_flags := public.detect_flags(v_content);
  UPDATE public.prayers
  SET content = v_content,
      name_public = COALESCE(p_name_public, name_public),
      content_public = COALESCE(p_content_public, content_public),
      display_status = public.prayer_display_status_for(COALESCE(p_content_public, content_public), v_settings),
      flagged = cardinality(v_flags) > 0,
      flag_reasons = v_flags,
      edited_at = NOW(),
      edit_count = edit_count + 1
  WHERE seq = v_prayer.seq;

  RETURN jsonb_build_object('ok', true, 'code', 'ok', 'seq', v_prayer.seq, 'status', 'pending');
END;
$$;

-- ---------------------------------------------------------------------
-- get_display_state: counts.displayed(송출된 기도 수) + settings.tree_glow_start
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_display_state(p_event_slug TEXT)
RETURNS JSONB
LANGUAGE plpgsql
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

  RETURN jsonb_build_object('event_id', v_event.id, 'title', v_event.title,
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
      'chat_open', v_settings->'chat_open',
      'slogan_label', v_settings->'slogan_label',
      'slogan_highlight', v_settings->'slogan_highlight',
      'slogan_verse', v_settings->'slogan_verse',
      'church_tagline', v_settings->'church_tagline',
      'prayer_page_sec', v_settings->'prayer_page_sec',
      'tree_full_at', v_settings->'tree_full_at',
      'tree_glow_start', v_settings->'tree_glow_start',
      'amen_enabled', COALESCE(v_settings->'amen_enabled', 'true'::jsonb)
    ),
    'prayer_cursor', COALESCE(v_state.prayer_cursor, 0),
    'prayer_resume', v_state.prayer_resume,
    'chat_cursor', COALESCE(v_state.chat_cursor, 0),
    'counts', jsonb_build_object(
      'participants', v_stats->'participants_total',
      'prayers', v_stats->'prayers_total',
      'approved', COALESCE(v_stats->'prayers_approved', '0'::jsonb),
      'lit', COALESCE(v_stats->'prayers_lit', '0'::jsonb),
      'displayed', COALESCE(v_stats->'prayers_displayed', '0'::jsonb),
      'chats', v_stats->'chats_total'
    )
  );
END;
$$;
