import type { StoreSettings, StudyNote } from '../types';

export function normalizeWhatsAppInternational(rawPhone?: string): string {
  const digits = (rawPhone || '966541334071').replace(/[^0-9]/g, '');
  if (!digits) return '966541334071';
  if (digits.startsWith('05') && digits.length === 10) {
    return `966${digits.slice(1)}`;
  }
  return digits;
}

export function formatWhatsAppDisplay(rawPhone?: string): string {
  const digits = (rawPhone || '966541334071').replace(/[^0-9]/g, '');
  if (!digits) return '0541334071';
  if (digits.startsWith('966') && digits.length >= 12) {
    return `0${digits.slice(3)}`;
  }
  return digits;
}

export function buildWhatsAppOrderMessage(
  note: StudyNote,
  settings: StoreSettings
): string {
  const priceLine =
    note.originalPrice && note.originalPrice > note.price
      ? `السعر: ${note.price} ${settings.currency} (بدلاً من ${note.originalPrice} ${settings.currency})`
      : `السعر: ${note.price} ${settings.currency}`;

  return [
    'السلام عليكم، أرغب في شراء المذكرة:',
    `المذكرة: ${note.title}`,
    `الصف: ${note.grade}`,
    priceLine,
  ].join('\n');
}

export function buildWhatsAppUrl(
  note: StudyNote,
  settings: StoreSettings
): string {
  const cleanPhone = normalizeWhatsAppInternational(settings.whatsappNumber);
  const message = buildWhatsAppOrderMessage(note, settings);
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
}

export function buildWhatsAppCartMessage(
  notes: StudyNote[],
  settings: StoreSettings
): string {
  const totalCurrent = notes.reduce((sum, n) => sum + (Number(n.price) || 0), 0);
  const totalOriginal = notes.reduce(
    (sum, n) =>
      sum + (n.originalPrice && n.originalPrice > n.price ? n.originalPrice : Number(n.price) || 0),
    0
  );

  const lines = [
    'السلام عليكم، أرغب في شراء المذكرات التالية من السلة:',
    ...notes.map((n, idx) => {
      const priceText =
        n.originalPrice && n.originalPrice > n.price
          ? `${n.price} ${settings.currency} (قبل الخصم ${n.originalPrice})`
          : `${n.price} ${settings.currency}`;
      return `${idx + 1}. ${n.title} (${n.grade} - ${n.subject}) — ${priceText}`;
    }),
    '──────────',
    `عدد المذكرات: ${notes.length}`,
  ];

  if (totalOriginal > totalCurrent) {
    lines.push(`الإجمالي قبل الخصم: ${totalOriginal} ${settings.currency}`);
  }
  lines.push(`الإجمالي المطلوب: ${totalCurrent} ${settings.currency}`);
  lines.push('يرجى إرسال كود تحميل واحد لجميع المذكرات بعد تأكيد التحويل.');

  return lines.join('\n');
}

export function buildWhatsAppCartUrl(
  notes: StudyNote[],
  settings: StoreSettings
): string {
  const cleanPhone = normalizeWhatsAppInternational(settings.whatsappNumber);
  const message = buildWhatsAppCartMessage(notes, settings);
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
}

export function buildDirectWhatsAppUrl(settings: StoreSettings): string {
  const cleanPhone = normalizeWhatsAppInternational(settings.whatsappNumber);
  return `https://wa.me/${cleanPhone}`;
}

export function toDirectDownloadUrl(rawUrl?: string): string {
  if (!rawUrl || !rawUrl.trim()) return '';
  let parsed: URL;
  try {
    parsed = new URL(rawUrl.trim());
  } catch {
    return '';
  }
  if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
    return '';
  }

  const host = parsed.hostname.toLowerCase();
  if (host === 'drive.google.com') {
    const fileMatch = parsed.pathname.match(/\/file\/d\/([a-zA-Z0-9_-]{10,})/);
    if (fileMatch) {
      return `https://drive.google.com/uc?export=download&id=${encodeURIComponent(fileMatch[1])}`;
    }
    const idParam = parsed.searchParams.get('id');
    if (idParam && /^[a-zA-Z0-9_-]{10,}$/.test(idParam)) {
      return `https://drive.google.com/uc?export=download&id=${encodeURIComponent(idParam)}`;
    }
  } else if (host === 'docs.google.com') {
    const docsMatch = parsed.pathname.match(/\/document\/d\/([a-zA-Z0-9_-]{10,})/);
    if (docsMatch) {
      return `https://docs.google.com/document/d/${encodeURIComponent(docsMatch[1])}/export?format=pdf`;
    }
    const slidesMatch = parsed.pathname.match(/\/presentation\/d\/([a-zA-Z0-9_-]{10,})/);
    if (slidesMatch) {
      return `https://docs.google.com/presentation/d/${encodeURIComponent(slidesMatch[1])}/export/pdf`;
    }
  }

  return parsed.toString();
}

