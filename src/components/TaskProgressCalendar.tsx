import { Check, ChevronLeft, ChevronRight, Flame } from 'lucide-react';
import {
  formatDayChipLabel,
  formatDurationShort,
  shiftDayKey,
  shiftMonthKey,
  type TaskCalendarCell,
  type TaskCalendarMonthData,
} from '../lib/cadenceLogic';

interface TaskProgressCalendarProps {
  data: TaskCalendarMonthData;
  selectedDayKey: string;
  todayKey: string;
  onSelectDay: (dayKey: string) => void;
  onChangeMonth: (nextMonthAnchorKey: string) => void;
  onJumpToday: () => void;
}

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

function getCellSurfaceClass(cell: TaskCalendarCell): string {
  // Selected day ("the day i am on / in") is ALWAYS Green
  if (cell.isSelected) {
    return 'bg-[#149E73] dark:bg-[#10B981] text-white font-semibold shadow-sm ring-2 ring-[#149E73]/30 dark:ring-[#34D399]/35';
  }

  const muted = cell.inCurrentMonth ? '' : 'opacity-45';
  const todayRing = cell.isToday
    ? 'ring-1.5 ring-dashed ring-[#149E73] dark:ring-[#34D399]'
    : '';

  switch (cell.colorState) {
    case 'overdue':
      return `bg-[#FEE2E2] dark:bg-[#451A1F] text-[#B91C1C] dark:text-[#FCA5A5] hover:bg-[#FECACA] dark:hover:bg-[#5A2229] ${todayRing} ${muted}`;
    case 'upcoming':
      return `bg-[#FEF3C7] dark:bg-[#422F10] text-[#92400E] dark:text-[#FDE68A] hover:bg-[#FDE68A] dark:hover:bg-[#543C15] ${todayRing} ${muted}`;
    case 'active':
    case 'daily':
      return `bg-[#E7EEFF] dark:bg-[#1E326E] text-[#1D4ED8] dark:text-[#BFDBFE] hover:bg-[#D5E2FF] dark:hover:bg-[#27408B] ${todayRing} ${muted}`;
    default:
      return `bg-[#F6F7FB] dark:bg-[#181B22] text-[#5E6678] dark:text-[#A2ABB9] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] ${todayRing} ${muted}`;
  }
}

