-- 2026-12-22 서버 부담 줄이기 + 가혹 조건 테스트에서 찾은 문제 수정
-- 1) submit_prayer/submit_chat: 참가자 행 잠금 직후 요청 ID 재확인 (가혹 4: 동시 중복 요청이 '속도 제한'으로 응답하던 문제)
-- 2) approve_items: 이미 승인된 글은 건너뛰기 (가혹 6: 동시 승인 시 approved_seq를 새로 받아 LED에 두 번 나올 수 있던 문제)
-- 3) touch_participant: DB 갱신 간격 20초 → 60초, registered 반환 (서버에서 지워진 기기는 동의 화면 다시)
-- 4) get_stats: 10초 캐시(stats_cache), 현재 접속 기준 60초 → 120초. get_display_state도 VOLATILE로
-- 5) set_display_cursor / set_display_resume: 위치가 그대로면 행 잠금·갱신 생략
-- 6) Realtime publication에서 realtime_signals 제거 (LED·관리자는 폴링)

-- 현황 10초 캐시 (get_stats 전용, service_role만 접근)
CREATE TABLE IF NOT EXISTS public.stats_cache (
  event_id UUID PRIMARY KEY REFERENCES public.events(id) ON DELETE CASCADE,
  data JSONB NOT NULL,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.stats_cache ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.stats_cache FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.stats_cache TO service_role;

CREATE OR REPLACE FUNCTION public.submit_prayer(
  p_event_slug TEXT,
  p_participant_id UUID,
  p_name TEXT,
  p_content TEXT,
  p_name_public BOOLEAN,
  p_content_public BOOLEAN,
  p_client_request_id UUID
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

  -- 재전송 중복: 이미 저장된 요청이면 기존 행을 그대로 성공 반환 (마감 이후 재전송도 성공 처리)
  SELECT * INTO v_existing FROM public.prayers WHERE client_request_id = p_client_request_id;
  IF FOUND THEN
    RETURN jsonb_build_object('ok', true, 'code', 'duplicate', 'seq', v_existing.seq, 'status', v_existing.status);
  END IF;

  IF NOT COALESCE((v_settings->>'prayer_open')::BOOLEAN, false) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'closed');
  END IF;

  -- 참가자 행 잠금 → 같은 기기의 동시 요청 직렬화 (속도 제한 경쟁 조건 방지)
  SELECT * INTO v_participant FROM public.participants
  WHERE event_id = v_event_id AND id = p_participant_id
  FOR UPDATE;
  IF NOT FOUND OR v_participant.consented_at IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'no_consent');
  END IF;
  -- 같은 요청 ID가 동시에 들어오면 앞 요청이 잠금을 풀 때 이미 저장되어 있다 → 속도 제한보다 먼저 '중복(성공)'으로 응답 (가혹 4, 2026-12-22)
  SELECT * INTO v_existing FROM public.prayers WHERE client_request_id = p_client_request_id;
  IF FOUND THEN
    RETURN jsonb_build_object('ok', true, 'code', 'duplicate', 'seq', v_existing.seq, 'status', v_existing.status);
  END IF;
  IF v_participant.is_blocked THEN
    RETURN jsonb_build_object('ok', false, 'code', 'blocked');
  END IF;

  v_max_len := LEAST(COALESCE((v_settings->>'prayer_max_len')::INTEGER, 500), 2000);
  v_len := char_length(v_content);
  IF v_len < 1 OR v_len > v_max_len THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_length', 'max_len', v_max_len);
  END IF;

  IF v_participant.last_prayer_at IS NOT NULL AND v_participant.last_prayer_at > NOW() - INTERVAL '10 seconds' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'rate_limited',
      'retry_after', CEIL(EXTRACT(EPOCH FROM (v_participant.last_prayer_at + INTERVAL '10 seconds' - NOW())))::INTEGER);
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

