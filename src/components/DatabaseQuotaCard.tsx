import { useEffect, useMemo, useState } from 'react';
import { doc, getDocFromServer } from 'firebase/firestore';
import {
  CheckCircle2,
  Clock,
  Database,
  ExternalLink,
  Loader2,
  RefreshCw,
  AlertTriangle,
} from 'lucide-react';
import { db } from '../lib/firebase';
import firebaseConfig from '../../firebase-applet-config.json';

interface DatabaseQuotaCardProps {
  todayVisits: number;
  publishedNotesCount: number;
  activeBundlesCount: number;
}

const FREE_DAILY_READ_LIMIT = 50000;

function getTimeUntilPacificMidnight(): { hours: number; minutes: number } {
  const now = new Date();
  try {
    const formatter = new Intl.DateTimeFormat('en-US', {
      timeZone: 'America/Los_Angeles',
      hour12: false,
      hour: '2-digit',
      minute: '2-digit',
    });
    const parts = formatter.formatToParts(now);
    const hourRaw = Number(parts.find((p) => p.type === 'hour')?.value ?? '0');
    const minuteRaw = Number(parts.find((p) => p.type === 'minute')?.value ?? '0');
    const currentHour = hourRaw === 24 ? 0 : hourRaw;
    const elapsedMinutes = currentHour * 60 + minuteRaw;
    const remainingMinutes = Math.max(0, 24 * 60 - elapsedMinutes);
    return {
      hours: Math.floor(remainingMinutes / 60),
      minutes: remainingMinutes % 60,
    };
  } catch {
    return { hours: 12, minutes: 0 };
  }
}

