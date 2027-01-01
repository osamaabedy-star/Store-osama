import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, ChevronDown, Download, Loader2, Minus, Plus, Sparkles } from 'lucide-react';
import {
  CERT_DESIGNS,
  CERT_FONT_OPTIONS,
  CERT_THEMES,
  CERT_H,
  CERT_W,
  DEFAULT_TYPOGRAPHY,
  drawCertificate,
  ensureCertFonts,
  type CertData,
  type CertDesign,
  type CertPart,
  type CertTheme,
  type CertTypography,
} from '../lib/certificateDesigns';

const TYPO_ROWS: Array<{
  part: CertPart;
  label: string;
  sample: string;
  min: number;
  max: number;
}> = [
  { part: 'title', label: 'العنوان', sample: 'شهادة تفوّق', min: 60, max: 150 },
  { part: 'name', label: 'اسم الطالب', sample: 'محمد عبدالله العتيبي', min: 40, max: 120 },
  { part: 'body', label: 'المحتوى', sample: 'بمناسبة تفوّقه الدراسي', min: 18, max: 52 },
  { part: 'signature', label: 'التوقيع', sample: 'أ. محمد العتيبي', min: 20, max: 70 },
];

interface OccasionPreset {
  id: string;
  label: string;
  title: string;
  lead: string;
  usesPercent?: boolean;
  lines: (percent: string) => Array<{ text: string; bold?: boolean }>;
}

/**
 * Ready-made wordings. Every preset opens differently (بمناسبة / تقديراً /
 * بحمد الله …) so whoever issues a certificate is not stuck with one template.
 */
const OCCASIONS: OccasionPreset[] = [
  {
    id: 'term1',
    label: 'بمناسبة الانتهاء من اختبارات الفصل الأول',
    title: 'شهادة إتمام',
    lead: 'تُمنح هذه الشهادة للطالب',
    lines: () => [
      { text: 'بمناسبة اجتيازه اختبارات الفصل الدراسي الأول بنجاح،' },
      { text: 'والحمد لله على توفيقه', bold: true },
      { text: 'مع أطيب التمنيات بالتوفيق الدائم.' },
    ],
  },
  {
    id: 'term2',
    label: 'بمناسبة الانتهاء من اختبارات الفصل الثاني',
    title: 'شهادة إتمام',
    lead: 'تُقدَّم هذه الشهادة إلى الطالب',
    lines: () => [
      { text: 'بمناسبة إتمامه اختبارات الفصل الدراسي الثاني بنجاح،' },
      { text: 'سائلين الله له دوام التوفيق', bold: true },
      { text: 'ومزيداً من التقدم والنجاح.' },
    ],
  },
  {
    id: 'effort',
    label: 'بمناسبة الاجتهاد والانتظام',
    title: 'شهادة اجتهاد',
    lead: 'تُمنح هذه الشهادة للطالب',
    lines: () => [
      { text: 'بمناسبة اجتهاده وانتظامه طوال العام الدراسي،' },
      { text: 'وحرصه على أداء واجباته بأمانة', bold: true },
      { text: 'فله منا الشكر والتقدير.' },
    ],
  },
  {
    id: 'excellence',
    label: 'بمناسبة التفوق (مع كتابة النسبة)',
    title: 'شهادة تفوّق',
    lead: 'تُمنح هذه الشهادة بكل فخر للطالب',
    usesPercent: true,
    lines: (percent) => [
      { text: 'بمناسبة تفوّقه الدراسي وحصوله على نسبة' },
      { text: `${percent || '—'}٪`, bold: true },
      { text: 'مع تمنياتنا له بمستقبل مشرق.' },
    ],
  },
  {
    id: 'thanks',
    label: 'شكر وتقدير على الجهود',
    title: 'شهادة شكر وتقدير',
    lead: 'تُقدَّم هذه الشهادة إلى الطالب',
    lines: () => [
      { text: 'تقديراً لجهوده المخلصة وحسن تعاونه،' },
      { text: 'وما أبداه من تعاون وانتظام', bold: true },
      { text: 'فله منا الشكر والتقدير.' },
    ],
  },
  {
    id: 'attendance',
    label: 'بمناسبة الانتظام والحضور',
    title: 'شهادة انتظام',
    lead: 'تُمنح هذه الشهادة للطالب',
    lines: () => [
      { text: 'بمناسبة انتظامه وحضوره المتميز خلال الفصل الدراسي،' },
      { text: 'والتزامه بالدوام والحضور في وقته', bold: true },
      { text: 'مع أطيب التمنيات له بالتوفيق.' },
    ],
  },
  {
    id: 'participation',
    label: 'بمناسبة المشاركة والأنشطة',
    title: 'شهادة مشاركة',
    lead: 'تُقدَّم هذه الشهادة إلى الطالب',
    lines: () => [
      { text: 'تقديراً لمشاركته الفاعلة في الأنشطة الصفية،' },
      { text: 'وتميّزه في المشاركة والعمل الجماعي', bold: true },
      { text: 'مع تمنياتنا له بمزيد من الإبداع.' },
    ],
  },
  {
    id: 'quran',
    label: 'بمناسبة إتمام حفظ جزء من القرآن',
    title: 'شهادة حفظ',
    lead: 'تُمنح هذه الشهادة للطالب',
    lines: () => [
      { text: 'بمناسبة إتمامه حفظ جزء من القرآن الكريم،' },
      { text: 'سائلين الله أن يجعله في ميزان حسناته', bold: true },
      { text: 'وأن يبارك في جهده وعلمه.' },
    ],
  },
  {
    id: 'graduation',
    label: 'بمناسبة التخرّج',
    title: 'شهادة تخرّج',
    lead: 'تُمنح هذه الشهادة بكل فخر للطالب',
    lines: () => [
      { text: 'بمناسبة تخرّجه وإتمامه المرحلة الدراسية،' },
      { text: 'وتقديراً لجده واجتهاده خلال سنوات الدراسة', bold: true },
      { text: 'مع أطيب التمنيات بمستقبل مشرق.' },
    ],
  },
  {
    id: 'reading',
    label: 'بمناسبة إتمام خطة القراءة',
    title: 'شهادة إنجاز',
    lead: 'تُقدَّم هذه الشهادة إلى الطالب',
    lines: () => [
      { text: 'بمناسبة إتمامه خطة القراءة السريعة بنجاح،' },
      { text: 'وتحقيقه تقدماً ملحوظاً في سرعة القراءة', bold: true },
      { text: 'مع تمنياتنا له بمزيد من التفوق.' },
    ],
  },
];

