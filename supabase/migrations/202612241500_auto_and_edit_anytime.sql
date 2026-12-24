-- 2026-12-24 사용자 결정 (목사님 뜻): 기도제목은 승인 없이 자동 송출, 보낸 뒤에도(화면에 나온 뒤에도) 고칠 수 있음
-- 1) 기도 송출 방식 기본값 'auto', 기존 두 행사도 'auto'로. 금칙어·개인정보가 있는 글만 승인 대기 (submit_prayer는 그대로)
-- 2) edit_prayer: 승인·송출된 기도도 고침. 숨김·삭제된 글은 not_editable 그대로
--    자동 송출이고 문제없는 글이면 순서 그대로 바로 바뀌고, 금칙어·개인정보가 있거나 승인 모드면 승인 대기로 돌아감
-- 3) get_display_queue: LED가 이미 받아 둔 글 중 고친 글(updated)을 함께 돌려줌

CREATE OR REPLACE FUNCTION public.default_event_settings()
RETURNS JSONB
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT '{
    "prayer_open": false, "chat_open": false,
    "prayer_moderation": "auto", "chat_moderation": "auto",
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

UPDATE public.events SET settings = settings || '{"prayer_moderation": "auto"}'::jsonb;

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
  v_status TEXT;
  v_display TEXT;
  v_approved_seq BIGINT;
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
  IF v_prayer.status NOT IN ('pending', 'approved') THEN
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
  v_status := CASE WHEN v_settings->>'prayer_moderation' = 'auto' AND cardinality(v_flags) = 0
                   THEN 'approved' ELSE 'pending' END;

  -- 이미 화면에 나온 기도는 '나옴' 그대로 (반복 때 고친 글로 나온다)
  v_display := public.prayer_display_status_for(COALESCE(p_content_public, v_prayer.content_public), v_settings);
  IF v_display = 'waiting' AND v_prayer.display_status = 'displayed' THEN
    v_display := 'displayed';
  END IF;

  -- 순서 번호는 그대로 둔다. 처음 승인되거나, LED에서 건너뛰던 비공개 기도를 공개로 바꾼 때만 새 번호
  -- (옛 번호가 이미 커서보다 앞이면 화면에 나오지 않은 채 '나옴'으로 처리되기 때문)
  v_approved_seq := v_prayer.approved_seq;
  IF v_status = 'approved' AND v_display <> 'displayed' AND (
       v_prayer.approved_seq IS NULL OR v_prayer.status <> 'approved'
       OR (v_prayer.display_status = 'skipped' AND v_display = 'waiting')) THEN
    v_approved_seq := nextval('public.approval_seq');
  END IF;

  UPDATE public.prayers
  SET content = v_content,
      name_public = COALESCE(p_name_public, name_public),
      content_public = COALESCE(p_content_public, content_public),
      status = v_status,
      approved_seq = v_approved_seq,
      approved_at = CASE WHEN v_status = 'approved' THEN COALESCE(approved_at, NOW()) ELSE approved_at END,
      display_status = v_display,
      flagged = cardinality(v_flags) > 0,
      flag_reasons = v_flags,
      edited_at = NOW(),
      edit_count = edit_count + 1
  WHERE seq = v_prayer.seq;

  RETURN jsonb_build_object('ok', true, 'code', 'ok', 'seq', v_prayer.seq, 'status', v_status);
END;
$$;

CREATE OR REPLACE FUNCTION public.get_display_queue(
  p_event_slug TEXT,
  p_kind TEXT,
  p_after BIGINT,
  p_limit INTEGER DEFAULT 50,
  p_check BIGINT[] DEFAULT '{}',
  p_tail BOOLEAN DEFAULT FALSE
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
  v_updated JSONB := '[]'::JSONB;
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
        'private', NOT p.content_public,
        'at', p.created_at,
        'amen', COALESCE((SELECT c.amen_count FROM public.prayer_cards c WHERE c.prayer_seq = p.seq), 0)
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

    -- LED가 이미 받아 둔 항목 중 성도가 고친 글의 지금 내용
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'seq', p.approved_seq,
      'name', CASE WHEN p.name_public THEN p.author_name ELSE '익명' END,
      'content', CASE
        WHEN p.content_public THEN p.content
        ELSE CASE WHEN p.name_public THEN p.author_name || '님의 기도제목이 올려졌습니다' ELSE '익명의 기도제목이 올려졌습니다' END
      END,
      'private', NOT p.content_public
    )), '[]'::JSONB) INTO v_updated
    FROM public.prayers p
    WHERE p.event_id = v_event_id
      AND p.approved_seq = ANY(COALESCE(p_check, '{}'))
      AND p.edited_at IS NOT NULL
      AND p.status = 'approved'
      AND p.display_status IN ('waiting', 'displayed')
      AND (p.content_public OR v_settings->>'private_content_display' = 'name_only');
  ELSIF p_kind = 'chat' THEN
    SELECT COALESCE(jsonb_agg(x ORDER BY (x->>'seq')::BIGINT), '[]'::JSONB) INTO v_items
    FROM (
      SELECT jsonb_build_object(
        'seq', c.approved_seq,
        'name', CASE WHEN c.name_public THEN c.author_name ELSE '익명' END,
        'content', c.content,
        'at', c.created_at
      ) AS x
      FROM public.chats c
      WHERE c.event_id = v_event_id
        AND c.status = 'visible'
        AND c.approved_seq > COALESCE(p_after, 0)
      -- p_tail: 최신 N개 (밀린 채팅은 건너뛰고 최신 위주로 보여 줌)
      ORDER BY CASE WHEN p_tail THEN -c.approved_seq ELSE c.approved_seq END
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

  RETURN jsonb_build_object('items', v_items, 'valid', v_valid, 'updated', v_updated);
END;
$$;
