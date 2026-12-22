-- =====================================================================
-- 2026-12-23 D. 나의 기도카드 순서
-- 폰: GET /rest/v1/rpc/get_my_prayers?p_event_slug=..&p_participant_id=..&apikey=.. (STABLE, 15초, 내 기도가 송출 전일 때만)
-- 반환: 이 기기가 보낸 기도 최근 20건의 상태만 (기도 내용·이름은 반환하지 않음 → 폰에 저장된 내용과 seq로 맞춤)
--   state: pending(승인 대기) / waiting(송출 대기, ahead=앞에 남은 수) / displayed(송출됨) / private(본당 화면 미송출) / hidden(숨김·삭제)
-- 기기 UUID를 알아야만 조회되고, 내용이 없으므로 새로 공개되는 정보 없음
-- =====================================================================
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

REVOKE ALL ON FUNCTION public.get_my_prayers(TEXT, UUID) FROM PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION public.get_my_prayers(TEXT, UUID) TO anon, service_role;

NOTIFY pgrst, 'reload schema';
