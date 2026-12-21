/** 단계 번호 ① ② — accent 1.5px 테두리 원 안에 숫자 (docs/DESIGN.md 5-4) */
export function StepNumber({ n }: { n: number }) {
  return (
    <span
      aria-hidden="true"
      className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-sub font-bold text-accent"
      style={{ border: '1.5px solid #3A4D39' }}
    >
      {n}
    </span>
  );
}
