import { memo, useCallback, useDeferredValue, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowRight, Check, ChevronDown, Download, ImagePlus, LayoutGrid, Link2, Loader2, Palette, Sparkles, Type, X } from 'lucide-react';
import { Image as ImageIcon } from 'lucide-react';
import {
  CERT_DESIGNS,
  CERT_FONT_OPTIONS,
  CERT_THEMES,
  CERT_H,
  CERT_W,
  DEFAULT_TYPOGRAPHY,
  drawCertificate,
  ensureCertFonts,
  preloadCertImage,
  type CertData,
  type CertImage,
  type CertDesign,
  type CertPart,
  type CertTheme,
  type CertTypography,
} from '../lib/certificateDesigns';

const TYPO_ROWS: Array<{
  part: CertPart;
  label: string;
  short: string;
  sample: string;
  min: number;
  max: number;
}> = [
  { part: 'title', label: 'العنوان', short: 'العنوان', sample: 'شهادة تفوّق', min: 60, max: 150 },
  { part: 'name', label: 'اسم الطالب', short: 'الاسم', sample: 'محمد عبدالله العتيبي', min: 40, max: 120 },
  { part: 'body', label: 'المحتوى', short: 'النص', sample: 'بمناسبة تفوّقه الدراسي', min: 18, max: 52 },
  { part: 'signature', label: 'التوقيع', short: 'التوقيع', sample: 'أ. محمد العتيبي', min: 20, max: 70 },
];

type StudioTab = 'design' | 'color' | 'font' | 'images';

/** The studio shows one panel at a time, so the page stays readable on a phone. */
const STUDIO_TABS: Array<{ id: StudioTab; label: string }> = [
  { id: 'design', label: 'التصميم' },
  { id: 'color', label: 'اللون' },
  { id: 'font', label: 'الخط' },
  { id: 'images', label: 'الصور' },
];

/** Where the studio keeps the issuer's work on this device. */
const CERT_STUDIO_STORAGE_KEY = 'osama_cert_studio_v1';

interface SavedCertStudio {
  studentName: string;
  occasionId: string;
  dateText: string;
  percent: string;
  signerName: string;
  subject: string;
  grade: string;
  gradeMax: string;
  customText: string;
  typo: CertTypography;
  themeId: string;
  designId: string;
  pictures: Record<ImageSlot, CertImage | null>;
}

interface OccasionLinesContext {
  percent: string;
  subject: string;
  grade: string;
  gradeMax: string;
}

