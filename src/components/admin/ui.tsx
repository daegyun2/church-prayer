'use client';

// 관리자 화면 공용 UI (태블릿/폰 대응: 버튼 높이 48px 이상)

import { ButtonHTMLAttributes, ReactNode } from 'react';

type Variant = 'primary' | 'outline' | 'danger' | 'ghost';

export function Btn({
  variant = 'outline',
  className = '',
  children,
  ...rest
}: ButtonHTMLAttributes<HTMLButtonElement> & { variant?: Variant }) {
  const styles: Record<Variant, string> = {
    primary: 'bg-accent text-accent-fg border border-accent',
    outline: 'bg-white text-ink border border-field-line',
    danger: 'bg-white text-danger border border-danger',
    ghost: 'bg-transparent text-ink-sub border border-transparent underline',
  };
  return (
    <button
      type="button"
      className={`min-h-[48px] rounded-ui px-4 text-[16px] font-semibold disabled:opacity-40 ${styles[variant]} ${className}`}
      {...rest}
    >
      {children}
    </button>
  );
}

export function Panel({ title, children, right }: { title: string; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="rounded-ui border border-line bg-white p-4 md:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-[20px] font-bold text-ink">{title}</h2>
        {right}
      </div>
      {children}
    </section>
  );
}

/** 켜짐/꺼짐 2버튼 토글 */
export function OnOff({
  label,
  value,
  onLabel,
  offLabel,
  onChange,
  disabled,
}: {
  label: string;
  value: boolean;
  onLabel: string;
  offLabel: string;
  onChange: (v: boolean) => void;
  disabled?: boolean;
}) {
  return (
    <div>
      <div className="mb-1 text-[15px] font-semibold text-ink-sub">{label}</div>
      <div className="grid grid-cols-2 gap-1 rounded-ui bg-track p-[3px]" role="radiogroup" aria-label={label}>
        {[
          { v: true, t: onLabel },
          { v: false, t: offLabel },
        ].map((o) => (
          <button
            key={String(o.v)}
            type="button"
            role="radio"
            aria-checked={value === o.v}
            disabled={disabled}
            onClick={() => onChange(o.v)}
            className={`min-h-[48px] rounded-seg px-2 text-[16px] transition-colors duration-seg ${
              value === o.v ? 'bg-accent font-bold text-accent-fg' : 'font-medium text-ink-sub'
            }`}
          >
            {o.t}
          </button>
        ))}
      </div>
    </div>
  );
}

/** − 값 + 스테퍼 */
export function Stepper({
  label,
  value,
  step,
  min,
  max,
  unit,
  onChange,
}: {
  label: string;
  value: number;
  step: number;
  min: number;
  max: number;
  unit: string;
  onChange: (v: number) => void;
}) {
  return (
    <div>
      <div className="mb-1 text-[15px] font-semibold text-ink-sub">{label}</div>
      <div className="flex items-center gap-2">
        <Btn aria-label={`${label} 줄이기`} onClick={() => onChange(Math.max(min, value - step))} disabled={value <= min} className="w-12 px-0 text-[22px]">
          −
        </Btn>
        <div className="min-w-[84px] text-center text-[18px] font-bold text-ink">
          {value}
          <span className="ml-1 text-[14px] font-normal text-ink-sub">{unit}</span>
        </div>
        <Btn aria-label={`${label} 늘리기`} onClick={() => onChange(Math.min(max, value + step))} disabled={value >= max} className="w-12 px-0 text-[22px]">
          +
        </Btn>
      </div>
    </div>
  );
}
