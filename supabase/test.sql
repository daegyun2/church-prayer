-- =====================================================================
-- schema.sql 검증 스크립트
-- SQL Editor에서 전체 실행 → 마지막 SELECT 결과에서 모든 행이 PASS인지 확인.
-- 테스트 전용 행사(slug: __test__)를 만들고 끝나면 삭제한다. 실제 행사 데이터는 건드리지 않음.
-- (approval_seq 시퀀스 값만 조금 증가하며, 이는 송출 순서에 영향 없음)
-- =====================================================================

DROP TABLE IF EXISTS pg_temp.test_results;
CREATE TEMP TABLE test_results (n SERIAL, name TEXT, result TEXT, detail TEXT);

DO $$
DECLARE
  v_slug CONSTANT TEXT := '__test__';
  v_event UUID;
  u1 CONSTANT UUID := '00000000-0000-4000-8000-000000000001';
  u2 CONSTANT UUID := '00000000-0000-4000-8000-000000000002';
  u_unknown CONSTANT UUID := '00000000-0000-4000-8000-0000000000ff';
  r1 UUID := gen_random_uuid();
  r JSONB;
  s1 BIGINT; s2 BIGINT; s_priv BIGINT; c1 BIGINT; c2 BIGINT;
  a1 BIGINT; a2 BIGINT; f1 BIGINT; f2 BIGINT;
  v_txt TEXT;
  v_int INTEGER;
  v_ts TIMESTAMPTZ;

