import type { StoreSettings, StudyNote } from '../types';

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
  const cleanPhone = (settings.whatsappNumber || '966541334071').replace(/[^0-9]/g, '');
  const message = buildWhatsAppOrderMessage(note, settings);
  return `https://wa.me/${cleanPhone}?text=${encodeURIComponent(message)}`;
}

export function buildDirectWhatsAppUrl(settings: StoreSettings): string {
  const cleanPhone = (settings.whatsappNumber || '966541334071').replace(/[^0-9]/g, '');
  return `https://wa.me/${cleanPhone}`;
}
