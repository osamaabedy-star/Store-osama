import { normalizeGradeLabel, type StoreBundle, type StoreSettings, type StudyNote } from '../types';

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

export interface CartPricingSummary {
  itemCount: number;
  originalSum: number;
  catalogSum: number;
  hasItemDiscounts: boolean;
  hasBundleDiscount: boolean;
  bundleDiscountPercent: number;
  bundleDiscountAmount: number;
  bundleDiscountLabel: string;
  isFullGradeBundle: boolean;
  matchedFullGradeLabel: string;
  upsellHint: string;
  progressPercent: number;
  finalTotal: number;
  totalSavings: number;
}

function roundCurrency(value: number): number {
  return Math.round(value * 100) / 100;
}

function clampPercent(value: unknown, fallback: number): number {
  const num = Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(0, Math.min(90, Math.round(num)));
}

export function getStorePromoHeadline(settings?: StoreSettings): string {
  const mode = settings?.bundlePromoMode || 'tiered';
  if (mode === 'off') return '';
  if (mode === 'b2g1') {
    return 'عرض السلة: اشترِ مذكرتين واحصل على الثالثة مجاناً';
  }
  if (mode === 'flat') {
    const flatPct = clampPercent(settings?.flatBundlePercent, 30);
    return flatPct > 0 ? `خصم ${flatPct}% تلقائي عند طلب أكثر من مذكرة في السلة` : '';
  }
  const t2 = clampPercent(settings?.tier2Percent, 15);
  const t3 = clampPercent(settings?.tier3Percent, 30);
  const t4 = clampPercent(settings?.tier4Percent, 40);
  return `خصم تصاعدي في السلة: ${t2}% لمذكرتين · ${t3}% لـ 3 · ${t4}% لـ 4+`;
}

