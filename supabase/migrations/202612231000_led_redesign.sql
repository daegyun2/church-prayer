-- =====================================================================
-- 2026-12-23 LED 화면 개편 (목사님 시안 pastor-main / pastor-live)
-- - 설정 추가: 표어 머리말·강조·성경 구절, 교회 소개 문구, 기도 카드 전환 초, 기도의 나무 기준 숫자
-- - get_display_queue: 항목에 접수 시각(at) 추가, p_tail(최신 N개, 채팅 '최신 위주'용)
-- - get_stats: prayers_approved(승인된 기도 수 = 나무 불빛 수)
-- - get_display_state: 새 설정 + counts.approved
-- - 두 행사의 표어를 2027년 표어로
-- =====================================================================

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
    "event_name": "송구영신예배", "church_name": "첨단겨자씨교회",
    "slogan_label": "2027년 표어", "slogan_highlight": "복음의 능력", "slogan_verse": "(롬 1:16)",
    "church_tagline": "예수님의 생명이 약동하는",
    "prayer_page_sec": 5,
    "tree_branch_every": 50, "tree_full_at": 300
  }'::jsonb
$$;

UPDATE public.events SET slogan = '복음의 능력이 나타나는 교회!'
WHERE slug IN ('newyear-2026', 'dev') AND slogan = '[올해 교회 표어]';

-- ---------------------------------------------------------------------
-- get_stats: prayers_approved 추가 (승인된 기도 = 나무 불빛)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_stats(p_event_slug TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_id UUID;
  v_result JSONB;
BEGIN
  SELECT id INTO v_event_id FROM public.events WHERE slug = p_event_slug;
  IF v_event_id IS NULL THEN RETURN NULL; END IF;

  -- 10초 캐시: 관리자 여러 명·LED가 5초마다 불러도 집계는 10초에 1번 (2026-12-22)
  SELECT data INTO v_result FROM public.stats_cache
  WHERE event_id = v_event_id AND computed_at > NOW() - INTERVAL '10 seconds';
  IF FOUND AND v_result ? 'prayers_approved' THEN RETURN v_result; END IF;

  SELECT jsonb_build_object(
    'online_now', (SELECT count(*) FROM public.participants WHERE event_id = v_event_id AND last_seen_at > NOW() - INTERVAL '120 seconds'),
    'participants_total', (SELECT count(*) FROM public.participants WHERE event_id = v_event_id AND consented_at IS NOT NULL),
    'prayers_total', p.total, 'prayer_authors', p.authors,
    'prayers_approved', p.approved,
    'prayers_displayed', p.displayed, 'prayers_waiting', p.waiting,
    'prayers_pending', p.pending, 'prayers_skipped', p.skipped, 'prayers_hidden', p.hidden,
    'chats_total', c.total, 'chat_authors', c.authors,
    'chats_displayed', c.displayed, 'chats_waiting', c.waiting,
    'chats_pending', c.pending, 'chats_hidden', c.hidden
  ) INTO v_result
  FROM (
    SELECT
      count(*) FILTER (WHERE status <> 'deleted') AS total,
      count(DISTINCT participant_id) FILTER (WHERE status <> 'deleted') AS authors,
      count(*) FILTER (WHERE status = 'approved') AS approved,
      count(*) FILTER (WHERE status = 'approved' AND display_status = 'displayed') AS displayed,
      count(*) FILTER (WHERE status = 'approved' AND display_status = 'waiting') AS waiting,
      count(*) FILTER (WHERE status = 'pending') AS pending,
      count(*) FILTER (WHERE status = 'approved' AND display_status = 'skipped') AS skipped,
      count(*) FILTER (WHERE status = 'hidden') AS hidden
    FROM public.prayers WHERE event_id = v_event_id
  ) p, (
    SELECT
      count(*) FILTER (WHERE status <> 'deleted') AS total,
      count(DISTINCT participant_id) FILTER (WHERE status <> 'deleted') AS authors,
      count(*) FILTER (WHERE status = 'visible' AND display_status = 'displayed') AS displayed,
      count(*) FILTER (WHERE status = 'visible' AND display_status = 'waiting') AS waiting,
      count(*) FILTER (WHERE status = 'pending') AS pending,
      count(*) FILTER (WHERE status = 'hidden') AS hidden
    FROM public.chats WHERE event_id = v_event_id
  ) c;

  INSERT INTO public.stats_cache (event_id, data, computed_at) VALUES (v_event_id, v_result, NOW())
  ON CONFLICT (event_id) DO UPDATE SET data = EXCLUDED.data, computed_at = EXCLUDED.computed_at;
  RETURN v_result;
END;
$$;

-- ---------------------------------------------------------------------
-- get_display_queue: at(접수 시각) 추가, p_tail = 최신 N개만 (채팅은 밀리면 최신 위주로)
-- ---------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.get_display_queue(TEXT, TEXT, BIGINT, INTEGER, BIGINT[]);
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
        'at', p.created_at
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

  RETURN jsonb_build_object('items', v_items, 'valid', v_valid);
END;
$$;

-- ---------------------------------------------------------------------
-- get_display_state: 새 설정 + counts.approved
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_display_state(p_event_slug TEXT)
RETURNS JSONB
LANGUAGE plpgsql
VOLATILE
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
      'chat_open', v_settings->'chat_open',
      'slogan_label', v_settings->'slogan_label',
      'slogan_highlight', v_settings->'slogan_highlight',
      'slogan_verse', v_settings->'slogan_verse',
      'church_tagline', v_settings->'church_tagline',
      'prayer_page_sec', v_settings->'prayer_page_sec',
      'tree_branch_every', v_settings->'tree_branch_every',
      'tree_full_at', v_settings->'tree_full_at'
    ),
    'prayer_cursor', COALESCE(v_state.prayer_cursor, 0),
    'prayer_resume', v_state.prayer_resume,
    'chat_cursor', COALESCE(v_state.chat_cursor, 0),
    'counts', jsonb_build_object(
      'participants', v_stats->'participants_total',
      'prayers', v_stats->'prayers_total',
      'approved', COALESCE(v_stats->'prayers_approved', '0'::jsonb),
      'chats', v_stats->'chats_total'
    )
  );
END;
$$;

REVOKE ALL ON FUNCTION public.get_display_queue(TEXT, TEXT, BIGINT, INTEGER, BIGINT[], BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_display_queue(TEXT, TEXT, BIGINT, INTEGER, BIGINT[], BOOLEAN) TO service_role;
REVOKE ALL ON FUNCTION public.get_display_state(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_display_state(TEXT) TO service_role;
REVOKE ALL ON FUNCTION public.get_stats(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_stats(TEXT) TO service_role;
REVOKE ALL ON FUNCTION public.default_event_settings() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.default_event_settings() TO service_role;

NOTIFY pgrst, 'reload schema';
