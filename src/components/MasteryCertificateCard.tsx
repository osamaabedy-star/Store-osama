import { useState } from 'react';
import { Award, Download, MessageCircle } from 'lucide-react';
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
  kindLabel: string; // e.g., 'اختبار إلكتروني' or 'قراءة سريعة وفهم'
  extraMetricLabel?: string; // e.g., '118 كلمة/دقيقة'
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
}: MasteryCertificateCardProps) {
  const initialPrefs = loadStudentReportPrefs();
  const [studentName, setStudentName] = useState(initialPrefs.studentName);
  const [downloading, setDownloading] = useState(false);

  const displayName = studentName.trim() || 'الطالب / الطالبة المتميز';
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

      // Subtle emerald outer border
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
      const safeName = (studentName.trim() || 'student').replace(/[^\w\u0600-\u06FF-]+/g, '_').slice(0, 32);
      link.download = `شهادة-إتقان-${safeName}.png`;
      link.href = dataUrl;
      document.body.appendChild(link);
      link.click();
      document.body.removeChild(link);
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

  const prefs = loadStudentReportPrefs();
  const recipientDigits = normalizeWhatsAppDigits(prefs.recipientPhone);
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

        <div className="p-4 sm:p-5 text-center space-y-3">
          <p className="text-xs text-[#5C5A54]">
            مبارك! حصلت على نتيجة متميزة — اكتب اسمك لحفظ الشهادة كصورة أنيقة.
          </p>

          <input
            type="text"
            maxLength={60}
            value={studentName}
            onChange={(e) => handleNameChange(e.target.value)}
            placeholder="اكتب اسم الطالب / الطالبة هنا"
            className="w-full max-w-sm mx-auto block px-3 py-2 text-center bg-white border border-[#B78628]/60 rounded-lg text-sm font-extrabold text-[#141413] focus:outline-none focus:border-[#0F5C4D]"
          />

          <div className="space-y-1">
            <div className="text-xs sm:text-sm font-bold text-[#141413]">
              {kindLabel}: {lessonTitle}
            </div>
            <div className="text-[11px] text-[#5C5A54]">
              {grade} · {subject} · {todayStr}
            </div>
          </div>

          <div className="inline-flex flex-col items-center justify-center px-5 py-2 rounded-xl bg-[#0F5C4D]/10 text-[#0F5C4D]">
            <span className="text-lg font-extrabold font-mono-num">النتيجة: {scorePct}%</span>
            {extraMetricLabel && (
              <span className="text-[11px] font-bold font-mono-num">{extraMetricLabel}</span>
            )}
          </div>

          <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
            <button
              type="button"
              disabled={downloading}
              onClick={handleDownloadPng}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-60 text-white text-xs font-bold rounded-xl transition-colors"
            >
              <Download className="w-3.5 h-3.5" />
              <span>{downloading ? 'جارٍ تجهيز الصورة...' : 'تحميل الشهادة كصورة'}</span>
            </button>

            <a
              href={waHref}
              target="_blank"
              rel="noopener noreferrer"
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-white border border-[#E5E3DC] hover:border-[#0F5C4D] text-[#141413] text-xs font-bold rounded-xl transition-colors"
            >
              <MessageCircle className="w-3.5 h-3.5 text-[#0F5C4D]" />
              <span>مشاركة التهنئة واتساب</span>
            </a>
          </div>
        </div>
      </div>
    </div>
  );
}