interface OccasionPreset {
  id: string;
  label: string;
  title: string;
  lead: string;
  usesPercent?: boolean;
  /** Only the «تفوق في مادة» wording carries a subject and a grade line. */
  usesSubjectGrade?: boolean;
  /** The title can name the subject too: «شهادة تفوّق في مادة لغتي». */
  titleFor?: (subject: string) => string;
  lines: (ctx: OccasionLinesContext) => Array<{ text: string; bold?: boolean }>;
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
    lines: ({ percent }) => [
      { text: 'بمناسبة تفوّقه الدراسي وحصوله على نسبة' },
      { text: `${percent || '—'}٪`, bold: true },
      { text: 'مع تمنياتنا له بمستقبل مشرق.' },
    ],
  },
  {
    id: 'subject-excellence',
    label: 'بمناسبة التفوق في مادة',
    title: 'شهادة تفوّق في مادة',
    lead: 'تُمنح هذه الشهادة بكل فخر للطالب',
    usesSubjectGrade: true,
    titleFor: (subject) =>
      subject ? `شهادة تفوّق في مادة ${subject}` : 'شهادة تفوّق في مادة',
    lines: ({ subject, grade, gradeMax }) => {
      const gradeText = grade ? `درجة ${grade}${gradeMax ? ` من ${gradeMax}` : ''}` : '';
      const middle = gradeText && subject
        ? `وتحصيله على ${gradeText} في مادة ${subject}`
        : gradeText
        ? `وتحصيله على ${gradeText}`
        : subject
        ? `وتحصيله المتميز في مادة ${subject}`
        : 'وتحصيله درجة تدل على جده واجتهاده';
      return [
        { text: 'بمناسبة تفوّقه الدراسي،' },
        { text: middle, bold: true },
        { text: 'مع تمنياتنا له بمزيد من التقدم.' },
      ];
    },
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

type ImageSlot = 'student' | 'signature';

/** Where each picture lands the first time it is uploaded. */
const PICTURE_PRESETS: Record<ImageSlot, { w: number; x: number; y: number; anchor: 'top' | 'bottom' }> = {
  student: { w: 0.12, x: 0.055, y: 0.17, anchor: 'top' },
  signature: { w: 0.14, x: 0.06, y: 0.885, anchor: 'bottom' },
};

/** The one input look used by every field on the data card, so it reads as editable. */
const FIELD_CLASS =
  'w-full px-3 py-2.5 bg-white border border-[#D9D5C8] rounded-xl text-sm placeholder:font-normal placeholder:text-[#B3AFA5] shadow-[inset_0_1px_2px_rgba(20,20,19,0.06)] focus:outline-none focus:border-[#0F5C4D] focus:ring-2 focus:ring-[#0F5C4D]/15';

/** Same look as FIELD_CLASS, but it shares a row instead of taking the full width. */
const FIELD_INLINE_CLASS =
  'min-w-0 px-2 py-2.5 bg-white border border-[#D9D5C8] rounded-xl text-sm text-center placeholder:font-normal placeholder:text-[#B3AFA5] shadow-[inset_0_1px_2px_rgba(20,20,19,0.06)] focus:outline-none focus:border-[#0F5C4D] focus:ring-2 focus:ring-[#0F5C4D]/15';

const MAX_LINES = 4;
const MAX_LINE_CHARS = 90;

/** Sample text for the design strip, so thumbnails never repaint while typing. */
const THUMB_DATA: CertData = {
  eyebrow: 'شهادة',
  title: 'شهادة تفوّق',
  sub: 'CERTIFICATE OF APPRECIATION',
  lead: 'تُمنح هذه الشهادة للطالب',
  studentName: 'اسم الطالب',
  lines: [
    { text: 'بمناسبة تفوّقه الدراسي' },
    { text: 'والحمد لله على توفيقه', bold: true },
    { text: 'مع أطيب التمنيات بالتوفيق.' },
  ],
  dateLabel: 'التاريخ',
  dateText: '١٤٤٨/٧/٢٣هـ',
  signatureLabel: 'التوقيع',
  signatureName: '',
};

const THUMB_SCALE = 0.1;
const HERO_SCALE = 0.6;

/** Coalesces paints to one per frame so a fast typist never queues a redraw per key. */
function useCanvasPaint(
  ref: React.RefObject<HTMLCanvasElement | null>,
  scale: number,
  paint: (ctx: CanvasRenderingContext2D) => void,
  deps: unknown[]
) {
  useEffect(() => {
    const canvas = ref.current;
    if (!canvas) return;
    canvas.width = Math.round(CERT_W * scale);
    canvas.height = Math.round(CERT_H * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    let frame = 0;
    const run = () => {
      frame = 0;
      const node = ref.current;
      if (!node) return;
      const live = node.getContext('2d');
      if (!live) return;
      paint(live);
    };
    frame = window.requestAnimationFrame(run);
    return () => {
      if (frame) window.cancelAnimationFrame(frame);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps);
}

const HeroCanvas = memo(function HeroCanvas({
  design,
  data,
  scale = HERO_SCALE,
  className,
}: {
  design: CertDesign;
  data: CertData;
  scale?: number;
  className?: string;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useCanvasPaint(ref, scale, (ctx) => drawCertificate(ctx, design, CERT_W, CERT_H, data, scale), [
    design,
    data,
    scale,
  ]);
  return (
    <canvas
      ref={ref}
      className={className}
      style={{ width: '100%', height: 'auto', display: 'block', aspectRatio: `${CERT_W} / ${CERT_H}` }}
      aria-label={`معاينة تصميم ${design.label}`}
    />
  );
});

/** A design thumbnail: paints once per design/theme at 10% scale, never on typing. */
const ThumbCanvas = memo(function ThumbCanvas({
  design,
  theme,
}: {
  design: CertDesign;
  theme: CertTheme;
}) {
  const ref = useRef<HTMLCanvasElement | null>(null);
  useCanvasPaint(
    ref,
    THUMB_SCALE,
    (ctx) => drawCertificate(ctx, design, CERT_W, CERT_H, { ...THUMB_DATA, theme }, THUMB_SCALE),
    [design, theme]
  );
  return (
    <canvas
      ref={ref}
      className="w-full h-auto block bg-[#FAF9F6]"
      style={{ aspectRatio: `${CERT_W} / ${CERT_H}` }}
      aria-hidden="true"
    />
  );
});

export function CertificatesSection({
  onStudioChange,
  onRequestExit,
}: {
  /** Tells the page whether the design studio is open, so it can clear the header. */
  onStudioChange?: (open: boolean) => void;
  /** Called when the phone's back button leaves the certificates section. */
  onRequestExit?: () => void;
} = {}) {
  const [studentName, setStudentName] = useState('');
  const [occasionId, setOccasionId] = useState<string>(OCCASIONS[0].id);
  /** The wording list is our own panel: the browser's dark native menu fights the store colours. */
  const [occasionOpen, setOccasionOpen] = useState(false);
  const occasionRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!occasionOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (occasionRef.current && !occasionRef.current.contains(e.target as Node)) {
        setOccasionOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOccasionOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [occasionOpen]);
  const [dateText, setDateText] = useState<string>(() => todayHijri());
  const [percent, setPercent] = useState<string>('٩٨');
  // Optional subject and grade: «في مادة العلوم، بدرجة ٩٥ من ١٠٠».
  const [subject, setSubject] = useState<string>('');
  const [grade, setGrade] = useState<string>('');
  const [gradeMax, setGradeMax] = useState<string>('١٠٠');
  const [signerName, setSignerName] = useState<string>('');
  const [typo, setTypo] = useState<CertTypography>(DEFAULT_TYPOGRAPHY);
  const [studioOpen, setStudioOpen] = useState(false);
  const [openTool, setOpenTool] = useState<StudioTab | null>('design');
  const [studioDesignId, setStudioDesignId] = useState<string>(CERT_DESIGNS[0].id);
  const [heroDesignId, setHeroDesignId] = useState<string>(CERT_DESIGNS[0].id);
  const [theme, setTheme] = useState<CertTheme>(CERT_THEMES[0]);
  const [typoPart, setTypoPart] = useState<CertPart>('title');
  const [fontTick, setFontTick] = useState(0);
  const [pictures, setPictures] = useState<Record<ImageSlot, CertImage | null>>({
    student: null,
    signature: null,
  });
  const aspects = useRef<Record<ImageSlot, number>>({ student: 1, signature: 1 });
  const fileRefs = useRef<Record<ImageSlot, HTMLInputElement | null>>({
    student: null,
    signature: null,
  });

  /** The small top button copies this section's own link, so it can be shared as-is. */
  const [linkCopied, setLinkCopied] = useState(false);
  const copyLinkTimer = useRef<number | null>(null);

  const copySectionLink = useCallback(async () => {
    if (typeof window === 'undefined') return;
    const url = `${window.location.origin}${window.location.pathname}?section=certificates`;
    try {
      await navigator.clipboard.writeText(url);
    } catch {
      const area = document.createElement('textarea');
      area.value = url;
      area.setAttribute('readonly', '');
      area.style.position = 'fixed';
      area.style.opacity = '0';
      document.body.appendChild(area);
      area.select();
      try {
        document.execCommand('copy');
      } catch {
        // The button still reports the state; the link is on the page either way.
      }
      document.body.removeChild(area);
    }
    setLinkCopied(true);
    if (copyLinkTimer.current) window.clearTimeout(copyLinkTimer.current);
    copyLinkTimer.current = window.setTimeout(() => setLinkCopied(false), 2400);
  }, []);

  useEffect(
    () => () => {
      if (copyLinkTimer.current) window.clearTimeout(copyLinkTimer.current);
    },
    []
  );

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

  const presetLines = useMemo(
    () =>
      occasion.lines({
        percent: toArabicDigits(percent.trim()),
        subject: toArabicDigits(subject.trim()),
        grade: toArabicDigits(grade.trim()),
        gradeMax: toArabicDigits(gradeMax.trim()),
      }),
    [occasion, percent, subject, grade, gradeMax]
  );
  const presetText = useMemo(() => presetLines.map((l) => l.text).join('\n'), [presetLines]);
  const boldLine = useMemo(() => (presetLines.find((l) => l.bold)?.text || '').trim(), [presetLines]);

  const wording = customText.trim() ? customText : presetText;


  const data: CertData = useMemo(() => {
    const subjectText = toArabicDigits(subject.trim());
    const titleText = occasion.titleFor ? occasion.titleFor(subjectText) : occasion.title;
    const lines = wording
      .split('\n')
      .map((line) => line.trim())
      .filter(Boolean)
      .slice(0, MAX_LINES)
      .map((line) => ({ text: line.slice(0, MAX_LINE_CHARS), bold: line === boldLine }));
    return {
      eyebrow: 'شهادة',
      title: titleText,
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
      image: pictures.signature || undefined,
      photo: pictures.student || undefined,
    };
  }, [boldLine, dateText, occasion, pictures, signerName, studentName, theme, typo, wording]);

  // The preview follows typing a beat behind, so the canvas never blocks the input.
  const previewData = useDeferredValue(data);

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
    setOpenTool('design');
    setStudioOpen(true);
  }, [openDesignId]);

  // Extra Arabic faces load the first time the studio opens, then repaint once.
  useEffect(() => {
    if (!studioOpen) return;
    let alive = true;
    void ensureCertFonts(true).then(() => {
      if (alive) setFontTick((v) => v + 1);
    });
    return () => {
      alive = false;
    };
  }, [studioOpen]);

  // The studio sits inside the page, not over it, so the page keeps scrolling:
  // locking the body here is what stopped a phone from reaching the rest of the
  // controls. Only tell the page it is open, so the header can step aside.
  useEffect(() => {
    onStudioChange?.(studioOpen);
  }, [onStudioChange, studioOpen]);

  useEffect(
    () => () => {
      onStudioChange?.(false);
    },
    [onStudioChange]
  );

  // Bring back the last saved certificate, so closing the page or leaving the
  // studio never loses the issuer's work.
  const restoredRef = useRef(false);
  useEffect(() => {
    if (restoredRef.current || typeof window === 'undefined') return;
    restoredRef.current = true;
    try {
      const raw = window.localStorage.getItem(CERT_STUDIO_STORAGE_KEY);
      if (!raw) return;
      const saved = JSON.parse(raw) as Partial<SavedCertStudio>;
      if (typeof saved.studentName === 'string') setStudentName(saved.studentName);
      if (typeof saved.occasionId === 'string' && OCCASIONS.some((o) => o.id === saved.occasionId)) {
        setOccasionId(saved.occasionId);
      }
      if (typeof saved.dateText === 'string' && saved.dateText) setDateText(saved.dateText);
      if (typeof saved.percent === 'string') setPercent(saved.percent);
      if (typeof saved.subject === 'string') setSubject(saved.subject);
      if (typeof saved.grade === 'string') setGrade(saved.grade);
      if (typeof saved.gradeMax === 'string') setGradeMax(saved.gradeMax);
      if (typeof saved.signerName === 'string') setSignerName(saved.signerName);
      if (typeof saved.customText === 'string') setCustomText(saved.customText);
      if (saved.typo) setTypo(saved.typo);
      if (saved.themeId) {
        const match = CERT_THEMES.find((theme) => theme.id === saved.themeId);
        if (match) setTheme(match);
      }
      if (saved.designId && CERT_DESIGNS.some((design) => design.id === saved.designId)) {
        setHeroDesignId(saved.designId);
        setStudioDesignId(saved.designId);
      }
      if (saved.pictures) {
        const next = {
          student: saved.pictures.student || null,
          signature: saved.pictures.signature || null,
        };
        setPictures(next);
        ([next.student, next.signature] as Array<CertImage | null>).forEach((picture) => {
          if (!picture?.src) return;
          void preloadCertImage(picture.src).then((size) => {
            if (size) setFontTick((value) => value + 1);
          });
        });
      }
    } catch {
      // A corrupt entry must never block the page.
    }
  }, []);

  const studioOpenRef = useRef(studioOpen);
  const persistRef = useRef<() => boolean>(() => true);
  const exitRef = useRef<(() => void) | undefined>(onRequestExit);
  useEffect(() => {
    studioOpenRef.current = studioOpen;
  }, [studioOpen]);
  useEffect(() => {
    exitRef.current = onRequestExit;
  }, [onRequestExit]);

  // The phone's back button stays inside the store: it leaves the studio (keeping
  // the work) or steps back to the notes, instead of dropping out of the app.
  useEffect(() => {
    if (typeof window === 'undefined') return;
    window.history.pushState({ ...(window.history.state || {}), certGuard: true }, '');
    const onPop = () => {
      if (studioOpenRef.current) {
        persistRef.current();
        setStudioOpen(false);
        return;
      }
      exitRef.current?.();
    };
    window.addEventListener('popstate', onPop);
    return () => window.removeEventListener('popstate', onPop);
  }, []);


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

  const pickPicture = useCallback(async (slot: ImageSlot, file: File) => {
    if (!file.type.startsWith('image/')) {
      setNote('الملف لازم يكون صورة (PNG أو JPG).');
      return;
    }
    const src = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(String(reader.result || ''));
      reader.onerror = () => reject(new Error('read'));
      reader.readAsDataURL(file);
    }).catch(() => '');
    if (!src) {
      setNote('تعذّر قراءة الصورة، جرّب صورة ثانية.');
      return;
    }
    const size = await preloadCertImage(src);
    if (!size) {
      setNote('تعذّر عرض الصورة، جرّب صورة PNG أو JPG.');
      return;
    }
    aspects.current[slot] = size.height / size.width;
    const preset = PICTURE_PRESETS[slot];
    const w = preset.w;
    const h = (w * CERT_W * aspects.current[slot]) / CERT_H;
    setPictures((prev) => ({
      ...prev,
      [slot]: {
        src,
        x: preset.x,
        y: preset.anchor === 'bottom' ? Math.max(0.04, preset.y - h) : preset.y,
        w,
        h,
        shape: 'rect',
      },
    }));
    setNote(
      slot === 'student'
        ? 'أُضيفت صورة الطالب في الزاوية العلوية. اسحبها على الشهادة لتحريكها.'
        : 'أُضيفت الصورة فوق مكان التوقيع. اسحبها على الشهادة لتحريكها.'
    );
  }, []);

  const sizeFor = useCallback((slot: ImageSlot, w: number, shape: 'circle' | 'rect') => {
    // A circular frame must be square on the page, so the height follows the width.
    const h = shape === 'circle' ? (w * CERT_W) / CERT_H : (w * CERT_W * aspects.current[slot]) / CERT_H;
    return { w, h };
  }, []);

  const resizePicture = useCallback(
    (slot: ImageSlot, widthFraction: number) => {
      setPictures((prev) => {
        const current = prev[slot];
        if (!current) return prev;
        const { w, h } = sizeFor(slot, widthFraction, current.shape || 'rect');
        return { ...prev, [slot]: { ...current, w, h, y: Math.min(1 - h, current.y) } };
      });
    },
    [sizeFor]
  );

  const setShape = useCallback(
    (slot: ImageSlot, shape: 'circle' | 'rect') => {
      setPictures((prev) => {
        const current = prev[slot];
        if (!current) return prev;
        const { h } = sizeFor(slot, current.w, shape);
        return { ...prev, [slot]: { ...current, shape, h, y: Math.min(1 - h, current.y) } };
      });
    },
    [sizeFor]
  );

  const previewRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{ x: number; y: number; slot: ImageSlot; w: number; h: number } | null>(null);
  /**
   * Dragging starts on the picture itself, not on the whole certificate, so a
   * finger anywhere else on the preview still scrolls the page normally.
   */
  const startDrag = useCallback((e: React.PointerEvent<HTMLDivElement>, slot: ImageSlot) => {
    const rect = previewRef.current?.getBoundingClientRect();
    if (!rect || !rect.width || !rect.height) return;
    dragRef.current = { x: e.clientX, y: e.clientY, slot, w: rect.width, h: rect.height };
    e.currentTarget.setPointerCapture(e.pointerId);
  }, []);
  const moveDrag = useCallback((e: React.PointerEvent<HTMLDivElement>) => {
    const from = dragRef.current;
    if (!from) return;
    const dx = (e.clientX - from.x) / from.w;
    const dy = (e.clientY - from.y) / from.h;
    dragRef.current = { ...from, x: e.clientX, y: e.clientY };
    setPictures((prev) => {
      const picture = prev[from.slot];
      if (!picture) return prev;
      return {
        ...prev,
        [from.slot]: {
          ...picture,
          x: Math.min(1 - picture.w, Math.max(0, picture.x + dx)),
          y: Math.min(1 - picture.h, Math.max(0, picture.y + dy)),
        },
      };
    });
  }, []);
  const endDrag = useCallback(() => {
    dragRef.current = null;
  }, []);

  /** Which settings panel is on screen; null means only the certificate. */
  const activePanel: StudioTab | null = openTool;

  const persistStudio = useCallback(() => {
    if (typeof window === 'undefined') return true;
    const payload: SavedCertStudio = {
      studentName,
      occasionId,
      dateText,
      percent,
      signerName,
      subject,
      grade,
      gradeMax,
      customText,
      typo,
      themeId: theme.id,
      designId: heroDesignId,
      pictures,
    };
    try {
      window.localStorage.setItem(CERT_STUDIO_STORAGE_KEY, JSON.stringify(payload));
      return true;
    } catch {
      // A full-size photo can fill the device storage: keep the text and settings.
      try {
        window.localStorage.setItem(
          CERT_STUDIO_STORAGE_KEY,
          JSON.stringify({ ...payload, pictures: { student: null, signature: null } })
        );
      } catch {
        // Ignore storage failures
      }
      return false;
    }
  }, [
    customText,
    dateText,
    heroDesignId,
    occasionId,
    percent,
    pictures,
    grade,
    gradeMax,
    signerName,
    studentName,
    subject,
    theme.id,
    typo,
  ]);

  const saveStudio = () => {
    const saved = persistStudio();
    setStudioOpen(false);
    setNote(
      saved
        ? 'تم حفظ البيانات على جهازك. تقدر ترجع وتعدّل في أي وقت.'
        : 'حُفظت البيانات بدون الصور (مساحة التخزين ممتلئة).'
    );
  };

  useEffect(() => {
    persistRef.current = persistStudio;
  }, [persistStudio]);

  /** Leaving the studio keeps the work, exactly like pressing save. */
  const closeStudioWithSave = useCallback(() => {
    persistStudio();
    setStudioOpen(false);
    setNote('تم حفظ التغييرات.');
  }, [persistStudio]);

  return (
    <section className="max-w-6xl mx-auto px-3 sm:px-6 pb-12 space-y-3">
      {studioOpen ? (
        // A full column: preview pinned at the top, the action bar at the bottom
        // of the screen, and one settings panel scrolling between them.
        <div className="flex flex-col gap-2 min-h-[calc(100dvh-6.5rem)]">
          {/* Studio top bar: back and save both keep the work */}
          <div className="flex items-center justify-between gap-1.5">
            <button
              type="button"
              onClick={closeStudioWithSave}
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
              className="inline-flex items-center gap-1 px-2.5 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-[11px] font-bold rounded-xl transition-colors shrink-0"
            >
              <Check className="w-3.5 h-3.5" />
              <span>حفظ</span>
            </button>
          </div>

          {/* The certificate stays in view while the settings change under it */}
          <div className="sticky top-0 z-30 rounded-2xl bg-[#F2EFE9]/70 px-2 pt-2 pb-2">
            <div className="mx-auto" style={{ width: 'min(100%, calc(46vh * 1.4147))' }}>
          <div
            ref={previewRef}
            className="relative rounded-2xl overflow-hidden border border-[#E5E3DC] bg-white shadow-[0_10px_30px_rgba(20,20,19,0.07)]"
          >
            <HeroCanvas key={`hero-${fontTick}`} design={heroDesign} data={previewData} className="w-full h-auto block" />
            {!pictures.student && (
              // A visible, tappable place for the student photo, so the slot is
              // obvious before a picture is chosen. It lives on the page only and
              // never reaches the downloaded image.
              <button
                type="button"
                onClick={() => fileRefs.current.student?.click()}
                aria-label="إضافة صورة الطالب — اضغط لاختيار صورة"
                className="absolute flex flex-col items-center justify-center gap-0.5 rounded-md border border-dashed border-[#D4AF37] bg-white/60 text-[#A8862A] hover:bg-[#D4AF37]/10"
                style={{
                  left: `${PICTURE_PRESETS.student.x * 100}%`,
                  top: `${PICTURE_PRESETS.student.y * 100}%`,
                  width: `${PICTURE_PRESETS.student.w * 100}%`,
                  height: `${((PICTURE_PRESETS.student.w * CERT_W * 1.25) / CERT_H) * 100}%`,
                }}
              >
                <ImagePlus className="w-3.5 h-3.5 shrink-0" />
                <span className="text-[7.5px] font-extrabold leading-none">صورة الطالب</span>
              </button>
            )}
            {(['student', 'signature'] as ImageSlot[]).map((slot) => {
              const picture = pictures[slot];
              if (!picture) return null;
              return (
                <div
                  key={slot}
                  role="button"
                  tabIndex={-1}
                  aria-label={`تحريك ${slot === 'student' ? 'صورة الطالب' : 'التوقيع'}`}
                  onPointerDown={(e) => startDrag(e, slot)}
                  onPointerMove={moveDrag}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  className={`absolute touch-none cursor-move border border-dashed ${
                    slot === 'student' ? 'border-[#D4AF37]' : 'border-[#0F5C4D]/70'
                  } ${picture.shape === 'circle' ? 'rounded-full' : 'rounded-md'}`}
                  style={{
                    left: `${picture.x * 100}%`,
                    top: `${picture.y * 100}%`,
                    width: `${picture.w * 100}%`,
                    height: `${picture.h * 100}%`,
                  }}
                />
              );
            })}
          </div>
            </div>
          </div>

          {activePanel === 'design' && (
            <div className="bg-white border border-[#E5E3DC] rounded-2xl p-2.5">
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
                    <ThumbCanvas design={design} theme={theme} />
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
            </div>
          )}

          {activePanel === 'color' && (
            <div className="bg-white border border-[#E5E3DC] rounded-2xl p-3 sm:p-4">
<div className="flex items-center justify-between gap-2">
              <p className="text-[11px] font-extrabold text-[#141413]">
                اللون
                <span className="text-[#8E8B82] font-bold"> · {theme.label}</span>
              </p>
              <div className="flex items-center gap-2">
                {CERT_THEMES.map((t) => {
                  const active = theme.id === t.id;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      onClick={() => setTheme(t)}
                      aria-label={t.label}
                      aria-pressed={active}
                      title={t.label}
                      className={`w-7 h-7 rounded-full border-2 transition-transform ${
                        active
                          ? 'border-[#141413] scale-110 shadow-[0_2px_8px_rgba(20,20,19,0.18)]'
                          : 'border-white shadow-[0_1px_4px_rgba(20,20,19,0.14)] hover:scale-105'
                      }`}
                      style={{ background: THEME_DOT[t.id] || '#0F5C4D' }}
                    />
                  );
                })}
              </div>
            </div>

            
            </div>
          )}

          {activePanel === 'font' && (
            <div className="bg-white border border-[#E5E3DC] rounded-2xl p-2.5 space-y-2">
              {/* الجزء المحدد */}
              <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-[#F2EFE9] border border-[#E5E3DC]">
                {TYPO_ROWS.map((row) => {
                  const active = typoPart === row.part;
                  return (
                    <button
                      key={row.part}
                      type="button"
                      onClick={() => setTypoPart(row.part)}
                      aria-pressed={active}
                      className={`py-1.5 rounded-lg text-[11px] font-extrabold transition-all ${
                        active
                          ? 'bg-[#0F5C4D] text-white shadow-[0_2px_6px_rgba(15,92,77,0.28)]'
                          : 'text-[#5C5A54] hover:text-[#141413]'
                      }`}
                    >
                      {row.short}
                    </button>
                  );
                })}
              </div>

              {/* الخطوط */}
              <div className="grid grid-cols-4 gap-1.5">
                {CERT_FONT_OPTIONS.map((font) => {
                  const active = typo[typoPart].family === font.stack;
                  return (
                    <button
                      key={font.id}
                      type="button"
                      onClick={() => updateTypo(typoPart, { family: font.stack })}
                      aria-pressed={active}
                      className={`relative rounded-xl border-2 py-2 text-center transition-all ${
                        active
                          ? 'border-[#0F5C4D] bg-[#0F5C4D]/[0.09] shadow-[0_2px_8px_rgba(15,92,77,0.18)]'
                          : 'border-[#E5E3DC] bg-white'
                      }`}
                    >
                      {active && (
                        <span className="absolute -top-1.5 -left-1.5 w-4 h-4 rounded-full bg-[#0F5C4D] text-white ring-2 ring-white inline-flex items-center justify-center">
                          <Check className="w-2.5 h-2.5" strokeWidth={3.5} />
                        </span>
                      )}
                      <span
                        className={`block text-[15px] leading-none ${active ? 'text-[#0F5C4D]' : 'text-[#141413]'}`}
                        style={{ fontFamily: font.stack }}
                      >
                        شهادة
                      </span>
                      <span
                        className={`block text-[9px] leading-none font-extrabold mt-1.5 ${
                          active ? 'text-[#0F5C4D]' : 'text-[#8E8B82]'
                        }`}
                      >
                        {font.label}
                      </span>
                    </button>
                  );
                })}
              </div>

              {/* الحجم */}
              {(() => {
                const row = TYPO_ROWS.find((r) => r.part === typoPart) || TYPO_ROWS[0];
                const size = typo[typoPart].size;
                return (
                  <div className="flex items-center gap-2 pt-0.5">
                    <span className="text-[10px] font-extrabold text-[#A8A49A] shrink-0">A</span>
                    <input
                      type="range"
                      min={row.min}
                      max={row.max}
                      step={2}
                      value={size}
                      onChange={(e) => updateTypo(typoPart, { size: Number(e.target.value) })}
                      aria-label={`حجم ${row.label}`}
                      className="flex-1 h-1.5 accent-[#0F5C4D] cursor-pointer"
                    />
                    <span className="text-[17px] font-extrabold text-[#8E8B82] shrink-0 leading-none">A</span>
                    <span className="w-9 text-center text-[11px] font-extrabold text-[#0F5C4D] font-mono-num bg-[#0F5C4D]/[0.07] rounded-lg py-0.5 shrink-0">
                      {size}
                    </span>
                  </div>
                );
              })()}
            </div>
          )}

          {activePanel === 'images' && (
            <div className="bg-white border border-[#E5E3DC] rounded-2xl p-3 sm:p-4">
              <p className="text-[10.5px] font-bold text-[#8E8B82] pb-2">
                أضف صورة الطالب أو التوقيع، ثم اسحبها على الشهادة لتحريكها.
              </p>
<div className="space-y-2 pt-2 border-t border-[#EFEDE6]">
                <div className="flex items-center justify-between gap-2">
                  <p className="text-[11px] font-extrabold text-[#141413]">
                    صور
                    <span className="hidden sm:inline text-[#8E8B82] font-bold"> · اسحبها على الشهادة لتحريكها</span>
                  </p>
                  <div className="flex items-center gap-1.5">
                    {(['student', 'signature'] as ImageSlot[]).map((slot) => {
                      const picture = pictures[slot];
                      const label = slot === 'student' ? 'الطالب' : 'التوقيع';
                      const longLabel = slot === 'student' ? 'صورة الطالب' : 'التوقيع';
                      return (
                        <span key={slot} className="inline-flex items-center gap-1">
                          <input
                            ref={(node) => {
                              fileRefs.current[slot] = node;
                            }}
                            type="file"
                            accept="image/png,image/jpeg,image/webp"
                            className="hidden"
                            onChange={(e) => {
                              const file = e.target.files?.[0];
                              e.target.value = '';
                              if (file) void pickPicture(slot, file);
                            }}
                          />
                          <button
                            type="button"
                            onClick={() => fileRefs.current[slot]?.click()}
                            aria-label={longLabel}
                            className={`inline-flex items-center gap-1 px-2 py-1.5 rounded-lg border text-[10.5px] font-bold whitespace-nowrap ${
                              picture
                                ? 'border-[#0F5C4D] bg-[#0F5C4D]/[0.07] text-[#0F5C4D]'
                                : 'border-[#E5E3DC] bg-white text-[#141413] hover:border-[#0F5C4D]/40'
                            }`}
                          >
                            <ImagePlus className="w-3.5 h-3.5" />
                            <span>{label}</span>
                          </button>
                          {picture && (
                            <button
                              type="button"
                              onClick={() => {
                                setPictures((prev) => ({ ...prev, [slot]: null }));
                                setNote('أُزيلت الصورة.');
                              }}
                              aria-label={`إزالة ${longLabel}`}
                              className="w-6 h-6 rounded-lg border border-[#E5E3DC] bg-white text-[#5C5A54] hover:text-[#7B1E2B] flex items-center justify-center"
                            >
                              <X className="w-3 h-3" />
                            </button>
                          )}
                        </span>
                      );
                    })}
                  </div>
                </div>

                {(['student', 'signature'] as ImageSlot[]).map((slot) => {
                  const picture = pictures[slot];
                  if (!picture) return null;
                  return (
                    <div key={slot} className="flex items-center gap-2">
                      <span className="text-[11px] font-bold text-[#5C5A54] shrink-0">
                        {slot === 'student' ? 'حجم صورة الطالب' : 'حجم التوقيع'}
                      </span>
                      <input
                        type="range"
                        min={6}
                        max={40}
                        step={1}
                        value={Math.round(picture.w * 100)}
                        onChange={(e) => resizePicture(slot, Number(e.target.value) / 100)}
                        aria-label={slot === 'student' ? 'حجم صورة الطالب' : 'حجم التوقيع'}
                        className="flex-1 h-1.5 accent-[#0F5C4D] cursor-pointer"
                      />
                      <span className="w-7 text-center text-[11px] font-extrabold text-[#0F5C4D] font-mono-num shrink-0">
                        {Math.round(picture.w * 100)}
                      </span>
                    </div>
                  );
                })}

                {pictures.student && (
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-[#5C5A54] shrink-0">شكل الصورة</span>
                    <div className="flex items-center gap-1">
                      {(
                        [
                          { id: 'circle', label: 'دائري' },
                          { id: 'rect', label: 'مستطيل' },
                        ] as Array<{ id: 'circle' | 'rect'; label: string }>
                      ).map((option) => {
                        const active = (pictures.student?.shape || 'rect') === option.id;
                        return (
                          <button
                            key={option.id}
                            type="button"
                            onClick={() => setShape('student', option.id)}
                            aria-pressed={active}
                            className={`px-2.5 py-1 rounded-lg border text-[10.5px] font-bold whitespace-nowrap ${
                              active
                                ? 'bg-[#0F5C4D] border-[#0F5C4D] text-white'
                                : 'bg-white border-[#E5E3DC] text-[#5C5A54] hover:border-[#0F5C4D]/40'
                            }`}
                          >
                            {option.label}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}

          {note && (
            <p role="status" className="text-[11px] font-semibold text-[#0F5C4D] px-1">
              {note}
            </p>
          )}

          <div className="mt-auto sticky bottom-0 z-30 -mx-3 sm:mx-0 border-t border-[#E5E3DC] bg-white/95 px-3 sm:px-0 pt-1.5 pb-2 backdrop-blur-[2px]">
            <div className="flex items-end gap-1">
              {STUDIO_TABS.map((tool) => {
                const active = openTool === tool.id;
                const Icon =
                  tool.id === 'design'
                    ? LayoutGrid
                    : tool.id === 'color'
                      ? Palette
                      : tool.id === 'font'
                        ? Type
                        : ImageIcon;
                return (
                  <button
                    key={tool.id}
                    type="button"
                    onClick={() => setOpenTool(active ? null : tool.id)}
                    aria-pressed={active}
                    className={`flex-1 inline-flex flex-col items-center gap-0.5 py-1 rounded-xl transition-colors ${
                      active ? 'bg-[#0F5C4D]/10 text-[#0F5C4D]' : 'text-[#5C5A54] hover:text-[#141413]'
                    }`}
                  >
                    <Icon className="w-4 h-4" />
                    <span className="text-[10px] font-bold">{tool.label}</span>
                  </button>
                );
              })}
              <button
                type="button"
                onClick={() => void download(heroDesign)}
                disabled={busyId === heroDesign.id}
                className="inline-flex items-center gap-1 px-2.5 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-[11px] font-bold rounded-xl transition-colors disabled:opacity-50 shrink-0"
              >
                {busyId === heroDesign.id ? (
                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                ) : (
                  <Download className="w-3.5 h-3.5" />
                )}
                <span>تحميل</span>
              </button>
            </div>
          </div>
        </div>
      ) : (
        <>
          {/* A small, quiet way to share the section's own link */}
          <div className="flex justify-end px-0.5">
            <button
              type="button"
              onClick={() => void copySectionLink()}
              aria-label="نسخ رابط قسم الشهادات"
              title="نسخ رابط قسم الشهادات"
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl border text-[10.5px] font-bold transition-colors ${
                linkCopied
                  ? 'bg-[#0F5C4D] border-[#0F5C4D] text-white'
                  : 'bg-white border-[#E5E3DC] text-[#0F5C4D] hover:bg-[#F7F5EF]'
              }`}
            >
              {linkCopied ? <Check className="w-3 h-3" /> : <Link2 className="w-3 h-3" />}
              <span>{linkCopied ? 'تم نسخ الرابط' : 'نسخ الرابط'}</span>
            </button>
          </div>

          {/* Step 1 — the small, clear data card */}
          <div className="rounded-2xl overflow-hidden border border-[#E5E3DC] bg-white">
            <HeroCanvas design={heroDesign} data={previewData} className="w-full h-auto block" />
          </div>

          {/* Ten designs as small tiles right under the certificate */}
          <div className="bg-white border border-[#E5E3DC] rounded-2xl p-2.5">
            <div className="flex items-center justify-between gap-2 px-0.5 pb-1.5">
              <span className="text-[11px] font-extrabold text-[#141413]">
                التصاميم — {CERT_DESIGNS.length} أشكال
              </span>
              <span className="text-[10px] font-bold text-[#8E8B82]">اضغط للاختيار</span>
            </div>
            <div
              dir="rtl"
              className="flex gap-1.5 overflow-x-auto pb-1 scroll-smooth [scrollbar-width:none] [-ms-overflow-style:none] [&::-webkit-scrollbar]:hidden"
            >
              {CERT_DESIGNS.map((design) => {
                const active = design.id === heroDesignId;
                return (
                  <button
                    key={design.id}
                    type="button"
                    onClick={() => setHeroDesignId(design.id)}
                    aria-label={`اختيار تصميم ${design.label}`}
                    aria-pressed={active}
                    className={`shrink-0 w-[64px] rounded-lg overflow-hidden border-2 bg-white transition-colors ${
                      active
                        ? 'border-[#0F5C4D] shadow-[0_4px_10px_rgba(15,92,77,0.16)]'
                        : 'border-[#E5E3DC] hover:border-[#0F5C4D]/40'
                    }`}
                  >
                    <ThumbCanvas design={design} theme={theme} />
                  </button>
                );
              })}
            </div>
          </div>

          <div className="bg-white border border-[#E5E3DC] rounded-2xl p-3.5 sm:p-5 space-y-3">
            <div className="flex items-center gap-2">
              <span className="w-1.5 h-1.5 rounded-full bg-[#D4AF37]" />
              <h2 className="text-sm font-extrabold text-[#141413]">بيانات الشهادة</h2>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <label className="block">
                <span className="block text-[11px] font-semibold text-[#141413] mb-1">اسم الطالب</span>
                <input
                  type="text"
                  value={studentName}
                  onChange={(e) => setStudentName(e.target.value.slice(0, 60))}
                  placeholder="محمد عبدالله"
                  className={FIELD_CLASS + ' font-bold'}
                />
              </label>

              <label className="block">
                <span className="block text-[11px] font-semibold text-[#141413] mb-1">اسم كاتب الشهادة</span>
                <input
                  type="text"
                  value={signerName}
                  onChange={(e) => setSignerName(e.target.value.slice(0, 60))}
                  placeholder="أ. أسامة إبراهيم"
                  className={FIELD_CLASS}
                />
              </label>
            </div>

            <div className="relative" ref={occasionRef}>
              <span className="block text-xs font-semibold text-[#141413] mb-1">مضمون الشهادة</span>
              <button
                type="button"
                id="cert-content-trigger"
                aria-haspopup="listbox"
                aria-expanded={occasionOpen}
                aria-label="مضمون الشهادة"
                onClick={() => setOccasionOpen((prev) => !prev)}
                className="w-full flex items-center justify-between gap-2 px-3.5 py-2.5 bg-white border border-[#D9D5C8] rounded-xl text-sm font-bold text-[#141413] text-right shadow-[inset_0_1px_2px_rgba(20,20,19,0.06)] focus:outline-none focus:border-[#0F5C4D] focus:ring-2 focus:ring-[#0F5C4D]/15"
              >
                <span className="block truncate">{occasion.label}</span>
                <ChevronDown
                  className={`w-4 h-4 shrink-0 transition-transform duration-150 ${
                    occasionOpen ? 'rotate-180 text-[#0F5C4D]' : 'text-[#8E8B82]'
                  }`}
                />
              </button>

              {occasionOpen && (
                <div
                  role="listbox"
                  aria-label="مضمون الشهادة"
                  className="absolute inset-x-0 top-full mt-1.5 z-50 bg-white border border-[#E5E3DC] rounded-2xl shadow-[0_18px_44px_rgba(20,20,19,0.18)] overflow-hidden"
                >
                  <div className="h-1 bg-gradient-to-l from-[#D4AF37]/0 via-[#D4AF37]/70 to-[#D4AF37]/0" />
                  <div className="relative">
                    <div className="max-h-[18rem] overflow-y-auto overscroll-contain p-1.5 space-y-0.5">
                    {OCCASIONS.map((o) => {
                      const isSelected = o.id === occasionId;
                      return (
                        <button
                          key={o.id}
                          type="button"
                          role="option"
                          aria-selected={isSelected}
                          data-occasion-id={o.id}
                          onClick={() => {
                            setOccasionId(o.id);
                            setCustomText('');
                            setOccasionOpen(false);
                          }}
                          className={`w-full flex items-center justify-between gap-2 px-3 py-2 rounded-xl text-right text-[13px] transition-colors ${
                            isSelected
                              ? 'bg-[#0F5C4D]/10 text-[#0F5C4D] font-bold'
                              : 'text-[#141413] font-semibold hover:bg-[#FAF9F6]'
                          }`}
                        >
                          <span className="flex items-center gap-2 min-w-0">
                            <span className="truncate">{o.label}</span>
                            {o.usesSubjectGrade && (
                              <span className="shrink-0 px-1.5 py-0.5 rounded-md bg-[#D4AF37]/15 text-[#5C5A54] text-[10px] font-bold">
                                مادة ودرجة
                              </span>
                            )}
                          </span>
                          {isSelected && <Check className="w-4 h-4 shrink-0" />}
                        </button>
                      );
                    })}
                    </div>
                    <div className="pointer-events-none absolute inset-x-0 bottom-0 h-7 rounded-b-2xl bg-gradient-to-t from-white to-white/0" />
                  </div>
                </div>
              )}
            </div>

            {occasion.usesPercent && (
              <label className="block">
                <span className="block text-xs font-semibold text-[#141413] mb-1">النسبة ٪</span>
                <input
                  type="text"
                  inputMode="numeric"
                  value={percent}
                  onChange={(e) => setPercent(toArabicDigits(e.target.value).slice(0, 6))}
                  placeholder="٩٨"
                  className="w-full px-3.5 py-2.5 bg-white border border-[#D9D5C8] rounded-xl text-sm shadow-[inset_0_1px_2px_rgba(20,20,19,0.06)] focus:outline-none focus:border-[#0F5C4D] focus:ring-2 focus:ring-[#0F5C4D]/15"
                />
              </label>
            )}

            {occasion.usesSubjectGrade && (
              <div className="grid grid-cols-2 gap-2.5">
                <label className="block">
                  <span className="block text-[11px] font-semibold text-[#141413] mb-1">المادة (اختياري)</span>
                  <input
                    type="text"
                    value={subject}
                    onChange={(e) => setSubject(e.target.value.slice(0, 40))}
                    placeholder="العلوم"
                    className={FIELD_CLASS}
                  />
                </label>

                <div className="block">
                  <span className="block text-[11px] font-semibold text-[#141413] mb-1">الدرجة (اختياري)</span>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="text"
                      inputMode="numeric"
                      value={grade}
                      onChange={(e) => setGrade(toArabicDigits(e.target.value).slice(0, 6))}
                    onFocus={(e) => e.currentTarget.select()}
                      placeholder="٩٥"
                      aria-label="الدرجة"
                      className={FIELD_INLINE_CLASS + ' flex-1'}
                    />
                    <span className="text-[11px] font-bold text-[#5C5A54] shrink-0">من</span>
                    <input
                      type="text"
                      inputMode="numeric"
                      value={gradeMax}
                      onChange={(e) => setGradeMax(toArabicDigits(e.target.value).slice(0, 6))}
                    onFocus={(e) => e.currentTarget.select()}
                      placeholder="١٠٠"
                      aria-label="الدرجة من كم"
                      className={FIELD_INLINE_CLASS + ' w-16 shrink-0'}
                    />
                  </div>
                </div>
              </div>
            )}

            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <span className="block text-xs font-semibold text-[#141413]">نص الشهادة</span>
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
                className="w-full px-3.5 py-2.5 bg-white border border-[#D9D5C8] rounded-xl text-sm leading-7 shadow-[inset_0_1px_2px_rgba(20,20,19,0.06)] focus:outline-none focus:border-[#0F5C4D] focus:ring-2 focus:ring-[#0F5C4D]/15"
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
              className="w-full inline-flex items-center justify-center gap-2 px-4 py-3 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-bold rounded-xl transition-colors"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>صمّم شهادتك الآن</span>
            </button>
            <p className="text-[10.5px] text-[#8E8B82] text-center">
              في المصمّم: الشهادة كبيرة فوق، والتحكم تحت — تصميم، خط، حجم، ألوان، وصورة.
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
              <HeroCanvas
                design={openDesign}
                data={previewData}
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
