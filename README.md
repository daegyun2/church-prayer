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

## DB

`supabase/schema.sql`을 Supabase SQL Editor에서 실행(재실행 가능). 검증은 `supabase/test.sql`.

## 배포

Vercel (리전 icn1). 환경 변수는 Production·Preview 둘 다 등록. 비밀 키에 `NEXT_PUBLIC_` 금지.