function toArabicDigits(value: string): string {
  return value.replace(/[0-9]/g, (d) => '٠١٢٣٤٥٦٧٨٩'[Number(d)]);
}

function todayHijri(): string {
  try {
    const parts = new Intl.DateTimeFormat('en-US-u-ca-islamic-umalqura', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    }).formatToParts(new Date());
    const pick = (type: string) => parts.find((p) => p.type === type)?.value || '';
    const y = pick('year').replace(/[^0-9]/g, '');
    const m = pick('month').replace(/[^0-9]/g, '').padStart(2, '0');
    const d = pick('day').replace(/[^0-9]/g, '').padStart(2, '0');
    if (!y || !m || !d) return '';
    return `${toArabicDigits(`${y}/${m}/${d}`)} هـ`;
  } catch {
    return '';
  }
}

const THEME_DOT: Record<string, string> = {
  original: '#0F5C4D',
  royal: '#1E3A8A',
  wine: '#7B1E2B',
  violet: '#5B21B6',
  amber: '#B45309',
  slate: '#4B5563',
};

const MAX_LINES = 4;
const MAX_LINE_CHARS = 90;

function CertificateCanvas({
  design,
  data,
  scale = 0.5,
  className,
}: {
  design: CertDesign;
  data: CertData;
  scale?: number;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    let cancelled = false;
    const paint = () => {
      const canvas = ref.current;
      if (!canvas || cancelled) return;
      canvas.width = Math.round(CERT_W * scale);
      canvas.height = Math.round(CERT_H * scale);
      const ctx = canvas.getContext('2d');
      if (!ctx) return;
      drawCertificate(ctx, design, CERT_W, CERT_H, data, scale);
    };
    paint();
    ensureCertFonts().then(() => {
      if (!cancelled) paint();
    });
    return () => {
      cancelled = true;
    };
  }, [design, data, scale]);
  return (
    <canvas
      ref={ref}
      className={className}
      style={{ width: '100%', height: 'auto', display: 'block', aspectRatio: `${CERT_W} / ${CERT_H}` }}
      aria-label={`معاينة تصميم ${design.label}`}
    />
  );
}

