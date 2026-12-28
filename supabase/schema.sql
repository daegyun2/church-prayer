-- =====================================================================
-- 복음의 빛, 기도의 빛 — Supabase 스키마 (재실행 가능)
-- SQL Editor에서 전체 실행. IF NOT EXISTS / CREATE OR REPLACE로 여러 번 실행해도 안전하다.
-- 시간은 모두 UTC(timestamptz)로 저장하고 화면·엑셀에서 KST로 표시한다.
-- =====================================================================

-- ---------------------------------------------------------------------
-- 0. 공통: 기본 설정값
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

-- ---------------------------------------------------------------------
-- 1. 테이블
-- ---------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.events (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  slug TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL DEFAULT '',
  year INTEGER NOT NULL DEFAULT EXTRACT(YEAR FROM NOW())::INTEGER,
  slogan TEXT NOT NULL DEFAULT '',
  closing_message TEXT NOT NULL DEFAULT '',
  settings JSONB NOT NULL DEFAULT public.default_event_settings(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 참가자(기기 UUID). 같은 기기가 내년 행사에도 접속할 수 있으므로 PK는 (event_id, id)
CREATE TABLE IF NOT EXISTS public.participants (
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  id UUID NOT NULL,
  name TEXT NOT NULL DEFAULT '',
  consented_at TIMESTAMPTZ,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  is_blocked BOOLEAN NOT NULL DEFAULT FALSE,
  ip_hash TEXT,
  last_prayer_at TIMESTAMPTZ,
  last_chat_at TIMESTAMPTZ,
  PRIMARY KEY (event_id, id)
);
CREATE INDEX IF NOT EXISTS idx_participants_last_seen ON public.participants (event_id, last_seen_at);

CREATE TABLE IF NOT EXISTS public.prayers (
  seq BIGSERIAL PRIMARY KEY,
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  participant_id UUID NOT NULL,
  author_name TEXT NOT NULL,
  content TEXT NOT NULL CHECK (char_length(content) BETWEEN 1 AND 2000),
  name_public BOOLEAN NOT NULL DEFAULT TRUE,
  content_public BOOLEAN NOT NULL DEFAULT TRUE,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'hidden', 'deleted')),
  approved_seq BIGINT,
  approved_at TIMESTAMPTZ,
  display_status TEXT NOT NULL DEFAULT 'waiting' CHECK (display_status IN ('waiting', 'displayed', 'skipped')),
  displayed_at TIMESTAMPTZ,
  flagged BOOLEAN NOT NULL DEFAULT FALSE,
  flag_reasons TEXT[] NOT NULL DEFAULT '{}',
  client_request_id UUID NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (event_id, participant_id) REFERENCES public.participants(event_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_prayers_queue ON public.prayers (event_id, status, approved_seq);
CREATE INDEX IF NOT EXISTS idx_prayers_created ON public.prayers (event_id, created_at);
CREATE INDEX IF NOT EXISTS idx_prayers_participant ON public.prayers (event_id, participant_id);

CREATE TABLE IF NOT EXISTS public.chats (
  seq BIGSERIAL PRIMARY KEY,
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  participant_id UUID NOT NULL,
  author_name TEXT NOT NULL,
  name_public BOOLEAN NOT NULL DEFAULT TRUE,
  content TEXT NOT NULL CHECK (char_length(content) BETWEEN 1 AND 1000),
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'visible', 'hidden', 'deleted')),
  approved_seq BIGINT,
  display_status TEXT NOT NULL DEFAULT 'waiting' CHECK (display_status IN ('waiting', 'displayed')),
  displayed_at TIMESTAMPTZ,
  flagged BOOLEAN NOT NULL DEFAULT FALSE,
  flag_reasons TEXT[] NOT NULL DEFAULT '{}',
  client_request_id UUID NOT NULL UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  FOREIGN KEY (event_id, participant_id) REFERENCES public.participants(event_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_chats_queue ON public.chats (event_id, status, approved_seq);
CREATE INDEX IF NOT EXISTS idx_chats_created ON public.chats (event_id, created_at);
CREATE INDEX IF NOT EXISTS idx_chats_participant ON public.chats (event_id, participant_id, created_at);

-- 성도 폰 공개 피드 (anon SELECT 허용, 개인정보 최소: 표시 이름 + 내용만)
-- feed_seq = chats.approved_seq. 늦게 승인된 채팅도 폰 폴링(feed_seq > lastSeq)에 잡히도록
CREATE TABLE IF NOT EXISTS public.chat_feed (
  feed_seq BIGINT PRIMARY KEY,
  chat_seq BIGINT NOT NULL UNIQUE,
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  display_name TEXT NOT NULL,
  content TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_feed_event_seq ON public.chat_feed (event_id, feed_seq);

CREATE TABLE IF NOT EXISTS public.display_state (
  event_id UUID PRIMARY KEY REFERENCES public.events(id) ON DELETE CASCADE,
  prayer_cursor BIGINT NOT NULL DEFAULT 0,
  chat_cursor BIGINT NOT NULL DEFAULT 0,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
-- 이어서 송출할 위치: 화면 위로 완전히 지나간 마지막 기도의 approved_seq (반복 재생 중이면 뒤로 갈 수 있음)
-- prayer_cursor(끝까지 보인 최댓값 = 송출 완료 기준)와 달리, 새로고침 때 화면에 떠 있던 항목을 다시 보여 주는 데 쓴다
ALTER TABLE public.display_state ADD COLUMN IF NOT EXISTS prayer_resume BIGINT;

CREATE TABLE IF NOT EXISTS public.banned_words (
  word TEXT PRIMARY KEY CHECK (char_length(word) BETWEEN 1 AND 50)
);

-- church-cafe와 동일 구조
CREATE TABLE IF NOT EXISTS public.admin_login_attempts (
  ip_hash TEXT PRIMARY KEY,
  failed_count INTEGER NOT NULL DEFAULT 0,
  locked_until TIMESTAMPTZ,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 개인정보 0% 경량 실시간 신호 (LED/관리자만 구독)
CREATE TABLE IF NOT EXISTS public.realtime_signals (
  id TEXT PRIMARY KEY,
  version BIGINT NOT NULL DEFAULT 1,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
INSERT INTO public.realtime_signals (id, version)
VALUES ('prayers', 1), ('chats', 1), ('settings', 1)
ON CONFLICT (id) DO NOTHING;

-- 현황 10초 캐시 (get_stats 전용, service_role만 접근)
CREATE TABLE IF NOT EXISTS public.stats_cache (
  event_id UUID PRIMARY KEY REFERENCES public.events(id) ON DELETE CASCADE,
  data JSONB NOT NULL,
  computed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
ALTER TABLE public.stats_cache ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.stats_cache FROM anon, authenticated;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.stats_cache TO service_role;

-- 기도 카드 공감 (2026-12-23, 마이그레이션 202612231200)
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

-- 승인 순서 전역 시퀀스 (승인 시점 / 자동 모드는 INSERT 시점에 부여)
CREATE SEQUENCE IF NOT EXISTS public.approval_seq;

-- ---------------------------------------------------------------------
-- 2. 트리거
-- ---------------------------------------------------------------------

-- 실시간 신호 version 증가 (STATEMENT 단위)
-- LED 커서 보고처럼 신호가 필요 없는 갱신은 set_config('app.skip_signal','on',true)로 생략
CREATE OR REPLACE FUNCTION public.bump_realtime_signal()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF COALESCE(current_setting('app.skip_signal', true), '') = 'on' THEN
    RETURN NULL;
  END IF;
  INSERT INTO public.realtime_signals (id, version, updated_at)
  VALUES (TG_ARGV[0], 1, NOW())
  ON CONFLICT (id) DO UPDATE
    SET version = public.realtime_signals.version + 1,
        updated_at = NOW();
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_prayers_realtime_signal ON public.prayers;
CREATE TRIGGER trg_prayers_realtime_signal
  AFTER INSERT OR UPDATE OR DELETE ON public.prayers
  FOR EACH STATEMENT EXECUTE FUNCTION public.bump_realtime_signal('prayers');

DROP TRIGGER IF EXISTS trg_chats_realtime_signal ON public.chats;
CREATE TRIGGER trg_chats_realtime_signal
  AFTER INSERT OR UPDATE OR DELETE ON public.chats
  FOR EACH STATEMENT EXECUTE FUNCTION public.bump_realtime_signal('chats');

DROP TRIGGER IF EXISTS trg_events_realtime_signal ON public.events;
CREATE TRIGGER trg_events_realtime_signal
  AFTER INSERT OR UPDATE OR DELETE ON public.events
  FOR EACH STATEMENT EXECUTE FUNCTION public.bump_realtime_signal('settings');

-- chats → chat_feed 동기화: visible이면 넣고(또는 갱신), 그 외 상태면 뺀다
CREATE OR REPLACE FUNCTION public.sync_chat_feed()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'DELETE' THEN
    DELETE FROM public.chat_feed WHERE chat_seq = OLD.seq;
    RETURN NULL;
  END IF;

  IF NEW.status = 'visible' AND NEW.approved_seq IS NOT NULL THEN
    DELETE FROM public.chat_feed WHERE chat_seq = NEW.seq AND feed_seq <> NEW.approved_seq;
    INSERT INTO public.chat_feed (feed_seq, chat_seq, event_id, display_name, content, created_at)
    VALUES (
      NEW.approved_seq, NEW.seq, NEW.event_id,
      CASE WHEN NEW.name_public THEN NEW.author_name ELSE '익명' END,
      NEW.content, NEW.created_at
    )
    ON CONFLICT (feed_seq) DO UPDATE
      SET display_name = EXCLUDED.display_name,
          content = EXCLUDED.content;
  ELSE
    DELETE FROM public.chat_feed WHERE chat_seq = NEW.seq;
  END IF;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS trg_chats_sync_feed ON public.chats;
CREATE TRIGGER trg_chats_sync_feed
  AFTER INSERT OR UPDATE OF status, approved_seq, name_public, content, author_name OR DELETE ON public.chats
  FOR EACH ROW EXECUTE FUNCTION public.sync_chat_feed();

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

-- ---------------------------------------------------------------------
-- 3. 내부 헬퍼
-- ---------------------------------------------------------------------

-- 행사 조회 + 설정 기본값 병합
CREATE OR REPLACE FUNCTION public.get_event_with_settings(p_event_slug TEXT)
RETURNS TABLE (event_id UUID, settings JSONB)
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT e.id, public.default_event_settings() || e.settings
  FROM public.events e
  WHERE e.slug = p_event_slug
$$;

-- 금칙어 + 개인정보 패턴 감지 → 사유 배열 (빈 배열이면 정상)
CREATE OR REPLACE FUNCTION public.detect_flags(p_content TEXT)
RETURNS TEXT[]
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_reasons TEXT[] := '{}';
  v_text TEXT := COALESCE(p_content, '');
  v_rest TEXT;
  v_word TEXT;
BEGIN
  FOR v_word IN
    SELECT w.word FROM public.banned_words w
    WHERE position(lower(w.word) IN lower(v_text)) > 0
    ORDER BY w.word
  LOOP
    v_reasons := v_reasons || ('금칙어:' || v_word);
  END LOOP;

  -- 개인정보 패턴: 휴대폰 → 주민번호 → 이메일 → 계좌번호 순으로 감지 후 제거(중복 감지 방지)
  v_rest := v_text;
  IF v_rest ~ '01[016789][-. ]?[0-9]{3,4}[-. ]?[0-9]{4}' THEN
    v_reasons := v_reasons || '휴대폰번호'::TEXT;
    v_rest := regexp_replace(v_rest, '01[016789][-. ]?[0-9]{3,4}[-. ]?[0-9]{4}', ' ', 'g');
  END IF;
  IF v_rest ~ '[0-9]{2}(0[1-9]|1[0-2])(0[1-9]|[12][0-9]|3[01])[- ]?[1-8][0-9]{6}' THEN
    v_reasons := v_reasons || '주민등록번호'::TEXT;
    v_rest := regexp_replace(v_rest, '[0-9]{6}[- ]?[0-9]{7}', ' ', 'g');
  END IF;
  IF v_rest ~* '[a-z0-9._%+-]+@[a-z0-9.-]+\.[a-z]{2,}' THEN
    v_reasons := v_reasons || '이메일'::TEXT;
  END IF;
  IF v_rest ~ '[0-9]{2,6}-[0-9]{2,6}-[0-9]{2,8}' OR v_rest ~ '[0-9]{10,14}' THEN
    v_reasons := v_reasons || '계좌번호'::TEXT;
  END IF;

  RETURN v_reasons;
END;
$$;

-- 비공개 기도의 송출 상태 결정: hide 모드면 skipped
CREATE OR REPLACE FUNCTION public.prayer_display_status_for(p_content_public BOOLEAN, p_settings JSONB)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE
    WHEN NOT p_content_public AND COALESCE(p_settings->>'private_content_display', 'hide') = 'hide' THEN 'skipped'
    ELSE 'waiting'
  END
$$;

-- ---------------------------------------------------------------------
-- 4. 성도용 RPC (Vercel API가 service_role로 호출, touch_participant만 anon 직접)
-- ---------------------------------------------------------------------

-- 동의 + 이름 등록/변경
CREATE OR REPLACE FUNCTION public.consent_participant(
  p_event_slug TEXT,
  p_participant_id UUID,
  p_name TEXT,
  p_ip_hash TEXT DEFAULT NULL
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_id UUID;
  v_name TEXT := btrim(COALESCE(p_name, ''));
  v_row public.participants%ROWTYPE;
BEGIN
  SELECT id INTO v_event_id FROM public.events WHERE slug = p_event_slug;
  IF v_event_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'event_not_found');
  END IF;
  IF char_length(v_name) < 1 OR char_length(v_name) > 20 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'invalid_name');
  END IF;

  INSERT INTO public.participants (event_id, id, name, consented_at, ip_hash)
  VALUES (v_event_id, p_participant_id, v_name, NOW(), p_ip_hash)
  ON CONFLICT (event_id, id) DO UPDATE
    SET name = EXCLUDED.name,
        consented_at = COALESCE(public.participants.consented_at, EXCLUDED.consented_at),
        ip_hash = COALESCE(EXCLUDED.ip_hash, public.participants.ip_hash),
        last_seen_at = NOW()
  RETURNING * INTO v_row;

  RETURN jsonb_build_object('ok', true, 'code', 'ok', 'name', v_row.name, 'blocked', v_row.is_blocked);
END;
$$;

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

-- 기도 카드 폴링 (anon, GET): 바뀐 카드 + 바뀐 공감 수
CREATE OR REPLACE FUNCTION public.get_prayer_wall(
  p_event_id UUID,
  p_rev BIGINT DEFAULT 0,
  p_crev BIGINT DEFAULT 0,
  p_with_cards BOOLEAN DEFAULT TRUE,
  p_with_counts BOOLEAN DEFAULT TRUE
)
RETURNS JSONB
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT jsonb_build_object(
    -- 생기거나 빠진 카드 (rev 순, 최대 100장. 더 있으면 다음 폴링에서 이어 받음)
    'cards', CASE WHEN p_with_cards THEN COALESCE((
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
    -- 공감 수가 바뀐 카드: [prayer_seq, ord, 공감 수, crev] (기도 내용 없음, 최대 500)
    'counts', CASE WHEN p_with_counts THEN COALESCE((
      SELECT jsonb_agg(jsonb_build_array(c.prayer_seq, c.ord, c.amen_count, c.crev) ORDER BY c.crev)
      FROM (
        SELECT prayer_seq, ord, amen_count, crev FROM public.prayer_cards
        WHERE event_id = p_event_id AND crev > COALESCE(p_crev, 0)
        ORDER BY crev LIMIT 500
      ) c
    ), '[]'::jsonb) ELSE '[]'::jsonb END
  );
$$;

-- 나의 기도 순서 (anon, GET)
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
      -- 내 앞에서 송출을 기다리는 기도 수 (승인 순서)
      'ahead', CASE WHEN p.status = 'approved' AND p.display_status = 'waiting' THEN (
        SELECT count(*) FROM public.prayers q
        WHERE q.event_id = v_event_id AND q.status = 'approved'
          AND q.approved_seq < p.approved_seq AND q.display_status = 'waiting'
      ) END
    ) AS x
    FROM public.prayers p
    WHERE p.event_id = v_event_id AND p.participant_id = p_participant_id
    ORDER BY p.seq DESC
    LIMIT 20
  ) t;

  RETURN jsonb_build_object(
    'items', v_items,
    'page_sec', COALESCE((v_settings->>'prayer_page_sec')::INTEGER, 5),
    'repeat', COALESCE((v_settings->>'prayer_repeat')::BOOLEAN, true),
    'playing', COALESCE((v_settings->>'prayer_playing')::BOOLEAN, true)
      AND (v_settings->>'display_mode') IN ('live', 'prayer_full')
  );
END;
$$;

-- heartbeat: 폰이 Supabase에 직접 호출 (anon). 공개 행사 정보(접수 오픈 여부 등)를 함께 반환
-- 기존 참가자만 갱신, 20초 이내 재호출은 UPDATE 생략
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

-- ---------------------------------------------------------------------
-- 5. 관리자/디스플레이 RPC (service_role 전용)
-- ---------------------------------------------------------------------

-- 승인: 넘겨받은 항목을 접수 순서대로 승인 순번 부여 (이미 송출된 항목은 순번 유지)
DROP FUNCTION IF EXISTS public.approve_items(TEXT, TEXT, BIGINT[]);
CREATE OR REPLACE FUNCTION public.approve_items(p_event_slug TEXT, p_kind TEXT, p_seqs BIGINT[], p_from TEXT DEFAULT 'pending')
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
  -- p_from: 'pending'(승인 대기 → 승인) | 'hidden'(숨긴 글 → 다시 보이기)
  -- 승인은 대기 중인 글만 바꾼다. 다른 관리자가 방금 숨긴 글을 승인 버튼이 되살리지 않게 (가혹 6, 2026-12-22)
  IF p_from NOT IN ('pending', 'hidden') THEN
    RAISE EXCEPTION 'invalid from: %', p_from;
  END IF;
  SELECT g.event_id, g.settings INTO v_event_id, v_settings FROM public.get_event_with_settings(p_event_slug) g;
  IF v_event_id IS NULL THEN RETURN 0; END IF;

  IF p_kind = 'prayer' THEN
    FOR v_seq IN
      SELECT seq FROM public.prayers
      WHERE event_id = v_event_id AND seq = ANY(p_seqs) AND status = p_from
      ORDER BY seq
    LOOP
      UPDATE public.prayers
      SET status = 'approved',
          approved_seq = CASE WHEN display_status = 'displayed' AND approved_seq IS NOT NULL
                              THEN approved_seq ELSE nextval('public.approval_seq') END,
          approved_at = NOW(),
          display_status = CASE WHEN display_status = 'displayed' THEN 'displayed'
                                ELSE public.prayer_display_status_for(content_public, v_settings) END
      WHERE seq = v_seq AND status = p_from; -- 그 사이 다른 관리자가 승인·숨김했으면 건너뜀
      IF FOUND THEN v_count := v_count + 1; END IF;
    END LOOP;
  ELSIF p_kind = 'chat' THEN
    FOR v_seq IN
      SELECT seq FROM public.chats
      WHERE event_id = v_event_id AND seq = ANY(p_seqs) AND status = p_from
      ORDER BY seq
    LOOP
      UPDATE public.chats
      SET status = 'visible',
          approved_seq = CASE WHEN display_status = 'displayed' AND approved_seq IS NOT NULL
                              THEN approved_seq ELSE nextval('public.approval_seq') END
      WHERE seq = v_seq AND status = p_from;
      IF FOUND THEN v_count := v_count + 1; END IF;
    END LOOP;
  ELSE
    RAISE EXCEPTION 'invalid kind: %', p_kind;
  END IF;
  RETURN v_count;
END;
$$;

CREATE OR REPLACE FUNCTION public.hide_items(p_event_slug TEXT, p_kind TEXT, p_seqs BIGINT[])
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_id UUID;
  v_count INTEGER;
BEGIN
  SELECT id INTO v_event_id FROM public.events WHERE slug = p_event_slug;
  IF p_kind = 'prayer' THEN
    UPDATE public.prayers SET status = 'hidden'
    WHERE event_id = v_event_id AND seq = ANY(p_seqs) AND status <> 'deleted';
  ELSIF p_kind = 'chat' THEN
    UPDATE public.chats SET status = 'hidden'
    WHERE event_id = v_event_id AND seq = ANY(p_seqs) AND status <> 'deleted';
  ELSE
    RAISE EXCEPTION 'invalid kind: %', p_kind;
  END IF;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- 삭제(soft): 데이터는 남기고 상태만 deleted. 송출·피드에서 제외
CREATE OR REPLACE FUNCTION public.delete_items(p_event_slug TEXT, p_kind TEXT, p_seqs BIGINT[])
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_id UUID;
  v_count INTEGER;
BEGIN
  SELECT id INTO v_event_id FROM public.events WHERE slug = p_event_slug;
  IF p_kind = 'prayer' THEN
    UPDATE public.prayers SET status = 'deleted' WHERE event_id = v_event_id AND seq = ANY(p_seqs);
  ELSIF p_kind = 'chat' THEN
    UPDATE public.chats SET status = 'deleted' WHERE event_id = v_event_id AND seq = ANY(p_seqs);
  ELSE
    RAISE EXCEPTION 'invalid kind: %', p_kind;
  END IF;
  GET DIAGNOSTICS v_count = ROW_COUNT;
  RETURN v_count;
END;
$$;

-- 차단/해제. p_hide_items면 그 사용자의 기도·채팅을 모두 숨김
CREATE OR REPLACE FUNCTION public.block_participant(
  p_event_slug TEXT,
  p_participant_id UUID,
  p_blocked BOOLEAN,
  p_hide_items BOOLEAN DEFAULT FALSE
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_id UUID;
BEGIN
  SELECT id INTO v_event_id FROM public.events WHERE slug = p_event_slug;
  UPDATE public.participants SET is_blocked = p_blocked
  WHERE event_id = v_event_id AND id = p_participant_id;
  IF NOT FOUND THEN RETURN FALSE; END IF;

  IF p_blocked AND p_hide_items THEN
    UPDATE public.prayers SET status = 'hidden'
    WHERE event_id = v_event_id AND participant_id = p_participant_id AND status IN ('pending', 'approved');
    UPDATE public.chats SET status = 'hidden'
    WHERE event_id = v_event_id AND participant_id = p_participant_id AND status IN ('pending', 'visible');
  END IF;
  RETURN TRUE;
END;
$$;

-- LED 송출 위치 보고: 커서까지의 항목을 displayed로 표시. p_force면 커서를 되돌릴 수 있음(처음부터 다시)
-- 이어서 송출할 위치 보고 (기도만). 반복 재생 중에는 값이 작아질 수 있으므로 그대로 덮어쓴다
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

-- 설정 변경: p_patch(설정 일부)를 병합, p_meta로 행사명·연도·표어·마무리 메시지 변경
CREATE OR REPLACE FUNCTION public.update_event_settings(
  p_event_slug TEXT,
  p_patch JSONB DEFAULT '{}'::JSONB,
  p_meta JSONB DEFAULT '{}'::JSONB
)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event public.events%ROWTYPE;
  v_old JSONB;
  v_new JSONB;
BEGIN
  SELECT * INTO v_event FROM public.events WHERE slug = p_event_slug FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'event_not_found');
  END IF;

  v_old := public.default_event_settings() || v_event.settings;
  v_new := v_old || COALESCE(p_patch, '{}'::JSONB);

  UPDATE public.events
  SET settings = v_new,
      title = COALESCE(p_meta->>'title', title),
      year = COALESCE((p_meta->>'year')::INTEGER, year),
      slogan = COALESCE(p_meta->>'slogan', slogan),
      closing_message = COALESCE(p_meta->>'closing_message', closing_message)
  WHERE id = v_event.id;

  -- 비공개 기도 표시 방식이 바뀌면 아직 송출 안 된 비공개 기도의 송출 상태를 재계산
  IF (v_old->>'private_content_display') IS DISTINCT FROM (v_new->>'private_content_display') THEN
    UPDATE public.prayers
    SET display_status = public.prayer_display_status_for(content_public, v_new)
    WHERE event_id = v_event.id AND NOT content_public AND display_status IN ('waiting', 'skipped');
  END IF;

  RETURN jsonb_build_object('ok', true, 'settings', v_new);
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

-- 행사 데이터 영구 삭제 (행사 자체와 설정은 남김)
CREATE OR REPLACE FUNCTION public.purge_event_data(p_event_slug TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_id UUID;
  v_prayers INTEGER;
  v_chats INTEGER;
  v_participants INTEGER;
BEGIN
  SELECT id INTO v_event_id FROM public.events WHERE slug = p_event_slug;
  IF v_event_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'event_not_found');
  END IF;
  DELETE FROM public.chat_feed WHERE event_id = v_event_id;
  DELETE FROM public.prayers WHERE event_id = v_event_id;
  GET DIAGNOSTICS v_prayers = ROW_COUNT;
  DELETE FROM public.chats WHERE event_id = v_event_id;
  GET DIAGNOSTICS v_chats = ROW_COUNT;
  DELETE FROM public.participants WHERE event_id = v_event_id;
  GET DIAGNOSTICS v_participants = ROW_COUNT;
  UPDATE public.display_state SET prayer_cursor = 0, chat_cursor = 0, updated_at = NOW() WHERE event_id = v_event_id;
  UPDATE public.events SET settings = settings || '{"retention_until": null}'::JSONB WHERE id = v_event_id;
  RETURN jsonb_build_object('ok', true, 'prayers', v_prayers, 'chats', v_chats, 'participants', v_participants);
END;
$$;

-- 보관 기간이 지난 행사 데이터 자동 삭제 (keep-alive 크론이 하루 1회 호출)
CREATE OR REPLACE FUNCTION public.purge_expired_events()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_slug TEXT;
  v_count INTEGER := 0;
BEGIN
  FOR v_slug IN
    SELECT slug FROM public.events
    WHERE settings->>'retention_until' IS NOT NULL
      AND (settings->>'retention_until')::TIMESTAMPTZ < NOW()
  LOOP
    PERFORM public.purge_event_data(v_slug);
    v_count := v_count + 1;
  END LOOP;
  RETURN v_count;
END;
$$;

-- ---------------------------------------------------------------------
-- 5-1. LED 송출용 RPC (마이그레이션 202612211400)
-- ---------------------------------------------------------------------
-- 송출 대기열/반복 목록 + 화면에 떠 있는 항목의 유효성 확인
-- p_after: 이 approved_seq 이후 항목, p_check: 화면에 있는 항목 seq들 → 아직 송출 가능한 것만 valid로 반환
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

-- LED 화면 상태: 행사 문구 + 송출 설정 + 커서 + 접수 건수 (비공개 데이터 없음)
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


-- ---------------------------------------------------------------------
-- 6. RLS / 권한
-- ---------------------------------------------------------------------
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.participants ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prayers ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chats ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.chat_feed ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.display_state ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.banned_words ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admin_login_attempts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.realtime_signals ENABLE ROW LEVEL SECURITY;

-- anon 허용 예외: chat_feed SELECT, realtime_signals SELECT
DROP POLICY IF EXISTS "anon read chat_feed" ON public.chat_feed;
CREATE POLICY "anon read chat_feed" ON public.chat_feed FOR SELECT TO anon USING (true);

DROP POLICY IF EXISTS "anon read realtime_signals" ON public.realtime_signals;
CREATE POLICY "anon read realtime_signals" ON public.realtime_signals FOR SELECT TO anon USING (true);

-- 테이블 권한: anon/authenticated는 위 두 테이블 SELECT만
REVOKE ALL ON ALL TABLES IN SCHEMA public FROM anon, authenticated;
REVOKE ALL ON ALL SEQUENCES IN SCHEMA public FROM anon, authenticated;
GRANT SELECT ON public.chat_feed TO anon;

-- service_role(서버 전용) 테이블 권한: 최근 Supabase는 새 테이블에 자동 부여하지 않음 (마이그레이션 202612211600)
GRANT USAGE ON SCHEMA public TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO service_role;
GRANT SELECT ON public.realtime_signals TO anon, authenticated;

-- 함수 권한: 기본(PUBLIC) 실행 권한 회수 → service_role 전용. touch_participant만 anon 허용
DO $$
DECLARE
  r RECORD;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig
    FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public'
      AND p.proname IN (
        'default_event_settings', 'bump_realtime_signal', 'sync_chat_feed', 'get_event_with_settings',
        'detect_flags', 'prayer_display_status_for', 'consent_participant', 'submit_prayer', 'submit_chat',
        'touch_participant', 'approve_items', 'hide_items', 'delete_items', 'block_participant',
        'set_display_cursor', 'update_event_settings', 'get_stats', 'purge_event_data', 'purge_expired_events',
        'get_display_queue', 'get_display_state', 'sync_prayer_card', 'amen_prayer', 'get_prayer_wall', 'get_my_prayers'
      )
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.sig);
  END LOOP;
END $$;
GRANT EXECUTE ON FUNCTION public.touch_participant(TEXT, UUID) TO anon;
GRANT EXECUTE ON FUNCTION public.amen_prayer(TEXT, UUID, BIGINT) TO anon;
GRANT EXECUTE ON FUNCTION public.get_prayer_wall(UUID, BIGINT, BIGINT, BOOLEAN, BOOLEAN) TO anon;
GRANT EXECUTE ON FUNCTION public.get_my_prayers(TEXT, UUID) TO anon;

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
-- 7. Realtime: 사용하지 않음 (2026-12-22). LED·관리자는 realtime_signals를 폴링한다
-- ---------------------------------------------------------------------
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

-- ---------------------------------------------------------------------
-- 8. 시드: 행사 1개 (slug는 NEXT_PUBLIC_EVENT_SLUG와 같아야 함)
-- ---------------------------------------------------------------------
INSERT INTO public.events (slug, title, year, slogan, closing_message)
VALUES ('newyear-2026', '복음의 빛, 기도의 빛', 2026, '복음의 능력이 나타나는 교회!', '함께 기도해 주셔서 감사합니다. 새해에도 주님의 은혜가 가득하시길 축복합니다.')
ON CONFLICT (slug) DO NOTHING;

-- 개발·테스트 전용 행사 (로컬 개발, Vercel Preview, 자동 검증). 실제 행사 데이터와 섞이지 않게 분리
INSERT INTO public.events (slug, title, year, slogan, closing_message, settings)
VALUES ('dev', '복음의 빛, 기도의 빛', 2026, '복음의 능력이 나타나는 교회!', '함께 기도해 주셔서 감사합니다. (개발용 행사)',
        public.default_event_settings() || '{"prayer_open": true, "chat_open": true, "event_name": "송구영신예배 (개발)"}'::jsonb)
ON CONFLICT (slug) DO NOTHING;

INSERT INTO public.display_state (event_id)
SELECT id FROM public.events WHERE slug IN ('newyear-2026', 'dev')
ON CONFLICT (event_id) DO NOTHING;

-- =====================================================================
-- 8. 기도응답 기록 (/my) — 마이그레이션 202612231700_member.sql과 같음
-- 2026-12-23 F. 기도응답 기록 (/my, 2027년 한 해 운영)
-- 본인 확인: 휴대폰 번호 + 본인이 정한 4자리 PIN (문자·이메일 비용 없음)
--   - 번호: HMAC-SHA256(번호, 비밀 pepper) 해시로만 저장 (원래 번호는 저장하지 않음). pepper는 member_secrets(아무 권한 없음)
--   - PIN: bcrypt (crypt + gen_salt('bf')) — 복호화 불가
--   - 5번 틀리면 15분 잠금, 마지막 성공 이후 누적 10번 틀리면 담당자가 초기화해야 풀림
--   - 로그인 유지: 무작위 토큰을 HttpOnly 쿠키에, DB에는 토큰의 SHA-256만
-- 행사 당일 이 기기에서 쓴 기도를 계정에 연결: member_links (행사, 기기) → 계정
-- 응답 기록(prayer_answers)은 본인만: 모든 표는 RLS ON + anon/authenticated 권한 없음, 본인 확인은 RPC가 세션 토큰으로
-- 관리자 화면에도 응답 기록을 보여 주는 기능은 만들지 않는다 (PIN 초기화만)
-- 행사 당일 부하와 무관: 폰의 반복 요청 없음, /my를 열 때만 Vercel API 호출
-- =====================================================================

CREATE TABLE IF NOT EXISTS public.member_secrets (
  id INTEGER PRIMARY KEY DEFAULT 1 CHECK (id = 1),
  pepper TEXT NOT NULL
);
INSERT INTO public.member_secrets (id, pepper)
VALUES (1, encode(extensions.gen_random_bytes(32), 'hex'))
ON CONFLICT (id) DO NOTHING;

CREATE TABLE IF NOT EXISTS public.member_accounts (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  phone_hash TEXT NOT NULL UNIQUE,
  phone_tail TEXT NOT NULL, -- 번호 끝 4자리 (담당자가 초기화할 때 확인용)
  name TEXT NOT NULL,
  pin_hash TEXT NOT NULL,
  failed_count INTEGER NOT NULL DEFAULT 0, -- 연속 실패 (5번 → 15분 잠금)
  failed_total INTEGER NOT NULL DEFAULT 0, -- 마지막 성공 이후 누적 (10번 → 담당자 초기화)
  locked_until TIMESTAMPTZ,
  consented_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_login_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS public.member_sessions (
  token_hash TEXT PRIMARY KEY,
  account_id UUID NOT NULL REFERENCES public.member_accounts(id) ON DELETE CASCADE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  expires_at TIMESTAMPTZ NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_member_sessions_account ON public.member_sessions (account_id);

CREATE TABLE IF NOT EXISTS public.member_links (
  event_id UUID NOT NULL REFERENCES public.events(id) ON DELETE CASCADE,
  participant_id UUID NOT NULL,
  account_id UUID NOT NULL REFERENCES public.member_accounts(id) ON DELETE CASCADE,
  linked_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (event_id, participant_id)
);
CREATE INDEX IF NOT EXISTS idx_member_links_account ON public.member_links (account_id);

CREATE TABLE IF NOT EXISTS public.prayer_answers (
  prayer_seq BIGINT PRIMARY KEY REFERENCES public.prayers(seq) ON DELETE CASCADE,
  account_id UUID NOT NULL REFERENCES public.member_accounts(id) ON DELETE CASCADE,
  answered BOOLEAN NOT NULL DEFAULT FALSE,
  answered_on DATE,
  note TEXT NOT NULL DEFAULT '' CHECK (char_length(note) <= 1000),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS idx_prayer_answers_account ON public.prayer_answers (account_id);

ALTER TABLE public.member_secrets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.member_links ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.prayer_answers ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.member_secrets, public.member_accounts, public.member_sessions, public.member_links, public.prayer_answers
  FROM anon, authenticated;
-- pepper는 service_role도 직접 읽지 않는다 (RPC 안에서만 사용)
REVOKE ALL ON public.member_secrets FROM service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON public.member_accounts, public.member_sessions, public.member_links, public.prayer_answers TO service_role;

-- ---------------------------------------------------------------------
-- 내부 헬퍼
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.member_phone_hash(p_phone TEXT)
RETURNS TEXT
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT encode(extensions.hmac(p_phone, (SELECT pepper FROM public.member_secrets WHERE id = 1), 'sha256'), 'hex');
$$;

/** 숫자만 남긴 휴대폰 번호 (010으로 시작 10~11자리), 아니면 NULL */
CREATE OR REPLACE FUNCTION public.member_normalize_phone(p_phone TEXT)
RETURNS TEXT
LANGUAGE sql
IMMUTABLE
SET search_path = public
AS $$
  SELECT CASE WHEN d ~ '^01[0-9]{8,9}$' THEN d END
  FROM (SELECT regexp_replace(COALESCE(p_phone, ''), '[^0-9]', '', 'g') AS d) t;
$$;

CREATE OR REPLACE FUNCTION public.member_new_session(p_account_id UUID)
RETURNS TEXT
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_token TEXT := encode(extensions.gen_random_bytes(32), 'hex');
BEGIN
  -- 오래된 세션 정리 (계정당 최근 10개만)
  DELETE FROM public.member_sessions
  WHERE account_id = p_account_id
    AND token_hash NOT IN (
      SELECT token_hash FROM public.member_sessions WHERE account_id = p_account_id ORDER BY created_at DESC LIMIT 9
    );
  INSERT INTO public.member_sessions (token_hash, account_id, expires_at)
  VALUES (encode(extensions.digest(v_token, 'sha256'), 'hex'), p_account_id, NOW() + INTERVAL '400 days');
  RETURN v_token;
END;
$$;

CREATE OR REPLACE FUNCTION public.member_account_for(p_token TEXT)
RETURNS UUID
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT s.account_id FROM public.member_sessions s
  WHERE p_token IS NOT NULL AND length(p_token) = 64
    AND s.token_hash = encode(extensions.digest(p_token, 'sha256'), 'hex')
    AND s.expires_at > NOW();
$$;

-- ---------------------------------------------------------------------
-- 등록 / 로그인 / 로그아웃 / 세션 (Vercel API에서 service_role로만 호출)
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.member_register(p_phone TEXT, p_pin TEXT, p_name TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_phone TEXT := public.member_normalize_phone(p_phone);
  v_name TEXT := btrim(COALESCE(p_name, ''));
  v_id UUID;
BEGIN
  IF v_phone IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_phone'); END IF;
  IF p_pin IS NULL OR p_pin !~ '^[0-9]{4}$' THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_pin'); END IF;
  IF char_length(v_name) < 1 OR char_length(v_name) > 20 THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_name'); END IF;

  INSERT INTO public.member_accounts (phone_hash, phone_tail, name, pin_hash)
  VALUES (public.member_phone_hash(v_phone), right(v_phone, 4), v_name, extensions.crypt(p_pin, extensions.gen_salt('bf', 8)))
  ON CONFLICT (phone_hash) DO NOTHING
  RETURNING id INTO v_id;
  IF v_id IS NULL THEN
    RETURN jsonb_build_object('ok', false, 'code', 'exists');
  END IF;
  UPDATE public.member_accounts SET last_login_at = NOW() WHERE id = v_id;
  RETURN jsonb_build_object('ok', true, 'code', 'ok', 'token', public.member_new_session(v_id), 'name', v_name);
END;
$$;

CREATE OR REPLACE FUNCTION public.member_login(p_phone TEXT, p_pin TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_phone TEXT := public.member_normalize_phone(p_phone);
  v_acc public.member_accounts%ROWTYPE;
BEGIN
  IF v_phone IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_phone'); END IF;
  IF p_pin IS NULL OR p_pin !~ '^[0-9]{4}$' THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_pin'); END IF;

  SELECT * INTO v_acc FROM public.member_accounts WHERE phone_hash = public.member_phone_hash(v_phone) FOR UPDATE;
  IF NOT FOUND THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_found');
  END IF;
  IF v_acc.failed_total >= 10 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'needs_reset');
  END IF;
  IF v_acc.locked_until IS NOT NULL AND v_acc.locked_until > NOW() THEN
    RETURN jsonb_build_object('ok', false, 'code', 'locked',
      'retry_after', ceil(extract(epoch FROM v_acc.locked_until - NOW()))::INTEGER);
  END IF;

  IF v_acc.pin_hash = extensions.crypt(p_pin, v_acc.pin_hash) THEN
    UPDATE public.member_accounts
    SET failed_count = 0, failed_total = 0, locked_until = NULL, last_login_at = NOW()
    WHERE id = v_acc.id;
    RETURN jsonb_build_object('ok', true, 'code', 'ok', 'token', public.member_new_session(v_acc.id), 'name', v_acc.name);
  END IF;

  UPDATE public.member_accounts
  SET failed_count = CASE WHEN failed_count + 1 >= 5 THEN 0 ELSE failed_count + 1 END,
      failed_total = failed_total + 1,
      locked_until = CASE WHEN failed_count + 1 >= 5 THEN NOW() + INTERVAL '15 minutes' ELSE locked_until END
  WHERE id = v_acc.id
  RETURNING * INTO v_acc;
  IF v_acc.failed_total >= 10 THEN
    RETURN jsonb_build_object('ok', false, 'code', 'needs_reset');
  END IF;
  IF v_acc.locked_until IS NOT NULL AND v_acc.locked_until > NOW() THEN
    RETURN jsonb_build_object('ok', false, 'code', 'locked', 'retry_after', 900);
  END IF;
  RETURN jsonb_build_object('ok', false, 'code', 'wrong_pin', 'remaining', 5 - v_acc.failed_count);
END;
$$;

CREATE OR REPLACE FUNCTION public.member_logout(p_token TEXT)
RETURNS VOID
LANGUAGE sql
SECURITY DEFINER
SET search_path = public
AS $$
  DELETE FROM public.member_sessions WHERE token_hash = encode(extensions.digest(COALESCE(p_token, ''), 'sha256'), 'hex');
$$;

-- ---------------------------------------------------------------------
-- 내 기도 (세션 토큰으로 본인 확인)
-- ---------------------------------------------------------------------
/** 이 기기(행사 당일 쓴 기기)의 기도를 내 계정에 연결. 이미 다른 계정에 연결된 기기면 거절 */
CREATE OR REPLACE FUNCTION public.member_link_device(p_token TEXT, p_event_slug TEXT, p_participant_id UUID)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_acc UUID := public.member_account_for(p_token);
  v_event UUID;
  v_owner UUID;
BEGIN
  IF v_acc IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'unauthorized'); END IF;
  SELECT id INTO v_event FROM public.events WHERE slug = p_event_slug;
  IF v_event IS NULL OR p_participant_id IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'bad_request'); END IF;
  IF NOT EXISTS (SELECT 1 FROM public.participants WHERE event_id = v_event AND id = p_participant_id) THEN
    RETURN jsonb_build_object('ok', true, 'code', 'no_device'); -- 이 기기로 행사에 참여한 기록 없음
  END IF;
  INSERT INTO public.member_links (event_id, participant_id, account_id)
  VALUES (v_event, p_participant_id, v_acc)
  ON CONFLICT (event_id, participant_id) DO NOTHING;
  SELECT account_id INTO v_owner FROM public.member_links WHERE event_id = v_event AND participant_id = p_participant_id;
  IF v_owner <> v_acc THEN
    RETURN jsonb_build_object('ok', false, 'code', 'linked_other');
  END IF;
  RETURN jsonb_build_object('ok', true, 'code', 'ok');
END;
$$;

CREATE OR REPLACE FUNCTION public.member_prayers(p_token TEXT)
RETURNS JSONB
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_acc UUID := public.member_account_for(p_token);
BEGIN
  IF v_acc IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'unauthorized'); END IF;
  RETURN jsonb_build_object(
    'ok', true,
    'code', 'ok',
    'name', (SELECT name FROM public.member_accounts WHERE id = v_acc),
    'items', COALESCE((
      SELECT jsonb_agg(jsonb_build_object(
        'seq', p.seq,
        'content', p.content,
        'created_at', p.created_at,
        'name_public', p.name_public,
        'content_public', p.content_public,
        'answered', COALESCE(a.answered, false),
        'answered_on', a.answered_on,
        'note', COALESCE(a.note, '')
      ) ORDER BY p.created_at DESC)
      FROM public.member_links l
      JOIN public.prayers p ON p.event_id = l.event_id AND p.participant_id = l.participant_id
      LEFT JOIN public.prayer_answers a ON a.prayer_seq = p.seq AND a.account_id = v_acc
      WHERE l.account_id = v_acc AND p.status <> 'deleted'
    ), '[]'::jsonb)
  );
END;
$$;

CREATE OR REPLACE FUNCTION public.member_save_answer(p_token TEXT, p_prayer_seq BIGINT, p_answered BOOLEAN, p_answered_on DATE, p_note TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_acc UUID := public.member_account_for(p_token);
BEGIN
  IF v_acc IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'unauthorized'); END IF;
  IF char_length(COALESCE(p_note, '')) > 1000 THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_length'); END IF;
  -- 내 계정에 연결된 기기의 기도만
  IF NOT EXISTS (
    SELECT 1 FROM public.prayers p
    JOIN public.member_links l ON l.event_id = p.event_id AND l.participant_id = p.participant_id
    WHERE p.seq = p_prayer_seq AND l.account_id = v_acc AND p.status <> 'deleted'
  ) THEN
    RETURN jsonb_build_object('ok', false, 'code', 'not_found');
  END IF;
  INSERT INTO public.prayer_answers (prayer_seq, account_id, answered, answered_on, note, updated_at)
  VALUES (p_prayer_seq, v_acc, COALESCE(p_answered, false),
          CASE WHEN p_answered THEN p_answered_on END, COALESCE(p_note, ''), NOW())
  ON CONFLICT (prayer_seq) DO UPDATE
    SET answered = EXCLUDED.answered, answered_on = EXCLUDED.answered_on, note = EXCLUDED.note, updated_at = NOW()
    WHERE public.prayer_answers.account_id = v_acc;
  RETURN jsonb_build_object('ok', true, 'code', 'ok');
END;
$$;

-- ---------------------------------------------------------------------
-- 담당자: PIN 초기화 (본인 확인 후 새 임시 PIN을 직접 알려 줌). 응답 기록은 보지 않는다
-- ---------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.member_admin_reset(p_phone TEXT, p_new_pin TEXT)
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_phone TEXT := public.member_normalize_phone(p_phone);
  v_id UUID;
  v_name TEXT;
BEGIN
  IF v_phone IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_phone'); END IF;
  IF p_new_pin IS NULL OR p_new_pin !~ '^[0-9]{4}$' THEN RETURN jsonb_build_object('ok', false, 'code', 'invalid_pin'); END IF;
  UPDATE public.member_accounts
  SET pin_hash = extensions.crypt(p_new_pin, extensions.gen_salt('bf', 8)),
      failed_count = 0, failed_total = 0, locked_until = NULL
  WHERE phone_hash = public.member_phone_hash(v_phone)
  RETURNING id, name INTO v_id, v_name;
  IF v_id IS NULL THEN RETURN jsonb_build_object('ok', false, 'code', 'not_found'); END IF;
  -- 다른 기기의 로그인은 모두 끊는다
  DELETE FROM public.member_sessions WHERE account_id = v_id;
  RETURN jsonb_build_object('ok', true, 'code', 'ok', 'name', v_name);
END;
$$;

/** 보관 기간(2027-12-31)이 지나면 담당자가 실행: 계정·세션·연결·응답 기록 전부 삭제 */
CREATE OR REPLACE FUNCTION public.member_purge_all()
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_accounts INTEGER;
BEGIN
  SELECT count(*) INTO v_accounts FROM public.member_accounts;
  DELETE FROM public.prayer_answers WHERE TRUE;
  DELETE FROM public.member_links WHERE TRUE;
  DELETE FROM public.member_sessions WHERE TRUE;
  DELETE FROM public.member_accounts WHERE TRUE;
  RETURN jsonb_build_object('ok', true, 'accounts', v_accounts);
END;
$$;

DO $$
DECLARE r RECORD;
BEGIN
  FOR r IN
    SELECT p.oid::regprocedure AS sig FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
    WHERE n.nspname = 'public' AND p.proname IN (
      'member_phone_hash', 'member_normalize_phone', 'member_new_session', 'member_account_for',
      'member_register', 'member_login', 'member_logout', 'member_link_device', 'member_prayers',
      'member_save_answer', 'member_admin_reset', 'member_purge_all'
    )
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated', r.sig);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role', r.sig);
  END LOOP;
END $$;


-- =====================================================================
-- 9. 성도 화면 재구성 (2026-12-24, migrations/202612240900_one_prayer.sql 와 같음)
-- =====================================================================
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

-- ============================================================
-- 10. 고친 글 승인 방지 (2026-12-24, migrations/202612241100_approve_versioned.sql)
-- ============================================================

CREATE OR REPLACE FUNCTION public.approve_prayers_checked(p_event_slug TEXT, p_seqs BIGINT[], p_versions INTEGER[])
RETURNS JSONB
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_event_id UUID;
  v_settings JSONB;
  v_i INTEGER;
  v_count INTEGER := 0;
  v_stale BIGINT[] := '{}';
  v_status TEXT;
BEGIN
  IF p_seqs IS NULL OR p_versions IS NULL OR cardinality(p_seqs) <> cardinality(p_versions) THEN
    RAISE EXCEPTION 'seqs and versions must have the same length';
  END IF;
  SELECT g.event_id, g.settings INTO v_event_id, v_settings FROM public.get_event_with_settings(p_event_slug) g;
  IF v_event_id IS NULL THEN
    RETURN jsonb_build_object('changed', 0, 'stale', '[]'::JSONB);
  END IF;

  -- seq 순서대로 (승인 순서 = 송출 순서)
  FOR v_i IN SELECT i FROM generate_subscripts(p_seqs, 1) i ORDER BY p_seqs[i] LOOP
    UPDATE public.prayers
    SET status = 'approved',
        approved_seq = CASE WHEN display_status = 'displayed' AND approved_seq IS NOT NULL
                            THEN approved_seq ELSE nextval('public.approval_seq') END,
        approved_at = NOW(),
        display_status = CASE WHEN display_status = 'displayed' THEN 'displayed'
                              ELSE public.prayer_display_status_for(content_public, v_settings) END
    WHERE event_id = v_event_id AND seq = p_seqs[v_i] AND status = 'pending' AND edit_count = p_versions[v_i];
    IF FOUND THEN
      v_count := v_count + 1;
    ELSE
      -- 아직 대기 중인데 버전이 다르면 '고쳐진 글'. 다른 관리자가 먼저 승인·숨긴 글은 조용히 건너뜀(기존 규칙)
      SELECT status INTO v_status FROM public.prayers WHERE event_id = v_event_id AND seq = p_seqs[v_i];
      IF v_status = 'pending' THEN
        v_stale := v_stale || p_seqs[v_i];
      END IF;
    END IF;
  END LOOP;
  RETURN jsonb_build_object('changed', v_count, 'stale', to_jsonb(v_stale));
END;
$$;

REVOKE ALL ON FUNCTION public.approve_prayers_checked(TEXT, BIGINT[], INTEGER[]) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_prayers_checked(TEXT, BIGINT[], INTEGER[]) TO service_role;

-- ============================================================
-- 11. LED 나무 그림 개편 (2026-12-24, migrations/202612241200_tree_picture.sql)
-- ============================================================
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
    "tree_full_at": 500, "amen_enabled": true,
    "member_enabled": false }'::jsonb
$$;

-- 기존 행사: 가지 기준 지우고 나무 전체 기준을 500으로 (300 그대로였던 경우만)
UPDATE public.events
SET settings = (settings - 'tree_branch_every')
  || CASE WHEN COALESCE((settings->>'tree_full_at')::INT, 300) = 300 THEN '{"tree_full_at": 500}'::JSONB ELSE '{}'::JSONB END;

-- ============================================================
-- 12. 기도 100자 제한 + 나무 줄기·가지 빛 (2026-12-24, migrations/202612241300_prayer100_trunk_glow.sql)
-- ============================================================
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

-- ============================================================
-- 13. 기도 자동 송출 + 보낸 뒤에도 고치기 (2026-12-24, migrations/202612241500_auto_and_edit_anytime.sql)
-- ============================================================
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

-- ---------------------------------------------------------------------
-- 기도 다시 보여 주기 (2026-12-28 사용자 요청)
-- 화면에 나온 뒤 고치면 한 번, '화면에 한 번 더 보기'를 누르면 한 번 → 맨 뒤에 다시 줄을 선다
-- 기존 글을 지우거나 바꾸지 않는다. 칸 3개를 더하고 함수 3개를 고치고 1개를 새로 만든다. 여러 번 실행해도 괜찮다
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
