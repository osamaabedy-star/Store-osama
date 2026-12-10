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
  return [
    'السلام عليكم، أرغب في شراء المذكرة:',
    `المذكرة: ${note.title}`,
    `الصف: ${note.grade}`,
    `السعر: ${note.price} ${settings.currency}`,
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

export function buildDirectWhatsAppUrl(settings: StoreSettings): string {
  const cleanPhone = normalizeWhatsAppInternational(settings.whatsappNumber);
  return `https://wa.me/${cleanPhone}`;
}