CREATE OR REPLACE FUNCTION public.submit_chat(
  p_event_slug TEXT,
  p_participant_id UUID,
  p_name TEXT,
  p_content TEXT,
  p_name_public BOOLEAN,
  p_client_request_id UUID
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
  v_existing public.chats%ROWTYPE;
  v_content TEXT := btrim(regexp_replace(COALESCE(p_content, ''), '[\r\n]+', ' ', 'g'));
  v_name TEXT := btrim(COALESCE(p_name, ''));
  v_len INTEGER;
  v_max_len INTEGER;
  v_recent INTEGER;
  v_flags TEXT[];
  v_status TEXT;
  v_approved_seq BIGINT;
  v_seq BIGINT;
BEGIN
  SELECT g.event_id, g.settings INTO v_event_id, v_settings FROM public.get_event_with_settings(p_event_slug) g;
  IF v_event_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'event_not_found');
  END IF;

  SELECT * INTO v_existing FROM public.chats WHERE client_request_id = p_client_request_id;
  IF FOUND THEN
    RETURN jsonb_build_object('ok', true, 'code', 'duplicate', 'seq', v_existing.seq, 'status', v_existing.status);
  END IF;

  IF NOT COALESCE((v_settings->>'chat_open')::BOOLEAN, false) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'closed');
  END IF;

  SELECT * INTO v_participant FROM public.participants
  WHERE event_id = v_event_id AND id = p_participant_id
  FOR UPDATE;
  IF NOT FOUND OR v_participant.consented_at IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'no_consent');
  END IF;
  -- 같은 요청 ID가 동시에 들어오면 앞 요청이 잠금을 풀 때 이미 저장되어 있다 → 속도 제한보다 먼저 '중복(성공)'으로 응답 (가혹 4, 2026-12-22)
  SELECT * INTO v_existing FROM public.chats WHERE client_request_id = p_client_request_id;
  IF FOUND THEN
    RETURN jsonb_build_object('ok', true, 'code', 'duplicate', 'seq', v_existing.seq, 'status', v_existing.status);
  END IF;
  IF v_participant.is_blocked THEN
    RETURN jsonb_build_object('ok', false, 'code', 'blocked');
  END IF;

  v_max_len := LEAST(COALESCE((v_settings->>'chat_max_len')::INTEGER, 100), 1000);
  v_len := char_length(v_content);
  IF v_len < 1 OR v_len > v_max_len THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_length', 'max_len', v_max_len);
  END IF;

  -- 속도 제한 (기기 UUID 기준): 2초 1건 + 분당 20건
  IF v_participant.last_chat_at IS NOT NULL AND v_participant.last_chat_at > NOW() - INTERVAL '2 seconds' THEN
    RETURN jsonb_build_object('ok', false, 'code', 'rate_limited', 'retry_after', 2);
  END IF;
  SELECT count(*) INTO v_recent FROM public.chats
  WHERE event_id = v_event_id AND participant_id = p_participant_id AND created_at > NOW() - INTERVAL '1 minute';
  IF v_recent >= 20 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'rate_limited', 'retry_after', 30);
  END IF;

  IF char_length(v_name) < 1 OR char_length(v_name) > 20 THEN
    v_name := v_participant.name;
  END IF;

  v_flags := public.detect_flags(v_content);
  IF v_settings->>'chat_moderation' = 'auto' AND cardinality(v_flags) = 0 THEN
    v_status := 'visible';
    v_approved_seq := nextval('public.approval_seq');
  ELSE
    v_status := 'pending';
  END IF;

  INSERT INTO public.chats (
    event_id, participant_id, author_name, name_public, content,
    status, approved_seq, flagged, flag_reasons, client_request_id
  ) VALUES (
    v_event_id, p_participant_id, v_name, COALESCE(p_name_public, true), v_content,
    v_status, v_approved_seq, cardinality(v_flags) > 0, v_flags, p_client_request_id
  )
  ON CONFLICT (client_request_id) DO NOTHING
  RETURNING seq INTO v_seq;

  IF v_seq IS NULL THEN
    SELECT * INTO v_existing FROM public.chats WHERE client_request_id = p_client_request_id;
    RETURN jsonb_build_object('ok', true, 'code', 'duplicate', 'seq', v_existing.seq, 'status', v_existing.status);
  END IF;

  UPDATE public.participants
  SET last_chat_at = NOW(), last_seen_at = NOW(), name = v_name
  WHERE event_id = v_event_id AND id = p_participant_id;

  RETURN jsonb_build_object('ok', true, 'code', 'ok', 'seq', v_seq, 'status', v_status);
END;
$$;

CREATE OR REPLACE FUNCTION public.approve_items(p_event_slug TEXT, p_kind TEXT, p_seqs BIGINT[])
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_id UUID;
  v_settings JSONB;
  v_seq BIGINT;
  v_count INTEGER := 0;