export function calculateCartPricing(
  notes: StudyNote[],
  settings?: StoreSettings,
  allPaidCatalogNotes?: StudyNote[]
): CartPricingSummary {
  const itemCount = notes.length;
  const originalSum = roundCurrency(
    notes.reduce(
      (sum, n) =>
        sum +
        (n.originalPrice && n.originalPrice > n.price ? n.originalPrice : Number(n.price) || 0),
      0
    )
  );
  const catalogSum = roundCurrency(
    notes.reduce((sum, n) => sum + (Number(n.price) || 0), 0)
  );
  const hasItemDiscounts = originalSum > catalogSum;

  const mode = settings?.bundlePromoMode || 'tiered';
  const tier2 = clampPercent(settings?.tier2Percent, 15);
  const tier3 = clampPercent(settings?.tier3Percent, 30);
  const tier4 = clampPercent(settings?.tier4Percent, 40);
  const flatPct = clampPercent(settings?.flatBundlePercent, 30);
  const fullGradePct = clampPercent(settings?.fullGradeBundlePercent, 35);

  let regularAmount = 0;
  let regularPercent = 0;
  let regularLabel = '';

  if (mode !== 'off' && catalogSum > 0) {
    if (mode === 'flat' && itemCount >= 2 && flatPct > 0) {
      regularPercent = flatPct;
      regularAmount = roundCurrency(catalogSum * (flatPct / 100));
      regularLabel = `خصم طلب أكثر من مذكرة (${flatPct}%)`;
    } else if (mode === 'b2g1' && itemCount >= 3) {
      const freeItemsCount = Math.floor(itemCount / 3);
      const sortedPrices = notes
        .map((n) => Math.max(0, Number(n.price) || 0))
        .sort((a, b) => a - b);
      regularAmount = roundCurrency(
        sortedPrices.slice(0, freeItemsCount).reduce((s, p) => s + p, 0)
      );
      regularPercent = catalogSum > 0 ? Math.round((regularAmount / catalogSum) * 100) : 0;
      regularLabel =
        freeItemsCount === 1
          ? 'عرض اشترِ 2 واحصل على الثالثة مجاناً'
          : `عرض اشترِ 2 واحصل على 1 مجاناً (${freeItemsCount} مجانية)`;
    } else if (mode === 'tiered' && itemCount >= 2) {
      const pct = itemCount === 2 ? tier2 : itemCount === 3 ? tier3 : tier4;
      if (pct > 0) {
        regularPercent = pct;
        regularAmount = roundCurrency(catalogSum * (pct / 100));
        regularLabel = `خصم الكمية (${pct}% لـ ${itemCount} مذكرات)`;
      }
    }
  }

  // Check if the cart includes every paid note of a single grade (requiring at least 3 paid notes in that grade)
  let matchedFullGradeLabel = '';
  let gradeBonusAmount = 0;
  if (
    mode !== 'off' &&
    fullGradePct > 0 &&
    itemCount >= 3 &&
    allPaidCatalogNotes &&
    allPaidCatalogNotes.length >= 3
  ) {
    const cartIds = new Set(notes.map((n) => n.id));
    const byGrade = new Map<string, StudyNote[]>();
    for (const catNote of allPaidCatalogNotes) {
      if (catNote.price <= 0) continue;
      const g = normalizeGradeLabel(catNote.grade);
      const list = byGrade.get(g) || [];
      list.push(catNote);
      byGrade.set(g, list);
    }
    for (const [gLabel, gradeNotes] of byGrade.entries()) {
      if (gradeNotes.length >= 3 && gradeNotes.every((gn) => cartIds.has(gn.id))) {
        matchedFullGradeLabel = gLabel;
        gradeBonusAmount = roundCurrency(catalogSum * (fullGradePct / 100));
        break;
      }
    }
  }

  const useFullGradeBonus = Boolean(matchedFullGradeLabel) && gradeBonusAmount > regularAmount;
  const bundleDiscountAmount = useFullGradeBonus ? gradeBonusAmount : regularAmount;
  const bundleDiscountPercent = useFullGradeBonus ? fullGradePct : regularPercent;
  const bundleDiscountLabel = useFullGradeBonus
    ? `خصم باقة ${matchedFullGradeLabel} الكاملة (${fullGradePct}%)`
    : regularLabel;
  const hasBundleDiscount = bundleDiscountAmount > 0;

  const finalTotal = roundCurrency(Math.max(0, catalogSum - bundleDiscountAmount));
  const totalSavings = roundCurrency(Math.max(0, originalSum - finalTotal));
  const cur = settings?.currency || 'ر.س';

  let upsellHint = '';
  let progressPercent = 0;
  if (mode === 'off') {
    progressPercent = itemCount > 0 ? 100 : 0;
  } else if (mode === 'b2g1') {
    const rem = itemCount % 3;
    progressPercent = rem === 0 && itemCount >= 3 ? 100 : Math.round((rem / 3) * 100);
    if (itemCount === 1) {
      upsellHint = 'أضف مذكرتين إضافيتين لتحصل على الثالثة مجاناً!';
    } else if (itemCount > 0 && rem === 2) {
      upsellHint = 'باقي مذكرة واحدة فقط لتحصل على الأقل سعراً مجاناً!';
    } else if (itemCount >= 3 && rem === 0) {
      upsellHint = `تم تفعيل عرض اشترِ 2 واحصل على الثالثة مجاناً — وفّرت ${bundleDiscountAmount} ${cur}!`;
    } else if (itemCount > 3 && rem === 1) {
      upsellHint = `تم خصم ${bundleDiscountAmount} ${cur}! أضف مذكرتين لهدية إضافية.`;
    }
  } else if (mode === 'flat') {
    progressPercent = itemCount >= 2 ? 100 : itemCount === 1 ? 50 : 0;
    if (itemCount === 1 && flatPct > 0) {
      upsellHint = `أضف مذكرة أخرى لتحصل على خصم ${flatPct}% تلقائياً!`;
    } else if (itemCount >= 2 && flatPct > 0) {
      upsellHint = `تم تفعيل خصم ${flatPct}% على سلتك — وفّرت ${bundleDiscountAmount} ${cur}!`;
    }
  } else {
    progressPercent = Math.min(100, Math.round((itemCount / 4) * 100));
    if (itemCount === 1) {
      upsellHint = `أضف مذكرة ثانية لخصم ${tier2}%، أو 4 مذكرات للوصول لخصم ${tier4}%!`;
    } else if (itemCount === 2) {
      upsellHint =
        tier3 > tier2
          ? `تم تفعيل خصم ${tier2}% (وفّرت ${bundleDiscountAmount} ${cur})! أضف مذكرة ثالثة لرفع الخصم إلى ${tier3}%`
          : `تم تفعيل خصم ${tier2}% على طلبك (وفّرت ${bundleDiscountAmount} ${cur})!`;
    } else if (itemCount === 3) {
      upsellHint =
        tier4 > tier3
          ? `خصمك الحالي ${tier3}% (وفّرت ${bundleDiscountAmount} ${cur})! أضف مذكرة رابعة ليصبح الخصم ${tier4}%`
          : `تم تفعيل خصم ${tier3}% على طلبك (وفّرت ${bundleDiscountAmount} ${cur})!`;
    } else if (itemCount >= 4) {
      upsellHint = useFullGradeBonus
        ? `تم تفعيل أعلى خصم: باقة الصف الكامل (${fullGradePct}%) — وفّرت ${bundleDiscountAmount} ${cur}!`
        : `ممتاز! تم تفعيل أعلى شريحة خصم (${tier4}%) — وفّرت ${bundleDiscountAmount} ${cur}!`;
    }
  }

  return {
    itemCount,
    originalSum,
    catalogSum,
    hasItemDiscounts,
    hasBundleDiscount,
    bundleDiscountPercent,
    bundleDiscountAmount,
    bundleDiscountLabel,
    isFullGradeBundle: useFullGradeBonus,
    matchedFullGradeLabel,
    upsellHint,
    progressPercent,
    finalTotal,
    totalSavings,
  };
}

