# 부하 테스트 (M6) — k6

기본 대상은 **`dev` 행사 = Vercel Preview 배포**. 실제 행사(`newyear-2026`, Production) 대상은 **`-e ALLOW_PROD=1`을 명시했을 때만** 실행된다
(2026-12-22 사용자 결정으로 행사 전 Production에서 1회 실행. 끝나면 반드시 정리).

## 무엇을 흉내 내나

성도 폰(VU)이 실제와 같은 경로로 요청한다. VU마다 다른 기기 UUID(`00000000-0000-4000-9000-<VU번호>`)를 쓰므로 같은 사람으로 묶이지 않고, 정리할 때 정확히 골라 지울 수 있다.

| 동작 | 경로 | 주기 |
|---|---|---|
| 채팅 새 글 폴링 | Supabase REST `chat_feed` 직접 | 4초 ± 0.5초 |
| 최근 200개 재조회 | Supabase REST `chat_feed` 직접 | 60초 |
| heartbeat | Supabase RPC `touch_participant` 직접 | 30초 ± 3초 |
| 첫 화면·동의 | Vercel `/`, `/api/public/consent` | 접속 시 1회 |
| 기도제목 전송 | Vercel `/api/public/prayer` | 약 70%가 1건 (2~7분, 앞쪽에 몰림) |
| 채팅 전송 | Vercel `/api/public/chat` | 2~7분 60%가 1~2건, 7~20분 40%가 1건 |
| 함께 기도하기 첫 로드 | Supabase REST `prayer_cards` 최근 40장 | 탭을 연 사람(`WALL`, 기본 50%) 1회 |
| 함께 기도하기 폴링 | Supabase `GET /rpc/get_prayer_wall` (바뀐 카드 + 바뀐 공감 수) | 탭을 연 3~8분 동안 10초 ± 1초. **이때는 채팅 폴링을 하지 않는다**(실제 폰과 같음) |
| 함께 기도합니다 | Supabase `POST /rpc/amen_prayer` | 탭을 연 사람이 0~`AMENS`(기본 6)번 |
| 내 기도 순서 | Supabase `GET /rpc/get_my_prayers` | 기도를 보낸 사람만, 보내기 탭에서 15초 ± 1초. 모두 송출·비공개·숨김이면 멈춤 |

시나리오 (경과 시간, `VUS` 기본 600):

| 구간 | 시간 | 내용 |
|---|---|---|
| ramp | 0~2분 | 0 → VUS명 접속·동의 |
| burst | 2~7분 | 기도제목 몰림 + 채팅 시작 |
| steady | 7~20분 | 폴링 유지, 가끔 채팅 |
| down | 20~25분 | 점점 종료 |

`-e TIME_SCALE=0.2`이면 같은 흐름을 5분으로 줄여 사전 점검한다. `-e WALL=0`이면 2026-12-23 추가 요청(함께 기도하기·공감·내 순서)을 빼고 이전과 같게 돈다.
Vercel 호출은 600명 기준 약 600 × (페이지 1 + 동의 1 + 기도 0.7 + 채팅 1.2) ≈ **2,300건** → Hobby 월 100만 건 한도에 비해 작다.
Supabase 요청은 600명 ÷ 4초 ≈ 초당 150건 + heartbeat, 25분 동안 약 25만 건.

## 준비