BEGIN
  SELECT g.event_id, g.settings INTO v_event_id, v_settings FROM public.get_event_with_settings(p_event_slug) g;
  IF v_event_id IS NULL THEN RETURN 0; END IF;

  IF p_kind = 'prayer' THEN
    FOR v_seq IN
      SELECT seq FROM public.prayers
      WHERE event_id = v_event_id AND seq = ANY(p_seqs) AND status IN ('pending', 'hidden')
      ORDER BY seq
    LOOP
      UPDATE public.prayers
      SET status = 'approved',
          approved_seq = CASE WHEN display_status = 'displayed' AND approved_seq IS NOT NULL
                              THEN approved_seq ELSE nextval('public.approval_seq') END,
          approved_at = NOW(),
          display_status = CASE WHEN display_status = 'displayed' THEN 'displayed'
                                ELSE public.prayer_display_status_for(content_public, v_settings) END
      WHERE seq = v_seq AND status IN ('pending', 'hidden'); -- 다른 관리자가 먼저 승인했으면 건너뜀 (가혹 6)
      IF FOUND THEN v_count := v_count + 1; END IF;
    END LOOP;
  ELSIF p_kind = 'chat' THEN
    FOR v_seq IN
      SELECT seq FROM public.chats
      WHERE event_id = v_event_id AND seq = ANY(p_seqs) AND status IN ('pending', 'hidden')
      ORDER BY seq
    LOOP
      UPDATE public.chats
      SET status = 'visible',
          approved_seq = CASE WHEN display_status = 'displayed' AND approved_seq IS NOT NULL
                              THEN approved_seq ELSE nextval('public.approval_seq') END
      WHERE seq = v_seq AND status IN ('pending', 'hidden');
      IF FOUND THEN v_count := v_count + 1; END IF;
    END LOOP;
  ELSE
    RAISE EXCEPTION 'invalid kind: %', p_kind;
  END IF;
  RETURN v_count;
END;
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
    'registered', v_registered
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.set_display_cursor(
  p_event_slug TEXT,
  p_kind TEXT,
  p_cursor BIGINT,
  p_force BOOLEAN DEFAULT FALSE
)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_id UUID;
  v_result BIGINT;
  v_current BIGINT;
BEGIN
  SELECT id INTO v_event_id FROM public.events WHERE slug = p_event_slug;
  IF v_event_id IS NULL THEN RETURN NULL; END IF;

  -- 위치가 그대로(또는 뒤로)면 행을 잠그지 않고 바로 반환 (2026-12-22)
  -- display_state는 행사당 1행이라 기도·채팅 커서·이어서 송출 위치 보고가 모두 같은 행을 잠근다
  IF NOT COALESCE(p_force, false) THEN
    SELECT CASE WHEN p_kind = 'prayer' THEN prayer_cursor ELSE chat_cursor END INTO v_current
    FROM public.display_state WHERE event_id = v_event_id;
    IF v_current IS NOT NULL AND p_cursor <= v_current THEN
      RETURN v_current;
    END IF;
  END IF;

  -- 커서 보고는 LED/관리자에게 신호를 보내지 않는다 (불필요한 재조회 루프 방지)
  PERFORM set_config('app.skip_signal', 'on', true);

  INSERT INTO public.display_state (event_id) VALUES (v_event_id) ON CONFLICT (event_id) DO NOTHING;

  IF p_kind = 'prayer' THEN
    UPDATE public.display_state
    SET prayer_cursor = CASE WHEN p_force THEN GREATEST(p_cursor, 0) ELSE GREATEST(prayer_cursor, p_cursor) END,
        updated_at = NOW()
    WHERE event_id = v_event_id
    RETURNING prayer_cursor INTO v_result;

    UPDATE public.prayers
    SET display_status = 'displayed', displayed_at = NOW()
    WHERE event_id = v_event_id AND status = 'approved' AND display_status = 'waiting'
      AND approved_seq <= v_result;
  ELSIF p_kind = 'chat' THEN
    UPDATE public.display_state
    SET chat_cursor = CASE WHEN p_force THEN GREATEST(p_cursor, 0) ELSE GREATEST(chat_cursor, p_cursor) END,
        updated_at = NOW()
    WHERE event_id = v_event_id
    RETURNING chat_cursor INTO v_result;

    UPDATE public.chats
    SET display_status = 'displayed', displayed_at = NOW()
    WHERE event_id = v_event_id AND status = 'visible' AND display_status = 'waiting'
      AND approved_seq <= v_result;
  ELSE
    RAISE EXCEPTION 'invalid kind: %', p_kind;
  END IF;

  PERFORM set_config('app.skip_signal', 'off', true);
  RETURN v_result;
