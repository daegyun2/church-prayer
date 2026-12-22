-- =====================================================================
-- 2026-12-23 B. 기도카드 공감 '함께 기도합니다'
-- - prayer_cards: 성도 폰 공개용 기도 카드 (승인된 공개 기도만, 익명은 '익명'). chat_feed와 같은 패턴
--   rev  = 카드가 새로 생기거나 바뀌거나 빠질 때 증가 → 폰은 rev > 마지막 값만 받는다
--   crev = 공감 수가 바뀔 때 증가 → 폰·LED는 (번호, 공감 수)만 받는다 (기도 내용은 다시 안 받음)
--   숨김·삭제·비공개 전환 시 행은 남기고 내용을 비운 뒤 removed = true (폰에서 지우라는 표시)
-- - prayer_amens: (기도, 기기) UNIQUE → 같은 기기는 한 카드에 한 번만. anon 접근 없음 (누가 공감했는지는 비공개)
-- - amen_prayer: anon RPC (폰 직접). 기기당 1초 1번 + 1분 30번. 그 카드 한 행만 갱신하고 realtime_signals는 건드리지 않는다
-- - 설정 amen_enabled (관리자에서 즉시 끄기)
-- 적용 기록: 'amen'(테이블·트리거·RPC·권한) + 'amen_extend_functions'(아래 기존 함수 확장을 pg_get_functiondef 치환으로 적용, 결과는 이 파일과 같음)
-- =====================================================================

CREATE SEQUENCE IF NOT EXISTS public.card_rev_seq;

CREATE TABLE IF NOT EXISTS public.prayer_cards (
  prayer_seq BIGINT PRIMARY KEY REFERENCES public.prayers(seq) ON DELETE CASCADE,
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  ord BIGINT NOT NULL, -- approved_seq (승인 순서)
  display_name TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL,
  removed BOOLEAN NOT NULL DEFAULT FALSE,
  amen_count INTEGER NOT NULL DEFAULT 0,
  rev BIGINT NOT NULL DEFAULT nextval('public.card_rev_seq'),
  crev BIGINT NOT NULL DEFAULT nextval('public.card_rev_seq')
);
CREATE INDEX IF NOT EXISTS idx_prayer_cards_rev ON public.prayer_cards (event_id, rev);
CREATE INDEX IF NOT EXISTS idx_prayer_cards_crev ON public.prayer_cards (event_id, crev);
CREATE INDEX IF NOT EXISTS idx_prayer_cards_ord ON public.prayer_cards (event_id, ord DESC) WHERE NOT removed;