export function CertificatesSection() {
  const [studentName, setStudentName] = useState('');
  const [occasionId, setOccasionId] = useState<string>(OCCASIONS[0].id);
  const [dateText, setDateText] = useState<string>(() => todayHijri());
  const [percent, setPercent] = useState<string>('٩٨');
  const [signerName, setSignerName] = useState<string>('');
  const [typo, setTypo] = useState<CertTypography>(DEFAULT_TYPOGRAPHY);
  const [studioOpen, setStudioOpen] = useState(false);
  const [studioDesignId, setStudioDesignId] = useState<string>(CERT_DESIGNS[0].id);
  const [heroDesignId, setHeroDesignId] = useState<string>(CERT_DESIGNS[0].id);
  const [theme, setTheme] = useState<CertTheme>(CERT_THEMES[0]);

  const updateTypo = useCallback((part: CertPart, patch: Partial<CertTypography[CertPart]>) => {
    setTypo((prev) => ({ ...prev, [part]: { ...prev[part], ...patch } }));
  }, []);
  const [customText, setCustomText] = useState<string>('');
  const [previewed, setPreviewed] = useState<Record<string, boolean>>({});
  const [openDesignId, setOpenDesignId] = useState<string>('');
  const [busyId, setBusyId] = useState<string>('');
  const [note, setNote] = useState<string>('');

  const occasion = useMemo(
    () => OCCASIONS.find((o) => o.id === occasionId) || OCCASIONS[0],
    [occasionId]
  );

  const presetLines = useMemo(() => occasion.lines(percent.trim()), [occasion, percent]);
  const presetText = useMemo(() => presetLines.map((l) => l.text).join('\n'), [presetLines]);
  const boldLine = useMemo(() => (presetLines.find((l) => l.bold)?.text || '').trim(), [presetLines]);

  const wording = customText.trim() ? customText : presetText;

  const data: CertData = useMemo(() => {
    const lines = wording
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, MAX_LINES)
      .map((line) => ({ text: line.slice(0, MAX_LINE_CHARS), bold: line === boldLine }));
    return {
      eyebrow: 'شهادة',
      title: occasion.title,
      sub: 'CERTIFICATE OF APPRECIATION',
      lead: occasion.lead,
      studentName: studentName.trim(),
      lines,
      dateLabel: 'التاريخ',
      dateText: dateText.trim(),
      signatureLabel: 'التوقيع',
      signatureName: signerName.trim(),
      typography: typo,
      theme,
    };
  }, [boldLine, dateText, occasion, signerName, studentName, theme, typo, wording]);

  const openDesign = useMemo(
    () => CERT_DESIGNS.find((d) => d.id === openDesignId) || null,
    [openDesignId]
  );

  const heroDesign = useMemo(
    () => CERT_DESIGNS.find((d) => d.id === heroDesignId) || CERT_DESIGNS[0],
    [heroDesignId]
  );

  const studioDesign = useMemo(
    () => CERT_DESIGNS.find((d) => d.id === studioDesignId) || CERT_DESIGNS[0],
    [studioDesignId]
  );

  const openStudio = useCallback(() => {
    setStudioDesignId((current) => openDesignId || current);
    setStudioOpen(true);
  }, [openDesignId]);

  // The studio covers the page on a phone, so stop the page behind it scrolling.
  useEffect(() => {
    if (!studioOpen) return;
    const previous = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      document.body.style.overflow = previous;
    };
  }, [studioOpen]);


  const showPreview = useCallback((design: CertDesign) => {
    setOpenDesignId(design.id);
    setPreviewed((prev) => (prev[design.id] ? prev : { ...prev, [design.id]: true }));
  }, []);

  const download = useCallback(
    async (design: CertDesign) => {
      if (!studentName.trim()) {
        setNote('اكتب اسم الطالب أولاً حتى يظهر على الشهادة.');
        return;
      }
      setBusyId(design.id);
      setNote('');
      try {
        await ensureCertFonts();
        const canvas = document.createElement('canvas');
        canvas.width = CERT_W;
        canvas.height = CERT_H;
        const ctx = canvas.getContext('2d');
        if (!ctx) throw new Error('canvas');
        drawCertificate(ctx, design, CERT_W, CERT_H, data, 1);
        const blob = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/png'));
        if (!blob) throw new Error('blob');
        const url = URL.createObjectURL(blob);
        const safeName = studentName.trim().replace(/[\\/:*?"<>|]+/g, '-').slice(0, 60);
        const link = document.createElement('a');
        link.href = url;
        link.download = `شهادة-${safeName || 'طالب'}-${design.label}.png`;
        document.body.appendChild(link);
        link.click();
        link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 4000);
        setNote('تم تحميل الشهادة كصورة عالية الدقة جاهزة للطباعة (A4 عرضي).');
      } catch {
        setNote('تعذّر تجهيز الصورة، أعد المحاولة.');
      } finally {
        setBusyId('');
      }
    },
    [data, studentName]
  );

  const designIndex = CERT_DESIGNS.findIndex((d) => d.id === heroDesignId);

  const saveStudio = () => {
    setStudioOpen(false);
    setNote('تم حفظ التنسيق على الشهادة. تقدر تحمّلها الآن أو ترجع تعدّل.');
  };

  return (
    <section className="max-w-6xl mx-auto px-3 sm:px-6 pb-12 space-y-3">
      {studioOpen ? (
        <div className="space-y-3">
          {/* Studio top bar */}
          <div className="flex items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={() => setStudioOpen(false)}
              className="inline-flex items-center gap-1 px-2.5 py-2 bg-white border border-[#E5E3DC] hover:bg-[#F7F5EF] text-[#141413] text-[11px] font-bold rounded-xl transition-colors shrink-0"
            >
              <ArrowRight className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">رجوع للبيانات</span>
              <span className="sm:hidden">رجوع</span>
            </button>

            <span className="min-w-0 flex-1 text-center text-[11px] font-extrabold text-[#141413] truncate">
              {heroDesign.label}
              <span className="text-[#8E8B82] font-bold"> · {designIndex + 1}/{CERT_DESIGNS.length}</span>
            </span>

            <button
              type="button"
              onClick={saveStudio}
              className="inline-flex items-center gap-1.5 px-3 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-[11px] font-bold rounded-xl transition-colors shrink-0"
            >
              <Check className="w-3.5 h-3.5" />
              <span>حفظ</span>
            </button>
          </div>

          {/* Preview on top */}
          <div className="rounded-2xl overflow-hidden border border-[#E5E3DC] bg-white shadow-[0_10px_30px_rgba(20,20,19,0.07)]">
            <CertificateCanvas design={heroDesign} data={data} className="w-full h-auto block" />
          </div>

          {/* All ten designs as a strip you swipe through right to left */}
          <div>
            <div className="flex items-center justify-between gap-2 px-1 pb-1.5">
              <span className="text-[11px] font-extrabold text-[#141413]">التصاميم — اسحب واختر</span>
              <span className="text-[10px] font-bold text-[#8E8B82]">{designIndex + 1} من {CERT_DESIGNS.length}</span>
            </div>
            <div
              dir="rtl"
              className="flex gap-2 overflow-x-auto pb-2 snap-x snap-mandatory scroll-smooth [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
            >
              {CERT_DESIGNS.map((design, index) => {
                const active = design.id === heroDesignId;
                return (
                  <button
                    key={design.id}
                    type="button"
                    onClick={() => setHeroDesignId(design.id)}
                    aria-label={`اختيار تصميم ${design.label}`}
                    aria-pressed={active}
                    className={`snap-start shrink-0 w-[124px] rounded-xl overflow-hidden border-2 bg-white transition-colors ${
                      active
                        ? 'border-[#0F5C4D] shadow-[0_6px_16px_rgba(15,92,77,0.18)]'
                        : 'border-[#E5E3DC] hover:border-[#0F5C4D]/40'
                    }`}
                  >
                    <CertificateCanvas design={design} data={data} className="w-full h-auto block bg-[#FAF9F6]" />
                    <span
                      className={`block px-1.5 py-1 text-[10px] font-bold truncate ${
                        active ? 'bg-[#0F5C4D] text-white' : 'text-[#5C5A54]'
                      }`}
                    >
                      {index + 1}. {design.label}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Compact controls below */}
          <div className="bg-white border border-[#E5E3DC] rounded-2xl p-3 sm:p-4 space-y-3">
            <div>
              <p className="text-[11px] font-extrabold text-[#141413] mb-1.5">الألوان</p>
              <div className="flex flex-wrap gap-1.5">
                {CERT_THEMES.map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setTheme(t)}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-full text-[11px] font-bold border transition-colors ${
                      theme.id === t.id
                        ? 'bg-[#0F5C4D] text-white border-[#0F5C4D]'
                        : 'bg-[#FBFAF7] text-[#5C5A54] border-[#E5E3DC] hover:border-[#0F5C4D]/40'
                    }`}
                  >
                    <span
                      className="w-2.5 h-2.5 rounded-full border border-black/10 shrink-0"
                      style={{ background: THEME_DOT[t.id] || '#0F5C4D' }}
                    />
                    {t.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <p className="text-[11px] font-extrabold text-[#141413]">الخطوط والأحجام</p>
              {TYPO_ROWS.map((row) => {
                const value = typo[row.part];
                return (
                  <div
                    key={row.part}
                    className="grid grid-cols-[56px_minmax(0,1fr)_auto] items-center gap-1.5"
                  >
                    <span className="text-[11px] font-bold text-[#5C5A54]">{row.label}</span>
                    <select
                      value={value.family}
                      onChange={(e) => updateTypo(row.part, { family: e.target.value })}
                      aria-label={`خط ${row.label}`}
                      className="min-w-0 w-full px-2 py-1.5 bg-[#FBFAF7] border border-[#E5E3DC] rounded-lg text-[11px] focus:outline-none focus:border-[#0F5C4D]"
                    >
                      {CERT_FONT_OPTIONS.map((font) => (
                        <option key={font.id} value={font.stack}>
                          {font.label}
                        </option>
                      ))}
                    </select>
                    <div className="flex items-center gap-1">
                      <button
                        type="button"
                        onClick={() => updateTypo(row.part, { size: Math.max(row.min, value.size - 2) })}
                        disabled={value.size <= row.min}
                        aria-label={`تصغير خط ${row.label}`}
                        className="w-7 h-7 rounded-lg border border-[#E5E3DC] bg-white text-[#141413] flex items-center justify-center disabled:opacity-40"
                      >
                        <Minus className="w-3 h-3" />
                      </button>
                      <span className="w-7 text-center text-[11px] font-extrabold text-[#0F5C4D] font-mono-num">
                        {value.size}
                      </span>
                      <button
                        type="button"
                        onClick={() => updateTypo(row.part, { size: Math.min(row.max, value.size + 2) })}
                        disabled={value.size >= row.max}
                        aria-label={`تكبير خط ${row.label}`}
                        className="w-7 h-7 rounded-lg border border-[#E5E3DC] bg-white text-[#141413] flex items-center justify-center disabled:opacity-40"
                      >
                        <Plus className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                );
              })}
            </div>

            {note && (
              <p role="status" className="text-[11px] font-semibold text-[#0F5C4D]">
                {note}
              </p>
            )}

            <div className="grid grid-cols-2 gap-2 pt-1">
              <button
                type="button"
                onClick={() => void download(heroDesign)}
                disabled={busyId === heroDesign.id}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 bg-[#F2EFE9] hover:bg-[#E7E2D8] text-[#141413] text-[12px] font-bold rounded-xl transition-colors disabled:opacity-50"
              >
                {busyId === heroDesign.id ? (
                  <Loader2 className="w-4 h-4 animate-spin" />
                ) : (
                  <Download className="w-4 h-4" />
                )}
                <span>تحميل PNG</span>
              </button>
              <button
                type="button"
                onClick={saveStudio}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-[12px] font-bold rounded-xl transition-colors"
              >
                <Check className="w-4 h-4" />
                <span>حفظ التنسيق</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* Step 1 — the small, clear data card */}
          <div className="rounded-2xl overflow-hidden border border-[#E5E3DC] bg-white">
            <CertificateCanvas design={heroDesign} data={data} className="w-full h-auto block" />
          </div>

          <div className="bg-white border border-[#E5E3DC] rounded-2xl p-3.5 sm:p-5 space-y-3.5">
            <div className="flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-[#D4AF37]" />
              <h2 className="text-sm font-extrabold text-[#141413]">بيانات الشهادة</h2>
            </div>

            <div className="grid sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="block text-xs font-semibold text-[#141413] mb-1">اسم الطالب</span>
              <input
                type="text"
                value={studentName}
                onChange={(e) => setStudentName(e.target.value.slice(0, 60))}
                placeholder="مثال: محمد عبدالله"
                className="w-full px-3.5 py-2.5 bg-[#FBFAF7] border border-[#E5E3DC] rounded-xl text-sm font-bold focus:outline-none focus:border-[#0F5C4D] focus:bg-white"
              />
            </label>

            <label className="block">
              <span className="block text-xs font-semibold text-[#141413] mb-1">اسم كاتب الشهادة</span>
              <input
                type="text"
                value={signerName}
                onChange={(e) => setSignerName(e.target.value.slice(0, 60))}
                placeholder="مثال: أ. أسامة إبراهيم"
                className="w-full px-3.5 py-2.5 bg-[#FBFAF7] border border-[#E5E3DC] rounded-xl text-sm focus:outline-none focus:border-[#0F5C4D] focus:bg-white"
              />
            </label>

            </div>

            <label className="block">
              <span className="block text-xs font-semibold text-[#141413] mb-1">مضمون الشهادة</span>
              <div className="relative">
                <select
                  id="cert-content-select"
                  value={occasionId}
                  onChange={(e) => {
                    setOccasionId(e.target.value);
                    setCustomText('');
                  }}
                  className="w-full appearance-none px-3.5 py-2.5 pl-9 bg-[#FBFAF7] border border-[#E5E3DC] rounded-xl text-sm font-bold text-[#141413] focus:outline-none focus:border-[#0F5C4D] focus:bg-white"
                >
                  {OCCASIONS.map((o) => (
                    <option key={o.id} value={o.id}>
                      {o.label}
                    </option>
                  ))}
                </select>
                <ChevronDown className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 w-4 h-4 text-[#8E8B82]" />
              </div>
            </label>

            {occasion.usesPercent && (
              <label className="block">
                <span className="block text-xs font-semibold text-[#141413] mb-1">النسبة ٪</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={percent}
                  onChange={(e) => setPercent(e.target.value.slice(0, 6))}
                  placeholder="٩٨"
                  className="w-full px-3.5 py-2.5 bg-[#FBFAF7] border border-[#E5E3DC] rounded-xl text-sm focus:outline-none focus:border-[#0F5C4D] focus:bg-white"
                />
              </label>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="block text-xs font-semibold text-[#141413]">نص الشهادة (قابل للتعديل)</span>
                {customText.trim() && (
                  <button
                    type="button"
                    onClick={() => setCustomText('')}
                    className="text-[11px] font-semibold text-[#0F5C4D] hover:underline"
                  >
                    استعادة النص الجاهز
                  </button>
                )}
              </div>
              <textarea
                value={wording}
                onChange={(e) =>
                  setCustomText(e.target.value.slice(0, MAX_LINES * (MAX_LINE_CHARS + 1)))
                }
                rows={4}
                className="w-full px-3.5 py-2.5 bg-[#FBFAF7] border border-[#E5E3DC] rounded-xl text-sm leading-7 focus:outline-none focus:border-[#0F5C4D] focus:bg-white"
                placeholder="اكتب عبارة الشهادة، كل سطر يظهر في سطر مستقل."
              />
            </div>

            {note && (
              <p role="status" className="text-[11px] font-semibold text-[#0F5C4D]">
                {note}
              </p>
            )}

            <button
              type="button"
              onClick={() => {
                setNote('');
                setStudioOpen(true);
              }}
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-sm font-extrabold rounded-xl transition-colors"
            >
              <Sparkles className="w-4 h-4" />
              <span>افتح الاستوديو — صمّم شهادتك</span>
            </button>
            <p className="text-[10.5px] text-[#8E8B82] text-center">
              داخل الاستوديو: الشهادة كبيرة فوق، والتحكم تحت — تصميم، خط، حجم، ألوان.
            </p>
          </div>
        </>
      )}

      {openDesign && (
        <div
          className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-3"
          role="dialog"
          aria-modal="true"
          aria-label={`معاينة ${openDesign.label}`}
        >
          <div className="bg-white rounded-2xl max-w-4xl w-full max-h-[92vh] overflow-auto">
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[#E5E3DC] sticky top-0 bg-white">
              <span className="text-sm font-extrabold text-[#141413]">
                معاينة: {openDesign.label}
              </span>
              <button
                type="button"
                onClick={() => setOpenDesignId('')}
                className="px-3 py-1.5 bg-[#F2EFE9] hover:bg-[#E7E2D8] text-[#141413] text-xs font-semibold rounded-lg transition-colors"
              >
                إغلاق
              </button>
            </div>
            <div className="p-3 sm:p-4 space-y-3">
              <CertificateCanvas
                design={openDesign}
                data={data}
                scale={1}
                className="w-full h-auto block border border-[#E5E3DC] rounded-lg"
              />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-[#8E8B82]">هكذا ستظهر الشهادة عند الطباعة (A4 عرضي).</span>
                <button
                  type="button"
                  onClick={() => void download(openDesign)}
                  disabled={busyId === openDesign.id}
                  className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-semibold rounded-lg transition-colors disabled:opacity-60"
                >
                  {busyId === openDesign.id ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  <span>تحميل PNG</span>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}