export function calculateBundlePricing(
  bundle: Pick<StoreBundle, 'title' | 'discountMode' | 'discountPercent' | 'customPrice'>,
  notes: StudyNote[],
  settings?: StoreSettings,
  allPaidCatalogNotes?: StudyNote[]
): CartPricingSummary {
  if (!bundle || bundle.discountMode === 'auto') {
    return calculateCartPricing(notes, settings, allPaidCatalogNotes);
  }

  const itemCount = notes.length;
  const originalSum = roundCurrency(
    notes.reduce(
      (sum, n) =>
        sum +
        (n.originalPrice && n.originalPrice > n.price ? n.originalPrice : Number(n.price) || 0),
      0
    )
  );
  const catalogSum = roundCurrency(
    notes.reduce((sum, n) => sum + (Number(n.price) || 0), 0)
  );
  const hasItemDiscounts = originalSum > catalogSum;

  let finalTotal = catalogSum;
  let bundleDiscountAmount = 0;
  let bundleDiscountPercent = 0;
  let bundleDiscountLabel = '';

  if (bundle.discountMode === 'percent') {
    const pct = clampPercent(bundle.discountPercent, 0);
    bundleDiscountPercent = pct;
    bundleDiscountAmount = roundCurrency(catalogSum * (pct / 100));
    finalTotal = roundCurrency(Math.max(0, catalogSum - bundleDiscountAmount));
    bundleDiscountLabel = pct > 0 ? `خصم ${bundle.title} (${pct}%)` : '';
  } else if (bundle.discountMode === 'fixed') {
    const rawFixed = Math.max(0, Number(bundle.customPrice) || 0);
    finalTotal = roundCurrency(rawFixed);
    bundleDiscountAmount = roundCurrency(Math.max(0, catalogSum - finalTotal));
    bundleDiscountPercent =
      catalogSum > 0 && bundleDiscountAmount > 0
        ? Math.round((bundleDiscountAmount / catalogSum) * 100)
        : 0;
    bundleDiscountLabel = `سعر خاص لباقة ${bundle.title}`;
  }

  const totalSavings = roundCurrency(Math.max(0, originalSum - finalTotal));
  const cur = settings?.currency || 'ر.س';

  return {
    itemCount,
    originalSum,
    catalogSum,
    hasItemDiscounts,
    hasBundleDiscount: bundleDiscountAmount > 0,
    bundleDiscountPercent,
    bundleDiscountAmount,
    bundleDiscountLabel,
    isFullGradeBundle: false,
    matchedFullGradeLabel: '',
    upsellHint:
      totalSavings > 0
        ? `تم تطبيق عرض ${bundle.title} — وفّرت ${totalSavings} ${cur}!`
        : '',
    progressPercent: 100,
    finalTotal,
    totalSavings,
  };
}

