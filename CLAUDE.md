# CLAUDE.md — 복음의 빛, 기도의 빛 (송구영신예배 실시간 기도·소통 프로그램)

이 파일은 Claude Code가 세션마다 가장 먼저 읽는 프로젝트 기준 문서입니다.
**여기 적힌 결정사항은 이미 확정된 것이므로 임의로 바꾸지 말고, 바꿔야 할 이유가 생기면 먼저 물어볼 것.**
원본 요구사항(목사님 요청서)은 `docs/REQUIREMENTS.md`에 있다. 이 문서와 충돌하면 **이 문서가 우선**한다.

---

## 0. 프로젝트 한 줄 요약

송구영신예배(2026-12-31)에서 성도 600~700명(설계 목표 1,000명)이 QR로 접속해 스마트폰으로 기도제목·응원 채팅을 보내면,
본당 LED(16:9)에 실시간으로 송출되고, 관리자가 승인·숨김·송출 제어·엑셀 다운로드를 하는 웹 프로그램.

- **마감: 2026-12-31 예배 당일 실사용.** 부하 테스트 12/27~28, 현장 리허설 12/29~30.
- **범위: 요구사항 전체 기능 구현. 단, 10장 "향후 확장"(행사 생성 UI, 행사 복제, 이전 행사 조회)은 만들지 않는다.**
  대신 `events` 테이블과 `event_id` 컬럼은 둬서 내년에 행 하나 추가로 재사용 가능하게 한다.

---

## 1. 확정된 결정사항 (바꾸지 말 것)

| 항목 | 결정 |
|---|---|
| 스택 | Next.js 15 App Router + React 19 + TypeScript + Tailwind 3 + Supabase(Postgres) + Vercel |
| 요금제 | Supabase **Pro + Compute Micro(1GB)** (2026-12-22 전환: Free(Nano)는 1,000명 테스트 11분째 전체 응답 정지), Vercel **Hobby**. **코드는 플랜과 무관하게 동일해야 함** |
| 성도 폰의 채팅 수신 | **Supabase REST 직접 폴링 (4초, 화면 숨김 시 중단)**. 폰은 Supabase Realtime에 **절대 연결하지 않는다** |
| LED / 관리자 수신 | **`realtime_signals` 버전을 Supabase REST로 직접 폴링** (2026-12-22 변경, Realtime 사용 안 함). **창이 보이면 행사 중이든 아니든 항상 1초 / 창 숨김 5초, 다시 보이면 즉시 1회** (2026-12-23 변경: 15초 대기 간격 없앰. 접속 안내 → 실시간 소통 전환이 최대 15초 늦던 문제. Pro+Micro에서 창 5개 × 1초는 폰 1,000대 대비 약 2%) |
| 기도제목 송출 방식 기본값 | **자동 송출** + 금칙어·개인정보 필터 (2026-12-24 목사님 뜻으로 변경, 이전: 승인 후 송출. 걸린 글만 승인 대기, 관리자 화면에서 승인 모드로 전환 가능) |
| 채팅 송출 방식 기본값 | **자동 송출** + 금칙어 필터 (관리자 화면에서 승인 모드로 전환 가능) |
| 승인 모드 송출 순서 | **승인한 순서** (`approved_seq`) |
| 자동 모드 송출 순서 | 서버 접수 순서 (자동 모드에서는 INSERT 시점에 `approved_seq` 부여) |
| 기도제목 글자 수 | **최대 100자** (줄바꿈 포함, 2026-12-24 목사님 피드백: 500 → 100. 서버 `submit_prayer`·`edit_prayer`가 설정값과 관계없이 100자 넘으면 거절). 채팅 최대 100자(설정으로 변경 가능) |
| 기도제목 개수 | **기기당 1개** (2026-12-24). 서버(`submit_prayer`)에서 막는다. 고치기(`edit_prayer`)는 접수 중이면 **화면에 나온 뒤에도 가능**(2026-12-24 사용자 결정). 나오기 전에 고치면 순서 그대로, **나온 뒤에 고치면 한 번은 맨 뒤에 다시 줄을 섬**, 폰의 **[화면에 한 번 더 보기]**도 나온 뒤 1번(`replay_prayer`, 2026-12-28 사용자 결정). 고친 글이 금칙어·개인정보에 걸리거나 승인 모드면 승인 대기로 돌아감. 숨김·삭제된 기도도 다시 쓸 수 없음 |
| 기도응답 기록 `/my` | **이번 행사에서는 끔** (2026-12-24). 코드는 두고 `settings.member_enabled`(기본 `false`)로 끈다. 꺼져 있으면 관리자 설정의 켜기 칸도 숨긴다(다시 켤 때는 DB에서 `true`로). 꺼지면 링크·동의 문구·안내에서 빠지고 `/api/member/*`는 404 |
| LED 화면 | **16:9, 1920×1080 무대 기준** → 실제 해상도에 `transform: scale()`로 맞춤 |
| 사용자 식별 | 회원가입 없음. 기기 UUID(localStorage) + 이름(최초 1회 입력) |
| 관리자 기기 | PC + **태블릿/폰** → 관리자 화면은 반응형, 버튼 크게 |
| 성도 네트워크 | 대부분 **개인 셀룰러(LTE/5G)**. 페이지 번들을 가볍게 유지 |

### 1-1. 아직 미정 → 설정값으로 만들어 둘 것

