-- 기도 다시 보여 주기 (2026-12-28 사용자 요청)
-- 화면에 나온 뒤 고치면 한 번, '화면에 한 번 더 보기'를 누르면 한 번 → 맨 뒤에 다시 줄을 선다
-- 기존 글을 지우거나 바꾸지 않는다. 칸 3개를 더하고 함수 3개를 고치고 1개를 새로 만든다. 여러 번 실행해도 괜찮다

BEGIN;

ALTER TABLE public.prayers ADD COLUMN IF NOT EXISTS edit_replayed BOOLEAN NOT NULL DEFAULT FALSE; -- 고쳐서 다시 줄을 선 적 있음 (1번까지)
ALTER TABLE public.prayers ADD COLUMN IF NOT EXISTS button_replayed BOOLEAN NOT NULL DEFAULT FALSE; -- '한 번 더 보기'를 누른 적 있음 (1번까지)
ALTER TABLE public.prayers ADD COLUMN IF NOT EXISTS prev_approved_seq BIGINT; -- 다시 줄을 서기 전 순서 번호

-- 1) 고치기: 화면에 나온 뒤 고치면 한 번은 맨 뒤에 다시 줄을 섬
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
  v_again BOOLEAN;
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

  -- 이미 화면에 나온 기도를 고치면 처음 한 번은 맨 뒤에 다시 줄을 선다 (2026-12-28). 그다음부터는 글만 바뀌고 '나옴' 그대로
  v_display := public.prayer_display_status_for(COALESCE(p_content_public, v_prayer.content_public), v_settings);
  v_again := v_prayer.display_status = 'displayed' AND v_display = 'waiting' AND NOT v_prayer.edit_replayed
    AND (v_content <> v_prayer.content
         OR COALESCE(p_name_public, v_prayer.name_public) <> v_prayer.name_public
         OR COALESCE(p_content_public, v_prayer.content_public) <> v_prayer.content_public);
  IF v_display = 'waiting' AND v_prayer.display_status = 'displayed' AND NOT v_again THEN
    v_display := 'displayed';
  END IF;

  -- 순서 번호는 그대로 둔다. 처음 승인되거나, 나온 뒤 고쳐 다시 줄을 서거나, LED에서 건너뛰던 비공개 기도를 공개로 바꾼 때만 새 번호
  -- (옛 번호가 이미 커서보다 앞이면 화면에 나오지 않은 채 '나옴'으로 처리되기 때문)
  v_approved_seq := v_prayer.approved_seq;
  IF v_status = 'approved' AND v_display <> 'displayed' AND (
       v_again OR v_prayer.approved_seq IS NULL OR v_prayer.status <> 'approved'
       OR (v_prayer.display_status = 'skipped' AND v_display = 'waiting')) THEN
    v_approved_seq := nextval('public.approval_seq');
  END IF;

  UPDATE public.prayers
  SET content = v_content,
      name_public = COALESCE(p_name_public, name_public),
      content_public = COALESCE(p_content_public, content_public),
      status = v_status,
      approved_seq = v_approved_seq,
      prev_approved_seq = CASE WHEN v_again THEN v_prayer.approved_seq ELSE prev_approved_seq END,
      edit_replayed = edit_replayed OR v_again,
      approved_at = CASE WHEN v_status = 'approved' THEN COALESCE(approved_at, NOW()) ELSE approved_at END,
      display_status = v_display,
      flagged = cardinality(v_flags) > 0,
      flag_reasons = v_flags,
      edited_at = NOW(),
      edit_count = edit_count + 1
  WHERE seq = v_prayer.seq;

  RETURN jsonb_build_object('ok', true, 'code', 'ok', 'seq', v_prayer.seq, 'status', v_status, 'again', v_again AND v_status = 'approved');
END;
$$;

-- 2) 화면에 한 번 더 보기 (폰 버튼, 기도 하나에 1번)
CREATE OR REPLACE FUNCTION public.replay_prayer(p_event_slug TEXT, p_participant_id UUID, p_seq BIGINT)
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
  -- 이미 줄을 서 있으면(연달아 누름) 그대로 성공
  IF v_prayer.status = 'approved' AND v_prayer.display_status = 'waiting' THEN
    RETURN jsonb_build_object('ok', true, 'code', 'duplicate');
  END IF;
  IF v_prayer.status <> 'approved' OR v_prayer.display_status <> 'displayed' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_replayable');
  END IF;
  IF v_prayer.button_replayed THEN
    RETURN jsonb_build_object('ok', false, 'code', 'replay_used');
  END IF;

  UPDATE public.prayers
  SET prev_approved_seq = approved_seq,
      approved_seq = nextval('public.approval_seq'),
      display_status = 'waiting',
      button_replayed = TRUE
  WHERE seq = v_prayer.seq;
  RETURN jsonb_build_object('ok', true, 'code', 'ok');
END;
$$;

REVOKE ALL ON FUNCTION public.replay_prayer(TEXT, UUID, BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.replay_prayer(TEXT, UUID, BIGINT) TO service_role;

-- 3) LED 대기열: 화면에 떠 있는 카드는 옛 번호로도 유효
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

    -- 다시 줄을 선 기도의 옛 번호(prev_approved_seq)도 유효: 지금 화면에 떠 있는 카드가 갑자기 사라지지 않게
    SELECT COALESCE(jsonb_agg(s.n), '[]'::JSONB) INTO v_valid
    FROM public.prayers p
    CROSS JOIN LATERAL unnest(ARRAY[p.approved_seq, p.prev_approved_seq]) AS s(n)
    WHERE p.event_id = v_event_id
      AND s.n = ANY(COALESCE(p_check, '{}'))
      AND p.status = 'approved'
      AND p.display_status IN ('waiting', 'displayed')
      AND (p.content_public OR v_settings->>'private_content_display' = 'name_only');

    -- LED가 이미 받아 둔 항목 중 성도가 고친 글의 지금 내용
    SELECT COALESCE(jsonb_agg(jsonb_build_object(
      'seq', s.n,
      'name', CASE WHEN p.name_public THEN p.author_name ELSE '익명' END,
      'content', CASE
        WHEN p.content_public THEN p.content
        ELSE CASE WHEN p.name_public THEN p.author_name || '님의 기도제목이 올려졌습니다' ELSE '익명의 기도제목이 올려졌습니다' END
      END,
      'private', NOT p.content_public
    )), '[]'::JSONB) INTO v_updated
    FROM public.prayers p
    CROSS JOIN LATERAL unnest(ARRAY[p.approved_seq, p.prev_approved_seq]) AS s(n)
    WHERE p.event_id = v_event_id
      AND s.n = ANY(COALESCE(p_check, '{}'))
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

-- 4) 내 기도 상태: can_replay 추가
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
      'edited', p.edited_at IS NOT NULL,
      -- '화면에 한 번 더 보기'를 누를 수 있는지 (화면에 나왔고, 아직 안 눌렀음)
      'can_replay', p.status = 'approved' AND p.display_status = 'displayed' AND NOT p.button_replayed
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

COMMIT;

NOTIFY pgrst, 'reload schema';
