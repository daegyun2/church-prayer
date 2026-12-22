-- 부하 테스트 데이터 정리
-- 지우는 것: 대상 행사에서 기기 UUID가 00000000-0000-4000-9000-… 패턴인 부하 테스트 참가자와 그들이 보낸 기도·채팅·chat_feed
--           (기도를 지우면 기도 카드 prayer_cards와 그 카드의 공감 prayer_amens도 함께 지워지고, 부하 테스트 참가자가 누른 공감도 지워진다)
-- 다른 참가자(실제 폰)와 다른 행사는 건드리지 않는다.
-- 사용법: 아래 두 곳의 'dev'를 대상 slug로 바꾼다 (Production 실행 후면 'newyear-2026').
--         먼저 1) 미리보기로 건수를 확인하고, 실제 행사라면 사용자에게 확인받은 뒤 2)를 실행한다.

-- 1) 미리보기
WITH e AS (SELECT id FROM public.events WHERE slug = 'dev')
SELECT
  (SELECT count(*) FROM public.participants WHERE event_id = (SELECT id FROM e) AND id::text LIKE '00000000-0000-4000-9000-%') AS participants,
  (SELECT count(*) FROM public.prayers WHERE event_id = (SELECT id FROM e) AND participant_id::text LIKE '00000000-0000-4000-9000-%') AS prayers,
  (SELECT count(*) FROM public.chats WHERE event_id = (SELECT id FROM e) AND participant_id::text LIKE '00000000-0000-4000-9000-%') AS chats,
  (SELECT count(*) FROM public.chat_feed f JOIN public.chats c ON c.seq = f.chat_seq
    WHERE c.event_id = (SELECT id FROM e) AND c.participant_id::text LIKE '00000000-0000-4000-9000-%') AS chat_feed,
  (SELECT count(*) FROM public.prayer_amens WHERE event_id = (SELECT id FROM e) AND participant_id::text LIKE '00000000-0000-4000-9000-%') AS amens_by_test;

-- 2) 삭제 (미리보기 확인 후 주석을 풀고 실행)
-- WITH e AS (SELECT id FROM public.events WHERE slug = 'dev'),
-- f AS (DELETE FROM public.chat_feed WHERE chat_seq IN (
--         SELECT seq FROM public.chats WHERE event_id = (SELECT id FROM e) AND participant_id::text LIKE '00000000-0000-4000-9000-%') RETURNING 1),
-- c AS (DELETE FROM public.chats WHERE event_id = (SELECT id FROM e) AND participant_id::text LIKE '00000000-0000-4000-9000-%' RETURNING 1),
-- p AS (DELETE FROM public.prayers WHERE event_id = (SELECT id FROM e) AND participant_id::text LIKE '00000000-0000-4000-9000-%' RETURNING 1),
-- pt AS (DELETE FROM public.participants WHERE event_id = (SELECT id FROM e) AND id::text LIKE '00000000-0000-4000-9000-%' RETURNING 1)
-- SELECT (SELECT count(*) FROM f) chat_feed, (SELECT count(*) FROM c) chats, (SELECT count(*) FROM p) prayers, (SELECT count(*) FROM pt) participants;
