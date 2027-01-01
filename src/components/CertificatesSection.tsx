import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Eye, Loader2, Sparkles } from 'lucide-react';
import {
  CERT_DESIGNS,
  CERT_FONT_OPTIONS,
  CERT_H,
  CERT_W,
  DEFAULT_TYPOGRAPHY,
  drawCertificate,
  ensureCertFonts,
  type CertData,
  type CertDesign,
  type CertPart,
  type CertTypography,
} from '../lib/certificateDesigns';

const TYPO_ROWS: Array<{ part: CertPart; label: string; min: number; max: number }> = [
  { part: 'title', label: 'العنوان', min: 60, max: 150 },
  { part: 'name', label: 'اسم الطالب', min: 40, max: 120 },
  { part: 'body', label: 'المحتوى', min: 18, max: 52 },
  { part: 'signature', label: 'التوقيع', min: 20, max: 70 },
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
  const [typographyOpen, setTypographyOpen] = useState(false);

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
    };
  }, [boldLine, dateText, occasion, signerName, studentName, typo, wording]);

  const openDesign = useMemo(
    () => CERT_DESIGNS.find((d) => d.id === openDesignId) || null,
    [openDesignId]
  );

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
      if (!previewed[design.id]) {
        showPreview(design);
        setNote('اعرض الشهادة أولاً، وبعدها يشتغل زر التحميل.');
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
    [data, previewed, showPreview, studentName]
  );

  return (
    <section className="max-w-6xl mx-auto px-3 sm:px-6 pb-10 space-y-4">
      <div className="bg-white border border-[#E5E3DC] rounded-2xl p-4 sm:p-6 space-y-4">
        <div className="flex items-start gap-2.5">
          <div className="w-9 h-9 rounded-full bg-[#F2EFE9] text-[#0F5C4D] flex items-center justify-center shrink-0">
            <Sparkles className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-base sm:text-lg font-extrabold text-[#141413]">شهادات تقدير</h2>
            <p className="text-[11px] sm:text-xs text-[#5C5A54] leading-relaxed mt-0.5">
              اكتب بيانات الطالب، اختر المناسبة وعدّل النص إن رغبت، ثم اعرض الشهادة وحمّلها.
            </p>
          </div>
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
          <label className="block">
            <span className="block text-xs font-semibold text-[#141413] mb-1">اسم الطالب</span>
            <input
              type="text"
              value={studentName}
              onChange={(e) => setStudentName(e.target.value.slice(0, 60))}
              placeholder="مثال: محمد عبدالله"
              className="w-full px-3 py-2 bg-white border border-[#E5E3DC] rounded-lg text-sm focus:outline-none focus:border-[#0F5C4D]"
            />
          </label>

          <label className="block">
            <span className="block text-xs font-semibold text-[#141413] mb-1">مناسبة الشهادة</span>
            <select
              value={occasionId}
              onChange={(e) => {
                setOccasionId(e.target.value);
                setCustomText('');
              }}
              className="w-full px-3 py-2 bg-white border border-[#E5E3DC] rounded-lg text-sm focus:outline-none focus:border-[#0F5C4D]"
            >
              {OCCASIONS.map((o) => (
                <option key={o.id} value={o.id}>
                  {o.label}
                </option>
              ))}
            </select>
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
                className="w-full px-3 py-2 bg-white border border-[#E5E3DC] rounded-lg text-sm focus:outline-none focus:border-[#0F5C4D]"
              />
            </label>
          )}

          <label className="block">
            <span className="block text-xs font-semibold text-[#141413] mb-1">
              اسم الموقّع (اختياري)
            </span>
            <input
              type="text"
              value={signerName}
              onChange={(e) => setSignerName(e.target.value.slice(0, 60))}
              placeholder="مثال: أ. محمد العتيبي"
              className="w-full px-3 py-2 bg-white border border-[#E5E3DC] rounded-lg text-sm focus:outline-none focus:border-[#0F5C4D]"
            />
          </label>

          <label className="block">
            <span className="block text-xs font-semibold text-[#141413] mb-1">التاريخ</span>
            <input
              type="text"
              value={dateText}
              onChange={(e) => setDateText(e.target.value.slice(0, 40))}
              placeholder="١٤٤٨/٠٧/١٢ هـ"
              className="w-full px-3 py-2 bg-white border border-[#E5E3DC] rounded-lg text-sm focus:outline-none focus:border-[#0F5C4D]"
            />
          </label>
        </div>

        <div className="space-y-1.5">
          <div className="flex items-center justify-between gap-2">
            <span className="block text-xs font-semibold text-[#141413]">
              نص الشهادة (قابل للتعديل)
            </span>
            {customText.trim() && (
              <button
                type="button"
                onClick={() => setCustomText('')}
                className="text-[11px] font-semibold text-[#0F5C4D] hover:underline"
              >
                استعادة نص المناسبة
              </button>
            )}
          </div>
          <textarea
            value={wording}
            onChange={(e) => setCustomText(e.target.value.slice(0, MAX_LINES * (MAX_LINE_CHARS + 1)))}
            rows={4}
            className="w-full px-3 py-2 bg-white border border-[#E5E3DC] rounded-lg text-sm leading-7 focus:outline-none focus:border-[#0F5C4D]"
            placeholder="اكتب عبارة الشهادة، كل سطر يظهر في سطر مستقل."
          />
          <p className="text-[11px] text-[#8E8B82]">
            حتى {MAX_LINES} أسطر. السطر المميّز في المناسبة يبقى غامقاً إذا لم تغيّره.
          </p>
        </div>

        <div className="border border-[#E5E3DC] rounded-xl">
          <button
            type="button"
            onClick={() => setTypographyOpen((v) => !v)}
            className="w-full flex items-center justify-between gap-2 px-3 py-2.5 text-xs font-bold text-[#141413]"
          >
            <span>تنسيق الخطوط (نوع الخط وحجمه لكل جزء)</span>
            <span className="text-[#8E8B82]">{typographyOpen ? 'إخفاء' : 'تعديل'}</span>
          </button>
          {typographyOpen && (
            <div className="px-3 pb-3 space-y-2">
              {TYPO_ROWS.map((row) => (
                <div key={row.part} className="grid grid-cols-1 sm:grid-cols-3 gap-2 items-end">
                  <span className="text-[11px] font-semibold text-[#5C5A54]">{row.label}</span>
                  <select
                    value={typo[row.part].family}
                    onChange={(e) => updateTypo(row.part, { family: e.target.value })}
                    className="w-full px-2 py-1.5 bg-white border border-[#E5E3DC] rounded-lg text-xs focus:outline-none focus:border-[#0F5C4D]"
                  >
                    {CERT_FONT_OPTIONS.map((f) => (
                      <option key={f.id} value={f.stack}>
                        {f.label}
                      </option>
                    ))}
                  </select>
                  <div className="flex items-center gap-2">
                    <input
                      type="range"
                      min={row.min}
                      max={row.max}
                      value={typo[row.part].size}
                      onChange={(e) => updateTypo(row.part, { size: Number(e.target.value) })}
                      className="w-full accent-[#0F5C4D]"
                      aria-label={`حجم خط ${row.label}`}
                    />
                    <span className="text-[11px] font-bold text-[#141413] w-8 text-center">
                      {typo[row.part].size}
                    </span>
                  </div>
                </div>
              ))}
              <button
                type="button"
                onClick={() => setTypo(DEFAULT_TYPOGRAPHY)}
                className="text-[11px] font-semibold text-[#0F5C4D] hover:underline"
              >
                استعادة المقاسات الافتراضية
              </button>
            </div>
          )}
        </div>

        {note && (
          <p role="status" className="text-[11px] sm:text-xs font-semibold text-[#0F5C4D]">
            {note}
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
        {CERT_DESIGNS.map((design) => {
          const canDownload = Boolean(previewed[design.id]);
          return (
            <div
              key={design.id}
              className="bg-white border border-[#E5E3DC] rounded-xl overflow-hidden min-w-0"
              style={{ minWidth: 0 }}
            >
              <CertificateCanvas design={design} data={data} className="w-full h-auto block bg-[#FAF9F6]" />
              <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-t border-[#E5E3DC]">
                <span className="text-xs font-bold text-[#141413] truncate">{design.label}</span>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => showPreview(design)}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#F2EFE9] hover:bg-[#E7E2D8] text-[#141413] text-[11px] font-semibold rounded-lg transition-colors whitespace-nowrap"
                  >
                    <Eye className="w-3.5 h-3.5" />
                    <span>معاينة</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => void download(design)}
                    disabled={!canDownload || busyId === design.id}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-[11px] font-semibold rounded-lg transition-colors disabled:opacity-40 disabled:cursor-not-allowed whitespace-nowrap"
                  >
                    {busyId === design.id ? (
                      <Loader2 className="w-3.5 h-3.5 animate-spin" />
                    ) : (
                      <Download className="w-3.5 h-3.5" />
                    )}
                    <span>تحميل</span>
                  </button>
                </div>
              </div>
            </div>
          );
        })}
      </div>

      <p className="text-[11px] text-[#8E8B82] leading-relaxed text-center">
        اعرض الشهادة أولاً، وبعدها يشتغل زر التحميل. الصور تُحمّل بدقة عالية (A4 عرضي) وجاهزة للطباعة.
      </p>

      {openDesign && (
        <div className="fixed inset-0 z-50 bg-black/60 flex items-center justify-center p-3 sm:p-6">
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
              <CertificateCanvas design={openDesign} data={data} scale={1} className="w-full h-auto block border border-[#E5E3DC] rounded-lg" />
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-[#8E8B82]">
                  هكذا ستظهر الشهادة عند الطباعة (A4 عرضي).
                </span>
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