END;
$$;

CREATE OR REPLACE FUNCTION public.set_display_resume(p_event_slug TEXT, p_seq BIGINT)
RETURNS BIGINT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_id UUID;
  v_result BIGINT;
  v_current BIGINT;
  v_found BOOLEAN;
BEGIN
  SELECT id INTO v_event_id FROM public.events WHERE slug = p_event_slug;
  IF v_event_id IS NULL THEN RETURN NULL; END IF;
  -- 값이 그대로면 갱신 생략
  SELECT prayer_resume, true INTO v_current, v_found FROM public.display_state WHERE event_id = v_event_id;
  IF v_found AND v_current IS NOT DISTINCT FROM GREATEST(COALESCE(p_seq, 0), 0) THEN
    RETURN v_current;
  END IF;
  INSERT INTO public.display_state (event_id) VALUES (v_event_id) ON CONFLICT (event_id) DO NOTHING;
  UPDATE public.display_state
  SET prayer_resume = GREATEST(COALESCE(p_seq, 0), 0), updated_at = NOW()
  WHERE event_id = v_event_id
  RETURNING prayer_resume INTO v_result;
  RETURN v_result;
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
  IF FOUND THEN RETURN v_result; END IF;

  SELECT jsonb_build_object(
    'online_now', (SELECT count(*) FROM public.participants WHERE event_id = v_event_id AND last_seen_at > NOW() - INTERVAL '120 seconds'),
    'participants_total', (SELECT count(*) FROM public.participants WHERE event_id = v_event_id AND consented_at IS NOT NULL),
    'prayers_total', p.total, 'prayer_authors', p.authors,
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

-- Realtime 사용 중단: LED·관리자는 realtime_signals를 폴링한다 (2026-12-22)
-- publication에서 빼서 Realtime이 DB 변경 기록(WAL)을 읽지 않게 하고, 변경 기록 크기도 줄인다
DO $$
BEGIN
  IF EXISTS (
    SELECT 1 FROM pg_publication_tables
    WHERE pubname = 'supabase_realtime' AND schemaname = 'public' AND tablename = 'realtime_signals'
  ) THEN
    ALTER PUBLICATION supabase_realtime DROP TABLE public.realtime_signals;
  END IF;
END $$;
ALTER TABLE public.realtime_signals REPLICA IDENTITY DEFAULT;

REVOKE ALL ON FUNCTION public.submit_prayer(TEXT, UUID, TEXT, TEXT, BOOLEAN, BOOLEAN, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_prayer(TEXT, UUID, TEXT, TEXT, BOOLEAN, BOOLEAN, UUID) TO service_role;
REVOKE ALL ON FUNCTION public.submit_chat(TEXT, UUID, TEXT, TEXT, BOOLEAN, UUID) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.submit_chat(TEXT, UUID, TEXT, TEXT, BOOLEAN, UUID) TO service_role;
REVOKE ALL ON FUNCTION public.approve_items(TEXT, TEXT, BIGINT[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_items(TEXT, TEXT, BIGINT[]) TO service_role;
REVOKE ALL ON FUNCTION public.set_display_cursor(TEXT, TEXT, BIGINT, BOOLEAN) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_display_cursor(TEXT, TEXT, BIGINT, BOOLEAN) TO service_role;
REVOKE ALL ON FUNCTION public.set_display_resume(TEXT, BIGINT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.set_display_resume(TEXT, BIGINT) TO service_role;
REVOKE ALL ON FUNCTION public.get_stats(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_stats(TEXT) TO service_role;
REVOKE ALL ON FUNCTION public.get_display_state(TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.get_display_state(TEXT) TO service_role;
REVOKE ALL ON FUNCTION public.touch_participant(TEXT, UUID) FROM PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION public.touch_participant(TEXT, UUID) TO anon, service_role;
