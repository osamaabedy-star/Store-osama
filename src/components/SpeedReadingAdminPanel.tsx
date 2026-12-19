import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertTriangle,
  BookOpen,
  Check,
  Copy,
  Eye,
  EyeOff,
  FileUp,
  Gauge,
  Layers,
  Loader2,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  parseSpeedReadingJsonInput,
  SPEED_READING_JSON_TEMPLATE_STRING,
} from '../lib/speedReadingParser';
import { SAMPLE_SPEED_READING_JSON_STRING } from '../lib/sampleQuizContent';
import { normalizeGradeLabel, type SpeedReadingLesson } from '../types';

interface SpeedReadingAdminPanelProps {
  user: User;
  onLessonsChanged?: () => void;
}

const SPEED_READING_AI_PROMPT = `حوّل النصوص القرائية وأسئلة الفهم القرائي التالية إلى صيغة JSON فقط بدون أي كلام إضافي أو علامات شرح، وفق نفس الهيكل التالي تماماً (حيث correctIndex يبدأ من 0 للخيار الأول، و semester إما "الفصل الأول" أو "الفصل الثاني"، و targetWpm اختياري لعدد الكلمات المستهدفة في الدقيقة، و skill و explanation و isNafis اختيارية):

${SPEED_READING_JSON_TEMPLATE_STRING}`;

