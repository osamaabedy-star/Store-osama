import { Award, Download, RotateCcw, Star } from 'lucide-react';
import {
  EDUCATION_STAGES,
  isGradeOpen,
  isSemesterOpen,
  isStageOpen,
  isSubjectOpen,
  SEMESTERS,
  type StageId,
  type StoreSettings,
} from '../types';
import { ElegantSelect } from './ElegantSelect';

interface CatalogFilterBarProps {
  settings: StoreSettings;
  selectedSemester: 'all' | 'first' | 'second';
  selectedStage: 'all' | StageId;
  selectedGrade: string;
  selectedSubject: string;
  onlyFeatured: boolean;
  onlyNafis: boolean;
  onlyFree: boolean;
  hasFeaturedNotes: boolean;
  freeNotesCount: number;
  visibleGrades: string[];
  availableSubjects: string[];
  onResetAll: () => void;
  onSelectSemester: (sem: 'all' | 'first' | 'second') => void;
  onSelectStage: (stage: 'all' | StageId) => void;
  onSelectGrade: (grade: string) => void;
  onSelectSubject: (subject: string) => void;
  onToggleFeatured: () => void;
  onToggleNafis: () => void;
  onToggleFree: () => void;
}

function getStageShortLabel(stageId: StageId): string {
  switch (stageId) {
    case 'primary':
      return 'ابتدائي';
    case 'prep':
      return 'متوسط';
    case 'secondary':
      return 'ثانوي';
    case 'staff':
      return 'الكادر';
  }
}

function getGradeChipLabel(grade: string, stageId: StageId): string {
  if (stageId === 'staff') {
    if (grade === 'ملفات الكادر التعليمي') return 'عام';
    if (grade === 'استراتيجيات وأوراق عمل') return 'استراتيجيات';
    return grade;
  }
  const cleaned = grade
    .replace(/^الصف\s+/, '')
    .replace(/\s+(الابتدائي|المتوسط|الثانوي|الإعدادي)$/, '')
    .trim();
  return cleaned.replace(/^ال/, '') || grade;
}