CREATE TABLE IF NOT EXISTS public.prayer_amens (
  prayer_seq BIGINT NOT NULL REFERENCES public.prayers(seq) ON DELETE CASCADE,
  participant_id UUID NOT NULL,
  event_id UUID NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (prayer_seq, participant_id),
  FOREIGN KEY (event_id, participant_id) REFERENCES public.participants(event_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_prayer_amens_participant ON public.prayer_amens (event_id, participant_id, created_at);

-- prayers → prayer_cards 동기화
CREATE OR REPLACE FUNCTION public.sync_prayer_card()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.status = 'approved' AND NEW.content_public AND NEW.approved_seq IS NOT NULL THEN
    INSERT INTO public.prayer_cards (prayer_seq, event_id, ord, display_name, content, created_at)
    VALUES (
      NEW.seq, NEW.event_id, NEW.approved_seq,
      CASE WHEN NEW.name_public THEN NEW.author_name ELSE '익명' END,
      NEW.content, NEW.created_at
    )
    ON CONFLICT (prayer_seq) DO UPDATE
      SET ord = EXCLUDED.ord,
          display_name = EXCLUDED.display_name,
          content = EXCLUDED.content,
          removed = FALSE,
          rev = nextval('public.card_rev_seq')
      WHERE public.prayer_cards.removed
         OR public.prayer_cards.ord <> EXCLUDED.ord
         OR public.prayer_cards.content <> EXCLUDED.content
         OR public.prayer_cards.display_name <> EXCLUDED.display_name;
  ELSE
    -- 숨김·삭제·비공개: 내용을 비우고 '빠짐' 표시만 남긴다 (폰이 목록에서 지우도록)
    UPDATE public.prayer_cards
    SET removed = TRUE, content = '', display_name = '', rev = nextval('public.card_rev_seq')
    WHERE prayer_seq = NEW.seq AND NOT removed;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_prayers_sync_card ON public.prayers;
CREATE TRIGGER trg_prayers_sync_card
  AFTER INSERT OR UPDATE OF status, approved_seq, content_public, name_public, content, author_name ON public.prayers
  FOR EACH ROW EXECUTE FUNCTION public.sync_prayer_card();

-- 이미 승인된 공개 기도 채우기
INSERT INTO public.prayer_cards (prayer_seq, event_id, ord, display_name, content, created_at)
SELECT p.seq, p.event_id, p.approved_seq, CASE WHEN p.name_public THEN p.author_name ELSE '익명' END, p.content, p.created_at
FROM public.prayers p
WHERE p.status = 'approved' AND p.content_public AND p.approved_seq IS NOT NULL
ON CONFLICT (prayer_seq) DO NOTHING;

-- 공감: 폰이 Supabase에 직접 호출 (anon)
CREATE OR REPLACE FUNCTION public.amen_prayer(p_event_slug TEXT, p_participant_id UUID, p_prayer_seq BIGINT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_id UUID;
  v_settings JSONB;
  v_p public.participants%ROWTYPE;
  v_last TIMESTAMPTZ;
  v_recent INTEGER;
  v_count INTEGER;
BEGIN
  IF p_participant_id IS NULL OR p_prayer_seq IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'bad_request');
  END IF;
  SELECT g.event_id, g.settings INTO v_event_id, v_settings FROM public.get_event_with_settings(p_event_slug) g;
  IF v_event_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'event_not_found');
  END IF;
  IF NOT COALESCE((v_settings->>'amen_enabled')::BOOLEAN, true) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'amen_off');
  END IF;

  -- 참가자 행은 잠그지 않는다 (공감은 기도·채팅 전송과 줄 서지 않게)
  SELECT * INTO v_p FROM public.participants WHERE event_id = v_event_id AND id = p_participant_id;
  IF NOT FOUND OR v_p.consented_at IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'no_consent');
  END IF;
  IF v_p.is_blocked THEN
    RETURN jsonb_build_object('ok', false, 'code', 'blocked');
  END IF;

  -- 이미 공감한 카드면 그대로 성공 (다시 눌러도 숫자는 그대로)
  IF EXISTS (SELECT 1 FROM public.prayer_amens WHERE prayer_seq = p_prayer_seq AND participant_id = p_participant_id) THEN
    RETURN jsonb_build_object('ok', true, 'code', 'duplicate',
      'count', (SELECT amen_count FROM public.prayer_cards WHERE prayer_seq = p_prayer_seq));
  END IF;

  -- 속도 제한 (기기 UUID 기준): 1초 1번 + 1분 30번
  SELECT max(created_at), count(*) INTO v_last, v_recent
  FROM public.prayer_amens
  WHERE event_id = v_event_id AND participant_id = p_participant_id AND created_at > NOW() - INTERVAL '1 minute';
  IF v_last > NOW() - INTERVAL '1 second' OR v_recent >= 30 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'rate_limited', 'retry_after', CASE WHEN v_recent >= 30 THEN 30 ELSE 1 END);
  END IF;

  INSERT INTO public.prayer_amens (prayer_seq, participant_id, event_id)
  SELECT c.prayer_seq, p_participant_id, v_event_id
  FROM public.prayer_cards c
  WHERE c.prayer_seq = p_prayer_seq AND c.event_id = v_event_id AND NOT c.removed
  ON CONFLICT DO NOTHING;
  IF NOT FOUND THEN
    IF EXISTS (SELECT 1 FROM public.prayer_amens WHERE prayer_seq = p_prayer_seq AND participant_id = p_participant_id) THEN
      RETURN jsonb_build_object('ok', true, 'code', 'duplicate',
        'count', (SELECT amen_count FROM public.prayer_cards WHERE prayer_seq = p_prayer_seq));
    END IF;
    RETURN jsonb_build_object('ok', false, 'code', 'not_found');
  END IF;

  UPDATE public.prayer_cards
  SET amen_count = amen_count + 1, crev = nextval('public.card_rev_seq')
  WHERE prayer_seq = p_prayer_seq
  RETURNING amen_count INTO v_count;

  RETURN jsonb_build_object('ok', true, 'code', 'ok', 'count', v_count);
