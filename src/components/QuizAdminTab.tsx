import { useCallback, useEffect, useMemo, useState } from 'react';
import type { User } from 'firebase/auth';
import {
  collection,
  deleteDoc,
  doc,
  getDoc,
  getDocs,
  limit,
  query,
  serverTimestamp,
  updateDoc,
  writeBatch,
} from 'firebase/firestore';
import {
  AlertTriangle,
  Check,
  ClipboardCheck,
  Copy,
  Eye,
  EyeOff,
  FileUp,
  Gauge,
  Layers,
  Loader2,
  Pencil,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import { db, handleFirestoreError, OperationType } from '../lib/firebase';
import {
  parseQuizJsonInput,
  QUIZ_JSON_TEMPLATE_STRING,
} from '../lib/quizJsonParser';
import { parseSpeedReadingJsonInput } from '../lib/speedReadingParser';
import {
  SAMPLE_QUIZ_JSON_STRING,
  SAMPLE_SPEED_READING_JSON_STRING,
} from '../lib/sampleQuizContent';
import { normalizeGradeLabel, type QuizLesson } from '../types';
import { SpeedReadingAdminPanel } from './SpeedReadingAdminPanel';

interface QuizAdminTabProps {
  user: User;
  onQuizLessonsChanged?: () => void;
}

const AI_CONVERSION_PROMPT = `حوّل محتوى الوحدات والدروس التالي إلى صيغة JSON فقط بدون أي كلام إضافي أو علامات شرح، وفق نفس الهيكل التالي تماماً.
مهم جداً:
1) لا تضع جميع الدروس داخل وحدة واحدة؛ قسّم كل درس داخل وحدته الحقيقية (الوحدة الأولى، الوحدة الثانية، الوحدة الثالثة... أو التهيئة والمراجعة).
2) أعطِ كل وحدة رقمها الصحيح في unitOrder واسمها الحقيقي في unitTitle، وكل درس رقمه الصحيح في lessonOrder.
3) correctIndex يبدأ من 0 للخيار الأول، و semester إما "الفصل الأول" أو "الفصل الثاني"، والحقول skill و difficulty ["easy" | "medium" | "hard"] اختيارية.

${QUIZ_JSON_TEMPLATE_STRING}`;

export function QuizAdminTab({ user, onQuizLessonsChanged }: QuizAdminTabProps) {
  const [adminSubTab, setAdminSubTab] = useState<'quiz' | 'speed'>('quiz');
  const [lessons, setLessons] = useState<QuizLesson[]>([]);
  const [loading, setLoading] = useState(true);

  const [jsonInput, setJsonInput] = useState('');
  const [uploadedFiles, setUploadedFiles] = useState<Array<{ name: string; text: string }>>([]);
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

  // Inline unit rename state
  const [editingUnitKey, setEditingUnitKey] = useState<string | null>(null);
  const [editUnitTitle, setEditUnitTitle] = useState('');
  const [editUnitOrder, setEditUnitOrder] = useState(1);

  // Inline single-lesson move/edit state
  const [editingLessonId, setEditingLessonId] = useState<string | null>(null);
  const [editLessonUnitOrder, setEditLessonUnitOrder] = useState(1);
  const [editLessonUnitTitle, setEditLessonUnitTitle] = useState('');
  const [editLessonOrder, setEditLessonOrder] = useState(1);
  const [editLessonTitle, setEditLessonTitle] = useState('');

  const loadQuizLessons = useCallback(async () => {
    setLoading(true);
    try {
      const q = query(collection(db, 'quizLessons'), limit(500));
      const snap = await getDocs(q);
      const loaded: QuizLesson[] = snap.docs.map((d) => {
        const raw = d.data() as Omit<QuizLesson, 'id'> & {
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
      handleFirestoreError(err, OperationType.LIST, 'quizLessons');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void loadQuizLessons();
  }, [loadQuizLessons]);

  const parsedPreview = useMemo(() => {
    const fileSummaries: Array<{
      name: string;
      lessonsCount: number;
      questionsCount: number;
      errorCount: number;
    }> = [];
    const mergedMap = new Map<
      string,
      ReturnType<typeof parseQuizJsonInput>['lessons'][number]
    >();
    const mergedErrors: string[] = [];

    if (jsonInput.trim().length > 0) {
      const res = parseQuizJsonInput(jsonInput);
      for (const l of res.lessons) mergedMap.set(l.id, l);
      for (const e of res.errors) mergedErrors.push(`النص الملصوق: ${e}`);
    }

    for (const file of uploadedFiles) {
      const res = parseQuizJsonInput(file.text);
      fileSummaries.push({
        name: file.name,
        lessonsCount: res.lessons.length,
        questionsCount: res.totalQuestions,
        errorCount: res.errors.length,
      });
      for (const l of res.lessons) mergedMap.set(l.id, l);
      for (const e of res.errors) mergedErrors.push(`${file.name}: ${e}`);
    }

    const lessonsList = Array.from(mergedMap.values()).sort((a, b) => {
      if (a.semester !== b.semester) return a.semester.localeCompare(b.semester);
      if (a.grade !== b.grade) return a.grade.localeCompare(b.grade, 'ar');
      if (a.subject !== b.subject) return a.subject.localeCompare(b.subject, 'ar');
      if (a.unitOrder !== b.unitOrder) return a.unitOrder - b.unitOrder;
      return a.lessonOrder - b.lessonOrder;
    });

    const unitMap = new Map<
      string,
      { key: string; unitOrder: number; unitTitle: string; count: number }
    >();
    for (const l of lessonsList) {
      const uk = `${l.semester}|${l.grade}|${l.subject}|${l.unitOrder}|${l.unitTitle}`;
      const existing = unitMap.get(uk);
      if (existing) {
        existing.count += 1;
      } else {
        unitMap.set(uk, {
          key: uk,
          unitOrder: l.unitOrder,
          unitTitle: l.unitTitle,
          count: 1,
        });
      }
    }
    const unitBreakdown = Array.from(unitMap.values()).sort((a, b) => a.unitOrder - b.unitOrder);

    const groupTags = Array.from(
      new Set(
        lessonsList.map(
          (l) =>
            `${l.semester === 'first' ? 'الفصل الأول' : 'الفصل الثاني'} · ${l.grade} · ${l.subject}`
        )
      )
    );
    const totalQuestions = lessonsList.reduce((sum, l) => sum + l.questionCount, 0);

    return {
      lessons: lessonsList,
      errors: mergedErrors,
      unitCount: unitBreakdown.length,
      unitBreakdown,
      totalQuestions,
      fileSummaries,
      groupTags,
    };
  }, [jsonInput, uploadedFiles]);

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
    const fileList = e.target.files ? Array.from(e.target.files) : [];
    e.target.value = '';
    if (fileList.length === 0) return;
    setErrorMsg('');
    setStatusMsg('');
    try {
      const readEntries = await Promise.all(
        fileList.map(async (f) => ({
          name: f.name,
          text: await f.text(),
        }))
      );
      setUploadedFiles((prev) => {
        const byName = new Map(prev.map((item) => [item.name, item]));
        for (const entry of readEntries) {
          byName.set(entry.name, entry);
        }
        return Array.from(byName.values());
      });
    } catch {
      setErrorMsg('تعذر قراءة أحد ملفات JSON المحددة.');
    }
  };

  const handleRemoveUploadedFile = (fileName: string) => {
    setUploadedFiles((prev) => prev.filter((f) => f.name !== fileName));
  };

  const handleUploadParsedLessons = async () => {
    setErrorMsg('');
    setStatusMsg('');
    if (parsedPreview.lessons.length === 0) {
      setErrorMsg('أدخل بيانات JSON أو ارفع ملفاً واحداً على الأقل يحتوي على درس صالح قبل الحفظ.');
      return;
    }

    setSavingBatch(true);
    try {
      const chunkSize = 150;
      for (let i = 0; i < parsedPreview.lessons.length; i += chunkSize) {
        const chunk = parsedPreview.lessons.slice(i, i + chunkSize);
        const batch = writeBatch(db);
        for (const item of chunk) {
          const ref = doc(db, 'quizLessons', item.id);
          const { id: _id, ...docFields } = item;
          if (existingIds.has(item.id)) {
            batch.update(ref, {
              ...docFields,
              isPublished: publishOnUpload,
              updatedAt: serverTimestamp(),
            });
          } else {
            batch.set(ref, {
              ...docFields,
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
        `تمت فهرسة وحفظ ${parsedPreview.lessons.length} درس (${parsedPreview.unitCount} وحدة · ${parsedPreview.totalQuestions} سؤال) في أماكنها بنجاح.`
      );
      setJsonInput('');
      setUploadedFiles([]);
      await loadQuizLessons();
      onQuizLessonsChanged?.();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'quizLessons');
    } finally {
      setSavingBatch(false);
    }
  };

  const handleSeedTrialBundle = async () => {
    setErrorMsg('');
    setStatusMsg('');
    const quizParsed = parseQuizJsonInput(SAMPLE_QUIZ_JSON_STRING);
    const speedParsed = parseSpeedReadingJsonInput(SAMPLE_SPEED_READING_JSON_STRING);
    if (quizParsed.lessons.length === 0 && speedParsed.lessons.length === 0) {
      setErrorMsg('تعذر تجهيز المحتوى التجريبي.');
      return;
    }

    setSavingBatch(true);
    try {
      const batch = writeBatch(db);
      for (const item of quizParsed.lessons) {
        const ref = doc(db, 'quizLessons', item.id);
        const { id: _id, ...docFields } = item;
        if (existingIds.has(item.id)) {
          batch.update(ref, {
            ...docFields,
            isPublished: true,
            updatedAt: serverTimestamp(),
          });
        } else {
          batch.set(ref, {
            ...docFields,
            isPublished: true,
            ownerUid: user.uid,
            createdAt: serverTimestamp(),
            updatedAt: serverTimestamp(),
          });
        }
      }

      for (const item of speedParsed.lessons) {
        const ref = doc(db, 'speedReadingLessons', item.id);
        const existingSnap = await getDoc(ref);
        const { id: _id, ...docFields } = item;
        const safeWordCount = Math.max(1, Math.min(5000, docFields.wordCount));
        if (existingSnap.exists()) {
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
        `تمت إضافة المحتوى التجريبي بنجاح (الصف السادس الابتدائي · لغتي): ${quizParsed.lessons.length} اختبار (${quizParsed.totalQuestions} سؤال) + ${speedParsed.lessons.length} درس قراءة سريعة (${speedParsed.totalQuestions} أسئلة فهم).`
      );
      await loadQuizLessons();
      onQuizLessonsChanged?.();
    } catch (err) {
      handleFirestoreError(err, OperationType.WRITE, 'quizLessons');
    } finally {
      setSavingBatch(false);
    }
  };

  const handleTogglePublished = async (lesson: QuizLesson) => {
    setBusyId(lesson.id);
    try {
      await updateDoc(doc(db, 'quizLessons', lesson.id), {
        isPublished: !lesson.isPublished,
        updatedAt: serverTimestamp(),
      });
      await loadQuizLessons();
      onQuizLessonsChanged?.();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `quizLessons/${lesson.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteLesson = async (lesson: QuizLesson) => {
    setBusyId(lesson.id);
    try {
      await deleteDoc(doc(db, 'quizLessons', lesson.id));
      await loadQuizLessons();
      onQuizLessonsChanged?.();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, `quizLessons/${lesson.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveUnitEdit = async (unitLessons: QuizLesson[], unitKey: string) => {
    const cleanTitle = editUnitTitle.trim();
    if (cleanTitle.length < 2) {
      setErrorMsg('اكتب اسم وحدة واضح (حرفين على الأقل).');
      return;
    }
    const safeOrder = Math.max(1, Math.min(100, Math.round(Number(editUnitOrder) || 1)));
    setBusyId(unitKey);
    setErrorMsg('');
    try {
      const batch = writeBatch(db);
      for (const l of unitLessons) {
        batch.update(doc(db, 'quizLessons', l.id), {
          unitTitle: cleanTitle.slice(0, 140),
          unitOrder: safeOrder,
          updatedAt: serverTimestamp(),
        });
      }
      await batch.commit();
      setEditingUnitKey(null);
      setStatusMsg(`تم تحديث اسم الوحدة إلى «${cleanTitle}» (${unitLessons.length} درس).`);
      await loadQuizLessons();
      onQuizLessonsChanged?.();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, 'quizLessons');
    } finally {
      setBusyId(null);
    }
  };

  const handleSaveLessonEdit = async (lesson: QuizLesson) => {
    const cleanUnitTitle = editLessonUnitTitle.trim();
    const cleanLessonTitle = editLessonTitle.trim();
    if (cleanUnitTitle.length < 2 || cleanLessonTitle.length < 2) {
      setErrorMsg('تأكد من كتابة اسم الوحدة واسم الدرس بشكل صحيح.');
      return;
    }
    const safeUnitOrder = Math.max(1, Math.min(100, Math.round(Number(editLessonUnitOrder) || 1)));
    const safeLessonOrder = Math.max(1, Math.min(200, Math.round(Number(editLessonOrder) || 1)));
    setBusyId(lesson.id);
    setErrorMsg('');
    try {
      await updateDoc(doc(db, 'quizLessons', lesson.id), {
        unitOrder: safeUnitOrder,
        unitTitle: cleanUnitTitle.slice(0, 140),
        lessonOrder: safeLessonOrder,
        lessonTitle: cleanLessonTitle.slice(0, 160),
        updatedAt: serverTimestamp(),
      });
      setEditingLessonId(null);
      setStatusMsg(`تم تحديث درس «${cleanLessonTitle}» ونقله إلى «${cleanUnitTitle}».`);
      await loadQuizLessons();
      onQuizLessonsChanged?.();
    } catch (err) {
      handleFirestoreError(err, OperationType.UPDATE, `quizLessons/${lesson.id}`);
    } finally {
      setBusyId(null);
    }
  };

  const handleDeleteUnit = async (unitLessons: QuizLesson[]) => {
    if (unitLessons.length === 0) return;
    const key = `${unitLessons[0].grade}-${unitLessons[0].unitTitle}`;
    setBusyId(key);
    try {
      const batch = writeBatch(db);
      for (const l of unitLessons) {
        batch.delete(doc(db, 'quizLessons', l.id));
      }
      await batch.commit();
      await loadQuizLessons();
      onQuizLessonsChanged?.();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, 'quizLessons');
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
          batch.delete(doc(db, 'quizLessons', l.id));
        }
        await batch.commit();
      }
      setConfirmClearAll(false);
      setStatusMsg('تم حذف جميع الدروس المرفوعة بنجاح.');
      await loadQuizLessons();
      onQuizLessonsChanged?.();
    } catch (err) {
      handleFirestoreError(err, OperationType.DELETE, 'quizLessons');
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
          { unitOrder: number; unitTitle: string; lessons: QuizLesson[] }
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
      <div className="flex items-start gap-2.5 bg-[#B45309]/[0.07] border border-[#B45309]/30 rounded-xl px-4 py-3">
        <AlertTriangle className="w-4 h-4 text-[#92400E] shrink-0 mt-0.5" />
        <p className="text-[11px] sm:text-xs font-semibold text-[#92400E] leading-relaxed">
          أسئلة الطلاب تُقرأ الآن من ملفات ثابتة داخل المتجر، فما يتغيّر هنا ما يوصل للطلاب
          مباشرة. أي تعديل ينحفظ هنا للمراجعة فقط، ويُنشر للطلاب بملف جديد.
        </p>
      </div>

      {/* Sub-tab Switcher: Electronic Quizzes vs Speed Reading */}
      <div className="inline-flex items-center gap-1 p-1 bg-[#F2EFE9] border border-[#E5E3DC] rounded-xl">
        <button
          type="button"
          onClick={() => setAdminSubTab('quiz')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-lg transition-colors whitespace-nowrap ${
            adminSubTab === 'quiz'
              ? 'bg-white text-[#141413] shadow-sm'
              : 'text-[#5C5A54] hover:text-[#141413]'
          }`}
        >
          <ClipboardCheck className="w-3.5 h-3.5 text-[#0F5C4D]" />
          <span>بنك الأسئلة الإلكترونية</span>
        </button>
        <button
          type="button"
          onClick={() => setAdminSubTab('speed')}
          className={`inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold rounded-lg transition-colors whitespace-nowrap ${
            adminSubTab === 'speed'
              ? 'bg-white text-[#141413] shadow-sm'
              : 'text-[#5C5A54] hover:text-[#141413]'
          }`}
        >
          <Gauge className="w-3.5 h-3.5 text-[#0F5C4D]" />
          <span>نصوص القراءة السريعة</span>
        </button>
      </div>

      {adminSubTab === 'speed' ? (
        <SpeedReadingAdminPanel user={user} onLessonsChanged={onQuizLessonsChanged} />
      ) : (
        <>
          {/* JSON Bulk Uploader & Template Copy Card */}
          <div className="bg-white border border-[#E5E3DC] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E5E3DC]">
          <div className="flex items-center gap-2.5">
            <div className="w-9 h-9 rounded-lg bg-[#0F5C4D]/10 text-[#0F5C4D] flex items-center justify-center shrink-0">
              <ClipboardCheck className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-[#141413]">
                رفع وفهرسة الوحدات والدروس بصيغة JSON دفعة واحدة
              </h2>
              <p className="text-xs text-[#5C5A54] mt-0.5">
                انسخ صيغة JSON ثم ألصق الأسئلة أو ارفع الملف ليتم توزيع كل وحدة ودرس في مكانه تلقائياً.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => handleCopyText(QUIZ_JSON_TEMPLATE_STRING, 'template')}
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
              onClick={() => handleCopyText(AI_CONVERSION_PROMPT, 'prompt')}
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
              onClick={handleSeedTrialBundle}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#B8860B]/10 border border-[#B8860B]/30 hover:bg-[#B8860B]/20 text-[#7A5900] text-xs font-bold rounded-lg transition-colors whitespace-nowrap disabled:opacity-50"
            >
              {savingBatch ? (
                <Loader2 className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
              <span>إدراج أسئلة ودرس قراءة تجريبي</span>
            </button>
          </div>
        </div>

        {showTemplate && (
          <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl p-3 space-y-2">
            <div className="flex items-center justify-between text-[11px] text-[#5C5A54]">
              <span>
                ملاحظة: يمكن رفع عدة وحدات ودروس أو مصفوفة من عدة مواد في نفس الملف، و
                <code className="mx-1 font-mono-num text-[#141413]">correctIndex</code>
                يبدأ من 0 للخيار الأول.
              </span>
            </div>
            <pre
              dir="ltr"
              className="text-[11px] leading-relaxed font-mono-num bg-white border border-[#E5E3DC] rounded-lg p-3 overflow-x-auto text-[#141413] max-h-64"
            >
              {QUIZ_JSON_TEMPLATE_STRING}
            </pre>
          </div>
        )}

        <div className="space-y-2.5">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <span className="text-xs font-semibold text-[#141413]">
              ألصق كود JSON هنا أو اختر ملفاً أو عدة ملفات (.json) معاً:
            </span>
            <label className="inline-flex items-center gap-1.5 px-3 py-1.5 bg-[#0F5C4D]/10 border border-[#0F5C4D]/25 hover:bg-[#0F5C4D]/15 text-[#0F5C4D] text-xs font-bold rounded-lg cursor-pointer transition-colors">
              <FileUp className="w-3.5 h-3.5" />
              <span>رفع ملف أو عدة ملفات JSON</span>
              <input
                type="file"
                accept=".json,application/json"
                multiple
                onChange={handleJsonFileSelected}
                className="sr-only"
              />
            </label>
          </div>

          {parsedPreview.fileSummaries.length > 0 && (
            <div className="flex flex-wrap items-center gap-1.5 bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl p-2">
              {parsedPreview.fileSummaries.map((fsItem) => (
                <span
                  key={fsItem.name}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg border text-[11px] font-bold ${
                    fsItem.errorCount > 0 && fsItem.lessonsCount === 0
                      ? 'bg-red-50 border-red-200 text-red-700'
                      : 'bg-white border-[#E5E3DC] text-[#141413]'
                  }`}
                >
                  <span dir="ltr" className="max-w-[160px] truncate">
                    {fsItem.name}
                  </span>
                  <span className="text-[#5C5A54] font-mono-num">
                    ({fsItem.lessonsCount} درس · {fsItem.questionsCount} س)
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRemoveUploadedFile(fsItem.name)}
                    aria-label={`إزالة ${fsItem.name}`}
                    className="text-[#8E8B82] hover:text-red-600 font-extrabold px-0.5"
                  >
                    ×
                  </button>
                </span>
              ))}
              {parsedPreview.fileSummaries.length > 1 && (
                <button
                  type="button"
                  onClick={() => setUploadedFiles([])}
                  className="text-[11px] font-bold text-red-700 hover:underline px-1.5"
                >
                  إزالة الكل
                </button>
              )}
            </div>
          )}

          <textarea
            dir="ltr"
            rows={7}
            value={jsonInput}
            onChange={(e) => {
              setJsonInput(e.target.value);
              setStatusMsg('');
              setErrorMsg('');
            }}
            placeholder='{"semester":"الفصل الأول","grade":"الصف السادس الابتدائي","subject":"لغتي","units":[...]}'
            className="w-full px-3 py-2.5 bg-[#FAF9F6] border border-[#E5E3DC] rounded-xl text-xs font-mono-num focus:outline-none focus:border-[#0F5C4D] leading-relaxed"
          />
        </div>

        {/* Live Parse Summary */}
        {(jsonInput.trim().length > 0 || uploadedFiles.length > 0) && (
          <div className="space-y-2">
            {parsedPreview.lessons.length > 0 && (
              <div className="space-y-2">
                <div className="bg-[#0F5C4D]/[0.07] border border-[#0F5C4D]/25 rounded-xl px-3.5 py-3 text-xs text-[#0F5C4D] space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 font-extrabold">
                    <span>
                      تم استخراج: {parsedPreview.unitCount} وحدة · {parsedPreview.lessons.length} درس ·{' '}
                      {parsedPreview.totalQuestions} سؤال
                    </span>
                    <span className="text-[11px] font-bold text-[#0A4237]">
                      {parsedPreview.lessons.filter((l) => existingIds.has(l.id)).length > 0
                        ? `(${parsedPreview.lessons.filter((l) => existingIds.has(l.id)).length} تحديث موجود)`
                        : 'دروس جديدة جاهزة للنشر'}
                    </span>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {parsedPreview.groupTags.map((tag) => (
                      <span
                        key={tag}
                        className="px-2 py-0.5 rounded-md bg-white border border-[#0F5C4D]/20 text-[11px] font-bold text-[#141413]"
                      >
                        {tag}
                      </span>
                    ))}
                  </div>
                  {/* Unit breakdown before saving */}
                  <div className="flex flex-wrap items-center gap-1.5 pt-1.5 border-t border-[#0F5C4D]/15">
                    {parsedPreview.unitBreakdown.map((u) => (
                      <span
                        key={u.key}
                        className="px-2 py-0.5 rounded-md bg-white/90 text-[11px] font-semibold text-[#0A4237]"
                      >
                        {u.unitOrder}. {u.unitTitle} ({u.count} درس)
                      </span>
                    ))}
                  </div>
                </div>

                {parsedPreview.unitCount === 1 && parsedPreview.lessons.length >= 8 && (
                  <div className="bg-amber-50 border border-amber-200 rounded-xl px-3.5 py-2.5 text-xs text-amber-900 flex items-start gap-2">
                    <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-700" />
                    <span className="leading-relaxed">
                      تنبيه: تم وضع جميع الدروس ({parsedPreview.lessons.length} درس) داخل وحدة واحدة فقط
                      (<strong>{parsedPreview.unitBreakdown[0]?.unitTitle}</strong>). تأكد من تقسيمها
                      داخل ملف JSON أو يمكنك تعديل الوحدة ونقل الدروس بعد الحفظ بسهولة.
                    </span>
                  </div>
                )}
              </div>
            )}

            {parsedPreview.errors.length > 0 && (
              <div className="bg-red-50 border border-red-200 rounded-lg p-3 text-xs text-red-700 space-y-1.5">
                <div className="font-extrabold">
                  يوجد {parsedPreview.errors.length} تنبيه في الملف (تأكد من مراجعتها حتى لا يتخطى
                  أي درس أو سؤال):
                </div>
                {parsedPreview.errors.slice(0, 10).map((err, i) => (
                  <div key={i} className="flex items-start gap-1.5">
                    <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                    <span>{err}</span>
                  </div>
                ))}
                {parsedPreview.errors.length > 10 && (
                  <div className="text-[11px] font-bold">
                    ... وهناك {parsedPreview.errors.length - 10} تنبيه إضافي.
                  </div>
                )}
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
            <span>نشر الدروس مباشرة للطلاب بعد الحفظ</span>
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
              {savingBatch
                ? 'جارٍ الحفظ والفهرسة...'
                : 'حفظ وفهرسة الوحدات والدروس'}
            </span>
          </button>
        </div>
      </div>

      {/* Indexed Units & Lessons Manager */}
      <div className="bg-white border border-[#E5E3DC] rounded-xl p-5 space-y-4">
        <div className="flex flex-wrap items-center justify-between gap-3 pb-3 border-b border-[#E5E3DC]">
          <div>
            <h3 className="text-sm font-bold text-[#141413]">
              فهرس الوحدات والدروس المرفوعة
            </h3>
            <p className="text-xs text-[#5C5A54] font-mono-num mt-0.5">
              {lessons.length} درس · {totalUploadedQuestions} سؤال إلكتروني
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
            جارٍ تحميل فهرس الدروس...
          </div>
        ) : groupedTree.length === 0 ? (
          <div className="py-8 text-center text-xs text-[#5C5A54]">
            لا توجد دروس مرفوعة بعد. انسخ صيغة JSON أعلاه ثم ألصق أسئلة الوحدات لرفعها دفعة واحدة.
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
                    const unitKey = `${group.key}|${unit.unitOrder}|${unit.unitTitle}`;
                    const isEditingUnit = editingUnitKey === unitKey;
                    const existingUnitTitles = Array.from(
                      new Set(group.units.map((u) => u.unitTitle))
                    );
                    return (
                      <div
                        key={unitKey}
                        className="bg-white border border-[#E5E3DC] rounded-xl overflow-hidden"
                      >
                        <div className="px-3 py-2 bg-[#FAF9F6] border-b border-[#E5E3DC] flex flex-wrap items-center justify-between gap-2">
                          {isEditingUnit ? (
                            <div className="flex flex-wrap items-center gap-1.5 flex-1">
                              <input
                                type="number"
                                min={1}
                                max={100}
                                value={editUnitOrder}
                                onChange={(e) => setEditUnitOrder(Number(e.target.value) || 1)}
                                className="w-14 px-2 py-1 bg-white border border-[#0F5C4D]/40 rounded-lg text-xs font-mono-num"
                                title="رقم الوحدة"
                              />
                              <input
                                type="text"
                                value={editUnitTitle}
                                onChange={(e) => setEditUnitTitle(e.target.value)}
                                placeholder="اسم الوحدة"
                                className="flex-1 min-w-[160px] px-2.5 py-1 bg-white border border-[#0F5C4D]/40 rounded-lg text-xs font-bold"
                              />
                              <button
                                type="button"
                                disabled={busyId === unitKey}
                                onClick={() => void handleSaveUnitEdit(unit.lessons, unitKey)}
                                className="px-2.5 py-1 bg-[#0F5C4D] text-white text-xs font-bold rounded-lg"
                              >
                                حفظ
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingUnitKey(null)}
                                className="p-1 text-[#5C5A54] hover:text-[#141413]"
                                aria-label="إلغاء"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <>
                              <div className="flex items-center gap-1.5 min-w-0">
                                <Layers className="w-3.5 h-3.5 text-[#0F5C4D] shrink-0" />
                                <span className="text-xs font-extrabold text-[#141413] truncate">
                                  {unit.unitOrder}. {unit.unitTitle}
                                </span>
                                <span className="text-[11px] text-[#5C5A54] font-mono-num shrink-0">
                                  ({unit.lessons.length})
                                </span>
                              </div>
                              <div className="flex items-center gap-2 shrink-0">
                                <button
                                  type="button"
                                  onClick={() => {
                                    setEditingUnitKey(unitKey);
                                    setEditUnitOrder(unit.unitOrder);
                                    setEditUnitTitle(unit.unitTitle);
                                  }}
                                  className="inline-flex items-center gap-1 text-[11px] font-bold text-[#0F5C4D] hover:underline whitespace-nowrap"
                                >
                                  <Pencil className="w-3 h-3" />
                                  <span>تعديل الوحدة</span>
                                </button>
                                <button
                                  type="button"
                                  disabled={busyId === unitKey}
                                  onClick={() => handleDeleteUnit(unit.lessons)}
                                  className="inline-flex items-center gap-1 text-[11px] font-semibold text-red-700 hover:underline whitespace-nowrap"
                                >
                                  <Trash2 className="w-3 h-3" />
                                  <span>حذف</span>
                                </button>
                              </div>
                            </>
                          )}
                        </div>

                        <div className="divide-y divide-[#F2EFE9]">
                          {unit.lessons.map((lesson) => {
                            const isEditingLesson = editingLessonId === lesson.id;
                            const listId = `unit-list-${group.key.replace(/[^a-zA-Z0-9]/g, '')}`;
                            return (
                              <div key={lesson.id} className="px-3 py-2 text-xs">
                                {isEditingLesson ? (
                                  <div className="bg-[#0F5C4D]/[0.05] rounded-lg p-2.5 space-y-2">
                                    <div className="grid grid-cols-1 sm:grid-cols-[72px_1fr] gap-2">
                                      <input
                                        type="number"
                                        min={1}
                                        max={100}
                                        value={editLessonUnitOrder}
                                        onChange={(e) =>
                                          setEditLessonUnitOrder(Number(e.target.value) || 1)
                                        }
                                        className="px-2 py-1.5 bg-white border border-[#E5E3DC] rounded-lg text-xs font-mono-num"
                                        title="رقم الوحدة"
                                      />
                                      <input
                                        type="text"
                                        list={listId}
                                        value={editLessonUnitTitle}
                                        onChange={(e) => setEditLessonUnitTitle(e.target.value)}
                                        placeholder="اسم الوحدة (مثال: الوحدة الثانية: البيئة والصحة)"
                                        className="px-2.5 py-1.5 bg-white border border-[#E5E3DC] rounded-lg text-xs font-bold"
                                      />
                                      <datalist id={listId}>
                                        {existingUnitTitles.map((t) => (
                                          <option key={t} value={t} />
                                        ))}
                                      </datalist>
                                    </div>
                                    <div className="grid grid-cols-1 sm:grid-cols-[72px_1fr] gap-2">
                                      <input
                                        type="number"
                                        min={1}
                                        max={200}
                                        value={editLessonOrder}
                                        onChange={(e) =>
                                          setEditLessonOrder(Number(e.target.value) || 1)
                                        }
                                        className="px-2 py-1.5 bg-white border border-[#E5E3DC] rounded-lg text-xs font-mono-num"
                                        title="رقم الدرس"
                                      />
                                      <input
                                        type="text"
                                        value={editLessonTitle}
                                        onChange={(e) => setEditLessonTitle(e.target.value)}
                                        placeholder="اسم الدرس"
                                        className="px-2.5 py-1.5 bg-white border border-[#E5E3DC] rounded-lg text-xs font-bold"
                                      />
                                    </div>
                                    <div className="flex items-center justify-end gap-2">
                                      <button
                                        type="button"
                                        onClick={() => setEditingLessonId(null)}
                                        className="px-3 py-1 bg-white border border-[#E5E3DC] text-[#5C5A54] font-semibold rounded-lg"
                                      >
                                        إلغاء
                                      </button>
                                      <button
                                        type="button"
                                        disabled={busyId === lesson.id}
                                        onClick={() => void handleSaveLessonEdit(lesson)}
                                        className="px-3 py-1 bg-[#0F5C4D] text-white font-bold rounded-lg"
                                      >
                                        حفظ النقل
                                      </button>
                                    </div>
                                  </div>
                                ) : (
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="min-w-0 flex-1">
                                      <span className="font-bold text-[#141413]">
                                        {lesson.lessonOrder}. {lesson.lessonTitle}
                                      </span>
                                      <span className="text-[11px] text-[#5C5A54] font-mono-num mr-2">
                                        ({lesson.questionCount} سؤال)
                                      </span>
                                    </div>

                                    <div className="flex items-center gap-1.5 shrink-0">
                                      <button
                                        type="button"
                                        disabled={busyId === lesson.id}
                                        onClick={() => {
                                          setEditingLessonId(lesson.id);
                                          setEditLessonUnitOrder(lesson.unitOrder);
                                          setEditLessonUnitTitle(lesson.unitTitle);
                                          setEditLessonOrder(lesson.lessonOrder);
                                          setEditLessonTitle(lesson.lessonTitle);
                                        }}
                                        className="inline-flex items-center gap-1 px-2 py-1 rounded-md text-[11px] font-bold text-[#0F5C4D] bg-[#0F5C4D]/[0.07] hover:bg-[#0F5C4D]/15 transition-colors"
                                        title="نقل الدرس لوحدة أخرى أو تعديل اسمه"
                                      >
                                        <Pencil className="w-3 h-3" />
                                        <span className="hidden sm:inline">نقل لوحدة</span>
                                      </button>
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
                                )}
                              </div>
                            );
                          })}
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
        </>
      )}
    </div>
  );
}