| 항목 | 처리 |
|---|---|
| "기도내용 비공개" 글의 LED 표시 방식 | 목사님 답변 대기. `settings.private_content_display = 'hide' \| 'name_only'` 설정으로 구현하고 **기본값 `'hide'`** (LED 미송출, 관리자만 열람). `'name_only'`는 "OOO님의 기도제목이 올려졌습니다 🙏" 같은 문구만 송출 |
| 로고·행사명·표어 | 아직 미수령. 관리자 설정 화면에서 텍스트 변경 가능, 로고는 `public/brand/logo.png` 교체 방식(없으면 텍스트만 표시) |

---

## 2. 인프라 제약 — 이걸 어기면 행사 당일 장애가 난다

1. **Supabase Free Realtime 동시 연결 200개.** 폰 700대가 Realtime에 붙으면 즉시 초과 → 폰은 Realtime 금지(폴링만).
2. **Supabase Realtime 메시지는 수신자 수만큼 집계된다** (브로드캐스트 1건 × 구독자 N = N+1건). 폰을 Realtime에 붙이는 설계 자체를 하지 말 것.
3. **Vercel Hobby: 함수 호출·Edge Requests 각각 월 100만 회. 초과 시 팀 전체 일시정지(같은 계정의 church-cafe도 멈춤).**
   → 폰의 **반복 요청(채팅 폴링, heartbeat)은 Vercel을 거치지 말고 Supabase로 직접** 보낸다.
   → Vercel API는 "가끔 일어나는 쓰기"(기도제목/채팅 전송, 동의, 관리자 작업)에만 사용.
4. **IP 기반 속도 제한 금지.** 셀룰러 통신사 NAT(CGNAT) 때문에 수백 명이 같은 공인 IP를 공유할 수 있다.
   church-cafe의 `checkGuestOrderRateLimit`(IP당 분당 6건)을 그대로 쓰면 정상 성도가 대량 차단된다.
   → 속도 제한은 **DB에서 participant(기기 UUID) 기준**으로 한다. IP는 기록용 해시만 남긴다.
5. Vercel 서버리스 인스턴스 간 메모리는 공유되지 않는다 → 인메모리 상태(속도 제한, 캐시)에 정합성을 의존하지 말 것.
6. Supabase Free는 1주일 미사용 시 일시정지 → church-cafe의 keep-alive 크론 패턴을 그대로 적용.

---

## 3. 화면과 라우트

| 라우트 | 대상 | 인증 |
|---|---|---|
| `/` | 성도용 모바일 화면 (QR 진입) | 없음 (기기 UUID) |
| `/display` | 본당 LED 송출 화면 | `DISPLAY_KEY` (`/display?key=...` 최초 접속 시 HttpOnly 쿠키로 저장) |
| `/admin` | 관리자 화면 (PC/태블릿/폰) | 관리자 비밀번호 + HttpOnly 세션 쿠키 |
| `/my` | 기도응답 기록 (2026-12-23 추가, **2026-12-24부터 `member_enabled`로 꺼 둠**) | 휴대폰 번호 + 본인이 정한 4자리 PIN + HttpOnly 쿠키 (`cp_member`) |

### 데이터 흐름

```
[성도 폰]
  ├─ 전송(기도/채팅/동의) ──► Vercel API (/api/public/*) ──► Supabase RPC (service_role)
  ├─ 채팅 피드 폴링(4초) ───► Supabase REST 직접: chat_feed (anon SELECT만 허용)
  └─ heartbeat(30초) ───────► Supabase RPC 직접: touch_participant (anon EXECUTE, SECURITY DEFINER)

[LED /display]  ── 폴링(1초, 창 숨김 5초): Supabase REST realtime_signals ◄── DB 트리거로 version 증가
  └─ 신호 수신 시 /api/display/queue 조회, 송출 위치를 /api/display/cursor로 보고

[관리자 /admin] ── 폴링(1초, 창 숨김 5초): Supabase REST realtime_signals
  └─ /api/admin/* (조회·승인·숨김·삭제·차단·설정·엑셀)
```

---

## 4. DB 스키마 (supabase/schema.sql 한 파일, 재실행 가능하게 `IF NOT EXISTS` / `CREATE OR REPLACE`)

### 테이블

- **events**: `id uuid pk`, `slug text unique`, `title`, `year int`, `slogan`, `closing_message`, `settings jsonb`, `created_at`
  - `settings` 기본값:
    ```json
    {
      "prayer_open": false, "chat_open": false,
      "prayer_moderation": "auto", "chat_moderation": "auto",
      "private_content_display": "hide",
      "display_mode": "guide",
      "prayer_playing": true, "chat_playing": true, "chat_visible": true,
      "prayer_repeat": true,
      "prayer_max_len": 100, "chat_max_len": 100,
      "tree_full_at": 500, "tree_glow_start": 30,
      "retention_until": null,
      "member_enabled": false,
      "event_name": "송구영신예배", "church_name": "첨단겨자씨교회"
    }
    ```
  - **화면 문구 매핑 (2026-12-21 결정)**: 큰 세리프 제목 = `events.title`("복음의 빛, 기도의 빛") / 그 아래 accent 한 줄(폰만, LED에는 없음) = `events.slogan`(교회 표어) /
    맨 위 작은 줄 = `"{church_name} · {year} {event_name}"`. 탭 제목 `"{title} · {church_name}"`, 개인정보 동의 "수집 주체: {church_name}",
    LED 왼쪽 위 `"{church_name} {year} {event_name}"`, 마무리 화면 하단 `"{church_name} · {title}"`, 엑셀 파일명 `{year}_{church_name}_{event_name}_{종류}.xlsx`. 조합 함수는 `src/lib/eventText.ts`
  - `display_mode`: `guide`(접속 안내) | `live`(기도 70% + 채팅 30%) | `closing`(마무리). 합심기도(`prayer_full`)와 글자 크기·속도 설정은 2026-12-24 없앰(DB 기본값에는 남아 있지만 쓰지 않음)
  - 시드 행사 2개: **`newyear-2026`(실제 행사)** + **`dev`(개발·테스트 전용)**. 앱이 쓰는 행사는 env `NEXT_PUBLIC_EVENT_SLUG`
  - **실제 행사 slug는 Vercel Production에서만** 쓴다. 로컬(`.env.local`), Vercel Preview, 자동 검증·테스트는 전부 `dev` (2026-12-21 결정)
  - `NEXT_PUBLIC_EVENT_SLUG`는 빌드 시점에 코드에 박힌다. 그래서 `next start`는 빌드할 때의 slug를 쓴다. 다른 slug로 검증하려면 `next dev`를 쓰거나 다시 빌드
