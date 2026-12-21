-- service_role 테이블 권한 명시 부여
-- 이유: 최근 Supabase 프로젝트는 새 테이블에 service_role 권한을 자동으로 주지 않는다.
--       RPC(SECURITY DEFINER)는 동작했지만 서버의 직접 조회(관리자 목록, 로그인 잠금 기록, keep-alive)가 permission denied.
-- anon/authenticated 권한은 그대로 (chat_feed, realtime_signals SELECT만).
GRANT USAGE ON SCHEMA public TO service_role;
GRANT SELECT, INSERT, UPDATE, DELETE ON ALL TABLES IN SCHEMA public TO service_role;
GRANT USAGE, SELECT, UPDATE ON ALL SEQUENCES IN SCHEMA public TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT SELECT, INSERT, UPDATE, DELETE ON TABLES TO service_role;
ALTER DEFAULT PRIVILEGES IN SCHEMA public GRANT USAGE, SELECT, UPDATE ON SEQUENCES TO service_role;
