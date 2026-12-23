-- 2026-12-24 성도 화면 재구성 (줄 서서 한 손으로 쓰는 20~30분)
-- 1) 기도제목 기기당 1개 (submit_prayer에서 막음) + 승인 대기일 때만 고치기 (edit_prayer)
-- 2) 기도의 나무 불빛 = 접수 즉시 (승인 대기 + 승인, 숨김·삭제 제외) → get_stats.prayers_lit, get_display_state.counts.lit
-- 3) 내 순서 예상: LED가 실제로 한 화면에 올린 장수(평균)를 display_state.prayer_per_page에 저장 → get_my_prayers.per_page
-- 4) 기도응답 기록(/my) 설정 member_enabled (기본 꺼짐), 공개 정보에 retention_until
-- 5) 함께 기도하기 목록: 기도 접수 마감 또는 '함께 기도합니다' 꺼짐이면 닫힘 (get_prayer_wall 카드 + prayer_cards anon 정책)

-- ---------------------------------------------------------------------
-- 컬럼
-- ---------------------------------------------------------------------
ALTER TABLE public.prayers ADD COLUMN IF NOT EXISTS edited_at TIMESTAMPTZ;
ALTER TABLE public.prayers ADD COLUMN IF NOT EXISTS edit_count INTEGER NOT NULL DEFAULT 0;
ALTER TABLE public.display_state ADD COLUMN IF NOT EXISTS prayer_per_page NUMERIC;

-- ---------------------------------------------------------------------
-- 기본 설정: member_enabled 추가 (기본 false)
-- ---------------------------------------------------------------------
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
    "tree_branch_every": 50, "tree_full_at": 300, "amen_enabled": true,
    "member_enabled": false }'::jsonb
$$;