END;
$$;

-- RLS: prayer_cards만 anon SELECT (LED에 나가는 것과 같은 정보: 표시 이름·내용·시각·공감 수)
ALTER TABLE public.prayer_cards ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prayer_amens ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "anon read prayer_cards" ON public.prayer_cards;
CREATE POLICY "anon read prayer_cards" ON public.prayer_cards FOR SELECT TO anon USING (true);
REVOKE ALL ON public.prayer_cards, public.prayer_amens FROM anon, authenticated;
GRANT SELECT ON public.prayer_cards TO anon;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.prayer_cards, public.prayer_amens TO service_role;
REVOKE ALL ON SEQUENCE public.card_rev_seq FROM anon, authenticated;
GRANT USAGE, SELECT, UPDATE ON SEQUENCE public.card_rev_seq TO service_role;

REVOKE ALL ON FUNCTION public.sync_prayer_card() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.amen_prayer(TEXT, UUID, BIGINT) FROM PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION public.amen_prayer(TEXT, UUID, BIGINT) TO anon, service_role;

-- ---------------------------------------------------------------------
-- 기존 함수 확장: 설정 기본값(amen_enabled), heartbeat(amen_enabled), LED 대기열(공감 수), LED 상태(event_id·amen_enabled), 현황(공감 수)
-- ---------------------------------------------------------------------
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
    "tree_branch_every": 50, "tree_full_at": 300,
    "amen_enabled": true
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
    'registered', v_registered
  );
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
    'event_id', v_event.id,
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
      'chats', v_stats->'chats_total'
    )
  );
END;
$$;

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
  IF FOUND AND v_result ? 'amens_total' THEN RETURN v_result; END IF;

  SELECT jsonb_build_object(
    'online_now', (SELECT count(*) FROM public.participants WHERE event_id = v_event_id AND last_seen_at > NOW() - INTERVAL '120 seconds'),
    'participants_total', (SELECT count(*) FROM public.participants WHERE event_id = v_event_id AND consented_at IS NOT NULL),
    'prayers_total', p.total, 'prayer_authors', p.authors,
    'prayers_approved', p.approved,
    'prayers_displayed', p.displayed, 'prayers_waiting', p.waiting,
    'prayers_pending', p.pending, 'prayers_skipped', p.skipped, 'prayers_hidden', p.hidden,
    'chats_total', c.total, 'chat_authors', c.authors,
    'chats_displayed', c.displayed, 'chats_waiting', c.waiting,
    'chats_pending', c.pending, 'chats_hidden', c.hidden,
    'amens_total', (SELECT count(*) FROM public.prayer_amens WHERE event_id = v_event_id)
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

REVOKE ALL ON FUNCTION public.default_event_settings() FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.default_event_settings() TO service_role;
REVOKE ALL ON FUNCTION public.touch_participant(TEXT, UUID) FROM PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION public.touch_participant(TEXT, UUID) TO anon, service_role;
REVOKE ALL ON FUNCTION public.get_display_queue(TEXT, TEXT, BIGINT, INTEGER, BIGINT[], BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_display_queue(TEXT, TEXT, BIGINT, INTEGER, BIGINT[], BOOLEAN) TO service_role;
REVOKE ALL ON FUNCTION public.get_display_state(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_display_state(TEXT) TO service_role;
REVOKE ALL ON FUNCTION public.get_stats(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_stats(TEXT) TO service_role;

NOTIFY pgrst, 'reload schema';
