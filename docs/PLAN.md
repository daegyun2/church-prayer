# 개발 계획 — 복음의 빛, 기도의 빛

> 기준 문서는 `CLAUDE.md`(확정사항). 이 문서는 마일스톤별 구현 계획과 결정 기록이다.
> 승인일: 2026-12-21

## 진행 방식

- M0~M5 연속 진행. 마일스톤마다 `npm run build` 통과 → 커밋 → `main` push.
- 사용자가 직접 해야 하는 일에 막힐 때만 멈추고 할 일을 한 번에 정리.
- DB 적용·검증은 Supabase MCP(`apply_migration`, `execute_sql`).

## 마일스톤별 파일과 구현 방식

### M0 — 프로젝트 세팅
- `package.json`(Next 15.5 / React 19 / Tailwind 3 / `@supabase/supabase-js`), `tsconfig.json`(strict), `tailwind.config.ts`, `postcss.config.mjs`, `.gitignore`, `.env.example`, `README.md`
- church-cafe 이식: `src/lib/{adminAuth,security,supabaseAdmin,useWakeLock,qrcode}.ts`, `next.config.ts`(push 도메인 제거), `vercel.json`(+`regions: ["icn1"]`), `src/app/api/keep-alive/route.ts`
  - adminAuth: PIN → 비밀번호(`ADMIN_PASSWORD` 8자+), `NEXT_PUBLIC_ADMIN_PIN` 폴백 제거, 쿠키 `church_prayer_admin_session`
  - security: IP 속도 제한 함수 제거
- 빈 페이지: `/`, `/display`, `/admin`

### M1 — DB (`supabase/schema.sql`, `supabase/test.sql`)
- 테이블: events, participants, prayers, chats, chat_feed, display_state, banned_words, admin_login_attempts, realtime_signals
- 시퀀스 `approval_seq`. 트리거: chats → chat_feed 동기화, prayers/chats/events → realtime_signals version 증가(STATEMENT)
- `detect_flags(text)`: 금칙어 + 휴대폰·주민번호·이메일·계좌번호 정규식
- RPC: consent_participant, submit_prayer, submit_chat, touch_participant(anon, UPDATE만), approve_items, hide_items, delete_items, block_participant, set_display_cursor, update_event_settings, get_stats, purge_event
- test.sql: 트랜잭션 안에서 시나리오 실행 → PASS/FAIL NOTICE → ROLLBACK

### M2 — 성도용 `/`
- `src/components/member/`: ConsentGate, NameBar, PrayerComposer(초안 localStorage, 자체 상태), ChatFeed, ChatInput
- `src/lib/member/`: useDeviceId, useChatFeedPolling(REST 직접 fetch, 4초±0.5초, hidden 시 중단, 60초 전체 재조회), useHeartbeat(30초, RPC 직접), outbox(rate_limited는 다음 주기 재시도)
- 폰 번들에는 supabase-js를 넣지 않고 `fetch`로 REST 호출
- `src/app/api/public/{event,consent,prayer,chat}/route.ts` — event는 CDN 캐시 `s-maxage=10`

### M3 — LED `/display`
- `?key=` → HttpOnly 쿠키 → key 없는 URL로 리다이렉트
- `src/components/display/`: Stage(1920×1080 scale), GuideMode, PrayerTicker, ChatTicker, ClosingMode, CountsBar — 기도/채팅 대기열·rAF 루프 분리
- `useSignals`: realtime_signals 폴링(행사 중 1초 / 아님 15초 / 숨김 10초, 2026-12-22 Realtime에서 변경), 큐 조회는 최대 1회/초로 묶음
- `src/app/api/display/{queue,cursor}/route.ts` — 비공개 내용은 서버에서 제외/문구 치환

### M4 — 관리자 `/admin`
- 컴포넌트: LoginForm, StatsBar, ApprovalQueue(일괄), ItemList(필터·정렬), DisplayControls(모드 4개), Moderation/BannedWords, EventSettings, QrPanel, RetentionPanel
- `src/app/api/admin/*` 전부 `requireAdmin` 경유. purge는 비밀번호 재확인
- 필터 파싱 `src/lib/admin/filters.ts`(M5 공용)

### M5 — 내보내기
- `src/app/api/admin/export/route.ts`(nodejs), `src/lib/export/*` — exceljs 3시트, 자동 필터, wrapText, CSV BOM + 수식 인젝션 방어, RFC 5987 파일명

### M6 — 부하 테스트 / M7 — 운영 문서
- `loadtest/*.js` + README (VU별 UUID, 별도 slug, 정리 SQL)
- `docs/OPERATIONS.md` — 체크리스트, 장애 대응, 백업 절차

## 결정 기록 (2026-12-21 승인)

| # | 결정 |
|---|---|
| 4 | chat_feed pk = `feed_seq`(=chats.approved_seq). 폰 폴링은 `feed_seq > lastSeq` |
| 5 | 폰은 60초마다 최근 200개 전체 재조회로 숨김/삭제 반영 |
| 6 | prayers.display_status에 `skipped` 추가(비공개+hide). 대기 건수 제외, 엑셀 "비공개(미송출)" |
| 7 | "송출 종료" = 재생 정지 + 커서 유지 |
| 8 | 백업/복구는 앱 기능 대신 M7 문서의 수동 절차 |
| 9 | outbox 재전송 중 속도 제한 응답은 실패가 아니라 다음 주기 재시도 |
| 10 | "현재 접속" = 최근 120초 heartbeat(화면 켜 둔 인원)로 표기 (2026-12-22: 60초 → 120초) |
| 11 | 기도 승인 모드 운영 인원(관리자 2명+) 또는 auto 전환 판단을 OPERATIONS.md에 포함 |
| 12 | Vercel Hobby 약관(비상업) 인지 |
| 13 | adminAuth의 인메모리 폴백은 로컬 개발 전용, 프로덕션은 DB 경로만 |

## 목사님 확인 대기
- 비공개 기도 LED 표시 방식(hide / name_only) — 기본 hide
- 기도제목 500자 제한
- 로고 PNG, 행사명, 표어, 마무리 메시지