- **participants**: `id uuid pk`(클라이언트 기기 UUID), `event_id`, `name`, `consented_at`, `first_seen_at`, `last_seen_at`, `is_blocked bool`, `ip_hash`, `last_prayer_at`, `last_chat_at`
- **prayers**: `seq bigserial pk`, `event_id`, `participant_id`, `author_name`(전송 시점 이름 스냅샷), `content`, `name_public bool`, `content_public bool`,
  `status`(`pending`|`approved`|`hidden`|`deleted`), `approved_seq bigint null`, `approved_at`, `display_status`(`waiting`|`displayed`|`skipped`), `displayed_at`,
  `flagged bool`, `flag_reasons text[]`, `client_request_id uuid UNIQUE`, `created_at`
- **chats**: `seq bigserial pk`, `event_id`, `participant_id`, `author_name`, `name_public bool`, `content`,
  `status`(`pending`|`visible`|`hidden`|`deleted`), `approved_seq`, `display_status`, `displayed_at`, `flagged`, `flag_reasons`, `client_request_id uuid UNIQUE`, `created_at`
- **chat_feed** (성도 폰 공개 피드 전용): `feed_seq bigint pk`(=chats.approved_seq), `chat_seq bigint unique`(=chats.seq), `event_id`, `display_name`, `content`, `created_at`
  - chats가 `visible`이 되면 트리거로 INSERT, `hidden`/`deleted`가 되면 DELETE
  - 인덱스 `(event_id, feed_seq)`
  - **폴링 키는 `feed_seq`(=approved_seq)**. chats.seq로 폴링하면 늦게 승인된(flagged→승인) 채팅이 폰에 누락된다 (2026-12-21 결정)
  - `skipped`(prayers.display_status): `private_content_display='hide'`인 비공개 기도 → LED 미송출, 대기 건수에서 제외, 엑셀에는 "비공개(미송출)"
- **display_state**: `event_id pk`, `prayer_cursor bigint`(마지막 송출한 approved_seq), `chat_cursor bigint`, `updated_at`
- **banned_words**: `word text pk`
- **admin_login_attempts**: church-cafe와 동일 구조
- **realtime_signals**: church-cafe와 동일 패턴 (`prayers`, `chats`, `settings` 3행). prayers/chats/events 변경 시 STATEMENT 트리거로 version 증가

`approved_seq`는 전역 시퀀스 `approval_seq`에서 승인 시점(자동 모드는 INSERT 시점)에 `nextval`로 부여한다.
`display_name`은 `name_public ? author_name : '익명'`.

### RPC (모두 `SECURITY DEFINER`, `search_path = public`)

- `submit_prayer(p_event_slug, p_participant_id, p_name, p_content, p_name_public, p_content_public, p_client_request_id)`
  - 검증: 접수 오픈 여부, 차단 여부, 동의 여부, 길이 1~500, **기기당 1개**(참가자 행 잠금 뒤 확인, 이미 있으면 `already_sent` + 기존 기도 반환. 2026-12-24에 10초 속도 제한 대신)
- `edit_prayer(p_event_slug, p_participant_id, p_seq, p_content, p_name_public, p_content_public)`: 본인 기도 + `pending`·`approved`(숨김·삭제는 `not_editable`). 자동 모드에서 문제없으면 `approved_seq`·송출 상태 유지(단, 이미 나온 글은 `edit_replayed`가 거짓일 때 한 번 새 번호로 다시 줄을 서고 옛 번호는 `prev_approved_seq`에 남겨 떠 있는 카드가 사라지지 않게 함), LED가 받아 둔 글은 `get_display_queue`의 `updated`로 바뀜, 3초 속도 제한, 금칙어 다시 검사, `edited_at`·`edit_count`. 관리자 카드에 '본인이 고침' 표시
  - `client_request_id` 중복이면 **기존 행을 그대로 반환**(에러 아님) → 재전송 중복 방지
  - 금칙어/개인정보 패턴 → `flagged=true`, `flag_reasons` 기록
  - moderation이 `auto`이고 flagged가 아니면 바로 `approved` + `approved_seq` 부여, 아니면 `pending`
- `submit_chat(...)`: 위와 같은 패턴. 길이 1~`chat_max_len`, 속도 제한(예: 2초 1건 + 분당 20건), auto이면 `visible`, flagged이면 `pending`
- `touch_participant(p_event_slug, p_participant_id)`: `last_seen_at` 갱신. **마지막 갱신이 60초 이내면 UPDATE 생략**(쓰기 부하 감소, 2026-12-22: 20초 → 60초). anon EXECUTE 허용.
  `registered`(이 기기가 서버에 동의한 참가자로 있는지)를 함께 반환 → `false`면 폰이 동의 화면을 다시 띄운다(이름은 미리 채움, 보관 중인 글은 동의 후 자동 전송)
