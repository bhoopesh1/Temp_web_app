import { useMemo, useState } from 'react';
import {
  ArchiveRestore,
  BookOpen,
  CalendarClock,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  Flame,
  Repeat,
  Search,
  Trash2,
  AlertCircle,
} from 'lucide-react';
import {
  buildWeeklyProgressSnapshot,
  formatDurationShort,
  formatRange,
  formatWeekRangeLabel,
  formatWeeklySnapshotMarkdown,
  getTodayDayKey,
  getWeekEndSaturdayKey,
  getWeekStartSundayKey,
  parseDayKey,
} from '../lib/cadenceLogic';
import {
  resolveJournalMoodMeta,
  type JournalEntryItem,
  type TaskItem,
  type TaskPriority,
  type TimeBlockItem,
  type WeeklyArchivedTask,
  type WeeklyProgressSnapshot,
} from '../types/cadence';

interface WeeklyProgressSectionProps {
  snapshots: WeeklyProgressSnapshot[];
  tasks: TaskItem[];
  blocks: TimeBlockItem[];
  journalEntries: JournalEntryItem[];
  onRestoreTask?: (archived: WeeklyArchivedTask) => Promise<void> | void;
  onDeleteSnapshot?: (snapshotId: string) => Promise<void> | void;
}

const PRIORITY_TEXT_CLASS: Record<TaskPriority, string> = {
  HIGH: 'text-[#E13B44] dark:text-[#FF6B72] font-semibold',
  MEDIUM: 'text-[#D97706] dark:text-[#FBBF24] font-semibold',
  LOW: 'text-[#4772FA] dark:text-[#6C92FF] font-semibold',
};

function formatCountdownToSaturdayEnd(nowMillis: number, satEndKey: string): string {
  const endDate = parseDayKey(satEndKey);
  if (!endDate) return 'Saturday 11:59 PM';
  endDate.setHours(23, 59, 59, 999);
  const diffMs = Math.max(0, endDate.getTime() - nowMillis);
  const totalMinutes = Math.floor(diffMs / 60000);
  const days = Math.floor(totalMinutes / 1440);
  const hours = Math.floor((totalMinutes % 1440) / 60);
  const mins = totalMinutes % 60;
  if (days > 0) return `${days}d ${hours}h left until refresh`;
  if (hours > 0) return `${hours}h ${mins}m left until refresh`;
  return `${mins}m left until refresh`;
}

function formatArchivedDueDate(millis?: number | null): string | null {
  if (millis == null) return null;
  const d = new Date(millis);
  if (Number.isNaN(d.getTime())) return null;
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' });
}

