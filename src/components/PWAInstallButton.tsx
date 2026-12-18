import { useEffect, useState } from 'react';
import {
  Check,
  CheckCircle2,
  Copy,
  Download,
  ExternalLink,
  HelpCircle,
  Share,
  Smartphone,
  X,
} from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

const DEFAULT_OFFICIAL_ORIGIN = 'https://store-osama-ibrahem.vercel.app';

interface PWAInstallBottomBoxProps {
  appIconUrl?: string;
  officialOrigin?: string;
  extraBottomPadding?: boolean;
}

export function PWAInstallBottomBox({
  appIconUrl,
  officialOrigin = DEFAULT_OFFICIAL_ORIGIN,
  extraBottomPadding = false,
}: PWAInstallBottomBoxProps) {
  const {
    isInstallable,
    isInstalled,
    isIOS,
    isInAppBrowser,
    isPreviewEnvironment,
    install,
  } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [iconImgError, setIconImgError] = useState(false);

  useEffect(() => {
    setIconImgError(false);
  }, [appIconUrl]);

  const resolvedIconSrc = !iconImgError ? appIconUrl?.trim() || '/pwa-192x192.png' : '';
  const targetShareOrigin = isPreviewEnvironment
    ? officialOrigin
    : typeof window !== 'undefined'
    ? window.location.origin
    : officialOrigin;

  const handleInstallClick = async () => {
    if (isInstallable && !isPreviewEnvironment) {
      const accepted = await install();
      if (!accepted) {
        setShowGuideModal(true);
      }
      return;
    }
    setShowGuideModal(true);
  };

  const handleCopyStoreUrl = async () => {
    if (typeof window === 'undefined') return;
    try {
      await navigator.clipboard.writeText(targetShareOrigin);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <section
      id="install-app"
      aria-label="تثبيت تطبيق مكتبة أسامة إبراهيم"
      className={`max-w-6xl mx-auto px-3 sm:px-6 pt-3 ${
        extraBottomPadding ? 'pb-20 md:pb-8' : 'pb-8'
      }`}
    >
      {isInstalled ? (
        <div className="bg-white/95 border border-[#E5E3DC] rounded-xl px-4 py-3 flex items-center justify-between gap-3">
          <div className="flex items-center gap-3 min-w-0">
            <div className="w-10 h-10 rounded-xl bg-[#0F5C4D] border border-[#E5E3DC] overflow-hidden shrink-0 flex items-center justify-center">
              {resolvedIconSrc ? (
                <img
                  src={resolvedIconSrc}
                  alt="تطبيق مكتبة أسامة إبراهيم"
                  onError={() => setIconImgError(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <Smartphone className="w-5 h-5 text-white" />
              )}
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 text-xs font-extrabold text-[#141413]">
                <CheckCircle2 className="w-4 h-4 text-[#0F5C4D] shrink-0" />
                <span className="truncate">تطبيق مكتبة أسامة إبراهيم مثبت ويعمل مباشرة</span>
              </div>
              <p className="text-[11px] text-[#5C5A54] truncate mt-0.5">
                مرتبط بالموقع الرسمي — أي تعديل أو مذكرة جديدة تظهر هنا فوراً
              </p>
            </div>
          </div>
        </div>
      ) : (
        <div className="bg-white border border-[#E5E3DC] rounded-2xl p-4 sm:p-5 shadow-[0_2px_10px_rgba(20,20,19,0.04)] flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-center gap-3.5 min-w-0">
            <div className="w-14 h-14 sm:w-16 sm:h-16 rounded-2xl bg-[#0F5C4D] border border-[#E5E3DC] overflow-hidden shrink-0 shadow-xs flex items-center justify-center">
              {resolvedIconSrc ? (
                <img
                  src={resolvedIconSrc}
                  alt="شعار تطبيق مكتبة أسامة إبراهيم"
                  onError={() => setIconImgError(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <Smartphone className="w-7 h-7 text-white" />
              )}
            </div>

            <div className="min-w-0 space-y-1">
              <h2 className="text-sm sm:text-base font-extrabold text-[#141413] leading-snug">
                تطبيق مكتبة أسامة إبراهيم
              </h2>
              <p className="text-xs text-[#5C5A54] leading-relaxed">
                ثبّت المكتبة على الشاشة الرئيسية للوصول السريع بدون متجر تطبيقات.
              </p>
              <div className="text-[11px] font-semibold text-[#0F5C4D] flex flex-wrap items-center gap-x-2 gap-y-0.5">
                <span>تصفّح كامل الصفحات</span>
                <span aria-hidden="true">·</span>
                <span>مربوط بالموقع ويتحدّث معه تلقائياً</span>
              </div>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0 flex-wrap sm:flex-nowrap">
            <button
              type="button"
              onClick={handleInstallClick}
              className="flex-1 sm:flex-initial inline-flex items-center justify-center gap-2 px-5 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs sm:text-sm font-bold rounded-xl transition-colors whitespace-nowrap shadow-xs"
            >
              <Download className="w-4 h-4 shrink-0" />
              <span>تثبيت التطبيق</span>
            </button>

            <button
              type="button"
              onClick={() => setShowGuideModal(true)}
              className="inline-flex items-center justify-center gap-1.5 px-3.5 py-2.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs font-semibold rounded-xl transition-colors whitespace-nowrap shrink-0"
            >
              <HelpCircle className="w-4 h-4 text-[#0F5C4D] shrink-0" />
              <span>الطريقة</span>
            </button>
          </div>
        </div>
      )}

      {showGuideModal && (
        <div
          className="fixed inset-0 z-50 bg-[#141413]/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="تثبيت تطبيق مكتبة أسامة إبراهيم"
        >
          <div className="bg-white border border-[#E5E3DC] rounded-2xl w-full max-w-md p-6 shadow-xl relative text-right max-h-[90vh] overflow-y-auto">
            <button
              type="button"
              onClick={() => setShowGuideModal(false)}
              aria-label="إغلاق"
              className="absolute left-4 top-4 p-1.5 text-[#5C5A54] hover:text-[#141413] hover:bg-[#F2EFE9] rounded-lg transition-colors"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="w-16 h-16 rounded-2xl bg-[#0F5C4D] text-white flex items-center justify-center mx-auto mb-3 shadow-sm overflow-hidden border border-[#E5E3DC]">
              {resolvedIconSrc ? (
                <img
                  src={resolvedIconSrc}
                  alt="تطبيق مكتبة أسامة إبراهيم"
                  onError={() => setIconImgError(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <Smartphone className="w-7 h-7" />
              )}
            </div>

            <h3 className="text-base font-extrabold text-[#141413] text-center mb-1">
              تثبيت تطبيق مكتبة أسامة إبراهيم
            </h3>
            <p className="text-xs text-[#5C5A54] text-center mb-4">
              يعمل مباشرة من موقعك الرسمي وتتزامن معه جميع التعديلات والمذكرات فوراً
            </p>

            {(isPreviewEnvironment || isInAppBrowser) && (
              <div className="mb-3.5 bg-amber-50 border border-amber-200 rounded-xl p-3 space-y-2 text-xs text-amber-950">
                <p className="font-bold leading-relaxed">
                  {isPreviewEnvironment
                    ? 'تنبيه: أنت تتصفح الآن من رابط المعاينة المؤقت. لربط التطبيق بالموقع الرسمي وفتح كل الصفحات بشكل دائم، افتح الموقع الرسمي أولاً ثم اضغط «تثبيت التطبيق»:'
                    : 'أنت تتصفح من داخل تطبيق تواصل (تيك توك / واتساب). افتح الرابط في متصفح Chrome أو Safari أولاً حتى يظهر زر التثبيت الصحيح:'}
                </p>
                <div className="flex flex-wrap items-center gap-2">
                  <a
                    href={`${officialOrigin}/#install-app`}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-[11px] font-bold rounded-lg transition-colors"
                  >
                    <ExternalLink className="w-3.5 h-3.5 shrink-0" />
                    <span>فتح الموقع الرسمي للتثبيت</span>
                  </a>
                </div>
              </div>
            )}

            {isIOS ? (
              <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl p-3.5 space-y-2.5 text-xs text-[#141413]">
                <div className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-md bg-[#0F5C4D] text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                    1
                  </span>
                  <p className="leading-relaxed">
                    افتح الموقع الرسمي في متصفح <strong className="font-bold">Safari</strong>، ثم
                    اضغط زر{' '}
                    <span className="inline-flex items-center gap-1 font-bold text-[#0F5C4D]">
                      المشاركة <Share className="w-3.5 h-3.5 inline" />
                    </span>{' '}
                    أسفل الشاشة.
                  </p>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-md bg-[#0F5C4D] text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                    2
                  </span>
                  <p className="leading-relaxed">
                    اختر <strong className="font-bold">«إضافة إلى الصفحة الرئيسية»</strong> (Add to
                    Home Screen) ثم اضغط «إضافة».
                  </p>
                </div>
              </div>
            ) : (
              <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl p-3.5 space-y-2.5 text-xs text-[#141413]">
                <div className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-md bg-[#0F5C4D] text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                    1
                  </span>
                  <p className="leading-relaxed">
                    افتح رابط <strong className="font-bold">مكتبة أسامة إبراهيم</strong> في متصفح{' '}
                    <strong className="font-bold">Chrome</strong> مباشرة (وليس من داخل تيك توك أو
                    شاشة المعاينة).
                  </p>
                </div>
                <div className="flex items-start gap-2.5">
                  <span className="w-5 h-5 rounded-md bg-[#0F5C4D] text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                    2
                  </span>
                  <p className="leading-relaxed">
                    اضغط قائمة <strong className="font-bold">⋮</strong> أعلى المتصفح واختر{' '}
                    <strong className="font-bold">«تثبيت التطبيق»</strong> أو «إضافة إلى الشاشة
                    الرئيسية».
                  </p>
                </div>
              </div>
            )}

            <div className="mt-4 flex flex-col gap-2">
              {isInstallable && !isPreviewEnvironment && (
                <button
                  type="button"
                  onClick={async () => {
                    const ok = await install();
                    if (ok) setShowGuideModal(false);
                  }}
                  className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-bold rounded-xl transition-colors"
                >
                  <Download className="w-4 h-4 shrink-0" />
                  <span>تثبيت التطبيق الآن</span>
                </button>
              )}
              <button
                type="button"
                onClick={handleCopyStoreUrl}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#FAF9F6] hover:bg-[#F2EFE9] border border-[#E5E3DC] text-[#141413] text-xs font-semibold rounded-xl transition-colors"
              >
                {copiedUrl ? (
                  <>
                    <Check className="w-3.5 h-3.5 text-[#0F5C4D]" />
                    <span>تم نسخ رابط الموقع الرسمي</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5 text-[#0F5C4D]" />
                    <span>نسخ رابط الموقع الرسمي لفتحه في المتصفح</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="w-full py-2 text-[#5C5A54] hover:text-[#141413] text-xs font-semibold rounded-xl transition-colors"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

export function OfflineIndicator() {
  const isOnline = useOnlineStatus();

  if (isOnline) return null;

  return (
    <div className="fixed bottom-4 left-4 z-50 flex items-center gap-2 rounded-lg bg-amber-600 px-3 py-1.5 text-xs font-semibold text-white shadow-lg">
      <span className="h-2 w-2 rounded-full bg-white animate-pulse" />
      <span>وضع عدم الاتصال — يتم عرض البيانات المحفوظة مؤقتاً</span>
    </div>
  );
}