export function DatabaseQuotaCard({
  todayVisits,
  publishedNotesCount,
  activeBundlesCount,
}: DatabaseQuotaCardProps) {
  const [liveStatus, setLiveStatus] = useState<'idle' | 'checking' | 'ok' | 'quota' | 'error'>(
    'idle'
  );
  const [lastCheckedLabel, setLastCheckedLabel] = useState<string>('');
  const [resetCountdown, setResetCountdown] = useState(() => getTimeUntilPacificMidnight());

  useEffect(() => {
    const timer = window.setInterval(() => {
      setResetCountdown(getTimeUntilPacificMidnight());
    }, 60000);
    return () => window.clearInterval(timer);
  }, []);

  const readsPerVisit = useMemo(
    () => Math.max(1, publishedNotesCount + activeBundlesCount + 1),
    [publishedNotesCount, activeBundlesCount]
  );

  const estimatedUsed = useMemo(() => {
    if (liveStatus === 'quota') return FREE_DAILY_READ_LIMIT;
    return Math.min(FREE_DAILY_READ_LIMIT, Math.max(0, todayVisits * readsPerVisit));
  }, [liveStatus, todayVisits, readsPerVisit]);

  const estimatedRemaining = Math.max(0, FREE_DAILY_READ_LIMIT - estimatedUsed);
  const usedPercent = Math.min(100, Math.round((estimatedUsed / FREE_DAILY_READ_LIMIT) * 100));

  const handleCheckStatus = async () => {
    setLiveStatus('checking');
    try {
      await getDocFromServer(doc(db, 'storeSettings', 'main'));
      setLiveStatus('ok');
    } catch (err) {
      const code = (err as { code?: string } | null)?.code || '';
      const msg = err instanceof Error ? err.message : String(err || '');
      if (code === 'resource-exhausted' || /quota|resource-exhausted|429/i.test(msg)) {
        setLiveStatus('quota');
      } else {
        setLiveStatus('error');
      }
    } finally {
      try {
        setLastCheckedLabel(
          new Intl.DateTimeFormat('ar-SA', { hour: '2-digit', minute: '2-digit' }).format(
            new Date()
          )
        );
      } catch {
        setLastCheckedLabel('');
      }
    }
  };

  const firebaseUsageUrl = `https://console.firebase.google.com/project/${encodeURIComponent(
    firebaseConfig.projectId
  )}/firestore/databases/${encodeURIComponent(firebaseConfig.firestoreDatabaseId)}/usage`;

  const barColor =
    liveStatus === 'quota' || usedPercent >= 90
      ? 'bg-red-600'
      : usedPercent >= 70
        ? 'bg-amber-500'
        : 'bg-[#0F5C4D]';

  return (
    <div className="bg-white border border-[#E5E3DC] rounded-xl p-5 space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2.5">
          <div className="w-9 h-9 rounded-lg bg-[#0F5C4D]/10 text-[#0F5C4D] flex items-center justify-center shrink-0">
            <Database className="w-4 h-4" />
          </div>
          <div>
            <h2 className="text-sm font-bold text-[#141413]">
              حالة الحصة اليومية المجانية (تقديري)
            </h2>
            <p className="text-xs text-[#5C5A54] mt-0.5">
              تقدير تقريبي من زيارات اليوم الفعلية مقابل الحد المجاني ({FREE_DAILY_READ_LIMIT.toLocaleString('en-US')} قراءة/يوم).
            </p>
          </div>
        </div>

        <button
          type="button"
          disabled={liveStatus === 'checking'}
          onClick={handleCheckStatus}
          className="inline-flex items-center gap-1.5 px-3.5 py-2 bg-[#141413] hover:bg-[#2A2926] disabled:opacity-60 text-white text-xs font-semibold rounded-lg transition-colors whitespace-nowrap"
        >
          {liveStatus === 'checking' ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <RefreshCw className="w-3.5 h-3.5" />
          )}
          <span>{liveStatus === 'checking' ? 'جارٍ الفحص...' : 'فحص الحالة الآن'}</span>
        </button>
      </div>

      {liveStatus === 'ok' && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#0F5C4D]/[0.08] border border-[#0F5C4D]/20 text-xs font-semibold text-[#0F5C4D]">
          <CheckCircle2 className="w-4 h-4 shrink-0" />
          <span>
            قاعدة البيانات تعمل بشكل طبيعي حالياً{lastCheckedLabel ? ` (آخر فحص: ${lastCheckedLabel})` : ''}.
          </span>
        </div>
      )}

      {liveStatus === 'quota' && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-amber-50 border border-amber-200 text-xs font-semibold text-amber-900">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600" />
          <span>
            تم الوصول للحد اليومي المجاني مؤقتاً{lastCheckedLabel ? ` (آخر فحص: ${lastCheckedLabel})` : ''}. سيتجدد تلقائياً عند الموعد أدناه.
          </span>
        </div>
      )}

      {liveStatus === 'error' && (
        <div className="flex items-center gap-2 px-3 py-2 rounded-lg bg-[#F2EFE9] border border-[#E5E3DC] text-xs font-semibold text-[#5C5A54]">
          <AlertTriangle className="w-4 h-4 shrink-0" />
          <span>تعذر التحقق الآن، تأكد من اتصال الإنترنت وحاول مرة أخرى.</span>
        </div>
      )}

      <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
        <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg p-3">
          <p className="text-[11px] text-[#5C5A54]">المستخدم تقريباً</p>
          <p className="text-sm font-extrabold font-mono-num text-[#141413] mt-0.5">
            {liveStatus === 'quota' ? '50,000+' : `~${estimatedUsed.toLocaleString('en-US')}`}
          </p>
        </div>

        <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg p-3">
          <p className="text-[11px] text-[#5C5A54]">المتبقي تقريباً</p>
          <p
            className={`text-sm font-extrabold font-mono-num mt-0.5 ${
              liveStatus === 'quota' || usedPercent >= 90 ? 'text-red-700' : 'text-[#0F5C4D]'
            }`}
          >
            {liveStatus === 'quota' ? '0' : `~${estimatedRemaining.toLocaleString('en-US')}`}
          </p>
        </div>

        <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg p-3">
          <p className="text-[11px] text-[#5C5A54]">زيارات اليوم</p>
          <p className="text-sm font-extrabold font-mono-num text-[#141413] mt-0.5">
            {todayVisits.toLocaleString('en-US')}
          </p>
        </div>

        <div className="bg-[#FAF9F6] border border-[#E5E3DC] rounded-lg p-3">
          <p className="text-[11px] text-[#5C5A54] inline-flex items-center gap-1">
            <Clock className="w-3 h-3" />
            <span>يتجدد خلال</span>
          </p>
          <p className="text-sm font-extrabold font-mono-num text-[#141413] mt-0.5">
            {resetCountdown.hours}س {resetCountdown.minutes}د
          </p>
        </div>
      </div>

      <div className="space-y-1.5">
        <div className="flex items-center justify-between text-[11px] text-[#5C5A54]">
          <span>نسبة الاستهلاك التقديري اليوم</span>
          <span className="font-mono-num font-bold text-[#141413]">{usedPercent}%</span>
        </div>
        <div className="w-full h-2.5 bg-[#F2EFE9] rounded-full overflow-hidden">
          <div
            className={`h-full rounded-full transition-all ${barColor}`}
            style={{ width: `${usedPercent}%` }}
          />
        </div>
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2 pt-1 text-[11px] text-[#5C5A54]">
        <span>
          الرقم تقريبي لأن المنصة لا تمنح عدّاد Firebase الرسمي مباشرة؛ يتم احتساب ~{readsPerVisit} قراءة/زيارة بعد تفعيل تخزين الصور.
        </span>
        <a
          href={firebaseUsageUrl}
          target="_blank"
          rel="noopener noreferrer"
          className="inline-flex items-center gap-1 font-bold text-[#0F5C4D] hover:underline whitespace-nowrap"
        >
          <span>الرقم الرسمي في Firebase</span>
          <ExternalLink className="w-3 h-3" />
        </a>
      </div>
    </div>
  );
}
