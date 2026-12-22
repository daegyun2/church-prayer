-- =====================================================================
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

NOTIFY pgrst, 'reload schema';
