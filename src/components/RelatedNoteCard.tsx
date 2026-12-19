import { ArrowLeft, BookOpen, Eye } from 'lucide-react';
import { normalizeGradeLabel, type StudyNote } from '../types';

interface RelatedNoteCardProps {
  notes: StudyNote[];
  grade: string;
  subject: string;
  currency: string;
  onOpenNotePreview?: (note: StudyNote) => void;
  onBrowseSubjectNotes?: (grade: string, subject: string) => void;
}

function normalizeArabicLoose(val: string): string {
  return val
    .replace(/[أإآ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/^ال/, '')
    .replace(/\s+/g, ' ')
    .trim();
}

export function RelatedNoteCard({
  notes,
  grade,
  subject,
  currency,
  onOpenNotePreview,
  onBrowseSubjectNotes,
}: RelatedNoteCardProps) {
  if (!notes || notes.length === 0) return null;

  const targetGrade = normalizeGradeLabel(grade);
  const targetSubject = normalizeArabicLoose(subject);

  const exactMatches = notes.filter(
    (n) =>
      !n.isSample &&
      normalizeGradeLabel(n.grade) === targetGrade &&
      normalizeArabicLoose(n.subject) === targetSubject
  );

  // Prefer paid full study notes first, then featured, then any matching note
  const sorted = [...exactMatches].sort((a, b) => {
    const aPaid = a.price > 0 ? 1 : 0;
    const bPaid = b.price > 0 ? 1 : 0;
    if (aPaid !== bPaid) return bPaid - aPaid;
    const aFeat = a.isFeatured ? 1 : 0;
    const bFeat = b.isFeatured ? 1 : 0;
    if (aFeat !== bFeat) return bFeat - aFeat;
    return b.pageCount - a.pageCount;
  });

  const bestMatch = sorted[0];
  if (!bestMatch) {
    if (!onBrowseSubjectNotes) return null;
    const gradeHasAny = notes.some(
      (n) => !n.isSample && normalizeGradeLabel(n.grade) === targetGrade
    );
    if (!gradeHasAny) return null;
    return (
      <div className="bg-[#0F5C4D]/[0.05] border border-[#0F5C4D]/20 rounded-xl px-4 py-3 flex flex-wrap items-center justify-between gap-2.5">
        <div className="flex items-center gap-2 min-w-0">
          <BookOpen className="w-4 h-4 text-[#0F5C4D] shrink-0" />
          <span className="text-xs font-bold text-[#141413]">
            تحتاج شرحاً ومراجعة أوسع لـ {targetGrade}؟
          </span>
        </div>
        <button
          type="button"
          onClick={() => onBrowseSubjectNotes(targetGrade, 'الكل')}
          className="inline-flex items-center gap-1 px-3 py-1.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-bold rounded-lg transition-colors whitespace-nowrap"
        >
          <span>تصفح المذكرات</span>
          <ArrowLeft className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <div className="bg-[#0F5C4D]/[0.06] border border-[#0F5C4D]/25 rounded-xl p-4 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
      <div className="flex items-start gap-2.5 min-w-0">
        <div className="w-9 h-9 rounded-lg bg-[#0F5C4D] text-white flex items-center justify-center shrink-0">
          <BookOpen className="w-4 h-4" />
        </div>
        <div className="min-w-0 space-y-0.5">
          <div className="text-[11px] font-bold text-[#0F5C4D]">
            تحتاج شرحاً ومراجعة أوسع؟ المذكرة المقترحة لك:
          </div>
          <div className="text-xs sm:text-sm font-extrabold text-[#141413] truncate">
            {bestMatch.title}
          </div>
          <div className="text-[11px] text-[#5C5A54] font-mono-num">
            {bestMatch.pageCount} صفحة ·{' '}
            {bestMatch.price === 0 ? 'مجانية' : `${bestMatch.price} ${currency}`}
          </div>
        </div>
      </div>

      <div className="flex items-center gap-2 shrink-0 flex-wrap">
        {onOpenNotePreview && (
          <button
            type="button"
            onClick={() => onOpenNotePreview(bestMatch)}
            className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-bold rounded-lg transition-colors whitespace-nowrap"
          >
            <Eye className="w-3.5 h-3.5" />
            <span>معاينة المذكرة</span>
          </button>
        )}
        {onBrowseSubjectNotes && (
          <button
            type="button"
            onClick={() => onBrowseSubjectNotes(targetGrade, bestMatch.subject)}
            className="inline-flex items-center gap-1 px-3 py-2 bg-white border border-[#E5E3DC] hover:border-[#0F5C4D] text-[#141413] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
          >
            <span>كل مذكرات المادة</span>
            <ArrowLeft className="w-3 h-3" />
          </button>
        )}
      </div>
    </div>
  );
}