1. k6 설치: `winget install k6 --source winget` (또는 https://grafana.com/docs/k6/latest/set-up/install-k6/)
2. Supabase를 Pro로 전환했는지 확인 (Free는 테스트 자체가 한도에 걸릴 수 있음)
3. **Vercel Preview 배포 주소** 확인 (Preview 환경 변수 `NEXT_PUBLIC_EVENT_SLUG=dev`인지 확인)
4. Preview에 Deployment Protection이 켜져 있으면 Vercel 프로젝트 → Settings → Deployment Protection →
   *Protection Bypass for Automation* 토큰을 만들어 `VERCEL_BYPASS`로 넘긴다
5. dev 행사 접수가 열려 있는지 확인: 관리자 화면(Preview 주소 `/admin`) → 기도·채팅 **접수 중**.
   기도 송출 방식은 실제와 같게 **승인 후 송출**로 둔다 (600명 기준 승인 대기열이 약 420건 쌓이는 것도 관리자 화면 확인 대상)
6. 다른 창에 Preview `/display?key=...`(LED)와 `/admin`을 띄워 두고 테스트 중 화면이 밀리지 않는지 눈으로 본다

## 실행

PowerShell (프로젝트 폴더에서):

```powershell
New-Item -ItemType Directory -Force loadtest/results | Out-Null
k6 run `
  -e BASE_URL=https://<preview 주소> `
  -e SUPABASE_URL=https://<ref>.supabase.co `
  -e SUPABASE_ANON_KEY=<anon 키> `
  -e VERCEL_BYPASS=<우회 토큰, 없으면 생략> `
  loadtest/member.js
```

Production(실제 행사) 대상일 때만 (k6가 PATH에 없으면 `& "C:\Program Files\k6\k6.exe"`):

```powershell
k6 run -e ALLOW_PROD=1 -e EVENT_SLUG=newyear-2026 `
  -e BASE_URL=https://cheomdan-prayer.vercel.app `
  -e SUPABASE_URL=https://<ref>.supabase.co -e SUPABASE_ANON_KEY=<anon 키> `
  -e VUS=600 loadtest/member.js
```

- `ALLOW_PROD=1` 없이 `EVENT_SLUG=newyear-2026`을 주면 바로 멈춘다
- 시작 전 관리자 화면에서 접수를 열고, 끝나면 정리 SQL → 접수 마감 → LED 접속 안내 → 커서 초기화

- 먼저 작게: `-e VUS=50 -e TIME_SCALE=0.2` (5분)로 한 번 돌려 오류가 없는지 본다
- 폴링만 보고 싶으면 `-e SEND=0` (Vercel 호출 0)
- 결과는 화면 요약(요청별 p95·구간별 p95·가장 느린 구간) + `loadtest/results/summary-*.json|txt` (git 제외)

## 합격 기준

| 항목 | 기준 |
|---|---|
| 전체 오류율 | 1% 미만 |
| 채팅 폴링·heartbeat p95 | 800ms 미만 |
| 기도·채팅 전송 p95 | 2초 미만 |
| 거절된 전송 | 10건 미만 |
| LED | 승인 후 1~2초 안에 송출, 끊김·멈춤 없음 |
| 관리자 | 현황·승인 대기열이 5초 안에 갱신, 버튼 반응 정상 |

테스트 중 Supabase 대시보드 → Reports(API·Database CPU)도 함께 본다.

## 끝난 뒤 정리

`loadtest/cleanup.sql`의 1) 미리보기로 건수를 확인하고 2) 삭제를 실행한다. 부하 테스트 참가자(기기 UUID `00000000-0000-4000-9000-…`)와 그 글만 지운다.
Preview 관리자 화면에서 LED 모드·설정을 원래대로 돌려 둔다.

## 가혹 조건 (stress.js · abuse.mjs)

1,000명 기준으로 모든 기기가 같은 순간에 요청한다. `START_AT`(epoch ms)에 맞춰 동시에 시작하므로 30초쯤 뒤로 잡는다.

```bash
START=$(( $(date +%s) * 1000 + 30000 ))
k6 run -e ALLOW_PROD=1 -e EVENT_SLUG=newyear-2026 -e EVENT_ID=<행사 uuid> -e START_AT=$START \
  -e BASE_URL=... -e SUPABASE_URL=... -e SUPABASE_ANON_KEY=... -e TEST=spike loadtest/stress.js
```

| TEST | 내용 | 기준 |
|---|---|---|
| `spike` | 1,000대가 1초 안에 채팅 폴링 + heartbeat | 실패 <1%, 최대 <3초 |
| `reconnect` | 1,000대 동시 첫 화면 + 최근 200개 + heartbeat | 실패 <1%, 전체 10초 이내 |
| `submit` | 1,000대가 10초 안에 기도 1건씩 | 실패 <1%, p95 <3초 (중복 저장은 SQL로 확인) |
| `dup` | 같은 요청 ID로 동시에 3번 × 20대 (기기 2001~) | 기기당 1건만 저장 (SQL로 확인) |

도배·악용(5)과 관리자 동시 승인(6): `node loadtest/abuse.mjs https://<배포 주소> all` (`.env.local`의 `ADMIN_PASSWORD`·`DISPLAY_KEY`가 배포와 같아야 함, 기기 3001~)

결과는 `docs/LOADTEST_RESULT.md`.