export function WeeklyProgressSection({
  snapshots,
  tasks,
  blocks,
  journalEntries,
  onRestoreTask,
  onDeleteSnapshot,
}: WeeklyProgressSectionProps) {
  const todayKey = getTodayDayKey();
  const currentWeekStart = getWeekStartSundayKey(todayKey);
  const currentWeekEnd = getWeekEndSaturdayKey(todayKey);

  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Record<string, boolean>>(() => {
    const first = snapshots[0];
    return first ? { [first.id]: true } : {};
  });
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [confirmDeleteId, setConfirmDeleteId] = useState<string | null>(null);
  const [restoringKey, setRestoringKey] = useState<string | null>(null);
  const [restoredKeys, setRestoredKeys] = useState<Record<string, boolean>>({});
  const [liveExpanded, setLiveExpanded] = useState(false);

  const liveSnapshot = useMemo(
    () =>
      buildWeeklyProgressSnapshot({
        tasks,
        blocks,
        journalEntries,
        weekStartKey: currentWeekStart,
        weekEndKey: currentWeekEnd,
        userId: 'live',
      }).snapshot,
    [tasks, blocks, journalEntries, currentWeekStart, currentWeekEnd],
  );

  const countdownLabel = useMemo(
    () => formatCountdownToSaturdayEnd(Date.now(), currentWeekEnd),
    [currentWeekEnd],
  );

  const filteredSnapshots = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const sorted = [...snapshots].sort((a, b) => b.weekEndKey.localeCompare(a.weekEndKey));
    if (!q) return sorted;
    return sorted.filter((s) => {
      const range = formatWeekRangeLabel(s.weekStartKey, s.weekEndKey).toLowerCase();
      if (range.includes(q) || s.weekStartKey.includes(q) || s.weekEndKey.includes(q)) return true;
      if (s.completedTasks.some((t) => t.title.toLowerCase().includes(q) || t.category.toLowerCase().includes(q)))
        return true;
      if (s.overdueTasks.some((t) => t.title.toLowerCase().includes(q) || t.category.toLowerCase().includes(q)))
        return true;
      if (
        s.dailySummary.some(
          (d) =>
            d.title.toLowerCase().includes(q) ||
            d.notes.some((n) => n.note.toLowerCase().includes(q)),
        )
      )
        return true;
      if (s.timeBlocks.some((b) => b.title.toLowerCase().includes(q) || b.category.toLowerCase().includes(q)))
        return true;
      if (s.reflections.some((r) => r.title.toLowerCase().includes(q))) return true;
      return false;
    });
  }, [snapshots, searchQuery]);

  async function handleCopy(snapshot: WeeklyProgressSnapshot) {
    const md = formatWeeklySnapshotMarkdown(snapshot);
    try {
      await navigator.clipboard.writeText(md);
      setCopiedId(snapshot.id);
      window.setTimeout(() => {
        setCopiedId((prev) => (prev === snapshot.id ? null : prev));
      }, 2000);
    } catch {
      // Clipboard API may be blocked in restricted contexts
    }
  }

  async function handleRestore(snapshotId: string, archived: WeeklyArchivedTask) {
    if (!onRestoreTask) return;
    const key = `${snapshotId}__${archived.id}`;
    setRestoringKey(key);
    try {
      await onRestoreTask(archived);
      setRestoredKeys((prev) => ({ ...prev, [key]: true }));
    } finally {
      setRestoringKey((prev) => (prev === key ? null : prev));
    }
  }

  function renderSnapshotDetails(snapshot: WeeklyProgressSnapshot, isArchive: boolean) {
    const { completedTasks, overdueTasks, dailySummary, timeBlocks, reflections } = snapshot;
    const nothingInside =
      completedTasks.length === 0 &&
      overdueTasks.length === 0 &&
      dailySummary.length === 0 &&
      timeBlocks.length === 0 &&
      reflections.length === 0;

    if (nothingInside) {
      return (
        <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] py-2">
          No tasks, routines, time blocks, or reflections recorded in this week yet.
        </p>
      );
    }

    return (
      <div className="space-y-5 pt-4 border-t border-[#E7ECF3] dark:border-[#272C38]">
        {/* Completed Tasks */}
        {completedTasks.length > 0 && (
          <section className="space-y-2">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="w-3.5 h-3.5 text-[#149E73] dark:text-[#34D399]" />
              <h4 className="text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                Completed Tasks
              </h4>
              <span className="font-mono tabular-nums text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                {completedTasks.length}
              </span>
            </div>
            <ul className="divide-y divide-[#E7ECF3] dark:divide-[#272C38] rounded-xl bg-[#F6F7FB]/80 dark:bg-[#171A22] px-3.5">
              {completedTasks.map((t) => (
                <li key={t.id} className="py-2.5 flex items-start justify-between gap-3">
                  <div className="min-w-0">
                    <p className="text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] line-through decoration-[#5E6678]/50 break-words">
                      {t.title}
                    </p>
                    <p className="mt-0.5 text-[11px] text-[#5E6678] dark:text-[#A2ABB9] flex flex-wrap items-center gap-1.5">
                      <span className={PRIORITY_TEXT_CLASS[t.priority]}>{t.priority}</span>
                      <span>·</span>
                      <span>{t.category}</span>
                      {t.subtaskTotal > 0 && (
                        <>
                          <span>·</span>
                          <span className="font-mono tabular-nums">
                            {t.subtaskDone}/{t.subtaskTotal} subtasks
                          </span>
                        </>
                      )}
                    </p>
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Overdue Tasks */}
        {overdueTasks.length > 0 && (
          <section className="space-y-2">
            <div className="flex items-center gap-2">
              <AlertCircle className="w-3.5 h-3.5 text-[#E13B44] dark:text-[#FF6B72]" />
              <h4 className="text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                {isArchive ? 'Overdue Tasks (Archived)' : 'Currently Overdue'}
              </h4>
              <span className="font-mono tabular-nums text-[11px] text-[#E13B44] dark:text-[#FF6B72]">
                {overdueTasks.length}
              </span>
            </div>
            <ul className="divide-y divide-[#E7ECF3] dark:divide-[#272C38] rounded-xl bg-[#FDF2F2]/60 dark:bg-[#2A191B]/50 px-3.5">
              {overdueTasks.map((t) => {
                const dueLabel = formatArchivedDueDate(t.dueAtMillis);
                const rKey = `${snapshot.id}__${t.id}`;
                const wasRestored = Boolean(restoredKeys[rKey]);
                const isRestoring = restoringKey === rKey;
                return (
                  <li key={t.id} className="py-2.5 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] break-words">
                        {t.title}
                      </p>
                      <p className="mt-0.5 text-[11px] text-[#5E6678] dark:text-[#A2ABB9] flex flex-wrap items-center gap-1.5">
                        <span className={PRIORITY_TEXT_CLASS[t.priority]}>{t.priority}</span>
                        <span>·</span>
                        <span>{t.category}</span>
                        {dueLabel && (
                          <>
                            <span>·</span>
                            <span className="font-mono tabular-nums">Due {dueLabel}</span>
                          </>
                        )}
                      </p>
                    </div>
                    {isArchive && onRestoreTask && (
                      <button
                        type="button"
                        disabled={wasRestored || isRestoring}
                        onClick={() => void handleRestore(snapshot.id, t)}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] hover:border-[#4772FA] disabled:opacity-50 text-[11px] font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap shrink-0 transition-colors cursor-pointer"
                      >
                        {wasRestored ? (
                          <>
                            <Check className="w-3 h-3 text-[#149E73]" />
                            <span>Restored</span>
                          </>
                        ) : (
                          <>
                            <ArchiveRestore className="w-3 h-3 text-[#4772FA] dark:text-[#6C92FF]" />
                            <span>{isRestoring ? 'Restoring...' : 'Restore'}</span>
                          </>
                        )}
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          </section>
        )}

        {/* Daily Routines */}
        {dailySummary.length > 0 && (
          <section className="space-y-2">
            <div className="flex items-center gap-2">
              <Repeat className="w-3.5 h-3.5 text-[#149E73] dark:text-[#34D399]" />
              <h4 className="text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                Daily Routines
              </h4>
              <span className="font-mono tabular-nums text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                {snapshot.stats.dailyCheckInsCount} check-ins
              </span>
            </div>
            <ul className="divide-y divide-[#E7ECF3] dark:divide-[#272C38] rounded-xl bg-[#F6F7FB]/80 dark:bg-[#171A22] px-3.5">
              {dailySummary.map((d) => (
                <li key={d.taskId} className="py-2.5 space-y-1.5">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] break-words">
                        {d.title}
                      </p>
                      <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] flex items-center gap-1.5">
                        <span>{d.category}</span>
                        <span>·</span>
                        <span className="font-mono tabular-nums">{d.daysCompleted}/7 days</span>
                        {d.streak > 0 && (
                          <>
                            <span>·</span>
                            <span className="inline-flex items-center gap-0.5 text-[#D97706] dark:text-[#FBBF24] font-mono tabular-nums">
                              <Flame className="w-3 h-3" />
                              {d.streak}d
                            </span>
                          </>
                        )}
                      </p>
                    </div>
                  </div>
                  {d.notes.length > 0 && (
                    <ul className="pl-3 space-y-1 border-l border-[#D5DCE6] dark:border-[#343A48]">
                      {d.notes.map((n) => (
                        <li
                          key={`${d.taskId}_${n.dayKey}`}
                          className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]"
                        >
                          <span className="font-mono tabular-nums text-[#1A1D24] dark:text-[#E5E9F0] mr-1.5">
                            {n.dayKey}
                          </span>
                          <span>{n.note}</span>
                        </li>
                      ))}
                    </ul>
                  )}
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Time Blocks */}
        {timeBlocks.length > 0 && (
          <section className="space-y-2">
            <div className="flex items-center gap-2">
              <Clock className="w-3.5 h-3.5 text-[#4772FA] dark:text-[#6C92FF]" />
              <h4 className="text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                Time Blocks
              </h4>
              <span className="font-mono tabular-nums text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                {snapshot.stats.blocksCompletedCount}/{timeBlocks.length} ·{' '}
                {formatDurationShort(snapshot.stats.focusedMinutes || 0)}
              </span>
            </div>
            <ul className="divide-y divide-[#E7ECF3] dark:divide-[#272C38] rounded-xl bg-[#F6F7FB]/80 dark:bg-[#171A22] px-3.5">
              {timeBlocks.map((b) => (
                <li key={b.id} className="py-2 flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <p
                      className={`text-xs font-medium break-words ${
                        b.completed
                          ? 'text-[#5E6678] dark:text-[#8E97A6] line-through'
                          : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                      }`}
                    >
                      {b.title}
                    </p>
                    <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] font-mono tabular-nums">
                      {b.dayKey} · {formatRange(b.startMinuteOfDay, b.durationMinutes)} · {b.category}
                    </p>
                  </div>
                  <span
                    className={`text-[11px] font-medium shrink-0 ${
                      b.completed
                        ? 'text-[#149E73] dark:text-[#34D399]'
                        : 'text-[#5E6678] dark:text-[#A2ABB9]'
                    }`}
                  >
                    {b.completed ? 'Done' : 'Planned'}
                  </span>
                </li>
              ))}
            </ul>
          </section>
        )}

        {/* Reflections */}
        {reflections.length > 0 && (
          <section className="space-y-2">
            <div className="flex items-center gap-2">
              <BookOpen className="w-3.5 h-3.5 text-[#4772FA] dark:text-[#6C92FF]" />
              <h4 className="text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                Reflections
              </h4>
              <span className="font-mono tabular-nums text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                {reflections.length}
              </span>
            </div>
            <ul className="divide-y divide-[#E7ECF3] dark:divide-[#272C38] rounded-xl bg-[#F6F7FB]/80 dark:bg-[#171A22] px-3.5">
              {reflections.map((r) => {
                const moodMeta = resolveJournalMoodMeta(r.mood, r.customMood);
                return (
                  <li key={r.id} className="py-2 flex items-center justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] truncate">
                        {r.title}
                      </p>
                      <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] flex items-center gap-1.5">
                        <span className="font-mono tabular-nums">{r.dayKey}</span>
                        <span>·</span>
                        <span className={moodMeta.toneClass}>{moodMeta.label}</span>
                        <span>·</span>
                        <span className="font-mono tabular-nums">Energy {r.energyLevel}/5</span>
                      </p>
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
        )}
      </div>
    );
  }

  return (
    <div className="space-y-6 cadence-fade-in">
      {/* Live Current Week Preview */}
      <section className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-5 sm:p-6 space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div className="space-y-1 min-w-0">
            <div className="flex items-center gap-2">
              <CalendarClock className="w-4 h-4 text-[#4772FA] dark:text-[#6C92FF] shrink-0" />
              <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                This Week · {formatWeekRangeLabel(currentWeekStart, currentWeekEnd)}
              </h2>
            </div>
            <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
              Sunday–Saturday cycle · {countdownLabel} · Refreshes automatically on Sunday morning.
            </p>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              onClick={() => void handleCopy(liveSnapshot)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] hover:border-[#4772FA] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap transition-colors cursor-pointer"
            >
              {copiedId === liveSnapshot.id ? (
                <>
                  <Check className="w-3.5 h-3.5 text-[#149E73]" />
                  <span>Copied</span>
                </>
              ) : (
                <>
                  <Copy className="w-3.5 h-3.5 text-[#5E6678] dark:text-[#A2ABB9]" />
                  <span>Copy summary</span>
                </>
              )}
            </button>
            <button
              type="button"
              onClick={() => setLiveExpanded((p) => !p)}
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] hover:border-[#4772FA] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap transition-colors cursor-pointer"
            >
              <span>{liveExpanded ? 'Hide details' : 'Preview details'}</span>
              {liveExpanded ? (
                <ChevronUp className="w-3.5 h-3.5" />
              ) : (
                <ChevronDown className="w-3.5 h-3.5" />
              )}
            </button>
          </div>
        </div>

        {/* Completion Progress Bar */}
        <div className="space-y-1.5">
          <div className="flex items-center justify-between text-xs">
            <span className="text-[#5E6678] dark:text-[#A2ABB9]">Weekly Completion</span>
            <span className="font-mono font-semibold tabular-nums text-[#1A1D24] dark:text-[#F2F4F8]">
              {liveSnapshot.completionRate}%
            </span>
          </div>
          <div className="h-2 rounded-full bg-[#EDF1F7] dark:bg-[#272C38] overflow-hidden">
            <div
              className="h-full rounded-full bg-[#4772FA] dark:bg-[#6C92FF] transition-all duration-300"
              style={{ width: `${Math.max(0, Math.min(100, liveSnapshot.completionRate))}%` }}
            />
          </div>
        </div>

        {/* Live KPI Strip */}
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-5 gap-3 pt-1">
          <div className="rounded-xl bg-[#F6F7FB]/80 dark:bg-[#171A22] px-3.5 py-2.5">
            <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">Completed</p>
            <p className="mt-0.5 font-display text-lg font-bold tabular-nums text-[#149E73] dark:text-[#34D399]">
              {liveSnapshot.stats.completedTasksCount}
            </p>
          </div>
          <div className="rounded-xl bg-[#F6F7FB]/80 dark:bg-[#171A22] px-3.5 py-2.5">
            <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">Overdue</p>
            <p className="mt-0.5 font-display text-lg font-bold tabular-nums text-[#E13B44] dark:text-[#FF6B72]">
              {liveSnapshot.stats.overdueTasksCount}
            </p>
          </div>
          <div className="rounded-xl bg-[#F6F7FB]/80 dark:bg-[#171A22] px-3.5 py-2.5">
            <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">Daily Check-ins</p>
            <p className="mt-0.5 font-display text-lg font-bold tabular-nums text-[#1A1D24] dark:text-[#F2F4F8]">
              {liveSnapshot.stats.dailyCheckInsCount}
            </p>
          </div>
          <div className="rounded-xl bg-[#F6F7FB]/80 dark:bg-[#171A22] px-3.5 py-2.5">
            <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">Focus Time</p>
            <p className="mt-0.5 font-display text-lg font-bold tabular-nums text-[#4772FA] dark:text-[#6C92FF]">
              {formatDurationShort(liveSnapshot.stats.focusedMinutes || 0)}
            </p>
          </div>
          <div className="rounded-xl bg-[#F6F7FB]/80 dark:bg-[#171A22] px-3.5 py-2.5 col-span-2 sm:col-span-1">
            <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">Reflections</p>
            <p className="mt-0.5 font-display text-lg font-bold tabular-nums text-[#1A1D24] dark:text-[#F2F4F8]">
              {liveSnapshot.stats.reflectionsCount}
            </p>
          </div>
        </div>

        {liveExpanded && (
          <div className="cadence-expand-in">{renderSnapshotDetails(liveSnapshot, false)}</div>
        )}
      </section>

      {/* Archived Weeks Header & Search */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <h3 className="font-display text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
            Archived Weeks
          </h3>
          <span className="font-mono tabular-nums text-xs text-[#5E6678] dark:text-[#A2ABB9]">
            {snapshots.length}
          </span>
        </div>

        {snapshots.length > 0 && (
          <div className="relative w-full sm:w-64">
            <Search className="w-3.5 h-3.5 text-[#5E6678] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search weeks, tasks, notes..."
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs text-[#1A1D24] dark:text-[#F2F4F8]"
            />
          </div>
        )}
      </div>

      {/* Archived Weeks List */}
      {snapshots.length === 0 ? (
        <div className="bg-white dark:bg-[#1C2029] border border-dashed border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-8 text-center space-y-2">
          <CalendarClock className="w-7 h-7 text-[#5E6678] dark:text-[#A2ABB9] mx-auto" />
          <p className="font-display text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
            No archived weeks yet
          </p>
          <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] max-w-md mx-auto">
            Each week runs Sunday through Saturday at 11:59 PM. On Sunday morning, your completed and overdue tasks, Daily check-ins, time blocks, and reflections are saved here automatically.
          </p>
        </div>
      ) : filteredSnapshots.length === 0 ? (
        <div className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-6 text-center">
          <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
            No archived weeks match &ldquo;{searchQuery}&rdquo;.
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filteredSnapshots.map((snap, idx) => {
            const isExpanded =
              expandedIds[snap.id] ?? (idx === 0 && Object.keys(expandedIds).length === 0);
            const isConfirmingDelete = confirmDeleteId === snap.id;

            return (
              <article
                key={snap.id}
                className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-4 sm:p-5 transition-colors"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <button
                    type="button"
                    onClick={() =>
                      setExpandedIds((prev) => ({
                        ...prev,
                        [snap.id]: !isExpanded,
                      }))
                    }
                    className="flex-1 min-w-[200px] text-left space-y-1 cursor-pointer"
                  >
                    <div className="flex items-center gap-2">
                      <span className="font-display text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                        {formatWeekRangeLabel(snap.weekStartKey, snap.weekEndKey)}
                      </span>
                      <span className="font-mono tabular-nums text-xs font-semibold text-[#4772FA] dark:text-[#6C92FF]">
                        {snap.completionRate}%
                      </span>
                    </div>
                    <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] flex flex-wrap items-center gap-1.5 tabular-nums">
                      <span>{snap.stats.completedTasksCount} completed</span>
                      <span>·</span>
                      <span>{snap.stats.overdueTasksCount} overdue</span>
                      <span>·</span>
                      <span>{snap.stats.dailyCheckInsCount} daily check-ins</span>
                      <span>·</span>
                      <span>
                        {snap.stats.blocksCompletedCount}/{snap.stats.blocksTotalCount} blocks (
                        {formatDurationShort(snap.stats.focusedMinutes || 0)})
                      </span>
                      <span>·</span>
                      <span>{snap.stats.reflectionsCount} reflections</span>
                    </p>
                  </button>

                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() => void handleCopy(snap)}
                      aria-label="Copy weekly summary as Markdown"
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] hover:border-[#4772FA] text-[11px] font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap transition-colors cursor-pointer"
                    >
                      {copiedId === snap.id ? (
                        <>
                          <Check className="w-3 h-3 text-[#149E73]" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3 text-[#5E6678] dark:text-[#A2ABB9]" />
                          <span>Copy</span>
                        </>
                      )}
                    </button>

                    {onDeleteSnapshot &&
                      (isConfirmingDelete ? (
                        <div className="inline-flex items-center gap-1">
                          <button
                            type="button"
                            onClick={() => {
                              setConfirmDeleteId(null);
                              void onDeleteSnapshot(snap.id);
                            }}
                            className="px-2.5 py-1.5 rounded-lg bg-[#E13B44] hover:bg-[#C92E37] text-white text-[11px] font-semibold cursor-pointer"
                          >
                            Delete
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(null)}
                            className="px-2 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] text-[11px] font-medium text-[#5E6678] dark:text-[#A2ABB9] cursor-pointer"
                          >
                            Cancel
                          </button>
                        </div>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteId(snap.id)}
                          aria-label="Delete archived week"
                          className="p-1.5 rounded-lg border border-transparent hover:border-[#E13B44]/40 text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#E13B44] dark:hover:text-[#FF6B72] transition-colors cursor-pointer"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      ))}

                    <button
                      type="button"
                      onClick={() =>
                        setExpandedIds((prev) => ({
                          ...prev,
                          [snap.id]: !isExpanded,
                        }))
                      }
                      aria-label={isExpanded ? 'Collapse week' : 'Expand week'}
                      className="p-1.5 rounded-lg text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] transition-colors cursor-pointer"
                    >
                      {isExpanded ? (
                        <ChevronUp className="w-4 h-4" />
                      ) : (
                        <ChevronDown className="w-4 h-4" />
                      )}
                    </button>
                  </div>
                </div>

                {isExpanded && (
                  <div className="mt-4 cadence-expand-in">{renderSnapshotDetails(snap, true)}</div>
                )}
              </article>
            );
          })}
        </div>
      )}
    </div>
  );
}