BEGIN
  -- 준비: 이전 실행 잔여물 정리 후 테스트 행사 생성
  DELETE FROM public.events WHERE slug = v_slug;
  DELETE FROM public.banned_words WHERE word = '__금칙__';
  INSERT INTO public.events (slug, title) VALUES (v_slug, '테스트') RETURNING id INTO v_event;

  -- 1. 동의
  r := public.consent_participant(v_slug, u1, '홍길동', 'iphash');
  INSERT INTO test_results(name, result, detail) VALUES ('동의 등록', CASE WHEN r->>'code' = 'ok' THEN 'PASS' ELSE 'FAIL' END, r::TEXT);
  r := public.consent_participant(v_slug, u2, '  ', NULL);
  INSERT INTO test_results(name, result, detail) VALUES ('빈 이름 거부', CASE WHEN r->>'code' = 'invalid_name' THEN 'PASS' ELSE 'FAIL' END, r::TEXT);
  PERFORM public.consent_participant(v_slug, u2, '김성도', NULL);

  -- 2. 접수 마감 상태
  r := public.submit_prayer(v_slug, u1, '홍길동', '기도합니다', true, true, gen_random_uuid());
  INSERT INTO test_results(name, result, detail) VALUES ('마감 시 기도 거부', CASE WHEN r->>'code' = 'closed' THEN 'PASS' ELSE 'FAIL' END, r::TEXT);

  PERFORM public.update_event_settings(v_slug, '{"prayer_open": true, "chat_open": true}'::JSONB);

  -- 3. 기도 제출 (승인 모드 → pending)
  r := public.submit_prayer(v_slug, u1, '홍길동', E'첫째 기도\n둘째 줄', true, true, r1);
  s1 := (r->>'seq')::BIGINT;
  INSERT INTO test_results(name, result, detail) VALUES ('기도 제출 → pending', CASE WHEN r->>'code' = 'ok' AND r->>'status' = 'pending' THEN 'PASS' ELSE 'FAIL' END, r::TEXT);
  SELECT content INTO v_txt FROM public.prayers WHERE seq = s1;
  INSERT INTO test_results(name, result, detail) VALUES ('줄바꿈 보존', CASE WHEN v_txt = E'첫째 기도\n둘째 줄' THEN 'PASS' ELSE 'FAIL' END, v_txt);

  -- 4. 같은 client_request_id 재전송 → 기존 행 반환
  r := public.submit_prayer(v_slug, u1, '홍길동', E'첫째 기도\n둘째 줄', true, true, r1);
  SELECT count(*) INTO v_int FROM public.prayers WHERE client_request_id = r1;
  INSERT INTO test_results(name, result, detail) VALUES ('중복 재전송 → 같은 seq, 1건', CASE WHEN r->>'code' = 'duplicate' AND (r->>'seq')::BIGINT = s1 AND v_int = 1 THEN 'PASS' ELSE 'FAIL' END, r::TEXT);

  -- 5. 10초 이내 새 기도 → 속도 제한
  r := public.submit_prayer(v_slug, u1, '홍길동', '또 기도', true, true, gen_random_uuid());
  INSERT INTO test_results(name, result, detail) VALUES ('기도 속도 제한(10초)', CASE WHEN r->>'code' = 'rate_limited' THEN 'PASS' ELSE 'FAIL' END, r::TEXT);

  -- 6. 시간 경과 후 개인정보 포함 기도 → flagged
  UPDATE public.participants SET last_prayer_at = NOW() - INTERVAL '11 seconds' WHERE event_id = v_event AND id = u1;
  r := public.submit_prayer(v_slug, u1, '홍길동', '연락주세요 010-1234-5678', false, true, gen_random_uuid());
  s2 := (r->>'seq')::BIGINT;
  SELECT array_to_string(flag_reasons, ',') INTO v_txt FROM public.prayers WHERE seq = s2;
  INSERT INTO test_results(name, result, detail) VALUES ('휴대폰번호 감지 → flagged', CASE WHEN r->>'code' = 'ok' AND v_txt = '휴대폰번호' THEN 'PASS' ELSE 'FAIL' END, v_txt);
  INSERT INTO test_results(name, result, detail) VALUES ('주민번호 감지', CASE WHEN '주민등록번호' = ANY(public.detect_flags('900101-1234567')) THEN 'PASS' ELSE 'FAIL' END, array_to_string(public.detect_flags('900101-1234567'), ','));
  INSERT INTO test_results(name, result, detail) VALUES ('이메일 감지', CASE WHEN '이메일' = ANY(public.detect_flags('a.b@test.com')) THEN 'PASS' ELSE 'FAIL' END, NULL);
  INSERT INTO test_results(name, result, detail) VALUES ('계좌번호 감지', CASE WHEN '계좌번호' = ANY(public.detect_flags('국민 123-45-678901')) THEN 'PASS' ELSE 'FAIL' END, NULL);
  INSERT INTO test_results(name, result, detail) VALUES ('일반 문장은 미감지', CASE WHEN cardinality(public.detect_flags('2026년 새해 가정의 평안을 위해')) = 0 THEN 'PASS' ELSE 'FAIL' END, NULL);

  -- 7. 동의 안 한 기기 / 길이 초과
  r := public.submit_prayer(v_slug, u_unknown, '누구', '기도', true, true, gen_random_uuid());
  INSERT INTO test_results(name, result, detail) VALUES ('미동의 기기 거부', CASE WHEN r->>'code' = 'no_consent' THEN 'PASS' ELSE 'FAIL' END, r::TEXT);
  r := public.submit_prayer(v_slug, u2, '김성도', repeat('가', 501), true, true, gen_random_uuid());
  INSERT INTO test_results(name, result, detail) VALUES ('501자 거부', CASE WHEN r->>'code' = 'invalid_length' THEN 'PASS' ELSE 'FAIL' END, r::TEXT);
  r := public.submit_prayer(v_slug, u2, '김성도', repeat('가', 500), true, true, gen_random_uuid());
  INSERT INTO test_results(name, result, detail) VALUES ('500자 허용', CASE WHEN r->>'code' = 'ok' THEN 'PASS' ELSE 'FAIL' END, r->>'code');

  -- 8. 승인: 승인 순서대로 approved_seq 부여 (s2 먼저 승인 → s2가 더 앞)
  PERFORM public.approve_items(v_slug, 'prayer', ARRAY[s2]);
  PERFORM public.approve_items(v_slug, 'prayer', ARRAY[s1]);
  SELECT approved_seq INTO a2 FROM public.prayers WHERE seq = s2;
  SELECT approved_seq INTO a1 FROM public.prayers WHERE seq = s1;
  INSERT INTO test_results(name, result, detail) VALUES ('승인한 순서 = 송출 순서', CASE WHEN a2 < a1 THEN 'PASS' ELSE 'FAIL' END, format('s2=%s s1=%s', a2, a1));

  -- 9. 비공개 기도: hide 모드 → skipped, name_only로 바꾸면 waiting
  UPDATE public.participants SET last_prayer_at = NULL WHERE event_id = v_event AND id = u2;
  r := public.submit_prayer(v_slug, u2, '김성도', '비공개 기도', true, false, gen_random_uuid());
  s_priv := (r->>'seq')::BIGINT;
  PERFORM public.approve_items(v_slug, 'prayer', ARRAY[s_priv]);
  SELECT display_status INTO v_txt FROM public.prayers WHERE seq = s_priv;
  INSERT INTO test_results(name, result, detail) VALUES ('비공개+hide → skipped', CASE WHEN v_txt = 'skipped' THEN 'PASS' ELSE 'FAIL' END, v_txt);
  PERFORM public.update_event_settings(v_slug, '{"private_content_display": "name_only"}'::JSONB);
  SELECT display_status INTO v_txt FROM public.prayers WHERE seq = s_priv;
  INSERT INTO test_results(name, result, detail) VALUES ('name_only 전환 → waiting', CASE WHEN v_txt = 'waiting' THEN 'PASS' ELSE 'FAIL' END, v_txt);
  PERFORM public.update_event_settings(v_slug, '{"private_content_display": "hide"}'::JSONB);

  -- 10. 송출 커서: a2까지 송출 → s2만 displayed
  PERFORM public.set_display_cursor(v_slug, 'prayer', a2);
  SELECT display_status INTO v_txt FROM public.prayers WHERE seq = s2;
  INSERT INTO test_results(name, result, detail) VALUES ('커서까지 displayed', CASE WHEN v_txt = 'displayed' THEN 'PASS' ELSE 'FAIL' END, v_txt);
  SELECT display_status INTO v_txt FROM public.prayers WHERE seq = s1;
  INSERT INTO test_results(name, result, detail) VALUES ('커서 이후는 waiting', CASE WHEN v_txt = 'waiting' THEN 'PASS' ELSE 'FAIL' END, v_txt);
  PERFORM public.set_display_cursor(v_slug, 'prayer', 0);
  SELECT prayer_cursor INTO f1 FROM public.display_state WHERE event_id = v_event;
  INSERT INTO test_results(name, result, detail) VALUES ('커서는 뒤로 안 감(force 없이)', CASE WHEN f1 = a2 THEN 'PASS' ELSE 'FAIL' END, f1::TEXT);

  -- 11. 채팅 자동 송출 → chat_feed (feed_seq = approved_seq, 이름 비공개면 익명)
  r := public.submit_chat(v_slug, u1, '홍길동', '축복합니다!', false, gen_random_uuid());
  c1 := (r->>'seq')::BIGINT;
  SELECT feed_seq, display_name INTO f1, v_txt FROM public.chat_feed WHERE chat_seq = c1;
  INSERT INTO test_results(name, result, detail) VALUES ('채팅 auto → visible + 피드(익명)', CASE WHEN r->>'status' = 'visible' AND v_txt = '익명' AND f1 = (SELECT approved_seq FROM public.chats WHERE seq = c1) THEN 'PASS' ELSE 'FAIL' END, format('%s / %s', r, v_txt));

  -- 12. 채팅 속도 제한 (2초)
  r := public.submit_chat(v_slug, u1, '홍길동', '또 축복', true, gen_random_uuid());
  INSERT INTO test_results(name, result, detail) VALUES ('채팅 속도 제한(2초)', CASE WHEN r->>'code' = 'rate_limited' THEN 'PASS' ELSE 'FAIL' END, r::TEXT);

  -- 13. 금칙어 채팅 → pending, 피드 없음 → 승인 후 피드에 더 큰 feed_seq로 등장 (폰 폴링 누락 방지)
  INSERT INTO public.banned_words(word) VALUES ('__금칙__');
  r := public.submit_chat(v_slug, u2, '김성도', '이건 __금칙__ 포함', true, gen_random_uuid());
  c2 := (r->>'seq')::BIGINT;
  SELECT count(*) INTO v_int FROM public.chat_feed WHERE chat_seq = c2;
  INSERT INTO test_results(name, result, detail) VALUES ('금칙어 채팅 → pending, 피드 제외', CASE WHEN r->>'status' = 'pending' AND v_int = 0 THEN 'PASS' ELSE 'FAIL' END, r::TEXT);
  -- 그 사이 다른 채팅이 먼저 피드에 올라감
  UPDATE public.participants SET last_chat_at = NULL WHERE event_id = v_event AND id = u1;
  r := public.submit_chat(v_slug, u1, '홍길동', '중간 채팅', true, gen_random_uuid());
  SELECT max(feed_seq) INTO f1 FROM public.chat_feed WHERE event_id = v_event;
  PERFORM public.approve_items(v_slug, 'chat', ARRAY[c2]);
  SELECT feed_seq INTO f2 FROM public.chat_feed WHERE chat_seq = c2;
  INSERT INTO test_results(name, result, detail) VALUES ('늦게 승인된 채팅 feed_seq > 직전 최대', CASE WHEN f2 > f1 THEN 'PASS' ELSE 'FAIL' END, format('prev_max=%s approved=%s', f1, f2));

  -- 14. 숨김 → 피드에서 제거
  PERFORM public.hide_items(v_slug, 'chat', ARRAY[c1]);
  SELECT count(*) INTO v_int FROM public.chat_feed WHERE chat_seq = c1;
  INSERT INTO test_results(name, result, detail) VALUES ('채팅 숨김 → 피드 제거', CASE WHEN v_int = 0 THEN 'PASS' ELSE 'FAIL' END, NULL);

  -- 15. heartbeat: 20초 이내면 갱신 생략, 오래됐으면 갱신
  UPDATE public.participants SET last_seen_at = NOW() - INTERVAL '5 seconds' WHERE event_id = v_event AND id = u1;
  PERFORM public.touch_participant(v_slug, u1);
  SELECT last_seen_at INTO v_ts FROM public.participants WHERE event_id = v_event AND id = u1;
  INSERT INTO test_results(name, result, detail) VALUES ('heartbeat 20초 이내 생략', CASE WHEN v_ts < NOW() THEN 'PASS' ELSE 'FAIL' END, NULL);
  UPDATE public.participants SET last_seen_at = NOW() - INTERVAL '30 seconds' WHERE event_id = v_event AND id = u1;
  PERFORM public.touch_participant(v_slug, u1);
  SELECT last_seen_at INTO v_ts FROM public.participants WHERE event_id = v_event AND id = u1;
  INSERT INTO test_results(name, result, detail) VALUES ('heartbeat 갱신', CASE WHEN v_ts = NOW() THEN 'PASS' ELSE 'FAIL' END, NULL);
  PERFORM public.touch_participant(v_slug, u_unknown);
  SELECT count(*) INTO v_int FROM public.participants WHERE event_id = v_event AND id = u_unknown;
  INSERT INTO test_results(name, result, detail) VALUES ('heartbeat는 참가자 생성 안 함', CASE WHEN v_int = 0 THEN 'PASS' ELSE 'FAIL' END, NULL);

  -- 16. 차단
  PERFORM public.block_participant(v_slug, u2, true, false);
  UPDATE public.participants SET last_chat_at = NULL WHERE event_id = v_event AND id = u2;
  r := public.submit_chat(v_slug, u2, '김성도', '차단 후', true, gen_random_uuid());
  INSERT INTO test_results(name, result, detail) VALUES ('차단 사용자 거부', CASE WHEN r->>'code' = 'blocked' THEN 'PASS' ELSE 'FAIL' END, r::TEXT);

  -- 17. 통계
  r := public.get_stats(v_slug);
  INSERT INTO test_results(name, result, detail) VALUES ('통계(기도 4, 송출 1, 비공개 skipped 1)',
    CASE WHEN (r->>'prayers_total')::INT = 4 AND (r->>'prayers_displayed')::INT = 1 AND (r->>'prayers_skipped')::INT = 1
              AND (r->>'participants_total')::INT = 2 THEN 'PASS' ELSE 'FAIL' END, r::TEXT);

  -- 18. 권한: anon은 RPC/테이블 차단, 예외만 허용
  INSERT INTO test_results(name, result, detail) VALUES ('anon: submit_prayer 실행 불가',
    CASE WHEN NOT has_function_privilege('anon', 'public.submit_prayer(text,uuid,text,text,boolean,boolean,uuid)', 'EXECUTE') THEN 'PASS' ELSE 'FAIL' END, NULL);
  INSERT INTO test_results(name, result, detail) VALUES ('anon: get_stats 실행 불가',
    CASE WHEN NOT has_function_privilege('anon', 'public.get_stats(text)', 'EXECUTE') THEN 'PASS' ELSE 'FAIL' END, NULL);
  INSERT INTO test_results(name, result, detail) VALUES ('anon: touch_participant 실행 가능',
    CASE WHEN has_function_privilege('anon', 'public.touch_participant(text,uuid)', 'EXECUTE') THEN 'PASS' ELSE 'FAIL' END, NULL);
  INSERT INTO test_results(name, result, detail) VALUES ('anon: prayers/participants SELECT 불가',
    CASE WHEN NOT has_table_privilege('anon', 'public.prayers', 'SELECT') AND NOT has_table_privilege('anon', 'public.participants', 'SELECT') THEN 'PASS' ELSE 'FAIL' END, NULL);
  INSERT INTO test_results(name, result, detail) VALUES ('anon: chat_feed SELECT 가능, INSERT 불가',
    CASE WHEN has_table_privilege('anon', 'public.chat_feed', 'SELECT') AND NOT has_table_privilege('anon', 'public.chat_feed', 'INSERT') THEN 'PASS' ELSE 'FAIL' END, NULL);

  -- 정리
  DELETE FROM public.events WHERE slug = v_slug;
  DELETE FROM public.banned_words WHERE word = '__금칙__';
END $$;

SELECT n, name, result, detail FROM test_results ORDER BY n;