export function SpeedReadingAdminPanel({
  user,
  onLessonsChanged,
}: SpeedReadingAdminPanelProps) {
  const [lessons, setLessons] = useState<SpeedReadingLesson[]>([]);
  const [loading, setLoading] = useState(true);

  const [jsonInput, setJsonInput] = useState('');
  const [publishOnUpload, setPublishOnUpload] = useState(true);
  const [showTemplate, setShowTemplate] = useState(false);
  const [copiedMode, setCopiedMode] = useState<'none' | 'template' | 'prompt'>('none');
  const [savingBatch, setSavingBatch] = useState(false);
  const [statusMsg, setStatusMsg] = useState('');
  const [errorMsg, setErrorMsg] = useState('');

  const [filterGrade, setFilterGrade] = useState('الكل');
  const [filterSubject, setFilterSubject] = useState('الكل');
  const [busyId, setBusyId] = useState<string | null>(null);
  const [confirmClearAll, setConfirmClearAll] = useState(false);

  const loadLessons = useCallback(async () => {
    setLoading(true);
    try {
      const q = query(collection(db, 'speedReadingLessons'), limit(500));
      const snap = await getDocs(q);
      const loaded: SpeedReadingLesson[] = snap.docs.map((d) => {
        const raw = d.data() as Omit<SpeedReadingLesson, 'id'> & {
          updatedAt?: { toMillis?: () => number };
          createdAt?: { toMillis?: () => number };
        };
        return {
          id: d.id,
          ...raw,
          updatedAtMs:
            typeof raw.updatedAt?.toMillis === 'function' ? raw.updatedAt.toMillis() : undefined,
          createdAtMs:
            typeof raw.createdAt?.toMillis === 'function' ? raw.createdAt.toMillis() : undefined,
        };
      });
      loaded.sort((a, b) => {
        if (a.semester !== b.semester) return a.semester.localeCompare(b.semester);
        if (a.grade !== b.grade) return a.grade.localeCompare(b.grade, 'ar');
        if (a.subject !== b.subject) return a.subject.localeCompare(b.subject, 'ar');
        if (a.unitOrder !== b.unitOrder) return a.unitOrder - b.unitOrder;
        return a.lessonOrder - b.lessonOrder;
      });
      setLessons(loaded);
    } catch (err) {
      handleFirestoreError(err, OperationType.LIST, 'speedReadingLessons');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadLessons();
  }, [loadLessons]);

  const parsedPreview = useMemo(() => parseSpeedReadingJsonInput(jsonInput), [jsonInput]);
  const existingIds = useMemo(() => new Set(lessons.map((l) => l.id)), [lessons]);

  const handleCopyText = async (text: string, mode: 'template' | 'prompt') => {
    try {
      await navigator.clipboard.writeText(text);
      setCopiedMode(mode);
      window.setTimeout(() => setCopiedMode('none'), 2200);
    } catch {
      setErrorMsg('تعذر النسخ التلقائي، افتح المثال وانسخه يدوياً.');
      setShowTemplate(true);
    }
  };

  const handleJsonFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setErrorMsg('');
    setStatusMsg('');
    try {
      const text = await file.text();
      setJsonInput(text);
    } catch {
      setErrorMsg('تعذر قراءة ملف JSON المحدد.');
    }
  };

  const handleUploadParsedLessons = async () => {
    setErrorMsg('');
    setStatusMsg('');
    if (parsedPreview.lessons.length === 0) {
      setErrorMsg('أدخل بيانات JSON صالحة تحتوي على نص قرائي واحد على الأقل قبل الحفظ.');
      return;
    }

    setSavingBatch(true);
    try {
      const chunkSize = 150;
      for (let i = 0; i < parsedPreview.lessons.length; i += chunkSize) {
        const chunk = parsedPreview.lessons.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        for (const item of chunk) {
          const ref = doc(db, 'speedReadingLessons', item.id);
          const { id: _id, ...docFields } = item;
          const safeWordCount = Math.max(1, Math.min(5000, docFields.wordCount));
          if (existingIds.has(item.id)) {
            batch.update(ref, {
              ...docFields,
              wordCount: safeWordCount,
              questionCount: docFields.questions.length,
              isPublished: publishOnUpload,
              updatedAt: serverTimestamp(),
            });
          } else {
            batch.set(ref, {
              ...docFields,
              wordCount: safeWordCount,
              questionCount: docFields.questions.length,
              isPublished: publishOnUpload,
              ownerUid: user.uid,
              createdAt: serverTimestamp(),
              updatedAt: serverTimestamp(),
            });
          }
        }
        await batch.commit();
      }

      setStatusMsg(
        `تم حفظ وفهرسة ${parsedPreview.lessons.length} نص قرائي (${parsedPreview.unitCount} وحدة · ${parsedPreview.totalQuestions} سؤال فهم) بنجاح.`
      );
      setJsonInput('');
      await loadLessons();
      onLessonsChanged?.();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'speedReadingLessons');
    } finally {
      setSavingBatch(false);
    }
  };

  const handleSeedTrialLesson = async () => {
    setErrorMsg('');
    setStatusMsg('');
    const parsed = parseSpeedReadingJsonInput(SAMPLE_SPEED_READING_JSON_STRING);
    if (parsed.lessons.length === 0) {
      setErrorMsg('تعذر تجهيز درس القراءة التجريبي.');
      return;
    }

    setSavingBatch(true);
    try {
      const batch = writeBatch(db);
      for (const item of parsed.lessons) {
        const ref = doc(db, 'speedReadingLessons', item.id);
        const { id: _id, ...docFields } = item;
        const safeWordCount = Math.max(1, Math.min(5000, docFields.wordCount));
        if (existingIds.has(item.id)) {
          batch.update(ref, {
            ...docFields,
            wordCount: safeWordCount,
            questionCount: docFields.questions.length,
            isPublished: true,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(ref, {
            ...docFields,
            wordCount: safeWordCount,
            questionCount: docFields.questions.length,
            isPublished: true,
            ownerUid: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }
      await batch.commit();
      setStatusMsg(
        `تمت إضافة درس القراءة السريعة التجريبي بنجاح (الصف السادس الابتدائي · لغتي · ${parsed.totalQuestions} أسئلة فهم).`
      );
      await loadLessons();
      onLessonsChanged?.();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'speedReadingLessons');
    } finally {
      setSavingBatch(false);
    }
  };

  const handleTogglePublished = async (lesson: SpeedReadingLesson) => {
    setBusyId(lesson.id);
    try {
      await updateDoc(doc(db, 'speedReadingLessons', lesson.id), {
        isPublished: !lesson.isPublished,
        updatedAt: serverTimestamp(),
      });
      await loadLessons();
      onLessonsChanged?.();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `speedReadingLessons/${lesson.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteLesson = async (lesson: SpeedReadingLesson) => {
    setBusyId(lesson.id);
    try {
      await deleteDoc(doc(db, 'speedReadingLessons', lesson.id));
      await loadLessons();
      onLessonsChanged?.();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `speedReadingLessons/${lesson.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteUnit = async (unitLessons: SpeedReadingLesson[]) => {
    if (unitLessons.length === 0) return;
    const key = `${unitLessons[0].grade}-${unitLessons[0].unitTitle}`;
    setBusyId(key);
    try {
      const batch = writeBatch(db);
      for (const l of unitLessons) {
        batch.delete(doc(db, 'speedReadingLessons', l.id));
      }
      await batch.commit();
      await loadLessons();
      onLessonsChanged?.();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, 'speedReadingLessons');
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteAllLessons = async () => {
    if (lessons.length === 0) return;
    setSavingBatch(true);
    try {
      const chunkSize = 150;
      for (let i = 0; i < lessons.length; i += chunkSize) {
        const batch = writeBatch(db);
        for (const l of lessons.slice(i, i + chunkSize)) {
          batch.delete(doc(db, 'speedReadingLessons', l.id));
        }
        await batch.commit();
      }
      setConfirmClearAll(false);
      setStatusMsg('تم حذف جميع نصوص القراءة السريعة المرفوعة بنجاح.');
      await loadLessons();
      onLessonsChanged?.();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, 'speedReadingLessons');
    } finally {
      setSavingBatch(false);
    }
  };

  const gradeFilters = useMemo(
    () => ['الكل', ...Array.from(new Set(lessons.map((l) => normalizeGradeLabel(l.grade))))],
    [lessons]
  );

  const subjectFilters = useMemo(
    () => ['الكل', ...Array.from(new Set(lessons.map((l) => l.subject)))],
    [lessons]
  );

  const filteredLessons = useMemo(() => {
    return lessons.filter((l) => {
      if (filterGrade !== 'الكل' && normalizeGradeLabel(l.grade) !== filterGrade) return false;
      if (filterSubject !== 'الكل' && l.subject !== filterSubject) return false;
      return true;
    });
  }, [filterGrade, filterSubject, lessons]);

  const groupedTree = useMemo(() => {
    const groups = new Map<
      string,
      {
        key: string;
        semester: 'first' | 'second';
        grade: string;
        subject: string;
        units: Map<
          string,
          { unitOrder: number; unitTitle: string; lessons: SpeedReadingLesson[] }
        >;
      }
    >();

    for (const l of filteredLessons) {
      const normGrade = normalizeGradeLabel(l.grade);
      const gKey = `${l.semester}|${normGrade}|${l.subject}`;
      if (!groups.has(gKey)) {
        groups.set(gKey, {
          key: gKey,
          semester: l.semester,
          grade: normGrade,
          subject: l.subject,
          units: new Map(),
        });
      }
      const g = groups.get(gKey)!;
      const uKey = `${l.unitOrder}|${l.unitTitle}`;
      if (!g.units.has(uKey)) {
        g.units.set(uKey, {
          unitOrder: l.unitOrder,
          unitTitle: l.unitTitle,
          lessons: [],
        });
      }
      g.units.get(uKey)!.lessons.push(l);
    }

    return Array.from(groups.values()).map((g) => ({
      ...g,
      units: Array.from(g.units.values()).sort((a, b) => a.unitOrder - b.unitOrder),
    }));
  }, [filteredLessons]);

  const totalUploadedQuestions = useMemo(
    () => lessons.reduce((sum, l) => sum + l.questionCount, 0),
    [lessons]
  );

  return (
    <div className="space-y-4">
      {/* JSON Bulk Uploader & Template Copy Card */}
      <div className="bg-white border border-[#E5E3DC] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E5E3DC]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#0F5C4D]/10 text-[#0F5C4D] flex items-center justify-center shrink-0">
              <Gauge className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#141413]">
                رفع نصوص القراءة السريعة وأسئلة الفهم بصيغة JSON
              </h2>
              <p className="text-xs text-[#5C5A54] mt-0.5">
                ارفع عدة نصوص قرائية مع أسئلة الفهم لكل وحدة ليُحسب عدد الكلمات والسرعة المستهدفة تلقائياً.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleCopyText(SPEED_READING_JSON_TEMPLATE_STRING, 'template')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
            >
              {copiedMode === 'template' ? (
                <>
                  <Check className="w-3.5 h-3.5" />
                  <span>تم نسخ صيغة JSON</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5" />
                  <span>نسخ صيغة JSON</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => handleCopyText(SPEED_READING_AI_PROMPT, 'prompt')}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
            >
              {copiedMode === 'prompt' ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#0F5C4D]" />
                  <span>تم نسخ التوجيه + الصيغة</span>
                </>
              ) : (
                <>
                  <Sparkles className="w-3.5 h-3.5 text-[#0F5C4D]" />
                  <span>نسخ صيغة + أمر التجهيز</span>
                </>
              )}
            </button>

            <button
              type="button"
              onClick={() => setShowTemplate((v) => !v)}
              className="px-3 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#5C5A54] text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
            >
              {showTemplate ? 'إخفاء الصيغة' : 'عرض الصيغة'}
            </button>

            <button
              type="button"
              disabled={savingBatch}
              onClick={handleSeedTrialLesson}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#B8860B]/10 border border-[#B8860B]/30 hover:bg-[#B8860B]/20 text-[#7A5900] text-xs font-bold rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
            >
              {savingBatch ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>إدراج درس قراءة تجريبي</span>
            </button>
          </div>
        </div>

        {showTemplate && (
          <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl p-3 space-y-2">
            <div className="text-[11px] text-[#5C5A54]">
              ملاحظة: يمكن رفع عدة وحدات ونصوص أو نص واحد مباشرة، ويتم حساب عدد الكلمات تلقائياً.
              قيمة <code className="mx-1 font-mono-num text-[#141413]">targetWpm</code> اختيارية (تُحدّد حسب الصف تلقائياً عند تركها).
            </div>
            <pre
              dir="ltr"
              className="text-[11px] leading-relaxed font-mono-num bg-white border border-[#E5E3DC] rounded-lg p-3 overflow-x-auto text-[#141413] max-h-64"
            >
              {SPEED_READING_JSON_TEMPLATE_STRING}
            </pre>
          </div>
        )}

        <div className="space-y-2">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#141413]">
              ألصق بيانات JSON هنا أو اختر ملف (.json):
            </span>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] hover:bg-[#F2EFE9] text-[#141413] text-xs font-semibold rounded-lg cursor-pointer transition-colors">
              <FileUp className="w-3.5 h-3.5 text-[#0F5C4D]" />
              <span>رفع ملف JSON</span>
              <input
                type="file"
                accept=".json,application/json"
                onChange={handleJsonFileSelected}
                className="sr-only"
              />
            </label>
          </div>

          <textarea
            dir="ltr"
            rows={7}
            value={jsonInput}
            onChange={(e) => {
              setJsonInput(e.target.value);
              setStatusMsg('');
              setErrorMsg('');
            }}
            placeholder='{"semester":"الفصل الأول","grade":"الصف الخامس الابتدائي","subject":"لغتي","units":[{"unitOrder":1,"unitTitle":"...","lessons":[{"lessonTitle":"...","passage":"...","questions":[...]}]}]}'
            className="w-full px-3 py-2.5 bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl text-xs font-mono-num focus:outline-none focus:border-[#0F5C4D] leading-relaxed"
          />
        </div>

        {/* Live Parse Summary */}
        {jsonInput.trim().length > 0 && (
          <div className="space-y-2">
            {parsedPreview.lessons.length > 0 && (
              <div className="bg-[#0F5C4D]/[0.07] border border-[#0F5C4D]/25 rounded-lg px-3.5 py-2.5 text-xs text-[#0F5C4D] space-y-1.5">
                <div className="font-semibold flex flex-wrap items-center justify-between gap-2">
                  <span>
                    جاهز للحفظ: {parsedPreview.unitCount} وحدة · {parsedPreview.lessons.length} نص قرائي ·{' '}
                    {parsedPreview.totalQuestions} سؤال فهم
                  </span>
                  <span className="text-[11px] font-medium">
                    {Array.from(
                      new Set(
                        parsedPreview.lessons.map(
                          (l) =>
                            `${l.subject} (${l.grade.replace('الصف ', '')} · ${
                              l.semester === 'first' ? 'ف١' : 'ف٢'
                            })`
                        )
                      )
                    ).join(' — ')}
                  </span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {parsedPreview.lessons.slice(0, 6).map((item) => (
                    <span
                      key={item.id}
                      className="inline-flex items-center gap-1 bg-white/80 border border-[#0F5C4D]/20 px-2 py-0.5 rounded text-[11px]"
                    >
                      <BookOpen className="w-3 h-3" />
                      <span>{item.lessonTitle}</span>
                      <span className="font-mono-num text-[#5C5A54]">
                        ({item.wordCount} كلمة · هدف {item.targetWpm} ك/د)
                      </span>
                    </span>
                  ))}
                  {parsedPreview.lessons.length > 6 && (
                    <span className="text-[11px] px-1.5 py-0.5 text-[#5C5A54]">
                      +{parsedPreview.lessons.length - 6} أخرى
                    </span>
                  )}
                </div>
              </div>
            )}

            {parsedPreview.errors.length > 0 && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-xs text-red-700 space-y-1">
                {parsedPreview.errors.slice(0, 5).map((err, i) => (
                  <div key={i} className="flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{err}</span>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {errorMsg && (
          <p className="text-xs text-red-700 bg-red-50 border border-red-200 rounded-lg p-3">
            {errorMsg}
          </p>
        )}
        {statusMsg && (
          <p className="text-xs text-[#0F5C4D] font-semibold bg-[#0F5C4D]/10 rounded-lg p-3">
            {statusMsg}
          </p>
        )}

        <div className="flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs font-semibold text-[#141413] cursor-pointer">
            <input
              type="checkbox"
              checked={publishOnUpload}
              onChange={(e) => setPublishOnUpload(e.target.checked)}
              className="w-4 h-4 accent-[#0F5C4D] rounded"
            />
            <span>نشر النصوص مباشرة للطلاب بعد الحفظ</span>
          </label>

          <button
            type="button"
            disabled={savingBatch || parsedPreview.lessons.length === 0}
            onClick={handleUploadParsedLessons}
            className="inline-flex items-center gap-1.5 px-5 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] disabled:opacity-50 text-white text-xs font-bold rounded-lg transition-colors"
          >
            {savingBatch ? (
              <Loader2 className="w-3.5 h-3.5 animate-spin" />
            ) : (
              <FileUp className="w-3.5 h-3.5" />
            )}
            <span>
              {savingBatch ? 'جارٍ الحفظ والفهرسة...' : 'حفظ وفهرسة النصوص القرائية'}
            </span>
          </button>
        </div>
      </div>

      {/* Indexed Speed Reading Passages Manager */}
      <div className="bg-white border border-[#E5E3DC] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E5E3DC]">
          <div>
            <h3 className="text-sm font-bold text-[#141413]">
              فهرس نصوص القراءة السريعة المرفوعة
            </h3>
            <p className="text-xs text-[#5C5A54] font-mono-num mt-0.5">
              {lessons.length} نص قرائي · {totalUploadedQuestions} سؤال فهم
            </p>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {lessons.length > 0 &&
              (confirmClearAll ? (
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    disabled={savingBatch}
                    onClick={handleDeleteAllLessons}
                    className="px-3 py-1.5 bg-red-600 hover:bg-red-700 text-white text-xs font-bold rounded-lg"
                  >
                    تأكيد حذف الكل
                  </button>
                  <button
                    type="button"
                    onClick={() => setConfirmClearAll(false)}
                    className="px-2.5 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] text-xs font-semibold rounded-lg"
                  >
                    إلغاء
                  </button>
                </div>
              ) : (
                <button
                  type="button"
                  onClick={() => setConfirmClearAll(true)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 text-xs font-semibold text-red-700 hover:bg-red-50 border border-[#E5E3DC] rounded-lg transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                  <span>حذف الكل</span>
                </button>
              ))}
          </div>
        </div>

        {lessons.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 text-xs">
            <select
              value={filterGrade}
              onChange={(e) => setFilterGrade(e.target.value)}
              className="px-2.5 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg text-xs font-semibold"
            >
              {gradeFilters.map((g) => (
                <option key={g} value={g}>
                  {g === 'الكل' ? 'كل الصفوف' : g}
                </option>
              ))}
            </select>

            <select
              value={filterSubject}
              onChange={(e) => setFilterSubject(e.target.value)}
              className="px-2.5 py-1.5 bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg text-xs font-semibold"
            >
              {subjectFilters.map((s) => (
                <option key={s} value={s}>
                  {s === 'الكل' ? 'كل المواد' : s}
                </option>
              ))}
            </select>
          </div>
        )}

        {loading ? (
          <div className="py-8 text-center text-xs text-[#5C5A54]">
            جارٍ تحميل فهرس نصوص القراءة السريعة...
          </div>
        ) : groupedTree.length === 0 ? (
          <div className="py-8 text-center space-y-3">
            <p className="text-xs text-[#5C5A54]">
              لا توجد نصوص قراءة سريعة مرفوعة بعد. يمكنك إدراج درس تجريبي جاهز للتجربة الفورية أو لصق صيغة JSON أعلاه.
            </p>
            <button
              type="button"
              disabled={savingBatch}
              onClick={handleSeedTrialLesson}
              className="inline-flex items-center gap-1.5 px-4 py-2 bg-[#0F5C4D] hover:bg-[#0A4237] text-white text-xs font-bold rounded-lg transition-colors disabled:opacity-50"
            >
              <Sparkles className="w-3.5 h-3.5" />
              <span>إدراج درس القراءة السريعة التجريبي الآن</span>
            </button>
          </div>
        ) : (
          <div className="space-y-4">
            {groupedTree.map((group) => (
              <div
                key={group.key}
                className="border border-[#E5E3DC] rounded-xl overflow-hidden bg-[#FAF9F6]"
              >
                <div className="px-3.5 py-2.5 bg-[#141413] text-white flex items-center justify-between gap-2 text-xs font-bold">
                  <span>
                    {group.subject} · {group.grade}
                  </span>
                  <span className="text-[11px] text-[#E5E3DC]">
                    {group.semester === 'first' ? 'الفصل الأول' : 'الفصل الثاني'}
                  </span>
                </div>

                <div className="p-3 space-y-3">
                  {group.units.map((unit) => {
                    const unitKey = `${unit.lessons[0]?.grade}-${unit.unitTitle}`;
                    return (
                      <div
                        key={unitKey}
                        className="bg-white border border-[#E5E3DC] rounded-xl overflow-hidden"
                      >
                        <div className="px-3 py-2 bg-[#FAF9F6] border-b border-[#E5E3DC] flex items-center justify-between gap-2">
                          <div className="flex items-center gap-1.5 min-w-0">
                            <Layers className="w-3.5 h-3.5 text-[#0F5C4D] shrink-0" />
                            <span className="text-xs font-extrabold text-[#141413] truncate">
                              {unit.unitTitle}
                            </span>
                          </div>
                          <button
                            type="button"
                            disabled={busyId === unitKey}
                            onClick={() => handleDeleteUnit(unit.lessons)}
                            className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700 hover:underline whitespace-nowrap shrink-0"
                          >
                            <Trash2 className="w-3 h-3" />
                            <span>حذف الوحدة</span>
                          </button>
                        </div>

                        <div className="divide-y divide-[#F2EFE9]">
                          {unit.lessons.map((lesson) => (
                            <div
                              key={lesson.id}
                              className="px-3 py-2 flex items-center justify-between gap-2 text-xs"
                            >
                              <div className="min-w-0 flex-1">
                                <span className="font-bold text-[#141413]">
                                  {lesson.lessonOrder}. {lesson.lessonTitle}
                                </span>
                                <span className="text-[11px] text-[#5C5A54] font-mono-num mr-2">
                                  ({lesson.wordCount} كلمة · هدف {lesson.targetWpm} ك/د ·{' '}
                                  {lesson.questionCount} سؤال)
                                </span>
                              </div>

                              <div className="flex items-center gap-1.5 shrink-0">
                                <button
                                  type="button"
                                  disabled={busyId === lesson.id}
                                  onClick={() => handleTogglePublished(lesson)}
                                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-semibold transition-colors ${
                                    lesson.isPublished
                                      ? 'bg-[#0F5C4D]/10 text-[#0F5C4D]'
                                      : 'bg-[#F2EFE9] text-[#5C5A54]'
                                  }`}
                                >
                                  {lesson.isPublished ? (
                                    <>
                                      <Eye className="w-3 h-3" />
                                      <span>منشور</span>
                                    </>
                                  ) : (
                                    <>
                                      <EyeOff className="w-3 h-3" />
                                      <span>مخفي</span>
                                    </>
                                  )}
                                </button>
                                <button
                                  type="button"
                                  disabled={busyId === lesson.id}
                                  onClick={() => handleDeleteLesson(lesson)}
                                  aria-label={`حذف ${lesson.lessonTitle}`}
                                  className="p-1 text-[#8E8B82] hover:text-red-700 rounded"
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                            </div>
                          ))}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