-- ---------------------------------------------------------------------
-- submit_prayer: 기기당 1개. 이미 보낸 기도가 있으면 already_sent + 그 기도(본인 폰에 다시 보여 주기 위해 내용 포함)
-- 참가자 행 잠금(FOR UPDATE) 뒤에 확인하므로 동시에 온 다른 요청도 1개만 저장된다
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

  v_max_len := LEAST(COALESCE((v_settings->>'prayer_max_len')::INTEGER, 500), 2000);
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
-- edit_prayer: 본인 기도를 승인 대기(pending)일 때만 고친다. 승인·송출·숨김·삭제된 글은 not_editable
-- 참가자 행 → 기도 행 순서로 잠근다. 승인(approve_items: WHERE status='pending')과 겹쳐도 둘 중 하나만 이긴다
-- 고친 뒤에도 승인 대기 그대로 (자동 송출 모드여도). 불빛은 같은 행이라 늘지 않음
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

  v_max_len := LEAST(COALESCE((v_settings->>'prayer_max_len')::INTEGER, 500), 2000);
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
-- get_my_prayers: per_page(LED가 실제로 한 화면에 올린 평균 장수, 없으면 2.5) + edited
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_my_prayers(p_event_slug TEXT, p_participant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_id UUID;
  v_settings JSONB;
  v_items JSONB;
  v_per_page NUMERIC;
BEGIN
  IF p_participant_id IS NULL THEN
    RETURN jsonb_build_object('items', '[]'::jsonb);
  END IF;
  SELECT g.event_id, g.settings INTO v_event_id, v_settings FROM public.get_event_with_settings(p_event_slug) g;
  IF v_event_id IS NULL THEN
    RETURN jsonb_build_object('items', '[]'::jsonb);
  END IF;

  SELECT COALESCE(jsonb_agg(x ORDER BY (x->>'seq')::BIGINT DESC), '[]'::jsonb) INTO v_items
  FROM (
    SELECT jsonb_build_object(
      'seq', p.seq,
      'state', CASE
        WHEN p.status IN ('hidden', 'deleted') THEN 'hidden'
        WHEN p.status = 'pending' THEN 'pending'
        WHEN p.display_status = 'skipped' THEN 'private'
        WHEN p.display_status = 'displayed' THEN 'displayed'
        ELSE 'waiting'
      END,
      'ahead', CASE WHEN p.status = 'approved' AND p.display_status = 'waiting' THEN (
        SELECT count(*) FROM public.prayers q
        WHERE q.event_id = v_event_id AND q.status = 'approved'
          AND q.approved_seq < p.approved_seq AND q.display_status = 'waiting'
      ) END,
      'edited', p.edited_at IS NOT NULL
    ) AS x
    FROM public.prayers p
    WHERE p.event_id = v_event_id AND p.participant_id = p_participant_id
    ORDER BY p.seq DESC
    LIMIT 20
  ) t;

  SELECT prayer_per_page INTO v_per_page FROM public.display_state WHERE event_id = v_event_id;

  RETURN jsonb_build_object(
    'items', v_items,
    'page_sec', COALESCE((v_settings->>'prayer_page_sec')::INTEGER, 5),
    'per_page', COALESCE(v_per_page, 2.5),
    'repeat', COALESCE((v_settings->>'prayer_repeat')::BOOLEAN, true),
    'playing', COALESCE((v_settings->>'prayer_playing')::BOOLEAN, true)
      AND (v_settings->>'display_mode') IN ('live', 'prayer_full')
  );
END;
$$;

-- ---------------------------------------------------------------------
-- set_display_resume: 한 화면 평균 장수(p_per_page)도 함께 저장 (LED가 화면을 넘길 때)
-- ---------------------------------------------------------------------
DROP FUNCTION IF EXISTS public.set_display_resume(TEXT, BIGINT);
CREATE OR REPLACE FUNCTION public.set_display_resume(p_event_slug TEXT, p_seq BIGINT, p_per_page NUMERIC DEFAULT NULL)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_id UUID;
  v_result BIGINT;
  v_current BIGINT;
  v_current_pp NUMERIC;
  v_found BOOLEAN;
  v_pp NUMERIC := CASE WHEN p_per_page BETWEEN 1 AND 10 THEN round(p_per_page, 2) END;
BEGIN
  SELECT id INTO v_event_id FROM public.events WHERE slug = p_event_slug;
  IF v_event_id IS NULL THEN RETURN NULL; END IF;
  SELECT prayer_resume, prayer_per_page, true INTO v_current, v_current_pp, v_found FROM public.display_state WHERE event_id = v_event_id;
  IF v_found AND v_current IS NOT DISTINCT FROM GREATEST(COALESCE(p_seq, 0), 0)
     AND (v_pp IS NULL OR v_pp IS NOT DISTINCT FROM v_current_pp) THEN
    RETURN v_current;
  END IF;
  INSERT INTO public.display_state (event_id) VALUES (v_event_id) ON CONFLICT (event_id) DO NOTHING;
  UPDATE public.display_state
  SET prayer_resume = GREATEST(COALESCE(p_seq, 0), 0),
      prayer_per_page = COALESCE(v_pp, prayer_per_page),
      updated_at = NOW()
  WHERE event_id = v_event_id
  RETURNING prayer_resume INTO v_result;
  RETURN v_result;
END;
$$;

-- ---------------------------------------------------------------------
-- get_stats: prayers_lit (승인 대기 + 승인 = 기도의 나무 불빛). 캐시 키 검사를 prayers_lit로 (이전 캐시 무시)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.get_stats(p_event_slug TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_id UUID;
  v_result JSONB;
BEGIN
  SELECT id INTO v_event_id FROM public.events WHERE slug = p_event_slug;
  IF v_event_id IS NULL THEN RETURN NULL; END IF;
  SELECT data INTO v_result FROM public.stats_cache
  WHERE event_id = v_event_id AND computed_at > NOW() - INTERVAL '10 seconds';
  IF FOUND AND v_result ? 'prayers_lit' THEN RETURN v_result; END IF;

  SELECT jsonb_build_object(
    'online_now', (SELECT count(*) FROM public.participants WHERE event_id = v_event_id AND last_seen_at > NOW() - INTERVAL '120 seconds'),
    'participants_total', (SELECT count(*) FROM public.participants WHERE event_id = v_event_id AND consented_at IS NOT NULL),
    'prayers_total', p.total, 'prayer_authors', p.authors,
    'prayers_approved', p.approved, 'prayers_lit', p.lit,
    'prayers_displayed', p.displayed, 'prayers_waiting', p.waiting,
    'prayers_pending', p.pending, 'prayers_skipped', p.skipped, 'prayers_hidden', p.hidden,
    'chats_total', c.total, 'chat_authors', c.authors,
    'chats_displayed', c.displayed, 'chats_waiting', c.waiting,
    'chats_pending', c.pending, 'chats_hidden', c.hidden,
    'amens_total', (SELECT count(*) FROM public.prayer_amens WHERE event_id = v_event_id)) INTO v_result
  FROM (
    SELECT
      count(*) FILTER (WHERE status <> 'deleted') AS total,
      count(DISTINCT participant_id) FILTER (WHERE status <> 'deleted') AS authors,
      count(*) FILTER (WHERE status = 'approved') AS approved,
      count(*) FILTER (WHERE status IN ('pending', 'approved')) AS lit,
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
-- get_display_state: counts.lit 추가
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
      'tree_branch_every', v_settings->'tree_branch_every',
      'tree_full_at', v_settings->'tree_full_at',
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
      'chats', v_stats->'chats_total'
    )
  );
END;
$$;

-- ---------------------------------------------------------------------
-- touch_participant: member_enabled, retention_until 추가
-- ---------------------------------------------------------------------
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

  -- 기존 참가자만 갱신, 60초 이내 재호출은 UPDATE 생략
  -- registered: 이 기기가 서버에 동의한 참가자로 있는지. false면 앱이 동의 화면을 다시 띄움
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
    'member_enabled', COALESCE((v_settings->>'member_enabled')::BOOLEAN, false),
    'retention_until', v_settings->>'retention_until',
    'slogan_label', COALESCE(v_settings->>'slogan_label', ''),
    'slogan_highlight', COALESCE(v_settings->>'slogan_highlight', ''),
    'slogan_verse', COALESCE(v_settings->>'slogan_verse', ''),
    'registered', v_registered
  );