- `approve_items`, `hide_items`, `delete_items`(soft delete), `block_participant`, `set_display_cursor`, `update_event_settings` — service_role 전용
  - **기도 승인은 `approve_prayers_checked(p_event_slug, p_seqs, p_versions)`** (2026-12-24): 관리자가 본 `edit_count`를 함께 보내고, 그 사이 성도가 고친 글은 승인하지 않고 `stale`로 돌려준다(나머지는 승인). 관리자 화면은 "글이 고쳐졌어요. 다시 확인해 주세요" + 카드 새로 불러오기
  - `approve_items(..., p_from)`: `'pending'`(승인)은 대기 중인 글만, `'hidden'`(다시 보이기)은 숨긴 글만 바꾼다. 관리자 여러 명이 동시에 승인·숨김해도 이중 승인이나 방금 숨긴 글의 부활이 없다 (2026-12-22)
  - `submit_*`: 참가자 행 잠금 직후 `client_request_id`를 다시 확인 → 동시에 온 같은 요청은 '중복(성공)'
  - `set_display_cursor` / `set_display_resume`: 위치가 그대로면 행을 잠그지 않고 바로 반환
- `get_stats(p_event_slug)`: 현재 접속(최근 **120초** last_seen, 2026-12-22 변경), 누적 참여, 기도 접수/작성 인원, 채팅 접수/참여 인원, 송출 완료/대기 건수. **10초 캐시**(`stats_cache`)

### RLS

- 모든 테이블 RLS ON, `anon`은 기본 전면 차단
- **예외: `chat_feed` SELECT, `realtime_signals` SELECT, `prayer_cards` SELECT(2026-12-23)만 anon 허용**
  - `prayer_cards`는 `prayer_wall_open(event_id)` = 기도 접수 열림 AND `amen_enabled`일 때만 보인다(2026-12-24). 마감하거나 '함께 기도하기'를 끄면 목록도 닫힘. `get_prayer_wall`도 `open:false`면 카드를 주지 않는다
  - `prayer_cards`는 LED에 나가는 것과 같은 정보만: 승인된 **공개** 기도의 표시 이름(익명은 '익명')·내용·시각·공감 수. 비공개 기도는 행 자체가 없고, 숨기면 내용을 비운 '빠짐' 행만 남는다
- anon EXECUTE: `touch_participant`, `amen_prayer`(공감, 기기당 1초 1번·분당 30번), `get_prayer_wall`(STABLE GET, 바뀐 카드+공감 수), `get_my_prayers`(STABLE GET, 내 기도 상태만·내용 없음). 나머지 RPC는 `REVOKE ... FROM anon, authenticated`
- 공감은 `prayer_cards` 한 행만 갱신하고 `realtime_signals`를 건드리지 않는다. 커서는 잠금 없는 시퀀스 `card_rev_seq`(rev: 카드 변경, crev: 공감 수 변경)
- 기도응답 기록 표(`member_*`, `prayer_answers`)는 RLS ON + anon·authenticated 권한 없음. `member_secrets`(번호 해시 pepper)는 service_role도 권한 없음. 응답 기록은 관리자 API에도 없다
- **Realtime publication에는 아무 테이블도 넣지 않는다** (2026-12-22. Realtime이 DB 변경 기록을 읽는 부담 제거)

---

## 5. 화면별 요구사항

### 5-1. 성도용 `/` (모바일 세로, 어르신 기준 UX)

- **디자인은 `docs/DESIGN.md`를 따른다** (색·글자·간격·아이콘·UX 문구. Tailwind 토큰 이름도 DESIGN.md 그대로)
- 최초 접속: **개인정보 수집·이용·공개 동의** → 이름 입력(1회) → 이후 localStorage로 유지. 이름은 기도제목·채팅에 공통 사용, 화면 상단에서 수정 가능
- **사용 상황 (2026-12-24)**: 예배 끝 무렵 기도카드 받는 줄에서 20~30분, 서서 한 손으로, 60~70대 다수. 설명 없이 30초 안에 첫 기도
- **탭 없는 한 화면** (위→아래): ① 기도제목 쓰기(가장 크게, 실명/익명 + 보내기는 화면 아래 고정, 쓰는 칸이 보일 때만·자판 위) → 보낸 뒤에는 그 자리에 **내 기도**(빛이 켜졌어요 / 승인 대기·앞에 N개·약 M분·화면에 나왔어요 / [고치기]는 접수 중이면 언제든, 숨김·삭제된 글만 제외 / [내 기도카드 저장]) ② 응원 댓글(빠른 응원 4개 + 직접 쓰기) ③ 함께 기도해요(다른 성도의 기도. 목록이 길어지므로 맨 아래, 2026-12-24 사용자 요청으로 순서 바꿈. 카드 읽기만, 접수 열림·관리자 '함께 기도해요 목록'(amen_enabled) 켜짐일 때만. **2026-12-24 공감 버튼·공감 수는 폰·LED에서 뺌**, 서버 amen_prayer는 남겨 둠)
- 첫 진입은 이름 한 칸 + 동의 체크 하나. 긴 동의 문구는 '자세히 보기'로 접음. 보관 기한은 `retention_until`(실제 행사 기본 2027-01-31)
- '담당자만 보기'는 작은 체크로 남김(= `content_public=false`)
- 기도제목: 100자 카운터("100자까지 쓸 수 있어요", 넘으면 빨갛게 + 보내기 꺼짐), 줄바꿈, **기기당 1개**. 쓰던 글·선택은 바뀔 때마다 localStorage에 저장(새로고침·나갔다 와도 남음). 폰 저장이 없으면 `/api/public/prayer/mine`으로 한 번 되찾음
- 예상 시간 = ⌈(앞 N+1) / 4⌉ × 4장이 올라가는 초 × 1.2, 넉넉하게(1분 안에 / 약 M분 / 5·10·20·30분 이상). 2026-12-24부터 LED는 언제나 4장씩이라 한 화면 장수 보고(`prayer_per_page`)는 쓰지 않음
- 함께 기도해요·응원 댓글 폴링은 그 구역이 화면 근처(IntersectionObserver)에 있을 때만
- 문구는 기술 용어 없이 따뜻한 존댓말, 변경 기록은 `docs/COPY.md`
- **중복 클릭 방지**: 전송 중 버튼 비활성화 + 전송 1회당 `client_request_id`(crypto.randomUUID) 1개
- **미전송함(outbox)**: 실패한 전송은 localStorage outbox에 저장 → `online` 이벤트와 10초 주기로 재전송. 같은 `client_request_id` 재사용
- **채팅 피드가 갱신되어도 작성 중인 기도내용이 지워지면 안 된다.** 기도 입력 컴포넌트와 채팅 피드 컴포넌트의 상태를 분리하고, 기도 초안은 localStorage에도 자동 저장
- 채팅 피드: `chat_feed`를 `feed_seq > lastSeq`로 4초마다 폴링(±500ms 지터), `document.hidden`이면 중단, 복귀 시 즉시 1회. 최근 200개만 화면에 유지
- **60초마다 최근 200개 전체 재조회**로 숨김/삭제된 채팅을 폰 화면에서도 제거
- 접수 마감 상태면 입력란 대신 안내 문구
- 글자 크기 크게(본문 18px 이상), 터치 영역 48px 이상, 색 대비 높게

