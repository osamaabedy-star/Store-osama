import { useEffect, useMemo, useState } from 'react';
import { Award, Check, Download, MessageCircle, Pencil, Share2 } from 'lucide-react';
import {
  loadStudentReportPrefs,
  normalizeWhatsAppDigits,
  saveStudentReportPrefs,
} from '../lib/studentProgress';

interface MasteryCertificateCardProps {
  storeName: string;
  teacherName?: string;
  tiktokHandle?: string;
  whatsappNumber?: string;
  logoUrl?: string;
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

function drawCornerOrnament(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  flipX: number,
  flipY: number
) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(flipX, flipY);

  // Outer L bracket in deep emerald
  ctx.strokeStyle = '#0B4A3E';
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(0, 74);
  ctx.lineTo(0, 0);
  ctx.lineTo(74, 0);
  ctx.stroke();

  // Inner L bracket in champagne gold
  ctx.strokeStyle = '#C59B38';
  ctx.lineWidth = 2.5;
  ctx.beginPath();
  ctx.moveTo(14, 58);
  ctx.lineTo(14, 14);
  ctx.lineTo(58, 14);
  ctx.stroke();

  // Small decorative corner diamond
  ctx.fillStyle = '#C59B38';
  ctx.beginPath();
  ctx.moveTo(28, 20);
  ctx.lineTo(36, 28);
  ctx.lineTo(28, 36);
  ctx.lineTo(20, 28);
  ctx.closePath();
  ctx.fill();

  // Accent dots
  ctx.beginPath();
  ctx.arc(82, 0, 3.5, 0, Math.PI * 2);
  ctx.arc(0, 82, 3.5, 0, Math.PI * 2);
  ctx.fill();

  ctx.restore();
}

function drawScallopedSeal(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  outerR: number,
  innerR: number,
  scorePct: number,
  gradeBadgeLabel: string
) {
  ctx.save();
  ctx.translate(cx, cy);

  // Ribbons underneath seal
  ctx.fillStyle = '#0B4A3E';
  ctx.beginPath();
  ctx.moveTo(-26, outerR - 14);
  ctx.lineTo(-44, outerR + 48);
  ctx.lineTo(-22, outerR + 34);
  ctx.lineTo(-4, outerR + 50);
  ctx.lineTo(2, outerR - 12);
  ctx.closePath();
  ctx.fill();

  ctx.beginPath();
  ctx.moveTo(26, outerR - 14);
  ctx.lineTo(44, outerR + 48);
  ctx.lineTo(22, outerR + 34);
  ctx.lineTo(4, outerR + 50);
  ctx.lineTo(-2, outerR - 12);
  ctx.closePath();
  ctx.fill();

  // Scalloped gold star edge
  const points = 24;
  ctx.beginPath();
  for (let i = 0; i < points * 2; i++) {
    const angle = (i * Math.PI) / points - Math.PI / 2;
    const r = i % 2 === 0 ? outerR : outerR - 8;
    const px = Math.cos(angle) * r;
    const py = Math.sin(angle) * r;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();

  const goldGrad = ctx.createRadialGradient(-20, -20, 8, 0, 0, outerR);
  goldGrad.addColorStop(0, '#E8CE82');
  goldGrad.addColorStop(0.55, '#C59B38');
  goldGrad.addColorStop(1, '#9A7421');
  ctx.fillStyle = goldGrad;
  ctx.fill();

  // Inner emerald medallion
  ctx.beginPath();
  ctx.arc(0, 0, innerR, 0, Math.PI * 2);
  ctx.fillStyle = '#0B4A3E';
  ctx.fill();

  // Inner fine gold ring
  ctx.beginPath();
  ctx.arc(0, 0, innerR - 6, 0, Math.PI * 2);
  ctx.strokeStyle = '#E8CE82';
  ctx.lineWidth = 2;
  ctx.stroke();

  // Score text inside seal
  ctx.direction = 'ltr';
  ctx.textAlign = 'center';
  ctx.fillStyle = '#FFFFFF';
  ctx.font = '800 38px Cairo, Tajawal, sans-serif';
  ctx.fillText(`${scorePct}%`, 0, 8);

  ctx.direction = 'rtl';
  ctx.fillStyle = '#F2DF9F';
  ctx.font = '700 16px Cairo, Tajawal, sans-serif';
  ctx.fillText(gradeBadgeLabel, 0, 34);

  // Small gold star above score
  ctx.fillStyle = '#E8CE82';
  ctx.font = '700 18px sans-serif';
  ctx.fillText('★', 0, -30);

  ctx.restore();
}

function drawTikTokGlyph(ctx: CanvasRenderingContext2D, x: number, y: number, size: number, color: string) {
  ctx.save();
  ctx.translate(x, y);
  const scale = size / 24;
  ctx.scale(scale, scale);
  ctx.fillStyle = color;
  if (typeof Path2D !== 'undefined') {
    const p = new Path2D(
      'M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64c.29 0 .58.04.86.13V9.4a6.33 6.33 0 0 0-.86-.06A6.34 6.34 0 0 0 3 15.67 6.34 6.34 0 0 0 9.34 22a6.34 6.34 0 0 0 6.34-6.33V8.72a8.18 8.18 0 0 0 4.78 1.53V6.81a4.83 4.83 0 0 1-.87-.12Z'
    );
    ctx.fill(p);
  }
  ctx.restore();
}

function loadSafeImage(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    const timer = window.setTimeout(() => resolve(null), 3500);
    img.onload = () => {
      window.clearTimeout(timer);
      resolve(img);
    };
    img.onerror = () => {
      window.clearTimeout(timer);
      resolve(null);
    };
    img.src = src;
  });
}

