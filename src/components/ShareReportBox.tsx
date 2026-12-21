import { useMemo, useState } from 'react';
import { Check, Copy, MessageCircle, Settings2 } from 'lucide-react';
import {
  loadStudentReportPrefs,
  normalizeWhatsAppDigits,
  saveStudentReportPrefs,
} from '../lib/studentProgress';

interface ShareReportBoxProps {
  /** Report text generator receiving optional student name */
  buildReportText: (studentName: string) => string;
  /** Optional saved student name from parent modal */
  initialStudentName?: string;
  /** Optional default phone placeholder hint */
  defaultPhoneHint?: string;
}

export function ShareReportBox({
  buildReportText,
  initialStudentName,
  defaultPhoneHint = '05xxxxxxxx',
}: ShareReportBoxProps) {
  const initialPrefs = useMemo(() => loadStudentReportPrefs(), []);
  const [studentName, setStudentName] = useState(
    initialStudentName !== undefined ? initialStudentName : initialPrefs.studentName
  );
  const [recipientPhone, setRecipientPhone] = useState(initialPrefs.recipientPhone);
  const [showOptions, setShowOptions] = useState(false);
  const [copied, setCopied] = useState(false);

  const reportText = useMemo(
    () => buildReportText(studentName.trim()),
    [buildReportText, studentName]
  );

  const normalizedDigits = useMemo(
    () => normalizeWhatsAppDigits(recipientPhone),
    [recipientPhone]
  );

  // Works immediately with 1 tap even without a phone number (opens WhatsApp contact picker)
  const waHref = `https://wa.me/${normalizedDigits}?text=${encodeURIComponent(reportText)}`;

  const persistPrefs = (nextName: string, nextPhone: string) => {
    saveStudentReportPrefs({
      studentName: nextName,
      recipientPhone: nextPhone,
    });
  };

  const handleCopy = async () => {
    try {
      await navigator.clipboard.writeText(reportText);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 2000);
    } catch {
      const el = document.createElement('textarea');
      el.value = reportText;
      el.style.position = 'fixed';
      el.style.opacity = '0';
      document.body.appendChild(el);
      el.select();
      try {
        document.execCommand('copy');
        setCopied(true);
        window.setTimeout(() => setCopied(false), 2000);
      } finally {
        document.body.removeChild(el);
      }
    }
  };

  return (
    <div className="bg-white border border-[#E5E3DC] rounded-2xl p-4 space-y-3">
      <div className="flex items-center justify-between gap-2">
        <div className="text-xs sm:text-sm font-extrabold text-[#141413]">
          مشاركة التقرير عبر واتساب
        </div>
        <button
          type="button"
          onClick={() => setShowOptions((prev) => !prev)}
          className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F5C4D] hover:underline whitespace-nowrap shrink-0"
        >
          <Settings2 className="w-3.5 h-3.5" />
          <span>{showOptions ? 'إخفاء الخيارات' : 'تخصيص الرقم / الاسم'}</span>
        </button>
      </div>

      {showOptions && (
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          <label className="block space-y-1">
            <span className="block text-[11px] font-bold text-[#5C5A54]">اسم الطالب</span>
            <input
              type="text"
              maxLength={60}
              value={studentName}
              onChange={(e) => {
                const val = e.target.value;
                setStudentName(val);
                persistPrefs(val, recipientPhone);
              }}
              placeholder="مثال: عبدالله محمد"
              className="w-full px-3 py-2 bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl text-xs font-bold text-[#141413] focus:outline-none focus:border-[#0F5C4D] focus:bg-white"
            />
          </label>

          <label className="block space-y-1">
            <span className="block text-[11px] font-bold text-[#5C5A54]">
              رقم واتساب محدد (اختياري)
            </span>
            <input
              type="tel"
              dir="ltr"
              maxLength={24}
              value={recipientPhone}
              onChange={(e) => {
                const val = e.target.value;
                setRecipientPhone(val);
                persistPrefs(studentName, val);
              }}
              placeholder={defaultPhoneHint}
              className="w-full px-3 py-2 bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl text-xs text-[#141413] text-right font-mono-num focus:outline-none focus:border-[#0F5C4D] focus:bg-white"
            />
          </label>
        </div>
      )}

      <div className="flex items-center gap-2">
        <a
          href={waHref}
          target="_blank"
          rel="noopener noreferrer"
          onClick={() => persistPrefs(studentName, recipientPhone)}
          className="flex-1 min-h-[46px] inline-flex items-center justify-center gap-2 px-4 py-2.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs sm:text-sm font-extrabold rounded-xl transition-colors whitespace-nowrap"
        >
          <MessageCircle className="w-4 h-4 shrink-0" />
          <span>
            {normalizedDigits ? 'إرسال للرقم المحدد' : 'إرسال التقرير واتساب'}
          </span>
        </a>

        <button
          type="button"
          onClick={handleCopy}
          className="min-h-[46px] inline-flex items-center justify-center gap-1.5 px-4 py-2.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs font-bold rounded-xl transition-colors whitespace-nowrap shrink-0"
        >
          {copied ? (
            <>
              <Check className="w-4 h-4 text-[#0F5C4D]" />
              <span>تم النسخ</span>
            </>
          ) : (
            <>
              <Copy className="w-4 h-4" />
              <span>نسخ</span>
            </>
          )}
        </button>
      </div>
    </div>
  );
}
