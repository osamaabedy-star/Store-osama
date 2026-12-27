import { useEffect } from 'react';
import { Check, Eye, EyeOff, RotateCcw, SlidersHorizontal, X } from 'lucide-react';
import {
  DEFAULT_SPEED_READING_PREFS,
  type SpeedReadingChunkSize,
  type SpeedReadingFontScale,
  type SpeedReadingMode,
  type SpeedReadingPace,
  type SpeedReadingPrefs,
  type SpeedReadingTheme,
} from '../lib/studentProgress';

interface SpeedReadingSettingsSheetProps {
  open: boolean;
  prefs: SpeedReadingPrefs;
  onChange: (next: SpeedReadingPrefs) => void;
  onClose: () => void;
}

const MODE_OPTIONS: Array<{ id: SpeedReadingMode; label: string; hint: string }> = [
  { id: 'timed', label: 'عادية', hint: 'اقرأ بحريتك' },
  { id: 'guided', label: 'تتبع', hint: 'تظليل الكلمات' },
  { id: 'rsvp', label: 'بالمنتصف', hint: 'كلمات متتابعة' },
];

const THEME_OPTIONS: Array<{
  id: SpeedReadingTheme;
  label: string;
  swatchClass: string;
  previewClass: string;
}> = [
  {
    id: 'light',
    label: 'أبيض',
    swatchClass: 'bg-white border-[#D6D2C7]',
    previewClass: 'bg-white border-[#E5E3DC] text-[#141413]',
  },
  {
    id: 'sepia',
    label: 'ورقي',
    swatchClass: 'bg-[#F5EFE0] border-[#D8CBB0]',
    previewClass: 'bg-[#FCF8EE] border-[#E0D4BA] text-[#3B2F1E]',
  },
  {
    id: 'dark',
    label: 'ليلي',
    swatchClass: 'bg-[#18221F] border-[#2E3F39]',
    previewClass: 'bg-[#18221F] border-[#2B3B35] text-[#ECEAE3]',
  },
];

const FONT_OPTIONS: Array<{ id: SpeedReadingFontScale; label: string }> = [
  { id: 'md', label: 'متوسط' },
  { id: 'lg', label: 'كبير' },
  { id: 'xl', label: 'كبير جداً' },
];

const PACE_OPTIONS: Array<{ id: SpeedReadingPace; label: string }> = [
  { id: 'slow', label: 'بطيء' },
  { id: 'medium', label: 'متوسط' },
  { id: 'fast', label: 'سريع' },
];

const CHUNK_OPTIONS: Array<{ id: SpeedReadingChunkSize; label: string }> = [
  { id: 1, label: 'كلمة' },
  { id: 2, label: 'كلمتان' },
  { id: 3, label: '3 كلمات' },
];

const PREVIEW_SIZE_CLASS: Record<SpeedReadingFontScale, string> = {
  md: 'text-sm',
  lg: 'text-base',
  xl: 'text-lg',
};

