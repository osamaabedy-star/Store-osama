import { useMemo, useState } from 'react';
import { Check, Copy, MessageCircle, Send } from 'lucide-react';
import {
  loadStudentReportPrefs,
  normalizeWhatsAppDigits,
  saveStudentReportPrefs,
} from '../lib/studentProgress';

interface ShareReportBoxProps {
  /** Report text generator receiving optional student name */
  buildReportText: (studentName: string) => string;
  /** Optional default phone placeholder hint */
  defaultPhoneHint?: string;
}

export function ShareReportBox({
  buildReportText,
  defaultPhoneHint = '05xxxxxxxx',
}: ShareReportBoxProps) {
  const initialPrefs = useMemo(() => loadStudentReportPrefs(), []);
  const [studentName, setStudentName] = useState(initialPrefs.studentName);
  const [recipientPhone, setRecipientPhone] = useState(initialPrefs.recipientPhone);
  const [copied, setCopied] = useState(false);

  const reportText = useMemo(
    () => buildReportText(studentName.trim()),
    [buildReportText, studentName]
  );

  const normalizedDigits = useMemo(
    () => normalizeWhatsAppDigits(recipientPhone),
    [recipientPhone]
  );

  const waHref = normalizedDigits
    ? `https://wa.me/${normalizedDigits}?text=${encodeURIComponent(reportText)}`
    : '';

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
      // Fallback textarea selection if clipboard permission is blocked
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
    <div className="bg-white border border-[#E5E3DC] rounded-xl p-3.5 sm:p-4 space-y-3">
      <div className="flex items-center justify-between gap-2 pb-2 border-b border-[#E5E3DC]">
        <div className="flex items-center gap-2 min-w-0">
          <div className="w-7 h-7 rounded-lg bg-[#0F5C4D]/10 text-[#0F5C4D] flex items-center justify-center shrink-0">
            <Send className="w-3.5 h-3.5" />
          </div>
          <div className="min-w-0">
            <h4 className="text-xs sm:text-sm font-extrabold text-[#141413]">
              إرسال التقرير الجاهز عبر واتساب
            </h4>
            <p className="text-[11px] text-[#5C5A54]">
              اكتب رقم ولي الأمر أو المعلم لإرسال النتيجة مباشرة
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={handleCopy}
          className="inline-flex items-center gap-1 px-2.5 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-[11px] font-bold rounded-lg transition-colors whitespace-nowrap shrink-0"
        >
          {copied ? (
            <>
              <Check className="w-3.5 h-3.5 text-[#0F5C4D]" />
              <span>تم النسخ</span>
            </>
          ) : (
            <>
              <Copy className="w-3.5 h-3.5" />
              <span>نسخ التقرير</span>
            </>
          )}
        </button>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
        <label className="block space-y-1">
          <span className="block text-[11px] font-bold text-[#5C5A54]">
            اسم الطالب (اختياري)
          </span>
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
            className="w-full px-3 py-2 bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg text-xs text-[#141413] focus:outline-none focus:border-[#0F5C4D] focus:bg-white"
          />
        </label>

        <label className="block space-y-1">
          <span className="block text-[11px] font-bold text-[#5C5A54]">
            رقم الجوال المرسل إليه (واتساب)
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
            className="w-full px-3 py-2 bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg text-xs text-[#141413] text-right font-mono-num focus:outline-none focus:border-[#0F5C4D] focus:bg-white"
          />
        </label>
      </div>

      <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg p-3 text-[11px] sm:text-xs text-[#141413] whitespace-pre-line leading-relaxed max-h-40 overflow-y-auto">
        {reportText}
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-[11px] text-[#5C5A54]">
          {recipientPhone.trim().length > 0 && !normalizedDigits
            ? 'أدخل رقم جوال صحيح (مثال: 05xxxxxxxx أو برمز الدولة).'
            : normalizedDigits
            ? `سيُرسل التقرير إلى الرقم: ${normalizedDigits}+`
            : 'اكتب الرقم أعلاه لتفعيل زر الإرسال المباشر.'}
        </span>

        {waHref ? (
          <a
            href={waHref}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => persistPrefs(studentName, recipientPhone)}
            className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-bold rounded-xl transition-colors whitespace-nowrap"
          >
            <MessageCircle className="w-3.5 h-3.5" />
            <span>إرسال التقرير عبر واتساب</span>
          </a>
        ) : (
          <span className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#E5E3DC] text-[#5C5A54] text-xs font-bold rounded-xl cursor-not-allowed whitespace-nowrap">
            <MessageCircle className="w-3.5 h-3.5" />
            <span>إرسال التقرير عبر واتساب</span>
          </span>
        )}
      </div>
    </div>
  );
}
