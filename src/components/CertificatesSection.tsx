import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Download, Loader2, Sparkles } from 'lucide-react';
import {
  CERT_DESIGNS,
  CERT_H,
  CERT_W,
  drawCertificate,
  ensureCertFonts,
  type CertData,
  type CertDesign,
} from '../lib/certificateDesigns';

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

function CertificateCanvas({
  design,
  data,
  className,
}: {
  design: CertDesign;
  data: CertData;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useEffect(() => {
    let cancelled = false;
    const paint = () => {
      const canvas = ref.current;
      if (!canvas || cancelled) return;
      const scale = 0.5;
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
  }, [design, data]);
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
  const [busyId, setBusyId] = useState<string>('');
  const [note, setNote] = useState<string>('');

  const occasion = useMemo(
    () => OCCASIONS.find((o) => o.id === occasionId) || OCCASIONS[0],
    [occasionId]
  );

  const data: CertData = useMemo(
    () => ({
      eyebrow: 'شهادة',
      title: occasion.title,
      sub: 'CERTIFICATE OF APPRECIATION',
      lead: occasion.lead,
      studentName: studentName.trim(),
      lines: occasion.lines(percent.trim()),
      dateLabel: 'التاريخ',
      dateText: dateText.trim(),
      signatureLabel: 'التوقيع',
    }),
    [occasion, studentName, dateText, percent]
  );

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
              اكتب بيانات الطالب، ثم اختر التصميم الذي يعجبك وحمّل الشهادة جاهزة للطباعة.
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
              onChange={(e) => setOccasionId(e.target.value)}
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

        {note && (
          <p role="status" className="text-[11px] sm:text-xs font-semibold text-[#0F5C4D]">
            {note}
          </p>
        )}
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 sm:gap-4">
        {CERT_DESIGNS.map((design) => (
          <div
            key={design.id}
            className="bg-white border border-[#E5E3DC] rounded-xl overflow-hidden min-w-0"
          >
            <CertificateCanvas design={design} data={data} className="w-full h-auto block bg-[#FAF9F6]" />
            <div className="flex items-center justify-between gap-2 px-3 py-2.5 border-t border-[#E5E3DC]">
              <span className="text-xs font-bold text-[#141413] truncate">{design.label}</span>
              <button
                type="button"
                onClick={() => void download(design)}
                disabled={busyId === design.id}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-[11px] font-semibold rounded-lg transition-colors disabled:opacity-60 whitespace-nowrap"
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
        ))}
      </div>

      <p className="text-[11px] text-[#8E8B82] leading-relaxed text-center">
        الصور تُحمّل بدقة عالية (A4 عرضي) وجاهزة للطباعة أو الإرسال.
      </p>
    </section>
  );
}