function formatCleanTikTok(raw?: string): string {
  const trimmed = (raw || '').trim();
  if (!trimmed) return '@osam.ibrahem';
  return trimmed.startsWith('@') ? trimmed : `@${trimmed}`;
}

function formatDisplayPhone(raw?: string): string {
  const digits = (raw || '').replace(/[^\d]/g, '');
  if (!digits) return '';
  if (digits.startsWith('966') && digits.length >= 12) {
    return `0${digits.slice(3, 12)}`;
  }
  if (digits.startsWith('05') && digits.length === 10) return digits;
  return digits.slice(0, 12);
}

function getExcellenceLabel(scorePct: number): string {
  if (scorePct >= 95) return 'امتياز';
  if (scorePct >= 85) return 'متفوّق';
  if (scorePct >= 75) return 'جيد جداً';
  return 'مجتاز';
}

export function MasteryCertificateCard({
  storeName,
  teacherName = 'أ. أسامة إبراهيم',
  tiktokHandle,
  whatsappNumber,
  logoUrl,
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
  const [busyAction, setBusyAction] = useState<'none' | 'download' | 'share'>('none');
  const [feedback, setFeedback] = useState<{ kind: 'downloaded' | 'shared' | 'fallback'; text: string } | null>(
    null
  );
  const [previewLogoError, setPreviewLogoError] = useState(false);

  useEffect(() => {
    if (initialStudentName !== undefined && initialStudentName.trim()) {
      setStudentName(initialStudentName);
      setEditingName(false);
    }
  }, [initialStudentName]);

  const displayName = studentName.trim() || 'الطالب المتميز';
  const cleanStoreName = (storeName || '').trim() || 'مكتبة أسامة إبراهيم';
  const cleanTeacherName = (teacherName || '').trim() || 'أ. أسامة إبراهيم';
  const cleanTikTok = formatCleanTikTok(tiktokHandle);
  const cleanPhone = formatDisplayPhone(whatsappNumber);
  const excellenceLabel = getExcellenceLabel(scorePct);
  const previewLogoSrc =
    logoUrl && (logoUrl.startsWith('data:image/') || logoUrl.startsWith('/'))
      ? logoUrl
      : '/api/app-icon?size=192';

  const todayStr = useMemo(() => {
    try {
      return new Intl.DateTimeFormat('ar-SA', {
        year: 'numeric',
        month: 'long',
        day: 'numeric',
      }).format(new Date());
    } catch {
      return new Date().toISOString().slice(0, 10);
    }
  }, []);

  const certSerial = useMemo(() => {
    const seed = `${displayName}|${lessonTitle}|${scorePct}`;
    let hash = 0;
    for (let i = 0; i < seed.length; i++) {
      hash = (hash * 31 + seed.charCodeAt(i)) % 900000;
    }
    return `OI-${String(100000 + Math.abs(hash))}`;
  }, [displayName, lessonTitle, scorePct]);

  const handleNameChange = (val: string) => {
    setStudentName(val);
    const prefs = loadStudentReportPrefs();
    saveStudentReportPrefs({ studentName: val, recipientPhone: prefs.recipientPhone });
    onStudentNameChange?.(val);
  };

  const renderCertificateBlob = async (): Promise<Blob | null> => {
    if (typeof document === 'undefined') return null;
    if (document.fonts?.ready) {
      await document.fonts.ready;
    }

    const canvas = document.createElement('canvas');
    const W = 1600;
    const H = 1130;
    canvas.width = W;
    canvas.height = H;
    const ctx = canvas.getContext('2d');
    if (!ctx) return null;

    // 1. Warm ivory parchment background with subtle vignette
    const bgGrad = ctx.createRadialGradient(W / 2, H / 2 - 40, 180, W / 2, H / 2, 920);
    bgGrad.addColorStop(0, '#FFFEFA');
    bgGrad.addColorStop(0.65, '#FCF9F0');
    bgGrad.addColorStop(1, '#F2ECDC');
    ctx.fillStyle = bgGrad;
    ctx.fillRect(0, 0, W, H);

    // 2. Subtle geometric watermark lattice
    ctx.save();
    ctx.strokeStyle = 'rgba(197, 155, 56, 0.08)';
    ctx.lineWidth = 1.2;
    const step = 110;
    for (let gx = 90; gx < W - 90; gx += step) {
      for (let gy = 90; gy < H - 90; gy += step) {
        ctx.beginPath();
        ctx.moveTo(gx, gy - 14);
        ctx.lineTo(gx + 14, gy);
        ctx.lineTo(gx, gy + 14);
        ctx.lineTo(gx - 14, gy);
        ctx.closePath();
        ctx.stroke();
      }
    }
    ctx.restore();

    // 3. Outer emerald border + middle gold frame + inner hairline
    ctx.strokeStyle = '#0B4A3E';
    ctx.lineWidth = 22;
    ctx.strokeRect(24, 24, W - 48, H - 48);

    ctx.strokeStyle = '#C59B38';
    ctx.lineWidth = 4;
    ctx.strokeRect(52, 52, W - 104, H - 104);

    ctx.strokeStyle = 'rgba(11, 74, 62, 0.25)';
    ctx.lineWidth = 1.5;
    ctx.strokeRect(64, 64, W - 128, H - 128);

    // 4. Ornate Islamic corner brackets
    drawCornerOrnament(ctx, 76, 76, 1, 1);
    drawCornerOrnament(ctx, W - 76, 76, -1, 1);
    drawCornerOrnament(ctx, 76, H - 76, 1, -1);
    drawCornerOrnament(ctx, W - 76, H - 76, -1, -1);

    // 5. Top deep emerald crest banner
    const bannerX = 116;
    const bannerY = 92;
    const bannerW = W - 232;
    const bannerH = 166;
    drawRoundedRect(ctx, bannerX, bannerY, bannerW, bannerH, 20);
    const headerGrad = ctx.createLinearGradient(bannerX, bannerY, bannerX + bannerW, bannerY + bannerH);
    headerGrad.addColorStop(0, '#083B31');
    headerGrad.addColorStop(0.5, '#0F5C4D');
    headerGrad.addColorStop(1, '#083B31');
    ctx.fillStyle = headerGrad;
    ctx.fill();

    // Gold accent stripe at bottom of header banner
    ctx.fillStyle = '#C59B38';
    ctx.fillRect(bannerX + 26, bannerY + bannerH - 6, bannerW - 52, 4);

    // Try loading safe logo (same-origin /api/app-icon or data URL)
    const candidateLogo =
      logoUrl && logoUrl.startsWith('data:image/') ? logoUrl : '/api/app-icon?size=192';
    const logoImg = await loadSafeImage(candidateLogo);

    if (logoImg) {
      const lx = W - 252;
      const ly = bannerY + 26;
      const lSize = 110;
      ctx.save();
      drawRoundedRect(ctx, lx - 6, ly - 6, lSize + 12, lSize + 12, 20);
      ctx.fillStyle = '#FFFFFF';
      ctx.fill();
      ctx.strokeStyle = '#C59B38';
      ctx.lineWidth = 3;
      ctx.stroke();

      drawRoundedRect(ctx, lx, ly, lSize, lSize, 15);
      ctx.clip();
      ctx.drawImage(logoImg, lx, ly, lSize, lSize);
      ctx.restore();
    }

    // Header text centered
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#F3DFA0';
    ctx.font = '700 26px Cairo, Tajawal, sans-serif';
    ctx.fillText(cleanStoreName, W / 2, bannerY + 52);

    ctx.fillStyle = '#FFFFFF';
    ctx.font = '800 54px Cairo, Tajawal, sans-serif';
    ctx.fillText('شهادة إتقان وتفوّق', W / 2, bannerY + 116);

    ctx.fillStyle = '#DCECE6';
    ctx.font = '600 21px Cairo, Tajawal, sans-serif';
    ctx.fillText('تقديراً للجدّ والاجتهاد والتميّز', W / 2, bannerY + 149);

    // Decorative gold divider under banner
    ctx.strokeStyle = '#C59B38';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(W / 2 - 220, 294);
    ctx.lineTo(W / 2 - 26, 294);
    ctx.moveTo(W / 2 + 26, 294);
    ctx.lineTo(W / 2 + 220, 294);
    ctx.stroke();
    ctx.fillStyle = '#C59B38';
    ctx.font = '700 22px sans-serif';
    ctx.fillText('◆', W / 2, 302);

    // 6. Presentation line & Student Name
    ctx.fillStyle = '#57534C';
    ctx.font = '600 31px Cairo, Tajawal, sans-serif';
    ctx.fillText('تُمنح هذه الشهادة بكل فخر واعتزاز للطالب / الطالبة:', W / 2, 368);

    // Name plate backdrop tint
    drawRoundedRect(ctx, W / 2 - 440, 398, 880, 114, 24);
    ctx.fillStyle = 'rgba(197, 155, 56, 0.08)';
    ctx.fill();

    ctx.fillStyle = '#141413';
    const nameLen = displayName.length;
    const nameFontSize = nameLen > 28 ? 50 : nameLen > 20 ? 58 : 66;
    ctx.font = `800 ${nameFontSize}px Cairo, Tajawal, sans-serif`;
    ctx.fillText(displayName.slice(0, 44), W / 2, 474);

    // Tapered gold underline
    ctx.strokeStyle = '#C59B38';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.moveTo(W / 2 - 360, 514);
    ctx.lineTo(W / 2 + 360, 514);
    ctx.stroke();

    // 7. Achievement details
    ctx.fillStyle = '#2B2A27';
    ctx.font = '700 30px Cairo, Tajawal, sans-serif';
    ctx.fillText(`وذلك لإتمامه بنجاح ${kindLabel}:`, W / 2, 578);

    ctx.fillStyle = '#0B4A3E';
    const titleText = lessonTitle.length > 52 ? `${lessonTitle.slice(0, 52)}...` : lessonTitle;
    ctx.font = '800 36px Cairo, Tajawal, sans-serif';
    ctx.fillText(`« ${titleText} »`, W / 2, 634);

    // Grade & Subject pill strip
    const metaText = extraMetricLabel
      ? `${grade}   •   ${subject}   •   ${extraMetricLabel}`
      : `${grade}   •   ${subject}`;
    ctx.fillStyle = '#57534C';
    ctx.font = '700 26px Cairo, Tajawal, sans-serif';
    ctx.fillText(metaText, W / 2, 686);

    ctx.fillStyle = '#6B675E';
    ctx.font = '600 23px Cairo, Tajawal, sans-serif';
    ctx.fillText('سائلين الله له دوام التوفيق والتميّز والنجاح في مسيرته العلمية', W / 2, 738);

    // 8. Scalloped official gold seal centered at bottom
    drawScallopedSeal(ctx, W / 2, 874, 82, 64, scorePct, excellenceLabel);

    // Subtle divider line above footer
    ctx.strokeStyle = 'rgba(197, 155, 56, 0.45)';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(140, 774);
    ctx.lineTo(W - 140, 774);
    ctx.stroke();

    // 9. Right Footer Column — Teacher Name & Signature
    const rightColX = W - 340;
    ctx.textAlign = 'center';
    ctx.direction = 'rtl';
    ctx.fillStyle = '#6B675E';
    ctx.font = '600 21px Cairo, Tajawal, sans-serif';
    ctx.fillText('إعداد وإشراف', rightColX, 842);

    ctx.fillStyle = '#0B4A3E';
    ctx.font = '800 32px Cairo, Tajawal, sans-serif';
    ctx.fillText(cleanTeacherName, rightColX, 890);

    // Elegant decorative signature wave
    ctx.strokeStyle = '#C59B38';
    ctx.lineWidth = 2.8;
    ctx.beginPath();
    ctx.moveTo(rightColX - 115, 922);
    ctx.bezierCurveTo(rightColX - 55, 906, rightColX - 10, 936, rightColX + 45, 916);
    ctx.bezierCurveTo(rightColX + 80, 905, rightColX + 95, 928, rightColX + 118, 918);
    ctx.stroke();

    // 10. Left Footer Column — TikTok & Contact
    const leftColX = 340;
    ctx.fillStyle = '#6B675E';
    ctx.font = '600 21px Cairo, Tajawal, sans-serif';
    ctx.fillText('تابعنا على تيك توك', leftColX, 842);

    // TikTok row
    drawRoundedRect(ctx, leftColX - 142, 868, 284, 48, 24);
    ctx.fillStyle = '#141413';
    ctx.fill();
    drawTikTokGlyph(ctx, leftColX - 118, 880, 24, '#FFFFFF');
    ctx.direction = 'ltr';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#FFFFFF';
    ctx.font = '700 22px Cairo, Tajawal, sans-serif';
    ctx.fillText(cleanTikTok, leftColX + 14, 900);

    if (cleanPhone) {
      ctx.direction = 'ltr';
      ctx.fillStyle = '#57534C';
      ctx.font = '700 20px Cairo, Tajawal, sans-serif';
      ctx.fillText(`WhatsApp: ${cleanPhone}`, leftColX, 948);
    }

    // 11. Bottom metadata strip (Issue date + Serial)
    ctx.direction = 'rtl';
    ctx.textAlign = 'center';
    ctx.fillStyle = '#6B675E';
    ctx.font = '600 20px Cairo, Tajawal, sans-serif';
    ctx.fillText(`تاريخ الإصدار: ${todayStr}   •   رقم الشهادة: ${certSerial}`, W / 2, 1034);

    const exportBlob = () =>
      new Promise<Blob | null>((resolve) => {
        try {
          canvas.toBlob((blob) => resolve(blob), 'image/png', 1);
        } catch {
          resolve(null);
        }
      });

    return exportBlob();
  };

  const triggerBlobDownload = (blob: Blob) => {
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    const safeName = (studentName.trim() || 'student')
      .replace(/[^\w\u0600-\u06FF-]+/g, '_')
      .slice(0, 32);
    link.download = `شهادة-إتقان-${safeName}.png`;
    link.href = url;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const whatsappText = [
    `شهادة إتقان وتفوّق — ${cleanStoreName}`,
    `الطالب: ${displayName}`,
    `الصف: ${grade} | المادة: ${subject}`,
    `أتمّ ${kindLabel}: ${lessonTitle}`,
    `النتيجة: ${scorePct}% (${excellenceLabel})${extraMetricLabel ? ` | ${extraMetricLabel}` : ''}`,
    `تيك توك: ${cleanTikTok}`,
    `التاريخ: ${todayStr}`,
  ].join('\n');

  const recipientDigits = normalizeWhatsAppDigits(loadStudentReportPrefs().recipientPhone);
  const waHref = `https://wa.me/${recipientDigits}?text=${encodeURIComponent(whatsappText)}`;

  const handleDownloadPng = async () => {
    setBusyAction('download');
    setFeedback(null);
    try {
      const blob = await renderCertificateBlob();
      if (!blob) return;
      triggerBlobDownload(blob);
      setFeedback({ kind: 'downloaded', text: 'تم حفظ الشهادة كصورة عالية الجودة' });
    } finally {
      setBusyAction('none');
    }
  };

  const handleShareImageWhatsApp = async () => {
    setBusyAction('share');
    setFeedback(null);
    try {
      const blob = await renderCertificateBlob();
      if (!blob) return;

      const safeName = (studentName.trim() || 'student')
        .replace(/[^\w\u0600-\u06FF-]+/g, '_')
        .slice(0, 32);
      const file = new File([blob], `شهادة-إتقان-${safeName}.png`, { type: 'image/png' });

      const canNativeShareFile =
        typeof navigator !== 'undefined' &&
        typeof navigator.share === 'function' &&
        typeof navigator.canShare === 'function' &&
        navigator.canShare({ files: [file] });

      if (canNativeShareFile) {
        try {
          await navigator.share({
            files: [file],
            title: `شهادة إتقان — ${displayName}`,
            text: whatsappText,
          });
          setFeedback({ kind: 'shared', text: 'تم فتح قائمة المشاركة لإرسال الشهادة كصورة' });
          return;
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') {
            return;
          }
          // Fall through to download + clipboard copy
        }
      }

      // Desktop / unsupported browser fallback: save + try copying image to clipboard
      triggerBlobDownload(blob);
      let copiedImage = false;
      if (typeof ClipboardItem !== 'undefined' && navigator.clipboard?.write) {
        try {
          await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
          copiedImage = true;
        } catch {
          copiedImage = false;
        }
      }

      setFeedback({
        kind: 'fallback',
        text: copiedImage
          ? 'تم حفظ الصورة ونسخها — افتح واتساب وألصقها أو أرفقها مباشرة'
          : 'تم حفظ صورة الشهادة على جهازك — افتح واتساب وأرفقها من المعرض',
      });
    } finally {
      setBusyAction('none');
    }
  };

  return (
    <div className="bg-[#0B4A3E] rounded-2xl p-1.5 sm:p-2 shadow-md">
      <div className="border-2 border-[#C59B38] rounded-xl overflow-hidden bg-gradient-to-b from-[#FFFEFA] via-[#FCF9F0] to-[#F3EDE0] relative">
        {/* Corner accent brackets */}
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-2 right-2 w-5 h-5 border-t-2 border-r-2 border-[#0B4A3E]/60"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute top-2 left-2 w-5 h-5 border-t-2 border-l-2 border-[#0B4A3E]/60"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-2 right-2 w-5 h-5 border-b-2 border-r-2 border-[#0B4A3E]/60"
        />
        <span
          aria-hidden="true"
          className="pointer-events-none absolute bottom-2 left-2 w-5 h-5 border-b-2 border-l-2 border-[#0B4A3E]/60"
        />

        {/* Emerald Header Banner */}
        <div className="bg-gradient-to-l from-[#083B31] via-[#0F5C4D] to-[#083B31] text-white px-4 py-3.5 sm:py-4 border-b-[3px] border-[#C59B38]">
          <div className="flex items-center justify-between gap-3 max-w-xl mx-auto">
            <div className="w-11 h-11 sm:w-12 sm:h-12 rounded-xl bg-white border-2 border-[#C59B38] overflow-hidden flex items-center justify-center shrink-0">
              {!previewLogoError ? (
                <img
                  src={previewLogoSrc}
                  alt={cleanStoreName}
                  onError={() => setPreviewLogoError(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <Award className="w-6 h-6 text-[#0F5C4D]" />
              )}
            </div>

            <div className="flex-1 text-center min-w-0">
              <div className="text-[11px] font-bold text-[#F3DFA0] truncate">{cleanStoreName}</div>
              <div className="text-base sm:text-xl font-extrabold leading-tight">
                شهادة إتقان وتفوّق
              </div>
              <div className="text-[10px] sm:text-[11px] text-white/80">
                تقديراً للجدّ والاجتهاد والتميّز
              </div>
            </div>

            <div className="w-11 sm:w-12 shrink-0 flex flex-col items-center justify-center rounded-xl bg-[#C59B38]/20 border border-[#E8CE82]/60 py-1">
              <span className="text-xs sm:text-sm font-extrabold font-mono-num text-[#FFF5CF] leading-none">
                {scorePct}%
              </span>
              <span className="text-[9px] font-bold text-[#F3DFA0] mt-0.5">{excellenceLabel}</span>
            </div>
          </div>
        </div>

        {/* Main Certificate Body */}
        <div className="p-4 sm:p-6 text-center space-y-4">
          <div className="space-y-1.5">
            <p className="text-[11px] sm:text-xs font-semibold text-[#5C5A54]">
              تُمنح هذه الشهادة بكل فخر واعتزاز للطالب / الطالبة
            </p>

            {editingName ? (
              <div className="flex items-center justify-center gap-1.5 max-w-xs mx-auto">
                <input
                  type="text"
                  maxLength={60}
                  value={studentName}
                  onChange={(e) => handleNameChange(e.target.value)}
                  placeholder="اكتب اسم الطالب"
                  className="flex-1 min-w-0 px-3 py-2 text-center bg-white border border-[#C59B38] rounded-xl text-sm font-extrabold text-[#141413] focus:outline-none focus:border-[#0B4A3E]"
                  autoFocus
                />
                {studentName.trim() && (
                  <button
                    type="button"
                    onClick={() => setEditingName(false)}
                    className="px-3 py-2 bg-[#0B4A3E] text-white text-xs font-bold rounded-xl shrink-0"
                  >
                    تم
                  </button>
                )}
              </div>
            ) : (
              <div className="inline-flex items-center justify-center gap-2 border-b-2 border-[#C59B38] bg-[#C59B38]/[0.08] rounded-t-lg pb-1.5 pt-1 px-5">
                <span className="text-lg sm:text-2xl font-extrabold text-[#141413]">
                  {displayName}
                </span>
                <button
                  type="button"
                  onClick={() => setEditingName(true)}
                  title="تعديل الاسم"
                  aria-label="تعديل الاسم"
                  className="text-[#0B4A3E] hover:opacity-80"
                >
                  <Pencil className="w-3.5 h-3.5" />
                </button>
              </div>
            )}
          </div>

          <div className="space-y-1">
            <div className="text-xs text-[#5C5A54] font-semibold">وذلك لإتمامه بنجاح {kindLabel}</div>
            <div className="text-sm sm:text-base font-extrabold text-[#0B4A3E]">
              « {lessonTitle} »
            </div>
            <div className="text-[11px] font-semibold text-[#5C5A54]">
              {grade} · {subject}
              {extraMetricLabel ? ` · ${extraMetricLabel}` : ''}
            </div>
          </div>

          {/* 3-Column Prestige Footer Preview */}
          <div className="grid grid-cols-3 gap-2 items-center border-t border-[#C59B38]/40 pt-3.5 text-center">
            <div className="space-y-0.5 min-w-0">
              <div className="text-[10px] text-[#6B675E]">إعداد وإشراف</div>
              <div className="text-xs font-extrabold text-[#0B4A3E] truncate">
                {cleanTeacherName}
              </div>
            </div>

            <div className="flex flex-col items-center justify-center">
              <div className="w-14 h-14 rounded-full bg-gradient-to-br from-[#E8CE82] via-[#C59B38] to-[#9A7421] p-1 shadow-sm">
                <div className="w-full h-full rounded-full bg-[#0B4A3E] border border-[#E8CE82] flex flex-col items-center justify-center text-white">
                  <span className="text-xs font-extrabold font-mono-num leading-none">
                    {scorePct}%
                  </span>
                  <span className="text-[8px] text-[#F3DFA0] font-bold mt-0.5">
                    {excellenceLabel}
                  </span>
                </div>
              </div>
              <div className="text-[9px] text-[#6B675E] mt-1 font-mono-num">{certSerial}</div>
            </div>

            <div className="space-y-1 min-w-0">
              <div className="text-[10px] text-[#6B675E]">تيك توك</div>
              <div
                dir="ltr"
                className="inline-flex items-center justify-center gap-1 bg-[#141413] text-white text-[10px] font-bold px-2 py-0.5 rounded-full max-w-full"
              >
                <svg
                  viewBox="0 0 24 24"
                  fill="currentColor"
                  aria-hidden="true"
                  className="w-2.5 h-2.5 shrink-0"
                >
                  <path d="M19.59 6.69a4.83 4.83 0 0 1-3.77-4.25V2h-3.45v13.67a2.89 2.89 0 0 1-5.2 1.74 2.89 2.89 0 0 1 2.31-4.64c.29 0 .58.04.86.13V9.4a6.33 6.33 0 0 0-.86-.06A6.34 6.34 0 0 0 3 15.67 6.34 6.34 0 0 0 9.34 22a6.34 6.34 0 0 0 6.34-6.33V8.72a8.18 8.18 0 0 0 4.78 1.53V6.81a4.83 4.83 0 0 1-.87-.12Z" />
                </svg>
                <span className="truncate">{cleanTikTok}</span>
              </div>
              <div className="text-[9px] text-[#6B675E] truncate">{todayStr}</div>
            </div>
          </div>

          {/* Action Buttons */}
          <div className="space-y-2 pt-1">
            <button
              type="button"
              disabled={busyAction !== 'none'}
              onClick={handleShareImageWhatsApp}
              className="w-full min-h-[48px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-60 text-white text-xs sm:text-sm font-extrabold rounded-xl transition-colors"
            >
              <Share2 className="w-4 h-4" />
              <span>
                {busyAction === 'share'
                  ? 'جارٍ تجهيز صورة الشهادة...'
                  : 'إرسال الشهادة كصورة (واتساب)'}
              </span>
            </button>

            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                disabled={busyAction !== 'none'}
                onClick={handleDownloadPng}
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-white border border-[#C59B38]/70 hover:bg-[#C59B38]/10 disabled:opacity-60 text-[#0B4A3E] text-xs font-extrabold rounded-xl transition-colors"
              >
                {feedback?.kind === 'downloaded' ? (
                  <>
                    <Check className="w-4 h-4" />
                    <span>تم الحفظ</span>
                  </>
                ) : (
                  <>
                    <Download className="w-4 h-4" />
                    <span>{busyAction === 'download' ? 'جارٍ الحفظ...' : 'تحميل الصورة'}</span>
                  </>
                )}
              </button>

              <a
                href={waHref}
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-[44px] inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-white border border-[#0F5C4D]/35 hover:bg-[#0F5C4D]/[0.06] text-[#0F5C4D] text-xs font-extrabold rounded-xl transition-colors"
              >
                <MessageCircle className="w-4 h-4" />
                <span>نص التهنئة واتساب</span>
              </a>
            </div>

            {feedback && (
              <div className="bg-white/90 border border-[#C59B38]/50 rounded-xl px-3 py-2 text-[11px] font-bold text-[#0B4A3E]">
                {feedback.text}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
