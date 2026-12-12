import { Megaphone, Star, X } from 'lucide-react';
import type { PromoBannerStyle } from '../types';

export function parsePromoAnnouncements(rawText?: string): string[] {
  const source = (rawText || '').trim();
  if (!source) return [];

  return source
    .split(/\r?\n|[★⭐|]+/)
    .map((part) => part.replace(/^[\s•\-*—]+|[\s•\-*—]+$/g, '').trim())
    .filter((part) => part.length > 0);
}

interface PromoMarqueeBannerProps {
  text: string;
  bannerStyle?: PromoBannerStyle;
  onDismiss?: () => void;
  roundedPreview?: boolean;
  sticky?: boolean;
}

export function PromoMarqueeBanner({
  text,
  bannerStyle = 'emerald',
  onDismiss,
  roundedPreview = false,
  sticky = false,
}: PromoMarqueeBannerProps) {
  const announcements = parsePromoAnnouncements(text);
  if (announcements.length === 0) return null;

  const baseLength = announcements.reduce((sum, item) => sum + item.length + 12, 0);
  const repeatCount = Math.max(1, Math.min(8, Math.ceil(240 / Math.max(20, baseLength))));

  const repeatedItems: string[] = [];
  for (let i = 0; i < repeatCount; i += 1) {
    repeatedItems.push(...announcements);
  }

  const halfEffectiveLength = repeatedItems.reduce((sum, item) => sum + item.length + 12, 0);
  const speedClass =
    halfEffectiveLength >= 420
      ? 'promo-marquee-xl'
      : halfEffectiveLength >= 280
      ? 'promo-marquee-slow'
      : halfEffectiveLength >= 180
      ? 'promo-marquee-medium'
      : 'promo-marquee-normal';

  const bannerClasses =
    bannerStyle === 'dark'
      ? 'bg-[#141413] text-white'
      : bannerStyle === 'warm'
      ? 'bg-[#FBF3E4] text-[#7C4D12] border border-[#E7D3AD]'
      : 'bg-[#0F5C4D] text-white';

  const starColorClass =
    bannerStyle === 'warm'
      ? 'text-[#B7822C]'
      : bannerStyle === 'dark'
      ? 'text-amber-300'
      : 'text-amber-200';

  const iconBgClass =
    bannerStyle === 'warm'
      ? 'text-[#7C4D12]'
      : 'text-amber-200';

  const closeBtnClasses =
    bannerStyle === 'warm'
      ? 'text-[#7C4D12]/80 hover:text-[#7C4D12] hover:bg-[#7C4D12]/10'
      : 'text-white/85 hover:text-white hover:bg-white/15';

  return (
    <div
      dir="rtl"
      className={`${bannerClasses} ${
        sticky ? 'sticky top-0 z-40 shadow-sm' : ''
      } ${
        roundedPreview ? 'rounded-lg' : bannerStyle === 'warm' ? 'border-x-0 border-t-0' : ''
      } transition-colors`}
    >
      <div
        className={`${
          roundedPreview ? 'px-3 sm:px-4' : 'max-w-6xl mx-auto px-3 sm:px-6'
        } py-1.5 flex items-center gap-3`}
      >
        <span className={`shrink-0 inline-flex items-center ${iconBgClass}`} aria-hidden="true">
          <Megaphone className="w-3.5 h-3.5" />
        </span>

        <div dir="rtl" className="promo-marquee-viewport flex-1 min-w-0 overflow-hidden">
          <div className={`promo-marquee-track ${speedClass}`}>
            <div className="flex items-center shrink-0">
              {repeatedItems.map((item, idx) => (
                <span
                  key={`a-${idx}`}
                  className="inline-flex items-center shrink-0 whitespace-nowrap text-xs font-semibold"
                >
                  <span>{item}</span>
                  <span
                    aria-hidden="true"
                    className={`mx-6 sm:mx-8 inline-flex items-center ${starColorClass}`}
                  >
                    <Star className="w-3.5 h-3.5 fill-current" />
                  </span>
                </span>
              ))}
            </div>
            <div className="flex items-center shrink-0" aria-hidden="true">
              {repeatedItems.map((item, idx) => (
                <span
                  key={`b-${idx}`}
                  className="inline-flex items-center shrink-0 whitespace-nowrap text-xs font-semibold"
                >
                  <span>{item}</span>
                  <span className={`mx-6 sm:mx-8 inline-flex items-center ${starColorClass}`}>
                    <Star className="w-3.5 h-3.5 fill-current" />
                  </span>
                </span>
              ))}
            </div>
          </div>
        </div>

        {onDismiss && (
          <button
            type="button"
            onClick={onDismiss}
            className={`${closeBtnClasses} p-1.5 rounded-md shrink-0 transition-colors cursor-pointer`}
            aria-label="إغلاق الشريط الدعائي"
            title="إغلاق"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        )}
      </div>
    </div>
  );
}