export function resolveCartPricingWithBundles(
  notes: StudyNote[],
  settings?: StoreSettings,
  allPaidCatalogNotes?: StudyNote[],
  activeBundles?: StoreBundle[]
): CartPricingSummary {
  const base = calculateCartPricing(notes, settings, allPaidCatalogNotes);
  if (!activeBundles || activeBundles.length === 0 || notes.length < 2) {
    return base;
  }

  const cartById = new Map(notes.map((n) => [n.id, n]));
  const matchingCustomPricings: CartPricingSummary[] = [];

  for (const bundle of activeBundles) {
    if (!bundle.isActive || bundle.discountMode === 'auto') continue;
    const bundleIds = Array.from(new Set(bundle.noteIds || []));
    if (bundleIds.length < 2) continue;
    if (!bundleIds.every((id) => cartById.has(id))) continue;

    const bundleNotes = bundleIds
      .map((id) => cartById.get(id))
      .filter((n): n is StudyNote => Boolean(n));

    if (bundleIds.length === notes.length) {
      matchingCustomPricings.push(
        calculateBundlePricing(bundle, bundleNotes, settings, allPaidCatalogNotes)
      );
      continue;
    }

    // Bundle + additional notes in cart: apply bundle's configured pricing to its notes and normal pricing to remaining notes
    const bundleSet = new Set(bundleIds);
    const remainingNotes = notes.filter((n) => !bundleSet.has(n.id));
    const bundlePart = calculateBundlePricing(bundle, bundleNotes, settings, allPaidCatalogNotes);
    const restPart = calculateCartPricing(remainingNotes, settings, allPaidCatalogNotes);

    const combinedOriginal = roundCurrency(bundlePart.originalSum + restPart.originalSum);
    const combinedCatalog = roundCurrency(bundlePart.catalogSum + restPart.catalogSum);
    const combinedFinal = roundCurrency(bundlePart.finalTotal + restPart.finalTotal);
    const combinedDiscountAmount = roundCurrency(Math.max(0, combinedCatalog - combinedFinal));
    const combinedDiscountPercent =
      combinedCatalog > 0 && combinedDiscountAmount > 0
        ? Math.round((combinedDiscountAmount / combinedCatalog) * 100)
        : 0;
    const combinedTotalSavings = roundCurrency(Math.max(0, combinedOriginal - combinedFinal));
    const cur = settings?.currency || 'ر.س';

    matchingCustomPricings.push({
      itemCount: notes.length,
      originalSum: combinedOriginal,
      catalogSum: combinedCatalog,
      hasItemDiscounts: combinedOriginal > combinedCatalog,
      hasBundleDiscount: combinedDiscountAmount > 0,
      bundleDiscountPercent: combinedDiscountPercent,
      bundleDiscountAmount: combinedDiscountAmount,
      bundleDiscountLabel:
        bundlePart.bundleDiscountLabel || `سعر باقة ${bundle.title}`,
      isFullGradeBundle: false,
      matchedFullGradeLabel: '',
      upsellHint:
        combinedTotalSavings > 0
          ? `تم تطبيق عرض ${bundle.title} — وفّرت ${combinedTotalSavings} ${cur}!`
          : '',
      progressPercent: 100,
      finalTotal: combinedFinal,
      totalSavings: combinedTotalSavings,
    });
  }

  if (matchingCustomPricings.length === 0) {
    return base;
  }

  return matchingCustomPricings.reduce((lowest, candidate) =>
    candidate.finalTotal < lowest.finalTotal ? candidate : lowest
  );
}

export function buildWhatsAppCartMessage(
  notes: StudyNote[],
  settings: StoreSettings,
  allPaidCatalogNotes?: StudyNote[],
  customBundle?: StoreBundle | null,
  activeBundles?: StoreBundle[]
): string {
  const pricing = customBundle
    ? calculateBundlePricing(customBundle, notes, settings, allPaidCatalogNotes)
    : resolveCartPricingWithBundles(notes, settings, allPaidCatalogNotes, activeBundles);

  const lines = [
    customBundle
      ? `السلام عليكم، أرغب في شراء «${customBundle.title}»:`
      : 'السلام عليكم، أرغب في شراء المذكرات التالية من السلة:',
    ...notes.map((n, idx) => {
      const priceText =
        n.originalPrice && n.originalPrice > n.price
          ? `${n.price} ${settings.currency} (قبل الخصم ${n.originalPrice})`
          : `${n.price} ${settings.currency}`;
      return `${idx + 1}. ${n.title} (${n.grade} - ${n.subject}) — ${priceText}`;
    }),
    '──────────',
    `عدد المذكرات: ${pricing.itemCount}`,
  ];

  if (pricing.hasItemDiscounts) {
    lines.push(`الإجمالي قبل الخصم: ${pricing.originalSum} ${settings.currency}`);
  }
  if (pricing.hasBundleDiscount) {
    lines.push(`المجموع: ${pricing.catalogSum} ${settings.currency}`);
    lines.push(`${pricing.bundleDiscountLabel}: -${pricing.bundleDiscountAmount} ${settings.currency}`);
  }
  lines.push(`الإجمالي المطلوب: ${pricing.finalTotal} ${settings.currency}`);
  lines.push('يرجى إرسال كود تحميل واحد لجميع المذكرات بعد تأكيد التحويل.');

  return lines.join('\n');
}

export function buildWhatsAppCartUrl(
  notes: StudyNote[],
  settings: StoreSettings,
  allPaidCatalogNotes?: StudyNote[],
  customBundle?: StoreBundle | null,
  activeBundles?: StoreBundle[]
): string {
  const cleanPhone = normalizeWhatsAppInternational(settings.whatsappNumber);
  const message = buildWhatsAppCartMessage(
    notes,
    settings,
    allPaidCatalogNotes,
    customBundle,
    activeBundles
  );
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

