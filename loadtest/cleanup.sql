-- 부하 테스트 데이터 정리 (dev 행사 전용)
-- 지우는 것: dev 행사에서 기기 UUID가 00000000-0000-4000-9000-… 패턴인 부하 테스트 참가자와 그들이 보낸 기도·채팅
-- 실제 행사(newyear-2026)와 다른 dev 데이터는 건드리지 않는다.
-- 먼저 1) 미리보기만 실행해서 건수를 확인한 뒤 2)를 실행할 것.

-- 1) 미리보기
WITH e AS (SELECT id FROM public.events WHERE slug = 'dev')
SELECT
  (SELECT count(*) FROM public.participants WHERE event_id = (SELECT id FROM e) AND id::text LIKE '00000000-0000-4000-9000-%') AS participants,
  (SELECT count(*) FROM public.prayers WHERE event_id = (SELECT id FROM e) AND participant_id::text LIKE '00000000-0000-4000-9000-%') AS prayers,
  (SELECT count(*) FROM public.chats WHERE event_id = (SELECT id FROM e) AND participant_id::text LIKE '00000000-0000-4000-9000-%') AS chats;

-- 2) 삭제 (미리보기 확인 후 주석을 풀고 실행)
-- BEGIN;
-- DELETE FROM public.chat_feed WHERE chat_seq IN (
--   SELECT c.seq FROM public.chats c JOIN public.events e ON e.id = c.event_id
--   WHERE e.slug = 'dev' AND c.participant_id::text LIKE '00000000-0000-4000-9000-%');
-- DELETE FROM public.chats    WHERE event_id = (SELECT id FROM public.events WHERE slug = 'dev') AND participant_id::text LIKE '00000000-0000-4000-9000-%';
-- DELETE FROM public.prayers  WHERE event_id = (SELECT id FROM public.events WHERE slug = 'dev') AND participant_id::text LIKE '00000000-0000-4000-9000-%';
-- DELETE FROM public.participants WHERE event_id = (SELECT id FROM public.events WHERE slug = 'dev') AND id::text LIKE '00000000-0000-4000-9000-%';
-- COMMIT;