### 5-2. LED `/display` (16:9, 어두운 예배당)

- 1920×1080 고정 무대를 화면에 맞게 `scale` (레터박스 허용). 전체 화면 버튼 + **Wake Lock**(church-cafe `useWakeLock.ts`)
- **2026-12-24 나무 그림 개편 (기준 `docs/design/led-live-reference.html`·`led-guide-reference.html`, 디자인은 DESIGN.md 'LED' 절)**: 모든 모드가 같은 나무 그림(새 그림 세트: `tree-night.png` 기본·`tree-night-glow.png`·`tree-night-bulbs.png`, `scripts/tree-assets.mjs`로 화면용 자료 생성), 실시간은 나무 전체를 오른쪽에 줄여 놓고 왼쪽 위 큰 숫자 + 위로 흐르는 기도 카드 4줄, 오른쪽 위 QR, 응원 댓글은 나무 아래에서 하나씩 올라가는 알약(최대 5개). 표어는 LED에 넣지 않음(2026-12-29 사용자 요청, 폰·기도카드에만)
- 모드: `guide`(QR + 참여 방법) | `live` | `closing`("오늘 N개의 기도가 빛이 되었습니다" + 참여 인원·접수 건수·마무리 메시지)
- **기도제목과 채팅은 대기열과 렌더 루프를 완전히 분리**. 채팅이 폭주해도 기도 송출에 영향이 없어야 한다
- **기도: 카드 세로 4줄이 위로 계속 흐름** (2026-12-25 사용자 요청, 이전: 2×2 화면 교체). `prayer_page_sec` = 4장이 올라가는 시간(관리자 '기도 카드 올라가는 속도': 느리게 20 / 보통 12 / 빠르게 8초, 직접 4~60초). **카드 크기 고정**, 안 들어가면 글자만 축소, 줄바꿈이 많은 글은 LED에서만 이어 붙임. 카드가 완전히 보이면 커서, 위로 지나가면 resume 보고
- **응원댓글: 온 순서대로 하나씩, 건너뛰거나 묶지 않음** (2026-12-25 사용자 요청). 2.2초 간격, 동시에 최대 5개, 10초 동안 천천히, 밀리면 대기했다가 **빠짐없이**. 끝까지 올라간 댓글만 `chat_cursor`로 보고, 새로고침·모드 전환 뒤에도 거기서 이어짐(2026-12-26). '전부 한꺼번에'·'리본'·'같은 글 묶기'는 해 보거나 제안했다가 뺌
- **기도의 나무**: 불빛 수 = `counts.lit` = 승인 대기 + 승인 기도 수 (2026-12-24: **접수 즉시 켜짐**, 숨김·삭제하면 빠짐, 고쳐도 그대로 1개. 카드 송출은 승인 후). 정해진 657곳(`public/brand/tree-light-points.json`, 그림 속 전구 444곳 먼저)에 순서대로 1건 = 1자리. 그림 속 전구는 전구 그림에서 그 자리만 드러내고 추가 자리는 코드로 그림. 캔버스 2장(고정/움직임), 새 기도는 밑동에서 떠오름, 최근 5개 조금 더 밝게. 마무리는 전부 켬. `tree_full_at`(DB 기본 500, **두 행사 모두 400으로 설정**, 2026-12-24)에서 후광 최대 + "나무를 가득 채웠습니다". 가지 규칙(`tree_branch_every`)은 2026-12-24 없앰. 미리보기 `?tree=N`
- **줄기·가지 빛** (2026-12-24): 잎 불빛과 별개 층, 기준은 전구와 같은 **받은 기도 수**(`counts.lit`, 2026-12-24 사용자 요청: 송출 수 → 받은 수). 진행률 = 받은 수 / `tree_full_at`, **1개부터**(시작 기준 없음), 기도 1개 = 같은 양의 빛, 3초 동안 일정한 속도로 이어서 차오름. 빛나는 그림을 언덕 위 뿌리 끝 → 밑동 → 줄기 → 가지 순서로 드러냄(`tree-glow-layer.png` + 거리 `tree-glow-dist.png`), 진행률이 바뀔 때 바뀐 구간만 다시 그림. 마무리는 전부. 미리보기 `?glow=N`
- 기도 카드 공감 수: `useAmenCounts` 5초, `get_prayer_wall(p_with_cards=false)`
- 송출 순서: `approved_seq` 오름차순. 긴 글도 자르지 않고 자동 줄바꿈
- 송출 위치 보고: 항목이 화면에 완전히 표시되면 `/api/display/cursor`로 보고 → 새로고침/재시작 시 커서 다음부터 이어서 송출
  - **이어서 송출 위치(2026-12-22 수정)**: 커서는 '끝까지 보인 순간' 올라가므로 화면에 떠 있는 4~5건이 이미 송출 완료로 처리된다.
    그래서 기도는 화면 위로 완전히 지나간 마지막 항목을 `display_state.prayer_resume`에 따로 저장하고, 새로고침하면 `(prayer_resume, prayer_cursor]`를 먼저 다시 보여 준 뒤 새 항목 → 반복 순으로 간다.
    반복 재생 중이면 resume이 뒤로 갈 수 있다(반복 위치도 이어짐). 채팅은 커서만 쓴다
