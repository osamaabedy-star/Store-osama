import { useEffect, useId, useRef, useState } from 'react';
import { Award, Check, ChevronDown, Download, KeyRound, RotateCcw, Search, SlidersHorizontal, Star } from 'lucide-react';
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
  searchTerm: string;
  onSearchChange: (value: string) => void;
  onOpenCodeModal: () => void;
  sortValue: string;
  onSortChange: (value: string) => void;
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

function getGradeCompactButtonLabel(grade: string, stageId: 'all' | StageId): string {
  if (grade === 'الكل') {
    if (stageId === 'all') return 'كل الصفوف';
    if (stageId === 'staff') return 'الكادر التعليمي';
    return `كل ال${getStageShortLabel(stageId)}`;
  }
  return grade
    .replace(/^الصف\s+/, '')
    .replace(/\s+الابتدائي$/, ' ابتدائي')
    .replace(/\s+المتوسط$/, ' متوسط')
    .replace(/\s+الثانوي$/, ' ثانوي')
    .replace(/\s+الإعدادي$/, ' إعدادي')
    .trim();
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
  availableSubjects,
  onResetAll,
  onSelectSemester,
  onSelectStage,
  onSelectGrade,
  onSelectSubject,
  onToggleFeatured,
  onToggleNafis,
  onToggleFree,
  searchTerm,
  onSearchChange,
  onOpenCodeModal,
  sortValue,
  onSortChange,
}: CatalogFilterBarProps) {
  const [openMenu, setOpenMenu] = useState<'grade' | 'subject' | null>(null);
  const [panelOpen, setPanelOpen] = useState(false);
  const containerRef = useRef<HTMLDivElement | null>(null);
  const gradeMenuId = useId();
  const subjectMenuId = useId();

  useEffect(() => {
    if (!openMenu) return;

    const handlePointerDown = (e: PointerEvent) => {
      if (containerRef.current && !containerRef.current.contains(e.target as Node)) {
        setOpenMenu(null);
      }
    };

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpenMenu(null);
      }
    };

    document.addEventListener('pointerdown', handlePointerDown);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown);
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [openMenu]);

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

  const isGradeActive = selectedGrade !== 'الكل' || selectedStage !== 'all';
  const isSubjectActive = selectedSubject !== 'الكل';

  const gradeValueLabel = getGradeCompactButtonLabel(selectedGrade, selectedStage);
  const subjectValueLabel = selectedSubject === 'الكل' ? 'كل المواد' : selectedSubject;

  return (
    <div
      ref={containerRef}
      className="relative bg-white border border-[#D8D4CA] rounded-2xl p-2 sm:p-2.5 space-y-2 shadow-[0_2px_8px_rgba(20,20,19,0.04)]"
    >
      {/* Line 1: Distinct Colored Primary Pickers (Grade in Emerald / Subject in Warm Amber) */}
      <div className="grid grid-cols-2 gap-2">
        {/* Grade Picker — Emerald */}
        <div className="relative min-w-0">
          <button
            type="button"
            aria-label="اختيار الصف الدراسي"
            aria-haspopup="listbox"
            aria-expanded={openMenu === 'grade'}
            aria-controls={openMenu === 'grade' ? gradeMenuId : undefined}
            onClick={() => setOpenMenu((prev) => (prev === 'grade' ? null : 'grade'))}
            className={`w-full min-h-[44px] px-2.5 sm:px-3.5 py-2 rounded-xl border flex items-center justify-between gap-1.5 text-right transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#0F5C4D]/40 ${
              isGradeActive
                ? 'bg-[#0F5C4D] border-[#0F5C4D] text-white'
                : 'bg-[#0F5C4D]/[0.08] border-[#0F5C4D]/35 hover:border-[#0F5C4D] text-[#0A4237]'
            }`}
          >
            <span className="flex items-center gap-1.5 min-w-0 truncate">
              <span
                className={`text-[11px] font-bold shrink-0 ${
                  isGradeActive ? 'text-white/80' : 'text-[#0F5C4D]'
                }`}
              >
                الصف:
              </span>
              <span className="text-xs sm:text-[13px] font-extrabold truncate">
                {gradeValueLabel}
              </span>
            </span>
            <ChevronDown
              className={`w-4 h-4 shrink-0 transition-transform duration-150 ${
                openMenu === 'grade' ? 'rotate-180' : ''
              } ${isGradeActive ? 'text-white/90' : 'text-[#0F5C4D]'}`}
            />
          </button>

          {openMenu === 'grade' && (
            <div
              id={gradeMenuId}
              role="listbox"
              aria-label="الصفوف الدراسية"
              className="absolute top-full right-0 mt-1.5 z-50 w-[min(calc(100vw-24px),340px)] bg-white border border-[#0F5C4D]/25 rounded-2xl shadow-[0_14px_36px_rgba(20,20,19,0.14)] p-2.5 space-y-2.5 max-h-[65vh] overflow-y-auto"
            >
              <button
                type="button"
                role="option"
                aria-selected={!isGradeActive}
                onClick={() => {
                  onSelectStage('all');
                  setOpenMenu(null);
                }}
                className={`w-full px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between transition-colors ${
                  !isGradeActive
                    ? 'bg-[#0F5C4D] text-white'
                    : 'bg-[#FAF9F6] hover:bg-[#0F5C4D]/10 text-[#141413]'
                }`}
              >
                <span>جميع الصفوف والمراحل</span>
                {!isGradeActive && <Check className="w-3.5 h-3.5 shrink-0" />}
              </button>

              {openStages.map((stage) => {
                const grades = stage.grades.filter((g) => isGradeOpen(g, settings));
                if (grades.length === 0) return null;
                const isWholeStageSelected =
                  selectedStage === stage.id && selectedGrade === 'الكل';

                return (
                  <div key={stage.id} className="space-y-1.5 pt-2 border-t border-[#F0EDE6]">
                    <div className="flex items-center justify-between gap-2 px-1">
                      <span className="text-[11px] font-extrabold text-[#0A4237]">
                        {stage.label}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          onSelectStage(stage.id);
                          setOpenMenu(null);
                        }}
                        className={`text-[11px] font-bold px-2 py-0.5 rounded-md transition-colors whitespace-nowrap ${
                          isWholeStageSelected
                            ? 'bg-[#0F5C4D] text-white'
                            : 'text-[#0F5C4D] hover:bg-[#0F5C4D]/10'
                        }`}
                      >
                        عرض الكل
                      </button>
                    </div>
                    <div className="grid grid-cols-3 gap-1.5">
                      {grades.map((gradeItem) => {
                        const active = selectedGrade === gradeItem;
                        return (
                          <button
                            key={gradeItem}
                            type="button"
                            role="option"
                            aria-label={gradeItem}
                            aria-selected={active}
                            onClick={() => {
                              onSelectGrade(gradeItem);
                              setOpenMenu(null);
                            }}
                            className={`px-2 py-2 rounded-lg text-xs font-bold border transition-colors whitespace-nowrap truncate ${
                              active
                                ? 'bg-[#0F5C4D] border-[#0F5C4D] text-white'
                                : 'bg-[#FAF9F6] border-[#E5E3DC] hover:border-[#0F5C4D] text-[#141413]'
                            }`}
                          >
                            {getGradeChipLabel(gradeItem, stage.id)}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                );
              })}
            </div>
          )}
        </div>

        {/* Subject Picker — Warm Amber */}
        <div className="relative min-w-0">
          <button
            type="button"
            aria-label="اختيار المادة الدراسية"
            aria-haspopup="listbox"
            aria-expanded={openMenu === 'subject'}
            aria-controls={openMenu === 'subject' ? subjectMenuId : undefined}
            onClick={() => setOpenMenu((prev) => (prev === 'subject' ? null : 'subject'))}
            className={`w-full min-h-[44px] px-2.5 sm:px-3.5 py-2 rounded-xl border flex items-center justify-between gap-1.5 text-right transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#B45309]/40 ${
              isSubjectActive
                ? 'bg-[#B45309] border-[#B45309] text-white'
                : 'bg-[#B45309]/[0.08] border-[#B45309]/35 hover:border-[#B45309] text-[#92400E]'
            }`}
          >
            <span className="flex items-center gap-1.5 min-w-0 truncate">
              <span
                className={`text-[11px] font-bold shrink-0 ${
                  isSubjectActive ? 'text-white/80' : 'text-[#B45309]'
                }`}
              >
                المادة:
              </span>
              <span className="text-xs sm:text-[13px] font-extrabold truncate">
                {subjectValueLabel}
              </span>
            </span>
            <ChevronDown
              className={`w-4 h-4 shrink-0 transition-transform duration-150 ${
                openMenu === 'subject' ? 'rotate-180' : ''
              } ${isSubjectActive ? 'text-white/90' : 'text-[#B45309]'}`}
            />
          </button>

          {openMenu === 'subject' && (
            <div
              id={subjectMenuId}
              role="listbox"
              aria-label="المواد الدراسية"
              className="absolute top-full left-0 mt-1.5 z-50 w-[min(calc(100vw-24px),280px)] bg-white border border-[#B45309]/25 rounded-2xl shadow-[0_14px_36px_rgba(20,20,19,0.14)] p-2.5 space-y-2 max-h-[60vh] overflow-y-auto"
            >
              <button
                type="button"
                role="option"
                aria-selected={!isSubjectActive}
                onClick={() => {
                  onSelectSubject('الكل');
                  setOpenMenu(null);
                }}
                className={`w-full px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between transition-colors ${
                  !isSubjectActive
                    ? 'bg-[#B45309] text-white'
                    : 'bg-[#FAF9F6] hover:bg-[#B45309]/10 text-[#141413]'
                }`}
              >
                <span>كل المواد</span>
                {!isSubjectActive && <Check className="w-3.5 h-3.5 shrink-0" />}
              </button>

              <div className="grid grid-cols-2 gap-1.5 pt-1.5 border-t border-[#F0EDE6]">
                {availableSubjects.map((subj) => {
                  const isSelected = selectedSubject === subj;
                  const closed = !isSubjectOpen(subj, settings);
                  return (
                    <button
                      key={subj}
                      type="button"
                      role="option"
                      aria-selected={isSelected}
                      onClick={() => {
                        onSelectSubject(subj);
                        setOpenMenu(null);
                      }}
                      className={`px-2.5 py-2 rounded-lg text-xs font-bold border transition-colors whitespace-nowrap truncate ${
                        isSelected
                          ? 'bg-[#B45309] border-[#B45309] text-white'
                          : closed
                          ? 'bg-[#FAF9F6] border-[#E5E3DC] text-[#8E8B82]'
                          : 'bg-[#FAF9F6] border-[#E5E3DC] hover:border-[#B45309] text-[#141413]'
                      }`}
                    >
                      {subj}
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      </div>

      {/* Line 2: search + one filters button */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-3.5 h-3.5 text-[#5C5A54] absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            type="search"
            value={searchTerm}
            onChange={(e) => onSearchChange(e.target.value)}
            placeholder="ابحث باسم المذكرة أو الدرس..."
            className="w-full pr-9 pl-3 py-2 bg-white border border-[#E5E3DC] rounded-xl text-xs text-[#141413] placeholder:text-[#8E8B82] focus:outline-none focus:border-[#0F5C4D]"
          />
        </div>
        <button
          type="button"
          aria-expanded={panelOpen}
          aria-label="تصفية المذكرات"
          onClick={() => setPanelOpen((prev) => !prev)}
          className={`inline-flex items-center justify-center gap-1.5 px-3 py-2 text-xs font-bold rounded-xl border transition-colors whitespace-nowrap shrink-0 ${
            panelOpen || hasActiveFilter
              ? 'bg-[#0F5C4D] border-[#0F5C4D] text-white'
              : 'bg-white border-[#E5E3DC] hover:border-[#0F5C4D] text-[#141413]'
          }`}
        >
          <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
          <span>تصفية</span>
          {hasActiveFilter && !panelOpen && (
            <span className="w-1.5 h-1.5 rounded-full bg-[#D4AF37]" aria-hidden="true" />
          )}
        </button>
      </div>

      {panelOpen && (
        <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl p-2.5 space-y-2">
      {/* Line 3: quick filters & reset */}
      <div className="flex items-center gap-1.5 flex-wrap">
        <button
          type="button"
          onClick={onResetAll}
          className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
            !hasActiveFilter
              ? 'bg-[#141413] border-[#141413] text-white'
              : 'bg-[#FAF9F6] border-[#E5E3DC] hover:border-[#0F5C4D] text-[#0F5C4D]'
          }`}
        >
          {hasActiveFilter && <RotateCcw className="w-3 h-3 shrink-0" />}
          <span>{hasActiveFilter ? 'عرض الكل' : 'الكل'}</span>
        </button>

        {(openSemesters.length > 1 || selectedSemester !== 'all') && (
          <>
            {openSemesters.map((sem) => {
              const active = selectedSemester === sem.id;
              return (
                <button
                  key={sem.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => onSelectSemester(active ? 'all' : sem.id)}
                  className={`px-2.5 py-1.5 text-[11px] font-bold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
                    active
                      ? 'bg-[#0F5C4D] border-[#0F5C4D] text-white'
                      : 'bg-[#FAF9F6] border-[#E5E3DC] hover:border-[#0F5C4D] text-[#5C5A54]'
                  }`}
                >
                  {sem.id === 'first' ? 'الفصل الأول' : 'الفصل الثاني'}
                </button>
              );
            })}
            <span className="h-4 w-px bg-[#E5E3DC] shrink-0 mx-0.5" aria-hidden="true" />
          </>
        )}

        {hasFeaturedNotes && (
          <button
            type="button"
            aria-pressed={onlyFeatured}
            onClick={onToggleFeatured}
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
              onlyFeatured
                ? 'bg-[#0F5C4D] border-[#0F5C4D] text-white'
                : 'bg-[#FAF9F6] border-[#E5E3DC] hover:border-amber-400 text-[#141413]'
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
          className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg border transition-colors whitespace-nowrap shrink-0 ${
            onlyNafis
              ? 'bg-[#0F5C4D] border-[#0F5C4D] text-white'
              : 'bg-[#FAF9F6] border-[#E5E3DC] hover:border-[#0F5C4D] text-[#141413]'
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
            className={`inline-flex items-center gap-1 px-2.5 py-1.5 text-[11px] font-bold rounded-lg border transition-colors whitespace-nowrap shrink-0 tabular-nums ${
              onlyFree
                ? 'bg-[#0F5C4D] border-[#0F5C4D] text-white'
                : 'bg-[#FAF9F6] border-[#E5E3DC] hover:border-[#0F5C4D] text-[#0F5C4D]'
            }`}
          >
            <Download className="w-3 h-3 shrink-0" />
            <span>مجاني ({freeNotesCount})</span>
          </button>
        )}
      </div>

          <div className="flex items-center gap-2 pt-1 border-t border-[#E5E3DC]">
            <select
              aria-label="ترتيب المذكرات"
              value={sortValue}
              onChange={(e) => onSortChange(e.target.value)}
              className="flex-1 min-w-0 px-2.5 py-2 bg-white border border-[#E5E3DC] rounded-lg text-[11px] font-bold text-[#141413] focus:outline-none focus:border-[#0F5C4D]"
            >
              <option value="featured">ترتيب: الأكثر طلباً</option>
              <option value="newest">ترتيب: الأحدث</option>
              <option value="freeFirst">ترتيب: المجاني أولاً</option>
              <option value="priceAsc">ترتيب: الأقل سعراً</option>
              <option value="priceDesc">ترتيب: الأعلى سعراً</option>
            </select>
            <button
              type="button"
              onClick={onOpenCodeModal}
              className="inline-flex items-center justify-center gap-1.5 px-3 py-2 bg-white border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-[11px] font-bold rounded-lg transition-colors whitespace-nowrap shrink-0"
            >
              <KeyRound className="w-3.5 h-3.5 text-[#0F5C4D]" />
              <span>لدي كود تحميل</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