export function CatalogFilterBar({
  settings,
  selectedSemester,
  selectedStage,
  selectedGrade,
  selectedSubject,
  onlyFeatured,
  onlyNafis,
  onlyFree,
  hasFeaturedNotes,
  freeNotesCount,
  visibleGrades,
  availableSubjects,
  onResetAll,
  onSelectSemester,
  onSelectStage,
  onSelectGrade,
  onSelectSubject,
  onToggleFeatured,
  onToggleNafis,
  onToggleFree,
}: CatalogFilterBarProps) {
  const openStages = EDUCATION_STAGES.filter((st) => isStageOpen(st.id, settings));
  const openSemesters = SEMESTERS.filter((s) => isSemesterOpen(s.id, settings));

  const hasActiveFilter =
    selectedSemester !== 'all' ||
    selectedStage !== 'all' ||
    selectedGrade !== 'الكل' ||
    selectedSubject !== 'الكل' ||
    onlyFeatured ||
    onlyNafis ||
    onlyFree;

  const isAllActive = !hasActiveFilter;

  const stageGradesForChips =
    selectedStage !== 'all'
      ? (EDUCATION_STAGES.find((s) => s.id === selectedStage)?.grades || []).filter((g) =>
          isGradeOpen(g, settings)
        )
      : [];

  return (
    <div className="bg-white border border-[#E5E3DC] rounded-2xl p-3 sm:p-4 space-y-3 shadow-[0_1px_2px_rgba(20,20,19,0.03)]">
      {/* Header Row */}
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs sm:text-[13px] font-bold text-[#141413]">
          اختر الصف والمادة بسهولة
        </span>
        {hasActiveFilter && (
          <button
            type="button"
            onClick={onResetAll}
            className="inline-flex items-center gap-1 px-2 py-1 text-[11px] font-bold text-[#0F5C4D] hover:bg-[#0F5C4D]/8 rounded-lg transition-colors whitespace-nowrap"
          >
            <RotateCcw className="w-3 h-3" />
            <span>عرض الكل</span>
          </button>
        )}
      </div>

      {/* Step 1: Stage & Grade */}
      <div className="space-y-2">
        <div className="grid grid-cols-1 md:grid-cols-[auto_1fr] md:items-center gap-2">
          <span className="text-[11px] font-semibold text-[#5C5A54] md:w-14 shrink-0">
            الصف:
          </span>

          <div className="flex flex-wrap items-center gap-1.5">
            <button
              type="button"
              onClick={onResetAll}
              className={`px-3 py-1.5 text-xs font-bold rounded-lg border transition-colors whitespace-nowrap ${
                isAllActive
                  ? 'bg-[#141413] border-[#141413] text-white'
                  : 'bg-[#FAF9F6] border-[#E5E3DC] hover:border-[#141413] text-[#141413]'
              }`}
            >
              الكل
            </button>

            {openStages.map((stage) => {
              const active =
                selectedStage === stage.id && !onlyFeatured && !onlyNafis && !onlyFree;
              return (
                <button
                  key={stage.id}
                  type="button"
                  onClick={() => onSelectStage(stage.id)}
                  className={`px-3 py-1.5 text-xs font-bold rounded-lg border transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#0F5C4D] border-[#0F5C4D] text-white'
                      : 'bg-[#FAF9F6] border-[#E5E3DC] hover:border-[#0F5C4D] text-[#141413]'
                  }`}
                >
                  {getStageShortLabel(stage.id)}
                </button>
              );
            })}

            {/* Direct Grade Dropdown when viewing all stages */}
            {selectedStage === 'all' && (
              <div className="min-w-[165px] flex-1 sm:flex-none sm:w-52">
                <ElegantSelect
                  ariaLabel="اختيار الصف الدراسي"
                  align="left"
                  value={selectedGrade}
                  isActiveFilter={selectedGrade !== 'الكل'}
                  onChange={(val) => onSelectGrade(val)}
                  options={[
                    { value: 'الكل', label: 'أو اختر الصف مباشرة...' },
                    ...visibleGrades.map((gradeItem) => ({
                      value: gradeItem,
                      label: gradeItem,
                      badge: !isGradeOpen(gradeItem, settings) ? 'مغلق' : undefined,
                    })),
                  ]}
                />
              </div>
            )}
          </div>
        </div>

        {/* One-tap Grade buttons appear clearly right under the selected stage */}
        {selectedStage !== 'all' && stageGradesForChips.length > 0 && (
          <div className="grid grid-cols-1 md:grid-cols-[auto_1fr] md:items-center gap-1.5">
            <span className="hidden md:block md:w-14 shrink-0" />
            <div
              role="group"
              aria-label="اختيار الصف"
              className="flex flex-wrap items-center gap-1.5 bg-[#FAF9F6] border border-[#E5E3DC]/80 rounded-xl p-1.5"
            >
              <button
                type="button"
                onClick={() => onSelectGrade('الكل')}
                className={`px-2.5 py-1.5 text-xs font-bold rounded-lg transition-colors whitespace-nowrap ${
                  selectedGrade === 'الكل'
                    ? 'bg-[#141413] text-white shadow-xs'
                    : 'bg-white border border-[#E5E3DC] text-[#5C5A54] hover:text-[#141413]'
                }`}
              >
                {selectedStage === 'staff' ? 'الكل' : 'كل الصفوف'}
              </button>
              {stageGradesForChips.map((gradeItem) => {
                const isSelected = selectedGrade === gradeItem;
                return (
                  <button
                    key={gradeItem}
                    type="button"
                    aria-label={gradeItem}
                    aria-pressed={isSelected}
                    onClick={() => onSelectGrade(gradeItem)}
                    className={`min-w-[54px] px-2.5 py-1.5 text-xs font-bold rounded-lg transition-colors whitespace-nowrap ${
                      isSelected
                        ? 'bg-[#0F5C4D] text-white shadow-xs'
                        : 'bg-white border border-[#E5E3DC] text-[#141413] hover:border-[#0F5C4D]'
                    }`}
                  >
                    {getGradeChipLabel(gradeItem, selectedStage)}
                  </button>
                );
              })}
            </div>
          </div>
        )}
      </div>

      {/* Step 2: Subject (always visible as effortless 1-tap buttons) */}
      <div className="grid grid-cols-1 md:grid-cols-[auto_1fr] md:items-center gap-2">
        <span className="text-[11px] font-semibold text-[#5C5A54] md:w-14 shrink-0">
          المادة:
        </span>
        <div
          role="group"
          aria-label="اختيار المادة"
          className="flex flex-wrap items-center gap-1.5"
        >
          <button
            type="button"
            onClick={() => onSelectSubject('الكل')}
            className={`px-3 py-1.5 text-xs font-bold rounded-lg border transition-colors whitespace-nowrap ${
              selectedSubject === 'الكل'
                ? 'bg-[#141413] border-[#141413] text-white'
                : 'bg-[#FAF9F6] border-[#E5E3DC] hover:border-[#141413] text-[#141413]'
            }`}
          >
            كل المواد
          </button>

          {availableSubjects.map((subj) => {
            const isSelected = selectedSubject === subj;
            const closed = !isSubjectOpen(subj, settings);
            return (
              <button
                key={subj}
                type="button"
                aria-pressed={isSelected}
                onClick={() => onSelectSubject(subj)}
                className={`px-3 py-1.5 text-xs font-bold rounded-lg border transition-colors whitespace-nowrap ${
                  isSelected
                    ? 'bg-[#0F5C4D] border-[#0F5C4D] text-white'
                    : closed
                    ? 'bg-[#FAF9F6] border-[#E5E3DC] text-[#8E8B82]'
                    : 'bg-[#FAF9F6] border-[#E5E3DC] hover:border-[#0F5C4D] text-[#141413]'
                }`}
              >
                {subj}
              </button>
            );
          })}
        </div>
      </div>

      {/* Subtle Secondary Row: Quick Shortcuts + Optional Semester Toggle */}
      <div className="pt-2.5 border-t border-[#F2EFE9] flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {hasFeaturedNotes && (
            <button
              type="button"
              aria-pressed={onlyFeatured}
              onClick={onToggleFeatured}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-lg border transition-colors whitespace-nowrap ${
                onlyFeatured
                  ? 'bg-[#0F5C4D] border-[#0F5C4D] text-white'
                  : 'bg-white border-[#E5E3DC] hover:border-amber-400 text-[#141413]'
              }`}
            >
              <Star
                className={`w-3 h-3 shrink-0 ${
                  onlyFeatured ? 'fill-amber-300 text-amber-300' : 'fill-amber-500 text-amber-500'
                }`}
              />
              <span>الأكثر طلباً</span>
            </button>
          )}

          <button
            type="button"
            aria-pressed={onlyNafis}
            onClick={onToggleNafis}
            className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-lg border transition-colors whitespace-nowrap ${
              onlyNafis
                ? 'bg-[#0F5C4D] border-[#0F5C4D] text-white'
                : 'bg-white border-[#E5E3DC] hover:border-[#0F5C4D] text-[#141413]'
            }`}
          >
            <Award className={`w-3 h-3 shrink-0 ${onlyNafis ? 'text-white' : 'text-[#0F5C4D]'}`} />
            <span>نافس</span>
          </button>

          {freeNotesCount > 0 && (
            <button
              type="button"
              aria-pressed={onlyFree}
              onClick={onToggleFree}
              className={`inline-flex items-center gap-1 px-2.5 py-1 text-[11px] font-bold rounded-lg border transition-colors whitespace-nowrap ${
                onlyFree
                  ? 'bg-[#0F5C4D] border-[#0F5C4D] text-white'
                  : 'bg-white border-[#E5E3DC] hover:border-[#0F5C4D] text-[#0F5C4D]'
              }`}
            >
              <Download className="w-3 h-3 shrink-0" />
              <span>مجاني ({freeNotesCount})</span>
            </button>
          )}
        </div>

        {(openSemesters.length > 1 || selectedSemester !== 'all') && (
          <div className="inline-flex items-center gap-1 bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg p-0.5">
            <button
              type="button"
              onClick={() => onSelectSemester('all')}
              className={`px-2 py-1 text-[11px] font-bold rounded-md transition-colors whitespace-nowrap ${
                selectedSemester === 'all'
                  ? 'bg-white text-[#141413] shadow-xs'
                  : 'text-[#5C5A54] hover:text-[#141413]'
              }`}
            >
              كل الفصول
            </button>
            {openSemesters.map((sem) => (
              <button
                key={sem.id}
                type="button"
                onClick={() => onSelectSemester(sem.id)}
                className={`px-2 py-1 text-[11px] font-bold rounded-md transition-colors whitespace-nowrap ${
                  selectedSemester === sem.id
                    ? 'bg-[#0F5C4D] text-white shadow-xs'
                    : 'text-[#5C5A54] hover:text-[#141413]'
                }`}
              >
                {sem.id === 'first' ? 'الأول' : 'الثاني'}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
