import { ChevronLeft, ChevronRight, Plus } from 'lucide-react';
import {
  formatDayChipLabel,
  formatDurationShort,
  shiftDayKey,
  shiftMonthKey,
  type JournalAllotmentMonthData,
} from '../lib/cadenceLogic';
import { useDoubleTapList } from '../lib/useDoubleTap';

interface JournalAllotmentCalendarProps {
  data: JournalAllotmentMonthData;
  selectedDayKey: string;
  todayKey: string;
  onSelectDay: (dayKey: string) => void;
  onChangeMonth: (nextMonthAnchorKey: string) => void;
  onJumpToday: () => void;
  onCreateReflectionForDay?: (dayKey: string) => void;
  onOpenDayJournal?: (dayKey: string) => void;
}

const WEEKDAY_LABELS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'] as const;

export function JournalAllotmentCalendar({
  data,
  selectedDayKey,
  todayKey,
  onSelectDay,
  onChangeMonth,
  onJumpToday,
  onCreateReflectionForDay,
  onOpenDayJournal,
}: JournalAllotmentCalendarProps) {
  const isViewingToday = selectedDayKey === todayKey;
  const getDoubleTap = useDoubleTapList({ ignoreInteractiveTargets: false });

  return (
    <div className="bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#272C38] rounded-2xl p-5 space-y-4">
      {/* Header Row */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-xs tabular-nums">
            <h2 className="font-display text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap">
              {data.monthLabel}
            </h2>
            <span aria-hidden="true" className="text-[#94A3B8]">
              ·
            </span>
            <span className="text-[#5E6678] dark:text-[#A2ABB9] font-mono">
              {data.monthReflectionsCount} refl · {data.monthDailyCheckInsCount} daily ·{' '}
              {data.monthBlocksCount} blocks
              {data.monthBlockMinutes > 0 ? ` (${formatDurationShort(data.monthBlockMinutes)})` : ''} ·{' '}
              {data.monthTaskLogsCount} logs
            </span>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          {onCreateReflectionForDay && (
            <button
              type="button"
              onClick={() => onCreateReflectionForDay(selectedDayKey)}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-[#4772FA] hover:bg-[#3A63E6] text-white text-[11px] font-medium whitespace-nowrap cursor-pointer transition-colors"
            >
              <Plus className="w-3 h-3" />
              <span>Reflect</span>
            </button>
          )}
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
            className="p-1.5 rounded-lg border border-[#E7ECF3] dark:border-[#272C38] text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] cursor-pointer transition-colors"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => onChangeMonth(shiftMonthKey(data.monthAnchorKey, 1))}
            aria-label="Next month"
            className="p-1.5 rounded-lg border border-[#E7ECF3] dark:border-[#272C38] text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] cursor-pointer transition-colors"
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

      {/* Calendar Cells */}
      <div className="grid grid-cols-7 gap-1.5" role="grid" aria-label="Journal allotment calendar">
        {data.cells.map((cell) => {
          const surface = cell.isSelected
            ? 'bg-[#149E73] dark:bg-[#10B981] text-white font-semibold shadow-sm ring-2 ring-[#149E73]/30'
            : cell.totalActivity > 0
              ? `bg-[#F0F4FF] dark:bg-[#1D2538] text-[#1A1D24] dark:text-[#F2F4F8] hover:bg-[#E2EAFF] dark:hover:bg-[#25304A] ${
                  cell.isToday ? 'ring-1.5 ring-dashed ring-[#149E73] dark:ring-[#34D399]' : ''
                } ${cell.inCurrentMonth ? '' : 'opacity-45'}`
              : `bg-[#F6F7FB] dark:bg-[#181B22] text-[#5E6678] dark:text-[#A2ABB9] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] ${
                  cell.isToday ? 'ring-1.5 ring-dashed ring-[#149E73] dark:ring-[#34D399]' : ''
                } ${cell.inCurrentMonth ? '' : 'opacity-45'}`;

          const tooltipParts = [cell.dayKey];
          if (cell.reflectionsCount > 0) tooltipParts.push(`${cell.reflectionsCount} reflection`);
          if (cell.dailyDoneCount > 0) {
            tooltipParts.push(`${cell.dailyDoneCount}/${cell.dailyTotalCount} daily`);
          }
          if (cell.blocksCount > 0) {
            tooltipParts.push(
              `${cell.blocksCount} block${cell.blocksCount === 1 ? '' : 's'} (${formatDurationShort(
                cell.blockMinutes,
              )})`,
            );
          }
          if (cell.taskLogsCount > 0) tooltipParts.push(`${cell.taskLogsCount} log`);
          if (onOpenDayJournal) tooltipParts.push('Double-click to open Day Journal');

          return (
            <button
              key={cell.dayKey}
              type="button"
              onClick={() => onSelectDay(cell.dayKey)}
              {...getDoubleTap<HTMLButtonElement>(
                cell.dayKey,
                onOpenDayJournal ? () => onOpenDayJournal(cell.dayKey) : undefined,
              )}
              aria-label={cell.accessibilityLabel}
              aria-pressed={cell.isSelected}
              title={tooltipParts.join(' · ')}
              className={`h-11 sm:h-12 rounded-xl flex flex-col items-center justify-center gap-1 transition-colors duration-150 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#4772FA] ${surface}`}
            >
              <span className="text-xs font-mono tabular-nums leading-none">{cell.dayNumber}</span>
              <span className="flex items-center gap-1 h-1.5" aria-hidden="true">
                {cell.reflectionsCount > 0 && (
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      cell.isSelected ? 'bg-white' : 'bg-[#4772FA] dark:bg-[#6C92FF]'
                    }`}
                  />
                )}
                {(cell.dailyDoneCount > 0 || cell.dailyNotesCount > 0) && (
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      cell.isSelected ? 'bg-[#DDF5EC]' : 'bg-[#149E73] dark:bg-[#34D399]'
                    }`}
                  />
                )}
                {cell.blocksCount > 0 && (
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      cell.isSelected ? 'bg-[#FEF3C7]' : 'bg-[#D97706] dark:bg-[#FBBF24]'
                    }`}
                  />
                )}
                {cell.taskLogsCount > 0 && (
                  <span
                    className={`w-1.5 h-1.5 rounded-full ${
                      cell.isSelected ? 'bg-white/80' : 'bg-[#7C3AED] dark:bg-[#A78BFA]'
                    }`}
                  />
                )}
              </span>
            </button>
          );
        })}
      </div>

      {/* Footer Day Glider + Allotment Legend */}
      <div className="pt-3 border-t border-[#E7ECF3] dark:border-[#272C38] flex flex-wrap items-center justify-between gap-3">
        <div className="flex items-center gap-1.5 text-xs">
          <button
            type="button"
            onClick={() => onSelectDay(shiftDayKey(selectedDayKey, -1))}
            aria-label="Previous day"
            className="p-1 rounded-lg border border-[#E7ECF3] dark:border-[#272C38] text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] cursor-pointer"
          >
            <ChevronLeft className="w-3.5 h-3.5" />
          </button>
          <span className="font-medium text-[#149E73] dark:text-[#34D399] tabular-nums whitespace-nowrap px-1">
            {formatDayChipLabel(selectedDayKey)}
          </span>
          <button
            type="button"
            onClick={() => onSelectDay(shiftDayKey(selectedDayKey, 1))}
            aria-label="Next day"
            className="p-1 rounded-lg border border-[#E7ECF3] dark:border-[#272C38] text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] cursor-pointer"
          >
            <ChevronRight className="w-3.5 h-3.5" />
          </button>
        </div>

        <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <span className="w-1.5 h-1.5 rounded-full bg-[#4772FA] dark:bg-[#6C92FF]" aria-hidden="true" />
            <span>Reflection</span>
          </span>
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <span className="w-1.5 h-1.5 rounded-full bg-[#149E73] dark:bg-[#34D399]" aria-hidden="true" />
            <span>Daily</span>
          </span>
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <span className="w-1.5 h-1.5 rounded-full bg-[#D97706] dark:bg-[#FBBF24]" aria-hidden="true" />
            <span>Blocks</span>
          </span>
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <span className="w-1.5 h-1.5 rounded-full bg-[#7C3AED] dark:bg-[#A78BFA]" aria-hidden="true" />
            <span>Task/Milestone</span>
          </span>
        </div>
      </div>
    </div>
  );
}
