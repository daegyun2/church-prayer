-- 2026-12-24 고친 글 승인 방지
-- 관리자가 카드를 읽는 사이 성도가 글을 고치면, 관리자가 보지 않은 내용이 승인될 수 있었다.
-- 승인할 때 관리자가 본 버전(edit_count)을 함께 보내고, 그 사이 바뀐 글은 승인하지 않고 stale로 돌려준다.
-- 일괄 승인도 바뀐 글만 빼고 나머지는 승인한다.
-- edit_prayer는 기도 행을 FOR UPDATE로 잠그고 edit_count를 올리므로, 아래 UPDATE의 WHERE 재검사와 겹쳐도 둘 중 하나만 이긴다.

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
