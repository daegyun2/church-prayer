'use client';

interface Option<T extends string> {
  value: T;
  label: string;
}

/**
 * 2지선다 세그먼트 — docs/DESIGN.md 5-1
 * 선택: accent 배경 + 흰 글자 700 / 나머지: 투명 + ink-sub. 평면, 테두리 없음, 전환 0.15초
 */
export function Segmented<T extends string>({
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  label: string;
  value: T;
  options: Option<T>[];
  onChange: (v: T) => void;
  disabled?: boolean;
}) {
  return (
    <div>
      <div className="mb-2 text-label font-semibold text-ink">{label}</div>
      <div className="grid grid-cols-2 gap-1 rounded-ui bg-track p-[3px]" role="radiogroup" aria-label={label}>
        {options.map((o) => {
          const active = o.value === value;
          return (
            <button
              key={o.value}
              type="button"
              role="radio"
              aria-checked={active}
              disabled={disabled}
              onClick={() => onChange(o.value)}
              className={`h-seg rounded-seg px-2 text-label transition-colors duration-seg ${
                active ? 'bg-accent font-bold text-accent-fg' : 'bg-transparent font-medium text-ink-sub'
              } disabled:opacity-50`}
            >
              {o.label}
            </button>
          );
        })}
      </div>
    </div>
  );
}