export function SpeedReadingSettingsSheet({
  open,
  prefs,
  onChange,
  onClose,
}: SpeedReadingSettingsSheetProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose, open]);

  if (!open) return null;

  const update = <K extends keyof SpeedReadingPrefs>(key: K, value: SpeedReadingPrefs[K]) => {
    onChange({ ...prefs, [key]: value });
  };

  const activeThemeMeta = THEME_OPTIONS.find((t) => t.id === prefs.theme) || THEME_OPTIONS[0];
  const isDefault =
    prefs.theme === DEFAULT_SPEED_READING_PREFS.theme &&
    prefs.fontScale === DEFAULT_SPEED_READING_PREFS.fontScale &&
    prefs.lineHeight === DEFAULT_SPEED_READING_PREFS.lineHeight &&
    prefs.mode === DEFAULT_SPEED_READING_PREFS.mode &&
    prefs.chunkSize === DEFAULT_SPEED_READING_PREFS.chunkSize &&
    prefs.guidedPace === DEFAULT_SPEED_READING_PREFS.guidedPace &&
    prefs.focusRuler === DEFAULT_SPEED_READING_PREFS.focusRuler &&
    prefs.hideTimer === DEFAULT_SPEED_READING_PREFS.hideTimer;

  return (
    <div
      className="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-[#07332A]/45 backdrop-blur-[2px] p-0 sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="إعدادات القراءة"
    >
      <div
        className="w-full sm:max-w-[440px] bg-white border border-[#E5E3DC] rounded-t-3xl sm:rounded-2xl shadow-[0_20px_50px_rgba(7,51,42,0.18)] overflow-hidden max-h-[90dvh] flex flex-col"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Clean Header */}
        <div className="px-5 py-4 border-b border-[#ECE9E2] flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2">
            <SlidersHorizontal className="w-4 h-4 text-[#0F5C4D]" />
            <h3 className="text-[15px] font-bold text-[#141413]">إعدادات القراءة</h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق الإعدادات"
            className="w-8 h-8 inline-flex items-center justify-center rounded-lg text-[#5C5A54] hover:bg-[#FAF9F6] hover:text-[#141413] transition-colors duration-150"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Simple Controls */}
        <div className="px-5 py-4 space-y-5 overflow-y-auto">
          {/* Live Tiny Preview */}
          <div
            className={`rounded-xl border px-4 py-3 text-center transition-colors duration-150 ${activeThemeMeta.previewClass}`}
          >
            <p
              className={`font-medium ${PREVIEW_SIZE_CLASS[prefs.fontScale]} ${
                prefs.lineHeight === 'relaxed' ? 'leading-[2]' : 'leading-[1.55]'
              }`}
            >
              معاينة سريعة للنص أثناء القراءة
            </p>
          </div>

          {/* 1. Reading Mode */}
          <div className="space-y-2">
            <div className="text-xs font-bold text-[#4E4C47]">طريقة القراءة</div>
            <div className="grid grid-cols-3 gap-2">
              {MODE_OPTIONS.map((opt) => {
                const active = prefs.mode === opt.id;
                return (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => update('mode', opt.id)}
                    className={`min-h-[58px] px-2 py-2 rounded-xl border text-center transition-colors duration-150 flex flex-col items-center justify-center gap-0.5 ${
                      active
                        ? 'bg-[#0F5C4D]/[0.07] border-[#0F5C4D] text-[#07332A]'
                        : 'bg-[#FAF9F6] border-[#E5E3DC] text-[#141413] hover:border-[#0F5C4D]/50'
                    }`}
                  >
                    <span className="text-xs sm:text-[13px] font-bold">{opt.label}</span>
                    <span className="text-[10px] text-[#6B6861]">{opt.hint}</span>
                  </button>
                );
              })}
            </div>

            {prefs.mode !== 'timed' && (
              <div className="grid grid-cols-1 gap-2.5 pt-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#5C5A54]">كم كلمة معاً؟</span>
                  <div className="flex items-center gap-1 bg-[#F2EFE9] rounded-lg p-1">
                    {CHUNK_OPTIONS.map((c) => {
                      const active = prefs.chunkSize === c.id;
                      return (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => update('chunkSize', c.id)}
                          className={`min-h-[30px] px-2.5 rounded-md text-[11px] font-bold transition-colors duration-150 ${
                            active
                              ? 'bg-white text-[#0F5C4D] shadow-xs'
                              : 'text-[#5C5A54] hover:text-[#141413]'
                          }`}
                        >
                          {c.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-[#5C5A54]">سرعة التقدم</span>
                  <div className="flex items-center gap-1 bg-[#F2EFE9] rounded-lg p-1">
                    {PACE_OPTIONS.map((p) => {
                      const active = prefs.guidedPace === p.id;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => update('guidedPace', p.id)}
                          className={`min-h-[30px] px-2.5 rounded-md text-[11px] font-bold transition-colors duration-150 ${
                            active
                              ? 'bg-white text-[#0F5C4D] shadow-xs'
                              : 'text-[#5C5A54] hover:text-[#141413]'
                          }`}
                        >
                          {p.label}
                        </button>
                      );
                    })}
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* 2. Background Theme */}
          <div className="space-y-2">
            <div className="text-xs font-bold text-[#4E4C47]">لون الخلفية</div>
            <div className="grid grid-cols-3 gap-2">
              {THEME_OPTIONS.map((t) => {
                const active = prefs.theme === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => update('theme', t.id)}
                    className={`min-h-[46px] px-3 py-2 rounded-xl border flex items-center justify-center gap-2 text-xs font-bold transition-colors duration-150 ${
                      active
                        ? 'bg-[#0F5C4D]/[0.07] border-[#0F5C4D] text-[#07332A]'
                        : 'bg-[#FAF9F6] border-[#E5E3DC] text-[#141413] hover:border-[#0F5C4D]/50'
                    }`}
                  >
                    <span
                      className={`w-4 h-4 rounded-full border shrink-0 flex items-center justify-center ${t.swatchClass}`}
                    >
                      {active && (
                        <Check
                          className={`w-2.5 h-2.5 ${
                            t.id === 'dark' ? 'text-emerald-300' : 'text-[#0F5C4D]'
                          }`}
                        />
                      )}
                    </span>
                    <span>{t.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 3. Font Size & Spacing */}
          <div className="space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#4E4C47]">حجم الخط</span>
              <div className="flex items-center gap-1 bg-[#F2EFE9] rounded-lg p-1">
                {FONT_OPTIONS.map((f) => {
                  const active = prefs.fontScale === f.id;
                  return (
                    <button
                      key={f.id}
                      type="button"
                      onClick={() => update('fontScale', f.id)}
                      className={`min-h-[30px] px-2.5 rounded-md text-[11px] font-bold transition-colors duration-150 ${
                        active
                          ? 'bg-white text-[#0F5C4D] shadow-xs'
                          : 'text-[#5C5A54] hover:text-[#141413]'
                      }`}
                    >
                      {f.label}
                    </button>
                  );
                })}
              </div>
            </div>

            <div className="flex items-center justify-between gap-2">
              <span className="text-xs font-bold text-[#4E4C47]">المسافة بين السطور</span>
              <div className="flex items-center gap-1 bg-[#F2EFE9] rounded-lg p-1">
                {(
                  [
                    { id: 'normal', label: 'عادي' },
                    { id: 'relaxed', label: 'مريح' },
                  ] as const
                ).map((lh) => {
                  const active = prefs.lineHeight === lh.id;
                  return (
                    <button
                      key={lh.id}
                      type="button"
                      onClick={() => update('lineHeight', lh.id)}
                      className={`min-h-[30px] px-3 rounded-md text-[11px] font-bold transition-colors duration-150 ${
                        active
                          ? 'bg-white text-[#0F5C4D] shadow-xs'
                          : 'text-[#5C5A54] hover:text-[#141413]'
                      }`}
                    >
                      {lh.label}
                    </button>
                  );
                })}
              </div>
            </div>
          </div>

          {/* 4. Helpful Toggles */}
          <div className="space-y-2 pt-1 border-t border-[#F0EDE6]">
            {prefs.mode !== 'rsvp' && (
              <button
                type="button"
                role="switch"
                aria-checked={prefs.focusRuler}
                onClick={() => update('focusRuler', !prefs.focusRuler)}
                className="w-full py-2 flex items-center justify-between gap-3 text-right"
              >
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#141413]">مسطرة التركيز</div>
                  <div className="text-[11px] text-[#6B6861]">
                    تبرز الجزء الحالي وتخفف بقية النص
                  </div>
                </div>
                <span
                  className={`w-11 h-6 rounded-full p-0.5 transition-colors duration-150 shrink-0 flex items-center ${
                    prefs.focusRuler ? 'bg-[#0F5C4D] justify-start' : 'bg-[#D6D2C7] justify-end'
                  }`}
                >
                  <span className="w-5 h-5 rounded-full bg-white shadow-xs block" />
                </span>
              </button>
            )}

            <button
              type="button"
              role="switch"
              aria-checked={prefs.hideTimer}
              onClick={() => update('hideTimer', !prefs.hideTimer)}
              className="w-full py-2 flex items-center justify-between gap-3 text-right"
            >
              <div className="min-w-0">
                <div className="text-xs font-bold text-[#141413] flex items-center gap-1.5">
                  {prefs.hideTimer ? (
                    <EyeOff className="w-3.5 h-3.5 text-[#0F5C4D]" />
                  ) : (
                    <Eye className="w-3.5 h-3.5 text-[#5C5A54]" />
                  )}
                  <span>إخفاء المؤقت أثناء القراءة</span>
                </div>
                <div className="text-[11px] text-[#6B6861]">
                  تظهر السرعة في النتيجة فقط دون توتر
                </div>
              </div>
              <span
                className={`w-11 h-6 rounded-full p-0.5 transition-colors duration-150 shrink-0 flex items-center ${
                  prefs.hideTimer ? 'bg-[#0F5C4D] justify-start' : 'bg-[#D6D2C7] justify-end'
                }`}
              >
                <span className="w-5 h-5 rounded-full bg-white shadow-xs block" />
              </span>
            </button>
          </div>
        </div>

        {/* Footer */}
        <div className="px-5 py-3.5 border-t border-[#ECE9E2] bg-[#FAF9F6] flex items-center justify-between gap-3 shrink-0">
          <button
            type="button"
            disabled={isDefault}
            onClick={() => onChange(DEFAULT_SPEED_READING_PREFS)}
            className="inline-flex items-center gap-1 text-xs font-bold text-[#6B6861] hover:text-[#141413] disabled:opacity-40 transition-colors"
          >
            <RotateCcw className="w-3.5 h-3.5" />
            <span>الوضع الافتراضي</span>
          </button>

          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-7 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-sm font-bold rounded-xl transition-colors duration-150"
          >
            تم
          </button>
        </div>
      </div>
    </div>
  );
}
