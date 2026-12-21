import type { Config } from "tailwindcss";

export default {
  content: [
    "./src/components/**/*.{js,ts,jsx,tsx,mdx}",
    "./src/app/**/*.{js,ts,jsx,tsx,mdx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: [
          "Pretendard Variable",
          "Pretendard",
          "-apple-system",
          "BlinkMacSystemFont",
          "system-ui",
          "Roboto",
          "Noto Sans KR",
          "sans-serif",
        ],
      },
      colors: {
        // LED: 짙은 남색 배경 + 따뜻한 흰색 글자
        night: { 950: "#05070f", 900: "#0a0f1f", 800: "#111a33", 700: "#1b2747" },
        warm: { 50: "#fbf7ee", 100: "#f4ecd9", 300: "#e6cf9c", 400: "#d9b46a" },
      },
    },
  },
  plugins: [],
} satisfies Config;