END;
$$;

-- ---------------------------------------------------------------------
-- 함께 기도하기 목록: 기도 접수 중 + '함께 기도합니다' 켜짐일 때만 카드 내용을 준다
-- (공감 수만 받는 LED 요청 p_with_cards=false는 그대로: 번호와 숫자만이라 내용이 없다)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.prayer_wall_open(p_event_id UUID)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT COALESCE((
    SELECT COALESCE((e.settings->>'prayer_open')::BOOLEAN, false)
       AND COALESCE((e.settings->>'amen_enabled')::BOOLEAN, true)
    FROM public.events e WHERE e.id = p_event_id
  ), false)
$$;

CREATE OR REPLACE FUNCTION public.get_prayer_wall(
  p_event_id UUID, p_rev BIGINT DEFAULT 0, p_crev BIGINT DEFAULT 0,
  p_with_cards BOOLEAN DEFAULT true, p_with_counts BOOLEAN DEFAULT true
)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    'open', o.open,
    'cards', CASE WHEN p_with_cards AND o.open THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'prayer_seq', c.prayer_seq, 'ord', c.ord, 'display_name', c.display_name, 'content', c.content,
        'created_at', c.created_at, 'removed', c.removed, 'amen_count', c.amen_count, 'rev', c.rev, 'crev', c.crev
      ) ORDER BY c.rev)
      FROM (
        SELECT * FROM public.prayer_cards
        WHERE event_id = p_event_id AND rev > COALESCE(p_rev, 0)
        ORDER BY rev LIMIT 100
      ) c
    ), '[]'::jsonb) ELSE '[]'::jsonb END,
    'counts', CASE WHEN p_with_counts THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_array(c.prayer_seq, c.ord, c.amen_count, c.crev) ORDER BY c.crev)
      FROM (
        SELECT prayer_seq, ord, amen_count, crev FROM public.prayer_cards
        WHERE event_id = p_event_id AND crev > COALESCE(p_crev, 0)
        ORDER BY crev LIMIT 500
      ) c
    ), '[]'::jsonb) ELSE '[]'::jsonb END
  )
  FROM (SELECT public.prayer_wall_open(p_event_id) AS open) o;
$$;

DROP POLICY IF EXISTS "anon read prayer_cards" ON public.prayer_cards;
CREATE POLICY "anon read prayer_cards" ON public.prayer_cards FOR SELECT TO anon
  USING (public.prayer_wall_open(event_id));

-- ---------------------------------------------------------------------
-- 권한
-- ---------------------------------------------------------------------
REVOKE ALL ON FUNCTION public.edit_prayer(TEXT, UUID, BIGINT, TEXT, BOOLEAN, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.edit_prayer(TEXT, UUID, BIGINT, TEXT, BOOLEAN, BOOLEAN) TO service_role;
REVOKE ALL ON FUNCTION public.set_display_resume(TEXT, BIGINT, NUMERIC) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_display_resume(TEXT, BIGINT, NUMERIC) TO service_role;
REVOKE ALL ON FUNCTION public.prayer_wall_open(UUID) FROM PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION public.prayer_wall_open(UUID) TO anon, service_role;
REVOKE ALL ON FUNCTION public.submit_prayer(TEXT, UUID, TEXT, TEXT, BOOLEAN, BOOLEAN, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_prayer(TEXT, UUID, TEXT, TEXT, BOOLEAN, BOOLEAN, UUID) TO service_role;
GRANT EXECUTE ON FUNCTION public.get_my_prayers(TEXT, UUID) TO anon;
GRANT EXECUTE ON FUNCTION public.touch_participant(TEXT, UUID) TO anon;
GRANT EXECUTE ON FUNCTION public.get_prayer_wall(UUID, BIGINT, BIGINT, BOOLEAN, BOOLEAN) TO anon;