- 반복 재생: 대기열이 비고 `prayer_repeat`이면 송출 완료 항목을 처음부터 다시. **새로 승인된 항목이 생기면 반복보다 우선**
- 일시정지/재개는 settings로 제어. **"송출 종료" = 재생 정지 + 커서 유지**(마무리 모드 전환은 별도 버튼). 비공개 기도 처리는 `private_content_display`를 따른다
- 디자인: 짙은 남색/검정 배경, 따뜻한 흰색 글자, 과한 애니메이션 금지. 기도제목 기본 44px, 채팅 30px (뒤에서도 읽히게)

### 5-3. 관리자 `/admin` (반응형)

- 로그인: **비밀번호(`ADMIN_PASSWORD`, 8자 이상)**. 4자리 PIN 사용 금지(비공개 기도 데이터 보호). church-cafe의 세션 쿠키 + 5회 실패 시 5분 차단 로직 재사용
- 현황: 현재 접속, 누적 참여, 기도 접수, 채팅 접수, 송출 완료/대기 (`get_stats`, 5초 갱신, 서버 10초 캐시. **LED의 기도 수·불빛만은 캐시를 쓰지 않고 `/api/display/state`가 바로 센다**, 1초 간격, 2026-12-27)
- **승인 대기열**: 큰 승인/숨김 버튼, 여러 개 선택해서 일괄 승인, flagged 항목은 사유 강조
- 목록: 기도제목/채팅 탭, 이름·내용 키워드 검색, 날짜·시간 범위, 공개 여부, 상태(대기/승인/송출완료/숨김), 정렬(접수순/가나다순)
- 송출 제어: 기도/채팅 접수 시작·마감, 송출 재생·일시정지, 기도 카드 올라가는 속도, 반복, 채팅창 표시/숨김, **LED 모드 3개 전환 버튼**(접속 안내·실시간 소통·마무리)
- **시연** (2026-12-27 사용자 요청, 송출 제어 맨 아래): 예시 기도 100·200·400개를 1초에 4개씩 + 댓글 2초에 1개. 관리자 화면이 `/api/admin/demo`를 1초마다 부르고, 성도 글과 같은 RPC(`submit_*`)를 거친다 → LED 방식이 바뀌어도 그대로 따라감. 기기 번호는 부하 테스트와 같은 `00000000-0000-4000-9000-…`, '시연 글만 지우기'는 이 번호만 삭제. 12/31·1/1(KST)에는 시작을 서버가 막음
- **기도제목 모두 지우기** (2026-12-27 사용자 요청, 시연 아래): 테스트 정리용. `/api/admin/clear-prayers`가 이 행사 기도 행을 모두 완전 삭제(기본 체크: 댓글·참가자까지 → LED '함께한 성도'도 0, 2026-12-28) → 기기당 1개 제한도 풀림. **날짜 잠금 없음**(예배 직전에도 비울 수 있게, 2026-12-27 사용자 결정)
- 메시지 관리: 숨김, 삭제(soft), 사용자 차단, 금칙어 추가/삭제, 송출 방식(자동/승인) 전환
- 설정: 행사명, 연도, 표어, 마무리 메시지, 비공개 기도 표시 방식, 채팅 최대 글자 수
- 접속 QR 표시/인쇄 (church-cafe `qrcode.ts`)
- 데이터 보관: `retention_until` 설정 + "행사 데이터 영구 삭제" 버튼(비밀번호 재확인)

### 5-4. 엑셀/CSV `/api/admin/export` (Node 런타임)

- `exceljs`로 XLSX 생성. 시트 1 기도제목(접수번호, 이름, 기도내용, 접수 일시(KST), 이름 공개, 기도내용 공개, 송출상태) / 시트 2 실시간 채팅(접수번호, 이름, 채팅내용, 접수 일시, 송출상태) / 시트 3 참여 현황
- 각 시트 헤더 **자동 필터**, 기도내용 셀 `wrapText`(줄바꿈 유지), 열 너비 지정
- CSV: UTF-8 BOM + **수식 인젝션 방어**(church-cafe 로직 재사용)
- 전체 / 기도만 / 채팅만 / **현재 필터 적용 결과** 다운로드
- 파일명 `{연도}_{행사명}_{종류}.xlsx` — 한글 파일명은 `Content-Disposition: attachment; filename*=UTF-8''...`(RFC 5987)로 인코딩
- 관리자 인증 필수. 이름은 원래 이름 그대로(비공개 선택 여부는 별도 열)

