import { useState } from 'react';
import { Check, Copy, Share, Smartphone, X } from 'lucide-react';
import { useOnlineStatus, usePWAInstall } from '../hooks/usePWAInstall';

export function PWAInstallButton() {
  const { isInstallable, isInstalled, isIOS, install } = usePWAInstall();
  const [showGuideModal, setShowGuideModal] = useState(false);
  const [copiedUrl, setCopiedUrl] = useState(false);
  const [iconImgError, setIconImgError] = useState(false);

  // Suppress install CTA cleanly once running inside the installed standalone app
  if (isInstalled) {
    return null;
  }

  const handleInstallClick = async () => {
    if (isInstallable) {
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
      await navigator.clipboard.writeText(window.location.origin);
      setCopiedUrl(true);
      setTimeout(() => setCopiedUrl(false), 2000);
    } catch {
      // Ignore clipboard failures
    }
  };

  return (
    <>
      <button
        type="button"
        onClick={handleInstallClick}
        title="تثبيت متجر أستاذ أسامة كتطبيق على جهازك"
        className="inline-flex items-center gap-1.5 px-2.5 sm:px-3 py-1.5 bg-[#FAF9F6] border border-[#0F5C4D]/35 hover:bg-[#0F5C4D]/10 text-[#0F5C4D] text-[11px] sm:text-xs font-bold rounded-lg transition-colors whitespace-nowrap shrink-0 shadow-[0_1px_2px_rgba(15,92,77,0.06)]"
      >
        {!iconImgError ? (
          <img
            src="/pwa-192x192.png"
            alt=""
            aria-hidden="true"
            onError={() => setIconImgError(true)}
            className="w-4 h-4 rounded-[4px] object-cover shrink-0"
          />
        ) : (
          <Smartphone className="w-3.5 h-3.5 shrink-0" />
        )}
        <span>تثبيت التطبيق</span>
      </button>

      {showGuideModal && (
        <div
          className="fixed inset-0 z-50 bg-[#141413]/75 backdrop-blur-sm flex items-center justify-center p-4"
          role="dialog"
          aria-modal="true"
          aria-label="تثبيت تطبيق المتجر"
        >
          <div className="bg-white border border-[#E5E3DC] rounded-xl w-full max-w-sm p-6 shadow-xl relative text-right">
            <button
              type="button"
              onClick={() => setShowGuideModal(false)}
              aria-label="إغلاق"
              className="absolute left-4 top-4 p-1.5 text-[#5C5A54] hover:text-[#141413] hover:bg-[#F2EFE9] rounded-lg transition-colors"
            >
              <X className="w-4 h-4" />
            </button>

            <div className="w-14 h-14 rounded-2xl bg-[#0F5C4D] text-white flex items-center justify-center mx-auto mb-3 shadow-sm overflow-hidden border border-[#E5E3DC]">
              {!iconImgError ? (
                <img
                  src="/pwa-192x192.png"
                  alt="أيقونة تطبيق متجر أستاذ أسامة"
                  onError={() => setIconImgError(true)}
                  className="w-full h-full object-cover"
                />
              ) : (
                <Smartphone className="w-6 h-6" />
              )}
            </div>

            <h2 className="text-base font-extrabold text-[#141413] text-center mb-1">
              تثبيت متجر أستاذ أسامة كتطبيق
            </h2>
            <p className="text-xs text-[#5C5A54] text-center mb-4">
              يعمل مباشرة من الشاشة الرئيسية بدون الحاجة لمتجر التطبيقات
            </p>

            {isIOS ? (
              <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg p-3.5 space-y-2.5 text-xs text-[#141413]">
                <div className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-md bg-[#0F5C4D] text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                    1
                  </span>
                  <p className="leading-relaxed">
                    افتح المتجر في متصفح <strong className="font-bold">Safari</strong>، ثم اضغط على زر{' '}
                    <span className="inline-flex items-center gap-1 font-bold text-[#0F5C4D]">
                      المشاركة <Share className="w-3.5 h-3.5 inline" />
                    </span>{' '}
                    أسفل الشاشة.
                  </p>
                </div>
                <div className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-md bg-[#0F5C4D] text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                    2
                  </span>
                  <p className="leading-relaxed">
                    اختر <strong className="font-bold">«إضافة إلى الصفحة الرئيسية»</strong> (Add to Home Screen) ثم اضغط «إضافة».
                  </p>
                </div>
              </div>
            ) : (
              <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg p-3.5 space-y-2.5 text-xs text-[#141413]">
                <div className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-md bg-[#0F5C4D] text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                    1
                  </span>
                  <p className="leading-relaxed">
                    إذا كنت تتصفح من داخل تيك توك أو واتساب، افتح الرابط أولاً في متصفح{' '}
                    <strong className="font-bold">Chrome</strong>.
                  </p>
                </div>
                <div className="flex items-start gap-2">
                  <span className="w-5 h-5 rounded-md bg-[#0F5C4D] text-white font-bold text-[11px] flex items-center justify-center shrink-0">
                    2
                  </span>
                  <p className="leading-relaxed">
                    اضغط قائمة <strong className="font-bold">⋮</strong> أعلى المتصفح واختر{' '}
                    <strong className="font-bold">«تثبيت التطبيق»</strong> أو «إضافة إلى الشاشة الرئيسية».
                  </p>
                </div>
              </div>
            )}

            <div className="mt-4 flex flex-col gap-2">
              <button
                type="button"
                onClick={handleCopyStoreUrl}
                className="w-full inline-flex items-center justify-center gap-1.5 px-4 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-semibold rounded-lg transition-colors"
              >
                {copiedUrl ? (
                  <>
                    <Check className="w-3.5 h-3.5" />
                    <span>تم نسخ رابط المتجر</span>
                  </>
                ) : (
                  <>
                    <Copy className="w-3.5 h-3.5" />
                    <span>نسخ رابط المتجر لفتحه في المتصفح</span>
                  </>
                )}
              </button>
              <button
                type="button"
                onClick={() => setShowGuideModal(false)}
                className="w-full py-2 bg-[#FAF9F6] hover:bg-[#F2EFE9] border border-[#E5E3DC] text-[#5C5A54] text-xs font-semibold rounded-lg transition-colors"
              >
                إغلاق
              </button>
            </div>
          </div>
        </div>
      )}
    </>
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
