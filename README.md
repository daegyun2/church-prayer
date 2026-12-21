# 복음의 빛, 기도의 빛

송구영신예배 실시간 기도·소통 웹 프로그램. 성도가 스마트폰(QR)으로 기도제목·응원 채팅을 보내면 본당 LED에 실시간 송출되고, 관리자가 승인·송출 제어·엑셀 다운로드를 한다.

- 기준 문서: [`CLAUDE.md`](CLAUDE.md) · 계획: [`docs/PLAN.md`](docs/PLAN.md) · 원본 요구사항: [`docs/REQUIREMENTS.md`](docs/REQUIREMENTS.md)
- 스택: Next.js 15 (App Router) · React 19 · TypeScript · Tailwind 3 · Supabase · Vercel

## 화면

| 경로 | 대상 |
|---|---|
| `/` | 성도용 모바일 화면 (QR 진입) |
| `/display?key=DISPLAY_KEY` | 본당 LED 송출 화면 (최초 1회 key, 이후 쿠키) |
| `/admin` | 관리자 화면 (비밀번호) |

## 로컬 실행

```bash
cp .env.example .env.local   # 값 채우기
npm install
npm run dev
```

## 행사(slug) 분리 — 실제 행사에 테스트 데이터가 섞이지 않게

| 환경 | `NEXT_PUBLIC_EVENT_SLUG` |
|---|---|
| 로컬 개발 (`.env.local`) | `dev` |
| Vercel **Preview** | `dev` |
| Vercel **Production** | `newyear-2026` (실제 행사) |
| 자동 검증·부하 테스트 | `dev` 또는 별도 테스트 slug |

같은 DB를 쓰지만 행사가 달라 데이터가 섞이지 않는다. 값은 빌드할 때 코드에 박히므로 바꾼 뒤에는 다시 빌드(재배포)해야 한다.

## DB

새 프로젝트는 `supabase/schema.sql`을 SQL Editor에서 한 번 실행(행사 `newyear-2026`, `dev` 시드). 이후 변경은 `supabase/migrations/`의 파일만 적용. 검증은 `supabase/test.sql`.

## 배포

Vercel (리전 icn1). 환경 변수는 Production·Preview 둘 다 등록하되 `NEXT_PUBLIC_EVENT_SLUG`만 위 표처럼 다르게. 비밀 키에 `NEXT_PUBLIC_` 금지.

운영 절차는 [`docs/OPERATIONS.md`](docs/OPERATIONS.md).