export function TaskProgressCalendar({
  data,
  selectedDayKey,
  todayKey,
  onSelectDay,
  onChangeMonth,
  onJumpToday,
}: TaskProgressCalendarProps) {
  const isViewingToday = selectedDayKey === todayKey;

  const statusHeadline = data.isDaily
    ? `${data.streak}-day streak`
    : data.isCompleted
      ? 'Completed'
      : data.isOverdue
        ? `Overdue by ${data.overdueDaysCount}d`
        : data.daysUntilDue != null
          ? data.daysUntilDue === 0
            ? 'Due today'
            : `Due in ${data.daysUntilDue}d`
          : `Active · Day ${data.daysSinceCreation}`;

  const statusToneClass = data.isDaily
    ? 'text-[#1D4ED8] dark:text-[#93C5FD]'
    : data.isCompleted
      ? 'text-[#149E73] dark:text-[#34D399]'
      : data.isOverdue
        ? 'text-[#B91C1C] dark:text-[#FCA5A5]'
        : data.daysUntilDue != null && data.daysUntilDue > 0
          ? 'text-[#92400E] dark:text-[#FDE68A]'
          : 'text-[#1D4ED8] dark:text-[#93C5FD]';

  function handleStepDay(delta: number) {
    const next = shiftDayKey(selectedDayKey, delta);
    onSelectDay(next);
  }

  return (
    <div className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-5 space-y-4">
      {/* Header Row: Month Controls + Today Button */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums">
            <h2 className="font-display text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap">
              {data.monthLabel}
            </h2>
            <span aria-hidden="true" className="text-[#94A3B8]">
              ·
            </span>
            <span className={`inline-flex items-center gap-1 font-medium whitespace-nowrap ${statusToneClass}`}>
              {data.isDaily && <Flame className="w-3.5 h-3.5" />}
              <span>{statusHeadline}</span>
            </span>
          </div>
          <p className="mt-0.5 text-[11px] text-[#5E6678] dark:text-[#A2ABB9] font-mono tabular-nums">
            {data.isDaily
              ? `${data.monthCompletedCount}/${data.monthTotalDays} done · ${data.monthLoggedDaysCount} logged this month`
              : `${data.monthLoggedDaysCount} logged ${data.monthLoggedDaysCount === 1 ? 'day' : 'days'} this month${
                  data.dueDayKey ? ` · Due ${data.dueDayKey}` : ''
                }`}
          </p>
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {!isViewingToday && (
            <button
              type="button"
              onClick={onJumpToday}
              className="px-2.5 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#181B22] text-[11px] font-medium text-[#1A1D24] dark:text-[#F2F4F8] hover:border-[#149E73] whitespace-nowrap cursor-pointer transition-colors"
            >
              Today
            </button>
          )}
          <button
            type="button"
            onClick={() => onChangeMonth(shiftMonthKey(data.monthAnchorKey, -1))}
            aria-label="Previous month"
            className="p-1.5 rounded-lg border border-[#E7ECF3] dark:border-[#272C38] text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] hover:bg-[#F6F7FB] dark:hover:bg-[#232732] cursor-pointer transition-colors"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onChangeMonth(shiftMonthKey(data.monthAnchorKey, 1))}
            aria-label="Next month"
            className="p-1.5 rounded-lg border border-[#E7ECF3] dark:border-[#272C38] text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] hover:bg-[#F6F7FB] dark:hover:bg-[#232732] cursor-pointer transition-colors"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Weekday Labels */}
      <div className="grid grid-cols-7 gap-1 text-center">
        {WEEKDAY_LABELS.map((wd) => (
          <span
            key={wd}
            className="text-[10px] font-medium text-[#5E6678] dark:text-[#8E97A6] py-0.5 select-none"
          >
            {wd}
          </span>
        ))}
      </div>

      {/* Calendar Grid */}
      <div className="grid grid-cols-7 gap-1.5" role="grid" aria-label="Task progress calendar">
        {data.cells.map((cell) => {
          const hasActivity = cell.logCount > 0 || cell.hasNote;
          const tooltipParts = [cell.dayKey];
          if (cell.colorState === 'overdue') tooltipParts.push('Overdue window');
          else if (cell.colorState === 'upcoming') tooltipParts.push('Upcoming');
          else if (cell.colorState === 'active') tooltipParts.push('Active');
          else if (cell.colorState === 'daily') tooltipParts.push('Daily');
          if (cell.isCompleted) tooltipParts.push('Completed');
          if (cell.logCount > 0) tooltipParts.push(`${cell.logCount} log${cell.logCount === 1 ? '' : 's'}`);
          if (cell.hasNote) tooltipParts.push('Note saved');
          if (cell.blockMinutes > 0) tooltipParts.push(formatDurationShort(cell.blockMinutes));

          return (
            <button
              key={cell.dayKey}
              type="button"
              onClick={() => onSelectDay(cell.dayKey)}
              aria-label={cell.accessibilityLabel}
              aria-pressed={cell.isSelected}
              title={tooltipParts.join(' · ')}
              className={`relative h-10 sm:h-11 rounded-xl flex flex-col items-center justify-center transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4772FA] ${getCellSurfaceClass(
                cell,
              )}`}
            >
              {cell.isCompleted && (
                <span
                  aria-hidden="true"
                  className={`absolute top-1 right-1 ${
                    cell.isSelected ? 'text-white' : 'text-[#149E73] dark:text-[#34D399]'
                  }`}
                >
                  <Check className="w-2.5 h-2.5 stroke-[3]" />
                </span>
              )}

              <span className="text-xs font-mono tabular-nums leading-none">
                {cell.dayNumber}
              </span>

              {hasActivity ? (
                <span
                  aria-hidden="true"
                  className={`mt-1 w-1.5 h-1.5 rounded-full ${
                    cell.isSelected
                      ? 'bg-white'
                      : cell.colorState === 'overdue'
                        ? 'bg-[#B91C1C] dark:bg-[#FCA5A5]'
                        : cell.colorState === 'upcoming'
                          ? 'bg-[#92400E] dark:bg-[#FDE68A]'
                          : 'bg-[#1D4ED8] dark:bg-[#93C5FD]'
                  }`}
                />
              ) : (
                <span className="mt-1 h-1.5" aria-hidden="true" />
              )}
            </button>
          );
        })}
      </div>

      {/* Selected Day Glider + Color Legend */}
      <div className="pt-3 border-t border-[#E7ECF3] dark:border-[#272C38] flex flex-wrap items-center justify-between gap-3">
        {/* Selected Day Stepper */}
        <div className="flex items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => handleStepDay(-1)}
            aria-label="Go to previous day"
            className="p-1 rounded-lg border border-[#E7ECF3] dark:border-[#272C38] text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="font-medium text-[#149E73] dark:text-[#34D399] tabular-nums whitespace-nowrap px-1">
            {formatDayChipLabel(selectedDayKey)}
          </span>
          <button
            type="button"
            onClick={() => handleStepDay(1)}
            aria-label="Go to next day"
            className="p-1 rounded-lg border border-[#E7ECF3] dark:border-[#272C38] text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        {/* Unboxed Semantic Legend */}
        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <span className="w-2.5 h-2.5 rounded-sm bg-[#149E73] dark:bg-[#10B981]" aria-hidden="true" />
            <span>Selected</span>
          </span>
          {data.isDaily ? (
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <span className="w-2.5 h-2.5 rounded-sm bg-[#E7EEFF] dark:bg-[#1E326E] border border-[#93C5FD]/60 dark:border-[#3B82F6]/40" aria-hidden="true" />
              <span>Daily</span>
            </span>
          ) : (
            <>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#E7EEFF] dark:bg-[#1E326E] border border-[#93C5FD]/60 dark:border-[#3B82F6]/40" aria-hidden="true" />
                <span>Active</span>
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#FEF3C7] dark:bg-[#422F10] border border-[#F59E0B]/50" aria-hidden="true" />
                <span>Upcoming</span>
              </span>
              <span className="inline-flex items-center gap-1 whitespace-nowrap">
                <span className="w-2.5 h-2.5 rounded-sm bg-[#FEE2E2] dark:bg-[#451A1F] border border-[#EF4444]/50" aria-hidden="true" />
                <span>Overdue</span>
              </span>
            </>
          )}
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <Check className="w-3 h-3 text-[#149E73] dark:text-[#34D399]" aria-hidden="true" />
            <span>Done</span>
          </span>
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <span className="w-1.5 h-1.5 rounded-full bg-[#1D4ED8] dark:bg-[#93C5FD]" aria-hidden="true" />
            <span>Log</span>
          </span>
        </div>
      </div>
    </div>
  );
}
