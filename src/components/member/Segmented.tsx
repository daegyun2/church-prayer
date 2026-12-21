'use client';

interface Option<T extends string> {
  value: T;
  label: string;
}

/** 큰 2지선다 토글 (터치 영역 48px 이상) */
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
      <div className="mb-1 text-[17px] font-semibold text-warm-100">{label}</div>
      <div className="grid grid-cols-2 gap-2" role="radiogroup" aria-label={label}>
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
              className={`min-h-[52px] rounded-xl border-2 px-3 text-[18px] font-bold transition-colors ${
                active
                  ? 'border-warm-300 bg-warm-300 text-night-950'
                  : 'border-night-700 bg-night-800 text-warm-100'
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