---

## 6. 보안·개인정보

- `SUPABASE_SERVICE_ROLE_KEY`, `ADMIN_PASSWORD`, `ADMIN_SESSION_SECRET`, `DISPLAY_KEY`, `CRON_SECRET`에는 **절대 `NEXT_PUBLIC_` 붙이지 말 것**
- 비공개 기도내용은 `/api/display/*`, `chat_feed`, 공개 API 어디에서도 반환되지 않아야 한다 (관리자 API만)
- 개인정보 패턴 자동 감지 → flagged: 휴대폰 번호, 주민등록번호 형식, 이메일, 계좌번호 형식
- church-cafe의 `next.config.ts` 보안 헤더 재사용. CSP `connect-src`에 Supabase `https://*.supabase.co`, `wss://*.supabase.co` 포함 확인
- 관리자/디스플레이 쓰기 API는 Same-Origin 검사

---

## 7. church-cafe에서 재사용 (https://github.com/daegyun2/church-cafe)

| 파일 | 용도 | 수정 사항 |
|---|---|---|
| `src/lib/adminAuth.ts` | 세션 쿠키, 로그인 잠금 | PIN → 비밀번호, 쿠키 이름 변경 |
| `src/lib/security.ts` | same-origin, safeEqual, IP 해시, UUID 검증, CSV 방어 | **IP 속도 제한 함수는 사용하지 않음** |
| `src/lib/supabaseAdmin.ts` | service_role 클라이언트 | 카페 전용 매핑 함수 제거 |
| `src/lib/useWakeLock.ts` | LED 화면 꺼짐 방지 | 그대로 |
| `src/lib/qrcode.ts` | 접속 안내 QR | 그대로 |
| `next.config.ts` | 보안 헤더·CSP | 그대로 |
| `vercel.json` + `/api/keep-alive` | Supabase 일시정지 방지 | 그대로 |
| `supabase/schema.sql`의 `realtime_signals` 패턴 | LED/관리자 변경 신호 | 테이블 이름만 변경. Realtime 대신 폴링 (2026-12-22) |

카페 전용 코드(주문, 메뉴, 푸시 알림, 치이카와 등)는 가져오지 않는다.

---

## 8. 환경 변수 (`.env.example`에 작성, Vercel은 **Production과 Preview 둘 다** 등록)

`NEXT_PUBLIC_EVENT_SLUG`만 환경별로 다르다: **Production = `newyear-2026`**, **Preview·로컬 = `dev`**.

```
NEXT_PUBLIC_SUPABASE_URL=
NEXT_PUBLIC_SUPABASE_ANON_KEY=
NEXT_PUBLIC_EVENT_SLUG=dev
SUPABASE_SERVICE_ROLE_KEY=
ADMIN_PASSWORD=
ADMIN_SESSION_SECRET=
DISPLAY_KEY=
CRON_SECRET=
```

---

## 9. 작업 순서 (마일스톤)

**작업 방식 (2026-12-21 변경)**
- **M0~M5는 멈추지 말고 연속 진행.** 마일스톤마다 `npm run build`가 통과하면 커밋하고 다음으로 넘어간다.
- **사용자가 직접 해야 하는 일에 막힐 때만 멈추고**, 할 일을 한 번에 정리해서 알린다.
- `git push`는 **build가 통과한 커밋에 한해 `main`으로** 해도 된다.
- DB 스키마 적용과 `test.sql` 검증은 Supabase MCP(`apply_migration`, `execute_sql`)로 한다.
- M5가 끝나면 ① 만든 것 ② 사용자가 직접 확인할 것(명령어·URL·SQL) ③ 남은 이슈를 한 번에 보고한다.
- 계획 상세는 `docs/PLAN.md`.

**DB 변경 안전 규칙 (2026-12-21 추가)**
- **리허설(12/29) 이후 실제 데이터가 생기면**, `DROP TABLE` / `TRUNCATE` / `DELETE`가 들어간 SQL은 적용 전에 **무엇이 지워지는지 설명하고 사용자에게 물어본 뒤** 실행한다. (`test.sql`도 `DELETE`를 포함하므로 해당)
- **최초 적용 이후의 스키마 변경은 `schema.sql` 전체를 다시 실행하지 않는다.** 변경분만 담은 별도 마이그레이션 파일(`supabase/migrations/YYYYMMDDHHMM_<이름>.sql`)을 만들어 `apply_migration`으로 적용하고, 같은 내용을 `schema.sql`에도 반영해 둔다(새 프로젝트 셋업용).

