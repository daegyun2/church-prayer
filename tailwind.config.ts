import type { Config } from "tailwindcss";

export default {
  content: [
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        // 본문: Pretendard (자체 호스팅) / 제목용 세리프: Noto Serif KR — docs/DESIGN.md 2장
        sans: ["var(--font-pretendard)", "Pretendard", "Noto Sans KR", "-apple-system", "BlinkMacSystemFont", "system-ui", "sans-serif"],
        serif: ["var(--font-serif)", "Noto Serif KR", "serif"],
        // LED 제목 붓글씨 (/display 전용)
        brush: ["var(--font-brush)", "Nanum Brush Script", "var(--font-serif)", "serif"],
      },
      colors: {
        // 성도용 화면 — docs/DESIGN.md 1장 (라이트 고정, 포인트 색은 accent 하나)
        paper: { DEFAULT: "#FAF8F5", 2: "#F1EDE5" },
        track: "#EFEBE3",
        line: "#E8E4DC",
        "field-line": "#C9C2B4",
        ink: { DEFAULT: "#222220", sub: "#6B6760" },
        placeholder: "#8C877E",
        accent: { DEFAULT: "#3A4D39", fg: "#FFFFFF" },
        danger: "#9B2C2C", // 오류 문구 전용 (장식 금지, 미색 위 대비 7:1)
        // '함께 기도합니다'(공감) 전용 — 목사님 시안 pastor-features.png의 분홍 하트 버튼 (흰 글자 대비 5.3:1)
        amen: { DEFAULT: "#B8325A", fg: "#FFFFFF", soft: "#FBEAF0" },
        // LED 송출 화면 — 어두운 예배당 (CLAUDE.md 5-2)
        night: { 950: "#05070f", 900: "#0a0f1f", 800: "#111a33", 700: "#1b2747" },
        warm: { 50: "#fbf7ee", 100: "#f4ecd9", 300: "#e6cf9c", 400: "#d9b46a" },
      },
      fontSize: {
        // docs/DESIGN.md 2장 (14px 미만 금지)
        time: ["14px", { lineHeight: "1.5" }],
        sub: ["15px", { lineHeight: "1.6" }],
        "sub-lg": ["16px", { lineHeight: "1.6" }],
        label: ["17px", { lineHeight: "1.6" }],
        "label-lg": ["18px", { lineHeight: "1.6" }],
        body: ["18px", { lineHeight: "1.65" }],
        input: ["19px", { lineHeight: "1.7" }],
        section: ["23px", { lineHeight: "1.4" }],
        done: ["28px", { lineHeight: "1.4" }],
        title: ["32px", { lineHeight: "1.35" }],
      },
      borderRadius: {
        ui: "12px", // 버튼·입력·박스
        seg: "9px", // 세그먼트 안쪽
      },
      spacing: {
        gutter: "24px", // 좌우 여백
        section: "36px", // 섹션 위아래 여백
        item: "16px", // 섹션 안 요소 간격
        btn: "60px", // 주 버튼 높이
        field: "56px", // 입력창 높이
        seg: "48px", // 세그먼트 높이
        touch: "44px", // 최소 터치 영역
      },
      maxWidth: {
        phone: "480px",
      },
      transitionDuration: {
        seg: "150ms",
      },
    },
  },
  plugins: [],
} satisfies Config;
