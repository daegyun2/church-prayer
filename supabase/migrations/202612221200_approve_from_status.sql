-- 2026-12-22 가혹 6 후속: 승인은 '대기 중'인 글만, 숨긴 글 되살리기는 별도(p_from = 'hidden')
-- 문제: 승인이 pending·hidden을 모두 바꿔서, 다른 관리자가 방금 숨긴 글을 늦게 도착한 승인 요청이 다시 승인했다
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

REVOKE ALL ON FUNCTION public.approve_items(TEXT, TEXT, BIGINT[], TEXT) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.approve_items(TEXT, TEXT, BIGINT[], TEXT) TO service_role;