| # | 목표 | 완료 기준 |
|---|---|---|
| M0 | 프로젝트 세팅: Next.js 15 + TS + Tailwind, 재사용 파일 이식, `.env.example`, README 골격 | `npm run build` 성공 |
| M1 | `supabase/schema.sql` (테이블·트리거·RPC·RLS·시드) + 검증용 `supabase/test.sql` | SQL Editor에서 제출·중복·속도 제한·승인 흐름이 test.sql로 확인됨 |
| M2 | 성도용 `/` + `/api/public/*` + 폴링 훅 + outbox | 폰 2대로 전송·채팅 확인, 기도 작성 중 채팅 갱신돼도 초안 유지 |
| M3 | LED `/display` + `/api/display/*` | 승인 → 1초 내 송출, 모드 4개, 새로고침 후 이어서 송출 |
| M4 | 관리자 `/admin` + `/api/admin/*` | 승인/숨김/차단/설정/모드 전환이 LED에 반영 |
| M5 | 엑셀/CSV 내보내기 | 3개 시트, 필터, 줄바꿈 유지, 한글 파일명 |
| M6 | `loadtest/` k6 스크립트 + 실행 가이드 | 1,000 VU: 폴링 + 전송 동시. p95 응답·오류율 리포트 |
| M7 | 운영 문서 `docs/OPERATIONS.md` | 당일 체크리스트, 장애 대응(LED를 guide 모드로 고정 등), 종료 후 백업 절차(XLSX + `pg_dump` 수동 절차 — Free 플랜은 백업 다운로드 불가라 앱 기능 대신 문서로 대체) |

### 부하 테스트(M6) 주의
- 한 PC에서 1,000 VU를 돌리면 모든 요청이 같은 participant/IP처럼 보일 수 있다 → VU마다 다른 기기 UUID 사용
- 폴링은 Supabase REST에 직접, 전송은 Vercel API로 (실제와 같은 경로)
- Vercel Hobby 한도를 테스트로 소진하지 않도록 전송 비율은 현실적으로(1인당 기도 1~2건, 채팅 수 건)

---

## 9-1. 2026-12-23 목사님 추가 기능 (A~G)

| | 내용 | 파일 |
|---|---|---|
| A | LED 개편 (위 5-2) | `src/components/display/*`, 마이그레이션 `202612231000_led_redesign` |
| B | 함께 기도하기 탭 + '함께 기도합니다'. 폰은 탭이 열려 있을 때만 `get_prayer_wall` 10초(그동안 채팅 폴링 멈춤). 관리자 `amen_enabled`로 즉시 끔 | `PrayerWall.tsx`, `usePrayerWall.ts`, `202612231200_amen`, `202612231300_prayer_wall_poll` |
| C | 이름 선택 문구 `실명 / 익명` | `PrayerComposer.tsx` |
| D | 내 기도 순서: 보낸 기도는 폰 localStorage(`my_prayers`), 상태는 `get_my_prayers` 15초, **내 앞에 20개 이하면 2초**(2026-12-28 사용자 결정, 많아야 21대), 그보다 멀면 남은 시간의 1/3(2~15초)(끝나지 않은 기도가 있을 때만). 2026-12-24부터 쓰기 칸 자리에 표시(5-1) | `PrayerComposer.tsx`, `202612231500_my_prayers`, `202612240900_one_prayer` |
| E | 기도카드 이미지: 폰 canvas 1170×2532, 위 35% 비움. 저장 버튼을 누를 때만 dynamic import. 2026-12-24: 나무는 LED와 같은 그림(`public/brand/tree-card.jpg`, 줄기 빛·전구를 모두 켠 그림, `scripts/tree-assets.mjs`) | `prayerCardImage.ts`, `PrayerCardSheet.tsx` |
| F | `/my` 기도응답 기록: 번호 HMAC·PIN bcrypt, 5회 15분 잠금·누적 10회 관리자 초기화, 기기 UUID로 당일 기도 연결. 성도용이라 4자리 PIN 허용(관리자 PIN 금지와 별개, 사용자 결정 2026-12-23) | `src/app/my`, `src/app/api/member/*`, `202612231700_member` |
| G | 부하 테스트 `WALL`·`AMENS`, OPERATIONS 6장 | `loadtest/member.js` |

- 보관 기간: 2026-12-24 사용자 결정으로 **`retention_until` 설정값(실제 행사 기본 2027-01-31)**, 동의 문구가 이 값을 보여 준다. 그 전에는 행사 데이터를 지우지 않는다. (/my를 다시 켜는 해에는 `member_purge_all()`)
- **목사님 확인 완료 (2026-12-23)**: ① '함께 기도하기' 기도 카드 목록을 링크만 있으면 누구나 볼 수 있는 것에 동의 ② 보관 기간 2027-12-31 확정 → 2026-12-24 /my를 끄면서 사용자가 2027-01-31(관리자 설정)로 변경
- 관리자 상단에 현재 송출 방식이 늘 보인다. 2026-12-24부터 자동 송출이 기본이라 **승인 모드일 때 주황색**으로 알리고, 어느 쪽으로 바꾸든 확인 창을 거친다

## 10. 하지 말 것

- 폰에서 Supabase Realtime 구독 / Presence 사용 (LED·관리자도 2026-12-22부터 Realtime 사용 안 함)
- 폰·LED·관리자의 Supabase 조회(GET)에 `apikey` 헤더 붙이기 → 매번 CORS 사전 확인(OPTIONS)이 생겨 요청이 2배가 된다. 키는 주소의 `apikey=`로
- 폰의 반복 요청(폴링·heartbeat)을 Vercel API로 보내기
- IP 기반 속도 제한
- 행사 생성·복제·이전 행사 조회 UI (향후 확장 범위)
- 4자리 PIN 관리자 인증
- 비밀 키에 `NEXT_PUBLIC_` 접두사
- 확정사항(1장)을 묻지 않고 변경

## 11. 코딩 규칙

- UI 문구와 주석은 한국어. 변수·함수명은 영어
- TypeScript strict, `any` 지양. DB 타입은 `src/types/`에 정의
- 시간은 DB에 UTC 저장, 화면·엑셀은 KST 표시
- 새 의존성은 꼭 필요한 것만 (`exceljs`, `@supabase/supabase-js` 정도). 성도 페이지 번들 크기에 주의