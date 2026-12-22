-- =====================================================================
-- 2026-12-23 B. 기도 카드 폴링 한 번에: 바뀐 카드 + 바뀐 공감 수를 요청 1번으로
-- 폰: GET /rest/v1/rpc/get_prayer_wall?p_event_id=..&p_rev=..&p_crev=..&apikey=.. (STABLE → GET 호출, 사전 확인 없음)
-- LED: p_with_cards=false 로 공감 수만
-- 반환 내용은 prayer_cards(anon SELECT 허용)에 있는 것과 같다: 새로 공개되는 정보 없음
-- =====================================================================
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

REVOKE ALL ON FUNCTION public.get_prayer_wall(UUID, BIGINT, BIGINT, BOOLEAN, BOOLEAN) FROM PUBLIC, authenticated;
GRANT EXECUTE ON FUNCTION public.get_prayer_wall(UUID, BIGINT, BIGINT, BOOLEAN, BOOLEAN) TO anon, service_role;

NOTIFY pgrst, 'reload schema';
