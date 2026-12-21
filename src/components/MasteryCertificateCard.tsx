import { useEffect, useState } from 'react';
import { Award, Check, Download, MessageCircle, Pencil } from 'lucide-react';
import {
  loadStudentReportPrefs,
  normalizeWhatsAppDigits,
  saveStudentReportPrefs,
} from '../lib/studentProgress';

interface MasteryCertificateCardProps {
  storeName: string;
  lessonTitle: string;
  grade: string;
  subject: string;
  scorePct: number;
  kindLabel: string;
  extraMetricLabel?: string;
  /** Optional student name passed from quiz modal to stay perfectly synced */
  initialStudentName?: string;
  onStudentNameChange?: (name: string) => void;
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}

export function MasteryCertificateCard({
  storeName,
  lessonTitle,
  grade,
  subject,
  scorePct,
  kindLabel,
  extraMetricLabel,
  initialStudentName,
  onStudentNameChange,
}: MasteryCertificateCardProps) {
  const [studentName, setStudentName] = useState(
    () =>
      (initialStudentName !== undefined
        ? initialStudentName
        : loadStudentReportPrefs().studentName) || ''
  );
  const [editingName, setEditingName] = useState(!studentName.trim());
  const [downloading, setDownloading] = useState(false);
  const [downloaded, setDownloaded] = useState(false);

  useEffect(() => {
    if (initialStudentName !== undefined && initialStudentName.trim()) {
      setStudentName(initialStudentName);
      setEditingName(false);
    }
  }, [initialStudentName]);

  const displayName = studentName.trim() || 'الطالب المتميز';
  const todayStr = (() => {
    try {
      return new Intl.DateTimeFormat('ar-SA', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      }).format(new Date());
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  })();

  const handleNameChange = (val: string) => {
    setStudentName(val);
    const prefs = loadStudentReportPrefs();
    saveStudentReportPrefs({ studentName: val, recipientPhone: prefs.recipientPhone });
    onStudentNameChange?.(val);
  };

  const handleDownloadPng = async () => {
    setDownloading(true);
    try {
      if (typeof document === 'undefined') return;
      if (document.fonts?.ready) {
        await document.fonts.ready;
      }

      const canvas = document.createElement('canvas');
      canvas.width = 1200;
      canvas.height = 820;
      const ctx = canvas.getContext('2d');
      if (!ctx) return;

      // Background parchment ivory
      ctx.fillStyle = '#FCFBF7';
      ctx.fillRect(0, 0, canvas.width, canvas.height);

      // Emerald outer border
      ctx.strokeStyle = '#0F5C4D';
      ctx.lineWidth = 14;
      ctx.strokeRect(24, 24, canvas.width - 48, canvas.height - 48);

      // Fine gold inner frame
      ctx.strokeStyle = '#B78628';
      ctx.lineWidth = 3;
      ctx.strokeRect(46, 46, canvas.width - 92, canvas.height - 92);

      // Top emerald ribbon header
      ctx.fillStyle = '#0F5C4D';
      ctx.fillRect(60, 60, canvas.width - 120, 118);

      ctx.direction = 'rtl';
      ctx.textAlign = 'center';
      ctx.fillStyle = '#FFFFFF';
      ctx.font = 'bold 42px Cairo, Tajawal, sans-serif';
      ctx.fillText('شهادة إتقان وتميّز', canvas.width / 2, 116);

      ctx.fillStyle = '#E5EFE9';
      ctx.font = '600 22px Cairo, Tajawal, sans-serif';
      ctx.fillText(storeName, canvas.width / 2, 154);

      // Body copy
      ctx.fillStyle = '#5C5A54';
      ctx.font = '600 26px Cairo, Tajawal, sans-serif';
      ctx.fillText('تُمنح هذه الشهادة تقديراً للتميّز والإتقان لـ', canvas.width / 2, 260);

      // Student name
      ctx.fillStyle = '#141413';
      ctx.font = '800 50px Cairo, Tajawal, sans-serif';
      ctx.fillText(displayName.slice(0, 44), canvas.width / 2, 340);

      // Gold underline under name
      ctx.strokeStyle = '#B78628';
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.moveTo(310, 366);
      ctx.lineTo(890, 366);
      ctx.stroke();

      // Achievement details
      ctx.fillStyle = '#2A2926';
      ctx.font = '600 26px Cairo, Tajawal, sans-serif';
      ctx.fillText(`لإتمام ${kindLabel}: ${lessonTitle.slice(0, 46)}`, canvas.width / 2, 434);

      ctx.fillStyle = '#5C5A54';
      ctx.font = '600 23px Cairo, Tajawal, sans-serif';
      ctx.fillText(`${grade}  ·  ${subject}`, canvas.width / 2, 480);

      // Score badge card
      drawRoundedRect(ctx, canvas.width / 2 - 220, 520, 440, extraMetricLabel ? 124 : 98, 20);
      ctx.fillStyle = '#0F5C4D';
      ctx.fill();

      ctx.fillStyle = '#FFFFFF';
      ctx.font = '800 44px Cairo, Tajawal, sans-serif';
      ctx.fillText(`النتيجة: ${scorePct}%`, canvas.width / 2, extraMetricLabel ? 578 : 584);

      if (extraMetricLabel) {
        ctx.fillStyle = '#E5EFE9';
        ctx.font = '600 24px Cairo, Tajawal, sans-serif';
        ctx.fillText(extraMetricLabel, canvas.width / 2, 620);
      }

      // Footer
      ctx.fillStyle = '#5C5A54';
      ctx.font = '600 21px Cairo, Tajawal, sans-serif';
      ctx.fillText(`تاريخ الإصدار: ${todayStr}`, canvas.width / 2, 718);

      ctx.fillStyle = '#8E8B82';
      ctx.font = '600 18px Cairo, Tajawal, sans-serif';
      ctx.fillText('مع أطيب التمنيات بدوام التفوق والنجاح', canvas.width / 2, 750);

      const dataUrl = canvas.toDataURL('image/png');
      const link = document.createElement('a');
      const safeName = (studentName.trim() || 'student')
        .replace(/[^\w\u0600-\u06FF-]+/g, '_')
        .slice(0, 32);
      link.download = `شهادة-إتقان-${safeName}.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
      setDownloaded(true);
      window.setTimeout(() => setDownloaded(false), 2600);
    } finally {
      setDownloading(false);
    }
  };

  const whatsappText = [
    `شهادة إتقان وتميّز — ${storeName}`,
    `الطالب: ${displayName}`,
    `الصف: ${grade} | المادة: ${subject}`,
    `أتمّ ${kindLabel}: ${lessonTitle}`,
    `النتيجة: ${scorePct}%${extraMetricLabel ? ` | ${extraMetricLabel}` : ''}`,
    `التاريخ: ${todayStr}`,
  ].join('\n');

  const recipientDigits = normalizeWhatsAppDigits(loadStudentReportPrefs().recipientPhone);
  const waHref = `https://wa.me/${recipientDigits}?text=${encodeURIComponent(whatsappText)}`;

  return (
    <div className="bg-[#FCFBF7] border-2 border-[#0F5C4D] rounded-2xl p-1.5 shadow-sm">
      <div className="border border-[#B78628]/70 rounded-xl overflow-hidden bg-[#FCFBF7]">
        <div className="bg-[#0F5C4D] text-white px-4 py-3 text-center space-y-0.5">
          <div className="inline-flex items-center justify-center gap-1.5">
            <Award className="w-4 h-4 text-amber-300" />
            <span className="text-sm sm:text-base font-extrabold">شهادة إتقان وتميّز</span>
          </div>
          <div className="text-[11px] text-white/85">{storeName}</div>
        </div>

        <div className="p-5 sm:p-6 text-center space-y-4">
          <div className="space-y-1.5">
            <p className="text-xs text-[#5C5A54]">تُمنح هذه الشهادة تقديراً للتميّز والإتقان لـ</p>

            {editingName ? (
              <div className="flex items-center justify-center gap-1.5 max-w-xs mx-auto">
                <input
                  type="text"
                  maxLength={60}
                  value={studentName}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder="اكتب اسم الطالب"
                  className="flex-1 min-w-0 px-3 py-2 text-center bg-white border border-[#B78628]/70 rounded-xl text-sm font-extrabold text-[#141413] focus:outline-none focus:border-[#0F5C4D]"
                  autoFocus
                />
                {studentName.trim() && (
                  <button
                    type="button"
                    onClick={() => setEditingName(false)}
                    className="px-3 py-2 bg-[#0F5C4D] text-white text-xs font-bold rounded-xl shrink-0"
                  >
                    تم
                  </button>
                )}
              </div>
            ) : (
              <div className="inline-flex items-center justify-center gap-2 border-b-2 border-[#B78628]/60 pb-1 px-4">
                <span className="text-lg sm:text-xl font-extrabold text-[#141413]">
                  {displayName}
                </span>
                <button
                  type="button"
                  onClick={() => setEditingName(true)}
                  title="تعديل الاسم"
                  aria-label="تعديل الاسم"
                  className="text-[#0F5C4D] hover:opacity-80"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          <div className="space-y-1">
            <div className="text-xs sm:text-sm font-bold text-[#141413]">
              {kindLabel}: {lessonTitle}
            </div>
            <div className="text-[11px] text-[#5C5A54]">
              {grade} · {subject} · {todayStr}
            </div>
          </div>

          <div className="inline-flex flex-col items-center justify-center px-6 py-2.5 rounded-2xl bg-[#0F5C4D] text-white">
            <span className="text-xl font-extrabold font-mono-num">النتيجة: {scorePct}%</span>
            {extraMetricLabel && (
              <span className="text-[11px] font-bold font-mono-num text-white/85">
                {extraMetricLabel}
              </span>
            )}
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              disabled={downloading}
              onClick={handleDownloadPng}
              className="min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-60 text-white text-xs sm:text-sm font-extrabold rounded-xl transition-colors"
            >
              {downloaded ? (
                <>
                  <Check className="w-4 h-4" />
                  <span>تم حفظ الشهادة</span>
                </>
              ) : (
                <>
                  <Download className="w-4 h-4" />
                  <span>{downloading ? 'جارٍ التجهيز...' : 'تحميل الشهادة كصورة'}</span>
                </>
              )}
            </button>

            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-white border border-[#0F5C4D]/35 hover:bg-[#0F5C4D]/[0.06] text-[#0F5C4D] text-xs sm:text-sm font-extrabold rounded-xl transition-colors"
            >
              <MessageCircle className="w-4 h-4" />
              <span>مشاركة التهنئة واتساب</span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
