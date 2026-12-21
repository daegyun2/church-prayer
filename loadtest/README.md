# 부하 테스트 (M6) — k6

**일정: 12/27, Supabase Pro 전환 후.** 실제 행사(`newyear-2026`)로는 절대 돌리지 않는다. **`dev` 행사 = Vercel Preview 배포**로 한다.

## 무엇을 흉내 내나

성도 폰 1,000대(VU)가 실제와 같은 경로로 요청한다. VU마다 다른 기기 UUID를 쓰므로 같은 사람으로 묶이지 않는다.

| 동작 | 경로 | 주기 |
|---|---|---|
| 채팅 새 글 폴링 | Supabase REST `chat_feed` 직접 | 4초 ± 0.5초 |
| 최근 200개 재조회 | Supabase REST `chat_feed` 직접 | 60초 |
| heartbeat | Supabase RPC `touch_participant` 직접 | 30초 ± 3초 |
| 첫 화면·동의 | Vercel `/`, `/api/public/consent` | 1회 |
| 기도제목 전송 | Vercel `/api/public/prayer` | 1인당 1~2건 |
| 채팅 전송 | Vercel `/api/public/chat` | 1인당 2~6건 |

진행: 2분 동안 0 → 1,000명, 10분 유지, 1분 종료 (약 13분).
Vercel 호출은 약 1,000 × (페이지 1 + 동의 1 + 기도 1.5 + 채팅 4) ≈ **7,500건** → Hobby 월 100만 건 한도에 비해 작다.
Supabase 요청은 약 1,000명 ÷ 4초 = 초당 250건 내외, 13분 동안 약 17만 건.

## 준비

1. k6 설치: `winget install k6 --source winget` (또는 https://grafana.com/docs/k6/latest/set-up/install-k6/)
2. Supabase를 Pro로 전환했는지 확인 (Free는 테스트 자체가 한도에 걸릴 수 있음)
3. **Vercel Preview 배포 주소** 확인 (Preview 환경 변수 `NEXT_PUBLIC_EVENT_SLUG=dev`인지 확인)
4. Preview에 Deployment Protection이 켜져 있으면 Vercel 프로젝트 → Settings → Deployment Protection →
   *Protection Bypass for Automation* 토큰을 만들어 `VERCEL_BYPASS`로 넘긴다
5. dev 행사 접수가 열려 있는지 확인: 관리자 화면(Preview 주소 `/admin`) → 기도·채팅 **접수 중**.
   기도 송출 방식은 실제와 같게 **승인 후 송출**로 둔다 (승인 대기열이 1,500건 쌓이는 것도 관리자 화면 확인 대상)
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

- 먼저 작게: `-e VUS=50 -e HOLD=2m` 로 한 번 돌려 오류가 없는지 본다
- 폴링만 보고 싶으면 `-e SEND=0` (Vercel 호출 0)
- 결과는 화면 요약 + `loadtest/results/summary-*.json|txt` (git 제외)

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
