import { useEffect, useId, useRef, useState } from 'react';
import { Check, ChevronDown } from 'lucide-react';

export interface ElegantSelectOption {
  value: string;
  label: string;
  badge?: string;
}

interface ElegantSelectProps {
  ariaLabel: string;
  title?: string;
  value: string;
  options: ElegantSelectOption[];
  onChange: (value: string) => void;
  variant?: 'filter' | 'sort';
  isActiveFilter?: boolean;
  align?: 'right' | 'left';
  buttonClassName?: string;
}

export function ElegantSelect({
  ariaLabel,
  value,
  options,
  onChange,
  variant = 'filter',
  isActiveFilter = false,
  align = 'right',
  buttonClassName = '',
}: ElegantSelectProps) {
  const [open, setOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const listboxId = useId();

  const selectedOption = options.find((opt) => opt.value === value) || options[0];

  useEffect(() => {
    if (!open) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [open]);

  const baseButtonClasses =
    variant === 'sort'
      ? 'bg-white border border-[#E5E3DC] hover:border-[#D5D2C8] rounded-lg pr-2.5 pl-6 py-1 text-[11px] sm:text-xs font-semibold text-[#141413]'
      : isActiveFilter
      ? 'w-full pr-2 pl-5 py-1.5 bg-[#0F5C4D]/[0.07] border border-[#0F5C4D]/40 rounded-lg text-[11px] sm:text-xs font-bold text-[#0F5C4D]'
      : 'w-full pr-2 pl-5 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC]/80 hover:border-[#0F5C4D]/40 rounded-lg text-[11px] sm:text-xs font-semibold text-[#141413]';

  return (
    <div ref={containerRef} className={`relative min-w-0 ${variant === 'filter' ? 'w-full' : ''}`}>
      <button
        type="button"
        aria-label={ariaLabel}
        aria-haspopup="listbox"
        aria-expanded={open}
        aria-controls={open ? listboxId : undefined}
        onClick={() => setOpen((prev) => !prev)}
        className={`relative text-right flex items-center justify-between transition-colors focus:outline-none focus:border-[#0F5C4D] ${baseButtonClasses} ${buttonClassName}`}
      >
        <span className="block truncate w-full">{selectedOption?.label || ''}</span>
        <ChevronDown
          className={`w-3 h-3 absolute left-1.5 top-1/2 -translate-y-1/2 pointer-events-none transition-transform duration-150 ${
            open ? 'rotate-180 text-[#0F5C4D]' : isActiveFilter ? 'text-[#0F5C4D]' : 'text-[#5C5A54]'
          }`}
        />
      </button>

      {open && (
        <div
          id={listboxId}
          role="listbox"
          aria-label={ariaLabel}
          className={`absolute top-full mt-1.5 z-50 bg-white border border-[#E5E3DC] rounded-xl shadow-[0_12px_32px_rgba(20,20,19,0.12)] overflow-hidden min-w-[175px] sm:min-w-[210px] w-max max-w-[calc(100vw-24px)] sm:max-w-[280px] ${
            align === 'left' ? 'left-0' : 'right-0'
          }`}
        >
          <div className="max-h-64 sm:max-h-72 overflow-y-auto p-1.5 space-y-0.5">
            {options.map((opt) => {
              const isSelected = opt.value === value;
              return (
                <button
                  key={opt.value}
                  type="button"
                  role="option"
                  aria-selected={isSelected}
                  onClick={() => {
                    onChange(opt.value);
                    setOpen(false);
                  }}
                  className={`w-full flex items-center justify-between gap-2.5 px-3 py-2 rounded-lg text-right text-xs transition-colors ${
                    isSelected
                      ? 'bg-[#0F5C4D]/10 text-[#0F5C4D] font-bold'
                      : 'text-[#141413] hover:bg-[#FAF9F6] font-medium'
                  }`}
                >
                  <span className="flex items-center gap-2 min-w-0">
                    <span className="truncate">{opt.label}</span>
                    {opt.badge && (
                      <span className="px-1.5 py-0.5 rounded bg-[#F2EFE9] text-[#5C5A54] text-[10px] font-semibold shrink-0">
                        {opt.badge}
                      </span>
                    )}
                  </span>
                  {isSelected && <Check className="w-3.5 h-3.5 text-[#0F5C4D] shrink-0" />}
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
