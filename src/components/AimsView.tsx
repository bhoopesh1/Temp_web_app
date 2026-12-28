import { useMemo, useState, type FormEvent } from 'react';
import {
  ArrowDown,
  ArrowUp,
  ArrowUpRight,
  Check,
  CheckCircle2,
  Clock,
  FolderKanban,
  Layers,
  ListChecks,
  PauseCircle,
  Pencil,
  PlayCircle,
  Plus,
  Search,
  Target,
  Trash2,
  X,
} from 'lucide-react';
import {
  capitalizeLeadingLetter,
  computeAimProgress,
  computeAimRecencyMap,
  computeMilestoneProgress,
  filterAndSortAims,
  formatAimHorizonLabel,
  formatDurationShort,
  groupAimsByCategory,
  normalizeAimHorizonYears,
  reorderListItems,
  resolveEffectiveTaskPriority,
  type AimProgressMetrics,
} from '../lib/cadenceLogic';
import type { AimPayloadInput } from '../lib/cadenceFirestore';
import { TaskRowActionsMenu } from './TaskRowActionsMenu';
import {
  AIM_HORIZONS,
  CADENCE_LIMITS,
  PRESET_CATEGORIES,
  type AimHorizon,
  type AimItem,
  type AimStatus,
  type JournalEntryItem,
  type SubtaskItem,
  type TaskItem,
  type TaskPriority,
  type TimeBlockItem,
} from '../types/cadence';
import { DiscardConfirmDialog, useModalDismissGuard } from './ModalDismissGuard';
import {
  BulkSelectCheckbox,
  useBulkSelect,
  useRegisterBulkVisibleIds,
} from './BulkSelectContext';

interface AimsViewProps {
  aims: AimItem[];
  tasks: TaskItem[];
  blocks: TimeBlockItem[];
  journalEntries?: JournalEntryItem[];
  onCreateAim: (input: AimPayloadInput) => Promise<void>;
  onUpdateAim: (aimId: string, input: AimPayloadInput) => Promise<void>;
  onSetAimStatus: (aim: AimItem, status: AimStatus) => Promise<void>;
  onToggleMilestone: (aim: AimItem, milestoneId: string) => Promise<void>;
  onAddMilestone: (aim: AimItem, title: string) => Promise<void>;
  onDeleteMilestone: (aim: AimItem, milestoneId: string) => Promise<void>;
  onDeleteAim: (aim: AimItem) => Promise<void>;
  onToggleTask: (task: TaskItem) => void;
  onDeleteTask?: (task: TaskItem) => void;
  onOpenTaskEditor: (task: TaskItem) => void;
  onCreateTaskForAim: (aim: AimItem) => void;
  onScheduleTaskAsBlock: (task: TaskItem) => void;
  onFilterTasksByAim?: (aim: AimItem) => void;
  onOpenAim?: (aim: AimItem) => void;
  onOpenMilestone?: (aim: AimItem, milestone: SubtaskItem) => void;
  aimLastVisitedMap?: Record<string, number>;
  onRecordAimVisit?: (aimId: string) => void;
}

const PRIORITY_TEXT_CLASS: Record<TaskPriority, string> = {
  HIGH: 'text-[#E13B44] dark:text-[#FF6B72]',
  MEDIUM: 'text-[#D97706] dark:text-[#FBBF24]',
  LOW: 'text-[#149E73] dark:text-[#34D399]',
};

const YEAR_SPAN_PRESETS = [2, 5, 10, 25, 50, 100, 200] as const;

function computeTargetDateYearsAhead(years: number): string {
  const now = new Date();
  const futureYear = Math.min(9999, now.getFullYear() + Math.max(1, Math.min(200, years)));
  const month = String(now.getMonth() + 1).padStart(2, '0');
  const lastDay = new Date(futureYear, now.getMonth() + 1, 0).getDate();
  const day = String(Math.min(now.getDate(), lastDay)).padStart(2, '0');
  return `${String(futureYear).padStart(4, '0')}-${month}-${day}`;
}

const STATUS_LABEL: Record<AimStatus, string> = {
  ACTIVE: 'Active',
  PAUSED: 'Paused',
  ACHIEVED: 'Achieved',
};

function formatTargetDate(dayKey?: string | null): string {
  if (!dayKey || !/^\d{4}-\d{2}-\d{2}$/.test(dayKey)) return '';
  const [y, m, d] = dayKey.split('-').map(Number);
  return new Date(y, m - 1, d).toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });
}

export function AimsView({
  aims,
  tasks,
  blocks,
  journalEntries = [],
  onCreateAim,
  onUpdateAim,
  onSetAimStatus,
  onToggleMilestone,
  onAddMilestone,
  onDeleteMilestone,
  onDeleteAim,
  onToggleTask,
  onDeleteTask,
  onOpenTaskEditor,
  onCreateTaskForAim,
  onScheduleTaskAsBlock,
  onFilterTasksByAim,
  onOpenAim,
  onOpenMilestone,
  aimLastVisitedMap,
  onRecordAimVisit: _onRecordAimVisit,
}: AimsViewProps) {
  const {
    isScopeActive: isBulkScopeActive,
    isSelected: isBulkSelected,
    toggleItem: toggleBulkItem,
  } = useBulkSelect();
  const [statusFilter, setStatusFilter] = useState<AimStatus | 'ALL'>('ACTIVE');
  const [viewMode, setViewMode] = useState<'category' | 'list'>('category');
  const [selectedCategory, setSelectedCategory] = useState<string | null>(null);
  const [selectedHorizon, setSelectedHorizon] = useState<AimHorizon | 'ALL'>('ALL');
  const [maxFilterYears, setMaxFilterYears] = useState<number | null>(null);
  const [searchQuery, setSearchQuery] = useState('');
  const [inspectedAimId, setInspectedAimId] = useState<string | null>(null);
  const [milestoneDraft, setMilestoneDraft] = useState('');

  // Create / Edit Aim Modal State
  const [editorOpen, setEditorOpen] = useState(false);
  const [editingAim, setEditingAim] = useState<AimItem | null>(null);
  const [formTitle, setFormTitle] = useState('');
  const [formDescription, setFormDescription] = useState('');
  const [formCategory, setFormCategory] = useState('Career');
  const [formPriority, setFormPriority] = useState<TaskPriority>('HIGH');
  const [formHorizon, setFormHorizon] = useState<AimHorizon>('3M');
  const [formHorizonYears, setFormHorizonYears] = useState<number>(5);
  const [formTargetDate, setFormTargetDate] = useState('');
  const [formStatus, setFormStatus] = useState<AimStatus>('ACTIVE');
  const [formMilestones, setFormMilestones] = useState<SubtaskItem[]>([]);
  const [newModalMilestone, setNewModalMilestone] = useState('');
  const [isSaving, setIsSaving] = useState(false);
  const [initialAimSnapshot, setInitialAimSnapshot] = useState('');

  const buildAimSnapshot = (vals: {
    title: string;
    description: string;
    category: string;
    priority: TaskPriority;
    horizon: AimHorizon;
    horizonYears: number;
    targetDate: string;
    status: AimStatus;
    milestones: SubtaskItem[];
    newMilestone: string;
  }) => JSON.stringify(vals);

  const currentAimSnapshot = useMemo(
    () =>
      buildAimSnapshot({
        title: formTitle,
        description: formDescription,
        category: formCategory,
        priority: formPriority,
        horizon: formHorizon,
        horizonYears: formHorizonYears,
        targetDate: formTargetDate,
        status: formStatus,
        milestones: formMilestones,
        newMilestone: newModalMilestone,
      }),
    [
      formTitle,
      formDescription,
      formCategory,
      formPriority,
      formHorizon,
      formHorizonYears,
      formTargetDate,
      formStatus,
      formMilestones,
      newModalMilestone,
    ],
  );

  const aimDismissGuard = useModalDismissGuard({
    isDirty: editorOpen && currentAimSnapshot !== initialAimSnapshot,
    onClose: () => setEditorOpen(false),
    enabled: editorOpen,
    busy: isSaving,
  });

  const progressByAimId = useMemo(() => {
    const map: Record<string, AimProgressMetrics> = {};
    const now = Date.now();
    for (const aim of aims) {
      map[aim.id] = computeAimProgress(aim, tasks, blocks, now, journalEntries);
    }
    return map;
  }, [aims, tasks, blocks, journalEntries]);

  const statusCounts = useMemo(() => {
    let active = 0;
    let paused = 0;
    let achieved = 0;
    for (const a of aims) {
      if (a.status === 'ACTIVE') active += 1;
      else if (a.status === 'PAUSED') paused += 1;
      else if (a.status === 'ACHIEVED') achieved += 1;
    }
    return {
      ACTIVE: active,
      PAUSED: paused,
      ACHIEVED: achieved,
      ALL: aims.length,
    };
  }, [aims]);

  const allCategories = useMemo(() => {
    const map = new Map<string, string>();
    for (const preset of PRESET_CATEGORIES) {
      map.set(preset.toLowerCase(), preset);
    }
    for (const extra of ['Career', 'Learning', 'Finance']) {
      if (!map.has(extra.toLowerCase())) map.set(extra.toLowerCase(), extra);
    }
    for (const a of aims) {
      const cat = a.category.trim();
      if (cat && !map.has(cat.toLowerCase())) map.set(cat.toLowerCase(), cat);
    }
    return Array.from(map.values());
  }, [aims]);

  const categoryCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const a of aims) {
      if (statusFilter !== 'ALL' && a.status !== statusFilter) continue;
      const key = a.category.trim().toLowerCase();
      counts.set(key, (counts.get(key) ?? 0) + 1);
    }
    return counts;
  }, [aims, statusFilter]);

  const visibleFilterCategories = useMemo(() => {
    const list: string[] = [];
    for (const c of allCategories) {
      const count = categoryCounts.get(c.toLowerCase()) ?? 0;
      if (count > 0 || (selectedCategory && selectedCategory.toLowerCase() === c.toLowerCase())) {
        list.push(c);
      }
    }
    return list;
  }, [allCategories, categoryCounts, selectedCategory]);

  const recencyByAimId = useMemo(
    () => computeAimRecencyMap(aims, tasks, journalEntries, aimLastVisitedMap),
    [aims, tasks, journalEntries, aimLastVisitedMap],
  );

  const filteredAims = useMemo(
    () =>
      filterAndSortAims(
        aims,
        statusFilter,
        selectedCategory,
        selectedHorizon,
        searchQuery,
        selectedHorizon === 'YEARS' ? maxFilterYears : null,
        recencyByAimId,
      ),
    [aims, statusFilter, selectedCategory, selectedHorizon, searchQuery, maxFilterYears, recencyByAimId],
  );

  const groupedAims = useMemo(
    () => groupAimsByCategory(filteredAims, progressByAimId, recencyByAimId),
    [filteredAims, progressByAimId, recencyByAimId],
  );

  const summaryStats = useMemo(() => {
    let activeCount = 0;
    let highPriorityActive = 0;
    let milestonesDone = 0;
    let milestonesTotal = 0;
    let tasksDone = 0;
    let tasksTotal = 0;
    let focusMinutes = 0;

    for (const a of aims) {
      const p = progressByAimId[a.id];
      if (!p) continue;
      if (a.status === 'ACTIVE') {
        activeCount += 1;
        if (a.priority === 'HIGH') highPriorityActive += 1;
      }
      milestonesDone += p.doneMilestones;
      milestonesTotal += p.totalMilestones;
      tasksDone += p.completedTasks;
      tasksTotal += p.totalTasks;
      focusMinutes += p.scheduledMinutes;
    }

    return {
      activeCount,
      highPriorityActive,
      milestonesDone,
      milestonesTotal,
      tasksDone,
      tasksTotal,
      focusMinutes,
    };
  }, [aims, progressByAimId]);

  const inspectedAim = useMemo(
    () => aims.find((a) => a.id === inspectedAimId) ?? null,
    [aims, inspectedAimId],
  );

  const inspectedProgress = inspectedAim ? progressByAimId[inspectedAim.id] : null;
  const allTaskIds = useMemo(() => new Set(tasks.map((t) => t.id)), [tasks]);
  const inspectedMilestoneTaskCount = useMemo(() => {
    if (!inspectedAim) return 0;
    return tasks.filter(
      (t) =>
        t.aimId === inspectedAim.id &&
        Boolean(t.milestoneId) &&
        (!t.parentTaskId || !allTaskIds.has(t.parentTaskId)),
    ).length;
  }, [tasks, inspectedAim, allTaskIds]);
  const inspectedLinkedTasks = useMemo(() => {
    if (!inspectedAim) return [];
    const prioOrder: Record<TaskPriority, number> = { HIGH: 0, MEDIUM: 1, LOW: 2 };
    return tasks
      .filter(
        (t) =>
          t.aimId === inspectedAim.id &&
          !t.milestoneId &&
          (!t.parentTaskId || !allTaskIds.has(t.parentTaskId)),
      )
      .sort((a, b) => {
        if (a.completed !== b.completed) return a.completed ? 1 : -1;
        const aHasOrder = typeof a.sortOrder === 'number' && Number.isFinite(a.sortOrder);
        const bHasOrder = typeof b.sortOrder === 'number' && Number.isFinite(b.sortOrder);
        if (aHasOrder || bHasOrder) {
          const ao = aHasOrder ? (a.sortOrder as number) : Number.MAX_SAFE_INTEGER;
          const bo = bHasOrder ? (b.sortOrder as number) : Number.MAX_SAFE_INTEGER;
          if (ao !== bo) return ao - bo;
        }
        const pa = prioOrder[resolveEffectiveTaskPriority(a)];
        const pb = prioOrder[resolveEffectiveTaskPriority(b)];
        if (pa !== pb) return pa - pb;
        return a.title.localeCompare(b.title);
      });
  }, [tasks, inspectedAim, allTaskIds]);

  const isBulkAimsActive = isBulkScopeActive('aims');
  const isBulkMilestonesActive = inspectedAim
    ? isBulkScopeActive('milestones', inspectedAim.id)
    : false;
  const isBulkTasksActive = isBulkScopeActive('tasks');

  const visibleAimIds = useMemo(() => filteredAims.map((a) => a.id), [filteredAims]);
  const visibleMilestoneIds = useMemo(
    () => (inspectedAim?.milestones ?? []).map((ms) => ms.id),
    [inspectedAim],
  );
  const visibleInspectorTaskIds = useMemo(
    () => inspectedLinkedTasks.map((t) => t.id),
    [inspectedLinkedTasks],
  );

  useRegisterBulkVisibleIds('aims', visibleAimIds, null, null, isBulkAimsActive);
  useRegisterBulkVisibleIds(
    'milestones',
    visibleMilestoneIds,
    inspectedAim?.id ?? null,
    null,
    isBulkMilestonesActive,
  );
  useRegisterBulkVisibleIds('tasks', visibleInspectorTaskIds, null, null, isBulkTasksActive);

  function openCreateModal(defaultCategory?: string) {
    const category = defaultCategory || selectedCategory || 'Career';
    const horizon: AimHorizon = selectedHorizon !== 'ALL' ? selectedHorizon : '3M';
    const horizonYears = maxFilterYears ?? 5;
    setEditingAim(null);
    setFormTitle('');
    setFormDescription('');
    setFormCategory(category);
    setFormPriority('HIGH');
    setFormHorizon(horizon);
    setFormHorizonYears(horizonYears);
    setFormTargetDate('');
    setFormStatus('ACTIVE');
    setFormMilestones([]);
    setNewModalMilestone('');
    setInitialAimSnapshot(
      buildAimSnapshot({
        title: '',
        description: '',
        category,
        priority: 'HIGH',
        horizon,
        horizonYears,
        targetDate: '',
        status: 'ACTIVE',
        milestones: [],
        newMilestone: '',
      }),
    );
    setEditorOpen(true);
  }

  function openEditModal(aim: AimItem) {
    const horizonYears = normalizeAimHorizonYears('YEARS', aim.horizonYears) ?? 5;
    const targetDate = aim.targetDateKey ?? '';
    const milestones = [...(aim.milestones ?? [])];
    setEditingAim(aim);
    setFormTitle(aim.title);
    setFormDescription(aim.description);
    setFormCategory(aim.category);
    setFormPriority(aim.priority);
    setFormHorizon(aim.horizon);
    setFormHorizonYears(horizonYears);
    setFormTargetDate(targetDate);
    setFormStatus(aim.status);
    setFormMilestones(milestones);
    setNewModalMilestone('');
    setInitialAimSnapshot(
      buildAimSnapshot({
        title: aim.title,
        description: aim.description,
        category: aim.category,
        priority: aim.priority,
        horizon: aim.horizon,
        horizonYears,
        targetDate,
        status: aim.status,
        milestones,
        newMilestone: '',
      }),
    );
    setEditorOpen(true);
  }

  function handleAddModalMilestone() {
    const clean = capitalizeLeadingLetter(
      newModalMilestone.trim().slice(0, CADENCE_LIMITS.SUBTASK_TITLE_MAX),
    );
    if (!clean || formMilestones.length >= CADENCE_LIMITS.AIM_MILESTONES_MAX) return;
    setFormMilestones((prev) => [
      ...prev,
      {
        id: `ms_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: clean,
        completed: false,
      },
    ]);
    setNewModalMilestone('');
  }

  async function handleSaveAimModal(e: FormEvent) {
    e.preventDefault();
    const trimmed = capitalizeLeadingLetter(formTitle.trim());
    if (!trimmed || isSaving) return;
    setIsSaving(true);
    const resolvedHorizon: AimHorizon =
      formHorizon === 'YEARS' && formHorizonYears <= 1 ? '1Y' : formHorizon;
    const resolvedYears =
      resolvedHorizon === 'YEARS'
        ? Math.max(
            CADENCE_LIMITS.AIM_YEARS_MIN,
            Math.min(CADENCE_LIMITS.AIM_YEARS_MAX, Math.round(formHorizonYears || 5)),
          )
        : null;
    try {
      const payload: AimPayloadInput = {
        title: trimmed,
        description: capitalizeLeadingLetter(formDescription),
        category: capitalizeLeadingLetter(formCategory.trim()) || 'Personal',
        priority: formPriority,
        horizon: resolvedHorizon,
        horizonYears: resolvedYears,
        targetDateKey: formTargetDate || null,
        status: formStatus,
        achievedAtMillis:
          formStatus === 'ACHIEVED'
            ? (editingAim?.achievedAtMillis ?? Date.now())
            : null,
        milestones: formMilestones,
      };
      if (editingAim) {
        await onUpdateAim(editingAim.id, payload);
      } else {
        await onCreateAim(payload);
      }
      setEditorOpen(false);
    } finally {
      setIsSaving(false);
    }
  }

  async function handleInspectorMilestoneSubmit(e: FormEvent) {
    e.preventDefault();
    if (!inspectedAim) return;
    const clean = capitalizeLeadingLetter(milestoneDraft.trim());
    if (!clean) return;
    setMilestoneDraft('');
    await onAddMilestone(inspectedAim, clean);
  }

  function renderAimCard(aim: AimItem) {
    const prog = progressByAimId[aim.id] ?? {
      doneMilestones: 0,
      totalMilestones: 0,
      totalTasks: 0,
      completedTasks: 0,
      activeTasks: 0,
      overdueTasks: 0,
      doneSubtasks: 0,
      totalSubtasks: 0,
      blockCount: 0,
      scheduledMinutes: 0,
      completedMinutes: 0,
      overallPercent: 0,
    };
    const isInspected = inspectedAimId === aim.id;
    const isAimBulkSelected = isBulkAimsActive && isBulkSelected('aims', aim.id);
    const targetStr = formatTargetDate(aim.targetDateKey);

    return (
      <div
        key={aim.id}
        onClick={() => {
          if (isBulkAimsActive) {
            toggleBulkItem(aim.id);
            return;
          }
          setInspectedAimId(aim.id);
        }}
        onDoubleClick={() => {
          if (isBulkAimsActive) return;
          if (onOpenAim) onOpenAim(aim);
          else openEditModal(aim);
        }}
        title={
          isBulkAimsActive
            ? 'Click to select or deselect aim'
            : onOpenAim
              ? 'Click to inspect · Double-click to open full Aim page'
              : undefined
        }
        className={`rounded-2xl border p-5 space-y-3.5 transition-colors cursor-pointer select-none ${
          isAimBulkSelected
            ? 'bg-[#EEF3FF] dark:bg-[#1E2A4A] border-[#4772FA] dark:border-[#6C92FF]'
            : isInspected
              ? 'bg-[#EDF0F7]/75 dark:bg-[#232732] border-[#4772FA]'
              : 'bg-white dark:bg-[#1C2029] border-[#D5DCE6] dark:border-[#343A48] hover:bg-[#F6F7FB] dark:hover:bg-[#232732]/70'
        }`}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-start gap-3 min-w-0 flex-1">
            {isBulkAimsActive ? (
              <BulkSelectCheckbox
                checked={isAimBulkSelected}
                onToggle={() => toggleBulkItem(aim.id)}
                label={`aim "${aim.title}"`}
                className="mt-0.5"
              />
            ) : (
              <button
                type="button"
                onClick={(e) => {
                  e.stopPropagation();
                  void onSetAimStatus(aim, aim.status === 'ACHIEVED' ? 'ACTIVE' : 'ACHIEVED');
                }}
                onDoubleClick={(e) => e.stopPropagation()}
                title={aim.status === 'ACHIEVED' ? 'Reopen aim' : 'Mark aim achieved'}
                aria-label={aim.status === 'ACHIEVED' ? `Reopen "${aim.title}"` : `Mark "${aim.title}" achieved`}
                className={`mt-0.5 w-5 h-5 rounded-md border-[1.5px] flex items-center justify-center shrink-0 cursor-pointer ${
                  aim.status === 'ACHIEVED'
                    ? 'bg-[#149E73] border-[#149E73] text-white'
                    : aim.status === 'PAUSED'
                      ? 'border-[#D97706] text-[#D97706] bg-white dark:bg-[#1C2029]'
                      : 'border-[#4772FA] text-[#4772FA] bg-white dark:bg-[#1C2029]'
                }`}
              >
                {aim.status === 'ACHIEVED' ? (
                  <Check className="w-3.5 h-3.5 stroke-[2.5]" />
                ) : aim.status === 'PAUSED' ? (
                  <PauseCircle className="w-3.5 h-3.5" />
                ) : (
                  <Target className="w-3 h-3" />
                )}
              </button>
            )}

            <div className="min-w-0 flex-1">
              <h3
                className={`text-sm font-semibold break-words ${
                  aim.status === 'ACHIEVED'
                    ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                    : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                }`}
              >
                {aim.title}
              </h3>

              <div className="mt-1 flex flex-wrap items-center gap-2 text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                <span className={`font-semibold ${PRIORITY_TEXT_CLASS[aim.priority]}`}>
                  {aim.priority}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                  {aim.category}
                </span>
                <span aria-hidden="true">·</span>
                <span className="font-mono tabular-nums">
                  {formatAimHorizonLabel(aim.horizon, aim.horizonYears)}
                </span>
                {targetStr && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span className="font-mono tabular-nums">Target {targetStr}</span>
                  </>
                )}
                {aim.status !== 'ACTIVE' && (
                  <>
                    <span aria-hidden="true">·</span>
                    <span
                      className={`font-medium ${
                        aim.status === 'ACHIEVED'
                          ? 'text-[#149E73] dark:text-[#34D399]'
                          : 'text-[#D97706] dark:text-[#FBBF24]'
                      }`}
                    >
                      {STATUS_LABEL[aim.status]}
                    </span>
                  </>
                )}
              </div>
            </div>
          </div>

          <div
            className="flex items-center gap-1 shrink-0"
            onClick={(e) => e.stopPropagation()}
            onDoubleClick={(e) => e.stopPropagation()}
          >
            {onOpenAim && (
              <button
                type="button"
                onClick={() => onOpenAim(aim)}
                aria-label={`Open "${aim.title}" workspace`}
                title="Open Aim workspace"
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] hover:border-[#4772FA] text-[11px] font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap cursor-pointer transition-colors"
              >
                <span>Open</span>
                <ArrowUpRight className="w-3 h-3" />
              </button>
            )}
            <button
              type="button"
              onClick={() => openEditModal(aim)}
              aria-label={`Edit "${aim.title}"`}
              className="p-1.5 rounded-lg text-[#5E6678] dark:text-[#A2ABB9] hover:bg-[#E5E9F2] dark:hover:bg-[#343A48] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] cursor-pointer"
            >
              <Pencil className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() => void onDeleteAim(aim)}
              aria-label={`Delete "${aim.title}"`}
              className="p-1.5 rounded-lg text-[#5E6678] dark:text-[#A2ABB9] hover:bg-[#E5E9F2] dark:hover:bg-[#343A48] hover:text-[#E13B44] cursor-pointer"
            >
              <Trash2 className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {aim.description && (
          <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] line-clamp-2">
            {aim.description}
          </p>
        )}

        <div className="space-y-1.5 pt-1">
          <div className="flex items-center justify-between text-xs">
            <span className="font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
              {prog.doneMilestones}/{prog.totalMilestones} milestones · {prog.completedTasks}/
              {prog.totalTasks} tasks
              {prog.scheduledMinutes > 0 && ` · ${formatDurationShort(prog.scheduledMinutes)}`}
            </span>
            <span className="font-mono font-semibold tabular-nums text-[#149E73] dark:text-[#34D399]">
              {prog.overallPercent}%
            </span>
          </div>
          <div className="w-full h-1.5 rounded-full bg-[#EDF0F7] dark:bg-[#181B22] overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-300 ${
                aim.status === 'ACHIEVED'
                  ? 'bg-[#149E73] dark:bg-[#34D399]'
                  : 'bg-[#4772FA] dark:bg-[#6C92FF]'
              }`}
              style={{ width: `${prog.overallPercent}%` }}
            />
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="max-w-6xl mx-auto space-y-5">
      {/* Top Toolbar: Status Tabs + View Toggle + Search + New Aim */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div
          role="tablist"
          aria-label="Aim status filter"
          className="flex flex-wrap items-center gap-1 p-1 rounded-xl bg-[#EDF0F7] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48]"
        >
          {(['ACTIVE', 'PAUSED', 'ACHIEVED', 'ALL'] as const).map((st) => {
            const active = statusFilter === st;
            return (
              <button
                key={st}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setStatusFilter(st)}
                className={`px-3 py-1.5 rounded-lg text-xs font-medium inline-flex items-center gap-1.5 transition-colors whitespace-nowrap shrink-0 cursor-pointer ${
                  active
                    ? 'bg-[#DDF5EC] dark:bg-[#0D4D3A] text-[#0A4D38] dark:text-[#C4FAEA]'
                    : 'text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8]'
                }`}
              >
                <span>{st === 'ALL' ? 'All' : STATUS_LABEL[st]}</span>
                <span className="font-mono tabular-nums opacity-80">{statusCounts[st]}</span>
              </button>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center gap-2.5">
          {/* Category vs List View Mode */}
          <div className="flex items-center gap-1 p-1 rounded-xl bg-[#EDF0F7] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48]">
            <button
              type="button"
              onClick={() => setViewMode('category')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                viewMode === 'category'
                  ? 'bg-white dark:bg-[#1C2029] text-[#1A1D24] dark:text-[#F2F4F8]'
                  : 'text-[#5E6678] dark:text-[#A2ABB9]'
              }`}
            >
              <FolderKanban className="w-3.5 h-3.5 text-[#4772FA]" />
              <span>By Category</span>
            </button>
            <button
              type="button"
              onClick={() => setViewMode('list')}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium whitespace-nowrap cursor-pointer ${
                viewMode === 'list'
                  ? 'bg-white dark:bg-[#1C2029] text-[#1A1D24] dark:text-[#F2F4F8]'
                  : 'text-[#5E6678] dark:text-[#A2ABB9]'
              }`}
            >
              <Layers className="w-3.5 h-3.5 text-[#149E73]" />
              <span>All Goals</span>
            </button>
          </div>

          <div className="relative w-52">
            <Search className="w-3.5 h-3.5 text-[#5E6678] dark:text-[#A2ABB9] absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              type="search"
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder="Search goals & milestones..."
              className="w-full pl-8 pr-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => openCreateModal()}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3A61DC] dark:bg-[#6C92FF] dark:text-[#0B2066] text-white text-xs font-medium whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Aim</span>
          </button>
        </div>
      </div>

      {/* KPI Rollup Strip */}
      <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-4">
          <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">Active Aims</p>
          <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-[#1A1D24] dark:text-[#F2F4F8]">
            {summaryStats.activeCount}
          </p>
          <p className="mt-0.5 text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
            {summaryStats.highPriorityActive} high priority · {statusCounts.ACHIEVED} achieved
          </p>
        </div>

        <div className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-4">
          <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">Milestones Done</p>
          <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-[#149E73] dark:text-[#34D399]">
            {summaryStats.milestonesDone}
            <span className="text-sm font-normal text-[#5E6678] dark:text-[#A2ABB9]">
              /{summaryStats.milestonesTotal}
            </span>
          </p>
          <p className="mt-0.5 text-xs text-[#5E6678] dark:text-[#A2ABB9]">
            Long-term checkpoints
          </p>
        </div>

        <div className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-4">
          <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">Linked Tasks</p>
          <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-[#4772FA] dark:text-[#6C92FF]">
            {summaryStats.tasksDone}
            <span className="text-sm font-normal text-[#5E6678] dark:text-[#A2ABB9]">
              /{summaryStats.tasksTotal}
            </span>
          </p>
          <p className="mt-0.5 text-xs text-[#5E6678] dark:text-[#A2ABB9]">
            Daily actions tied to goals
          </p>
        </div>

        <div className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-4">
          <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">Focused Time</p>
          <p className="mt-1 font-display text-2xl font-semibold tabular-nums text-[#1A1D24] dark:text-[#F2F4F8]">
            {summaryStats.focusMinutes > 0
              ? formatDurationShort(summaryStats.focusMinutes)
              : '0m'}
          </p>
          <p className="mt-0.5 text-xs text-[#5E6678] dark:text-[#A2ABB9]">
            Scheduled in Time Blocking
          </p>
        </div>
      </div>

      {/* Horizon & Category Filters */}
      <div className="flex flex-wrap items-center justify-between gap-3 text-xs">
        <div className="flex flex-wrap items-center gap-3">
          <div className="flex flex-wrap items-center gap-1">
            <span className="text-[#5E6678] dark:text-[#A2ABB9] mr-1">Horizon:</span>
            <button
              type="button"
              onClick={() => {
                setSelectedHorizon('ALL');
                setMaxFilterYears(null);
              }}
              className={`px-2.5 py-1 rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                selectedHorizon === 'ALL'
                  ? 'border-[#4772FA] bg-[#E7EEFF] dark:bg-[#1E3272] text-[#153494] dark:text-[#DCE6FF] font-medium'
                  : 'border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-[#5E6678] dark:text-[#A2ABB9]'
              }`}
            >
              All
            </button>
            {AIM_HORIZONS.map((h) => {
              const active = selectedHorizon === h.id;
              return (
                <button
                  key={h.id}
                  type="button"
                  onClick={() => {
                    const next = active ? 'ALL' : h.id;
                    setSelectedHorizon(next);
                    if (next !== 'YEARS') setMaxFilterYears(null);
                  }}
                  className={`px-2.5 py-1 rounded-lg border transition-colors whitespace-nowrap cursor-pointer ${
                    active
                      ? 'border-[#4772FA] bg-[#E7EEFF] dark:bg-[#1E3272] text-[#153494] dark:text-[#DCE6FF] font-medium'
                      : 'border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-[#5E6678] dark:text-[#A2ABB9]'
                  }`}
                >
                  {h.label}
                </button>
              );
            })}
          </div>

          {selectedHorizon === 'YEARS' && (
            <div className="flex flex-wrap items-center gap-1.5 pl-2 border-l border-[#D5DCE6] dark:border-[#343A48]">
              <span className="text-[#5E6678] dark:text-[#A2ABB9]">Up to</span>
              <input
                type="number"
                min={CADENCE_LIMITS.AIM_YEARS_MIN}
                max={CADENCE_LIMITS.AIM_YEARS_MAX}
                value={maxFilterYears ?? ''}
                placeholder="200"
                onChange={(e) => {
                  const raw = e.target.value.trim();
                  if (!raw) {
                    setMaxFilterYears(null);
                    return;
                  }
                  const num = Math.max(
                    CADENCE_LIMITS.AIM_YEARS_MIN,
                    Math.min(CADENCE_LIMITS.AIM_YEARS_MAX, Math.round(Number(raw) || 2)),
                  );
                  setMaxFilterYears(num);
                }}
                aria-label="Filter aims up to number of years"
                className="w-16 px-2 py-1 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs font-mono tabular-nums text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
              />
              <span className="text-[#5E6678] dark:text-[#A2ABB9]">yrs</span>
              {[5, 10, 25, 50, 100, 200].map((yr) => (
                <button
                  key={yr}
                  type="button"
                  onClick={() => setMaxFilterYears(maxFilterYears === yr ? null : yr)}
                  className={`px-2 py-0.5 rounded-md border font-mono tabular-nums cursor-pointer ${
                    maxFilterYears === yr
                      ? 'border-[#4772FA] bg-[#E7EEFF] dark:bg-[#1E3272] text-[#153494] dark:text-[#DCE6FF] font-medium'
                      : 'border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-[#5E6678] dark:text-[#A2ABB9]'
                  }`}
                >
                  {yr}Y
                </button>
              ))}
            </div>
          )}

          {visibleFilterCategories.length > 0 && (
            <>
              <span aria-hidden="true" className="text-[#D5DCE6] dark:text-[#343A48]">
                ·
              </span>
              <div className="flex flex-wrap items-center gap-1">
                <span className="text-[#5E6678] dark:text-[#A2ABB9] mr-1">Category:</span>
                {visibleFilterCategories.map((cat) => {
                  const active = selectedCategory?.toLowerCase() === cat.toLowerCase();
                  const count = categoryCounts.get(cat.toLowerCase()) ?? 0;
                  return (
                    <button
                      key={cat}
                      type="button"
                      onClick={() => setSelectedCategory(active ? null : cat)}
                      className={`px-2.5 py-1 rounded-lg border transition-colors whitespace-nowrap cursor-pointer inline-flex items-center gap-1 ${
                        active
                          ? 'border-[#149E73] bg-[#DDF5EC] dark:bg-[#0D4D3A] text-[#0A4D38] dark:text-[#C4FAEA] font-medium'
                          : 'border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-[#5E6678] dark:text-[#A2ABB9]'
                      }`}
                    >
                      <span>{cat}</span>
                      <span className="font-mono tabular-nums opacity-75">{count}</span>
                    </button>
                  );
                })}
              </div>
            </>
          )}
        </div>
      </div>

      {/* Main Content + Aim Inspector */}
      <div className="grid grid-cols-1 xl:grid-cols-12 gap-5 items-start">
        <div className={inspectedAim ? 'xl:col-span-7 space-y-6' : 'xl:col-span-12 space-y-6'}>
          {filteredAims.length === 0 ? (
            <div className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-10 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-[#E7EEFF] dark:bg-[#1E3272] text-[#4772FA] dark:text-[#6C92FF] flex items-center justify-center mx-auto">
                <Target className="w-6 h-6" />
              </div>
              <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                {aims.length === 0 ? 'Define your long-term Aims' : 'No aims match these filters'}
              </h2>
              <p className="text-sm text-[#5E6678] dark:text-[#A2ABB9] max-w-md mx-auto">
                Group long-term goals by category, track milestones, and link daily tasks and time
                blocks directly to what matters most.
              </p>
              <button
                type="button"
                onClick={() => openCreateModal()}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3A61DC] text-white text-xs font-medium cursor-pointer"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>Create First Aim</span>
              </button>
            </div>
          ) : viewMode === 'category' ? (
            <div className="space-y-6">
              {groupedAims.map((group) => (
                <section key={group.category} className="space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-3 px-1">
                    <div className="flex items-center gap-2.5">
                      <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                        {group.category}
                      </h2>
                      <span className="text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                        {group.aims.length} {group.aims.length === 1 ? 'aim' : 'aims'} ·{' '}
                        {group.avgProgressPercent}% avg
                      </span>
                    </div>
                    <button
                      type="button"
                      onClick={() => openCreateModal(group.category)}
                      className="inline-flex items-center gap-1 text-xs font-medium text-[#4772FA] dark:text-[#6C92FF] hover:underline whitespace-nowrap cursor-pointer"
                    >
                      <Plus className="w-3.5 h-3.5" />
                      <span>Add in {group.category}</span>
                    </button>
                  </div>

                  <div
                    className={`grid gap-4 ${
                      inspectedAim ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2'
                    }`}
                  >
                    {group.aims.map((aim) => renderAimCard(aim))}
                  </div>
                </section>
              ))}
            </div>
          ) : (
            <div
              className={`grid gap-4 ${
                inspectedAim ? 'grid-cols-1' : 'grid-cols-1 md:grid-cols-2'
              }`}
            >
              {filteredAims.map((aim) => renderAimCard(aim))}
            </div>
          )}
        </div>

        {/* Right Aim Inspector */}
        {inspectedAim && inspectedProgress && (
          <aside className="xl:col-span-5 bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-5 space-y-5 sticky top-4">
            <div className="flex items-start justify-between gap-3 pb-3 border-b border-[#E7ECF3] dark:border-[#272C38]">
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-1.5 text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                  <span className="font-medium text-[#4772FA] dark:text-[#6C92FF]">
                    {inspectedAim.category}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{formatAimHorizonLabel(inspectedAim.horizon, inspectedAim.horizonYears)}</span>
                  <span aria-hidden="true">·</span>
                  <span className={PRIORITY_TEXT_CLASS[inspectedAim.priority]}>
                    {inspectedAim.priority}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span>{STATUS_LABEL[inspectedAim.status]}</span>
                </div>
                <h3 className="font-display text-lg font-semibold text-[#1A1D24] dark:text-[#F2F4F8] break-words mt-1">
                  {inspectedAim.title}
                </h3>
                {inspectedAim.targetDateKey && (
                  <p className="text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9] mt-0.5">
                    Target date: {formatTargetDate(inspectedAim.targetDateKey)}
                  </p>
                )}
              </div>
              <div className="flex items-center gap-1.5 shrink-0">
                {onOpenAim && (
                  <button
                    type="button"
                    onClick={() => onOpenAim(inspectedAim)}
                    className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] hover:border-[#4772FA] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap cursor-pointer transition-colors"
                  >
                    <span>Open</span>
                    <ArrowUpRight className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setInspectedAimId(null)}
                  aria-label="Close aim inspector"
                  className="p-1.5 rounded-lg text-[#5E6678] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] cursor-pointer"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {inspectedAim.description && (
              <div className="p-3.5 rounded-xl bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] text-xs text-[#1A1D24] dark:text-[#F2F4F8] whitespace-pre-wrap">
                {inspectedAim.description}
              </div>
            )}

            {/* Progress Bar + Rollup */}
            <div className="space-y-2">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                  Overall Goal Progress
                </span>
                <span className="font-mono font-semibold tabular-nums text-[#149E73] dark:text-[#34D399]">
                  {inspectedProgress.overallPercent}%
                </span>
              </div>
              <div className="w-full h-2 rounded-full bg-[#EDF0F7] dark:bg-[#181B22] overflow-hidden">
                <div
                  className="h-full rounded-full bg-[#149E73] dark:bg-[#34D399] transition-all duration-300"
                  style={{ width: `${inspectedProgress.overallPercent}%` }}
                />
              </div>
              <div className="grid grid-cols-3 gap-2 pt-1 text-center">
                <div className="p-2 rounded-xl bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38]">
                  <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">Milestones</p>
                  <p className="text-xs font-mono font-semibold tabular-nums text-[#1A1D24] dark:text-[#F2F4F8] mt-0.5">
                    {inspectedProgress.doneMilestones}/{inspectedProgress.totalMilestones}
                  </p>
                </div>
                <div className="p-2 rounded-xl bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38]">
                  <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">Tasks</p>
                  <p className="text-xs font-mono font-semibold tabular-nums text-[#1A1D24] dark:text-[#F2F4F8] mt-0.5">
                    {inspectedProgress.completedTasks}/{inspectedProgress.totalTasks}
                  </p>
                </div>
                <div className="p-2 rounded-xl bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38]">
                  <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">Focus Time</p>
                  <p className="text-xs font-mono font-semibold tabular-nums text-[#1A1D24] dark:text-[#F2F4F8] mt-0.5">
                    {inspectedProgress.scheduledMinutes > 0
                      ? formatDurationShort(inspectedProgress.scheduledMinutes)
                      : '0m'}
                  </p>
                </div>
              </div>
            </div>

            {/* Milestones Checklist */}
            <div className="space-y-2.5">
              <div className="flex items-center justify-between text-xs">
                <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8] inline-flex items-center gap-1.5">
                  <ListChecks className="w-3.5 h-3.5 text-[#4772FA]" />
                  <span>Milestones</span>
                </span>
                <span className="font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                  {inspectedProgress.doneMilestones}/{inspectedProgress.totalMilestones}
                </span>
              </div>

              {(inspectedAim.milestones ?? []).length < CADENCE_LIMITS.AIM_MILESTONES_MAX && (
                <form
                  onSubmit={(e) => void handleInspectorMilestoneSubmit(e)}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    autoCapitalize="sentences"
                    value={milestoneDraft}
                    maxLength={CADENCE_LIMITS.SUBTASK_TITLE_MAX}
                    onChange={(e) => setMilestoneDraft(capitalizeLeadingLetter(e.target.value))}
                    placeholder="Add milestone..."
                    className="flex-1 text-xs bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-2.5 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
                  />
                  <button
                    type="submit"
                    disabled={!milestoneDraft.trim()}
                    className="px-3 py-1.5 rounded-lg bg-[#4772FA] disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
                  >
                    Add
                  </button>
                </form>
              )}

              {(inspectedAim.milestones ?? []).length > 0 ? (
                <ul className="space-y-2 max-h-64 overflow-y-auto pr-0.5">
                  {(inspectedAim.milestones ?? []).map((ms) => {
                    const msProgress = computeMilestoneProgress(
                      ms,
                      tasks,
                      blocks,
                      journalEntries,
                    );
                    const hasDetail =
                      msProgress.totalTasks > 0 ||
                      msProgress.logCount > 0 ||
                      Boolean(ms.notes?.trim()) ||
                      Boolean(ms.targetDateKey);
                    const isMsBulkSelected =
                      isBulkMilestonesActive &&
                      isBulkSelected('milestones', ms.id, inspectedAim.id);
                    return (
                      <li
                        key={ms.id}
                        onClick={
                          isBulkMilestonesActive ? () => toggleBulkItem(ms.id) : undefined
                        }
                        className={`rounded-xl border transition-colors p-2.5 space-y-2 ${
                          isMsBulkSelected
                            ? 'bg-[#EEF3FF] dark:bg-[#1E2A4A] border-[#4772FA] dark:border-[#6C92FF] cursor-pointer'
                            : isBulkMilestonesActive
                              ? 'bg-[#F6F7FB] dark:bg-[#181B22] border-[#E7ECF3] dark:border-[#272C38] hover:border-[#4772FA]/50 cursor-pointer'
                              : 'bg-[#F6F7FB] dark:bg-[#181B22] border-[#E7ECF3] dark:border-[#272C38] hover:border-[#4772FA]/50'
                        }`}
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="flex items-start gap-2 min-w-0 flex-1">
                            {isBulkMilestonesActive ? (
                              <BulkSelectCheckbox
                                size="sm"
                                checked={isMsBulkSelected}
                                onToggle={() => toggleBulkItem(ms.id)}
                                label={`milestone "${ms.title}"`}
                                className="mt-0.5"
                              />
                            ) : (
                              <input
                                type="checkbox"
                                checked={ms.completed}
                                onChange={() => void onToggleMilestone(inspectedAim, ms.id)}
                                aria-label={`Mark milestone "${ms.title}" ${ms.completed ? 'incomplete' : 'complete'}`}
                                className="mt-0.5 w-3.5 h-3.5 accent-[#149E73] cursor-pointer shrink-0"
                              />
                            )}
                            <div className="min-w-0 flex-1">
                              {onOpenMilestone && !isBulkMilestonesActive ? (
                                <button
                                  type="button"
                                  onClick={() => onOpenMilestone(inspectedAim, ms)}
                                  className={`text-left text-xs font-medium break-words hover:text-[#4772FA] dark:hover:text-[#6C92FF] transition-colors cursor-pointer ${
                                    ms.completed
                                      ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                                      : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                                  }`}
                                >
                                  {ms.title}
                                </button>
                              ) : (
                                <span
                                  className={`text-xs font-medium break-words ${
                                    ms.completed
                                      ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                                      : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                                  }`}
                                >
                                  {ms.title}
                                </span>
                              )}
                              <p className="mt-0.5 text-[11px] text-[#5E6678] dark:text-[#A2ABB9] tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                                <span>
                                  {msProgress.completedTasks}/{msProgress.totalTasks} tasks
                                </span>
                                {msProgress.totalSubtasks > 0 && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span>
                                      {msProgress.doneSubtasks}/{msProgress.totalSubtasks} subtasks
                                    </span>
                                  </>
                                )}
                                <span aria-hidden="true">·</span>
                                <span>
                                  {msProgress.logCount}{' '}
                                  {msProgress.logCount === 1 ? 'log' : 'logs'}
                                </span>
                                {ms.targetDateKey && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="font-mono">{ms.targetDateKey}</span>
                                  </>
                                )}
                                {!hasDetail && (
                                  <>
                                    <span aria-hidden="true">·</span>
                                    <span className="text-[#4772FA] dark:text-[#6C92FF]">
                                      Open workspace
                                    </span>
                                  </>
                                )}
                              </p>
                            </div>
                          </div>

                          <div className="flex items-center gap-1 shrink-0">
                            {onOpenMilestone && (
                              <button
                                type="button"
                                onClick={() => onOpenMilestone(inspectedAim, ms)}
                                aria-label={`Open milestone workspace "${ms.title}"`}
                                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] hover:border-[#4772FA] text-[11px] font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap cursor-pointer"
                              >
                                <span>Open</span>
                                <ArrowUpRight className="w-3 h-3" />
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => void onDeleteMilestone(inspectedAim, ms.id)}
                              aria-label={`Remove milestone "${ms.title}"`}
                              className="text-[#5E6678] hover:text-[#E13B44] p-1 cursor-pointer"
                            >
                              <X className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        </div>

                        <div className="flex items-center gap-2">
                          <div className="flex-1 h-1.5 rounded-full bg-[#E7ECF3] dark:bg-[#272C38] overflow-hidden">
                            <div
                              className={`h-full rounded-full transition-all duration-300 ${
                                msProgress.progressPercent >= 100
                                  ? 'bg-[#149E73] dark:bg-[#34D399]'
                                  : 'bg-[#4772FA] dark:bg-[#6C92FF]'
                              }`}
                              style={{ width: `${msProgress.progressPercent}%` }}
                            />
                          </div>
                          <span className="text-[11px] font-mono font-semibold tabular-nums text-[#5E6678] dark:text-[#A2ABB9] w-8 text-right">
                            {msProgress.progressPercent}%
                          </span>
                        </div>
                      </li>
                    );
                  })}
                </ul>
              ) : (
                <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                  Add key milestones to chart the path toward this goal, then open any milestone to
                  track nested tasks and progress logs.
                </p>
              )}
            </div>

            {/* Linked Tasks */}
            <div className="space-y-2.5 pt-2 border-t border-[#E7ECF3] dark:border-[#272C38]">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8] tabular-nums">
                  Linked Tasks ({inspectedLinkedTasks.filter((t) => t.completed).length}/
                  {inspectedLinkedTasks.length})
                  {inspectedMilestoneTaskCount > 0 && (
                    <span className="ml-1.5 font-normal text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">
                      · {inspectedMilestoneTaskCount} in milestones
                    </span>
                  )}
                </span>
                <div className="flex items-center gap-2">
                  {onFilterTasksByAim && inspectedLinkedTasks.length > 0 && (
                    <button
                      type="button"
                      onClick={() => onFilterTasksByAim(inspectedAim)}
                      className="inline-flex items-center gap-1 text-[#4772FA] dark:text-[#6C92FF] hover:underline cursor-pointer"
                    >
                      <span>Open in Tasks</span>
                      <ArrowUpRight className="w-3 h-3" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => onCreateTaskForAim(inspectedAim)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-[#DDF5EC] dark:bg-[#0D4D3A] text-[#0A4D38] dark:text-[#C4FAEA] font-medium cursor-pointer"
                  >
                    <Plus className="w-3 h-3" />
                    <span>Add Task</span>
                  </button>
                </div>
              </div>

              {inspectedLinkedTasks.length === 0 ? (
                <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                  No tasks linked yet. Add a task above or pick this Aim when editing any task.
                </p>
              ) : (
                <ul className="space-y-1.5 max-h-48 overflow-y-auto">
                  {inspectedLinkedTasks.map((task) => {
                    const isTaskBulkSelected =
                      isBulkTasksActive && isBulkSelected('tasks', task.id);
                    return (
                      <li
                        key={task.id}
                        onClick={
                          isBulkTasksActive ? () => toggleBulkItem(task.id) : undefined
                        }
                        className={`flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-lg border transition-colors ${
                          isTaskBulkSelected
                            ? 'bg-[#EEF3FF] dark:bg-[#1E2A4A] border-[#4772FA] dark:border-[#6C92FF] cursor-pointer'
                            : isBulkTasksActive
                              ? 'bg-[#F6F7FB] dark:bg-[#181B22] border-[#E7ECF3] dark:border-[#272C38] cursor-pointer'
                              : 'bg-[#F6F7FB] dark:bg-[#181B22] border-[#E7ECF3] dark:border-[#272C38]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0 flex-1">
                          {isBulkTasksActive ? (
                            <BulkSelectCheckbox
                              size="sm"
                              checked={isTaskBulkSelected}
                              onToggle={() => toggleBulkItem(task.id)}
                              label={`task "${task.title}"`}
                            />
                          ) : (
                            <input
                              type="checkbox"
                              checked={task.completed}
                              onChange={() => onToggleTask(task)}
                              className="w-3.5 h-3.5 accent-[#149E73] cursor-pointer shrink-0"
                            />
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              if (isBulkTasksActive) {
                                toggleBulkItem(task.id);
                                return;
                              }
                              onOpenTaskEditor(task);
                            }}
                            className={`truncate text-left hover:underline cursor-pointer ${
                              task.completed
                                ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                                : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                            }`}
                          >
                            {task.title}
                          </button>
                        </div>
                      <div className="flex items-center gap-0.5 shrink-0">
                        <TaskRowActionsMenu
                          size="sm"
                          ariaLabel={`Options for "${task.title}"`}
                          items={[
                            ...(!task.completed
                              ? [
                                  {
                                    key: 'schedule',
                                    label: 'Schedule time block',
                                    icon: <Clock className="w-3.5 h-3.5" />,
                                    onSelect: () => onScheduleTaskAsBlock(task),
                                  },
                                ]
                              : []),
                            {
                              key: 'edit',
                              label: 'Edit task',
                              icon: <Pencil className="w-3.5 h-3.5" />,
                              onSelect: () => onOpenTaskEditor(task),
                            },
                          ]}
                        />
                        {onDeleteTask && (
                          <button
                            type="button"
                            onClick={() => onDeleteTask(task)}
                            title="Delete task"
                            aria-label={`Delete "${task.title}"`}
                            className="p-1.5 rounded-lg text-[#5E6678] hover:text-[#E13B44] cursor-pointer shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                      </li>
                    );
                  })}
                </ul>
              )}
            </div>

            {/* Lifecycle Actions */}
            <div className="pt-3 border-t border-[#E7ECF3] dark:border-[#272C38] flex flex-wrap items-center gap-2">
              {inspectedAim.status !== 'ACHIEVED' ? (
                <button
                  type="button"
                  onClick={() => void onSetAimStatus(inspectedAim, 'ACHIEVED')}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-[#149E73] hover:bg-[#0F835F] text-white text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>Mark Achieved</span>
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => void onSetAimStatus(inspectedAim, 'ACTIVE')}
                  className="flex-1 inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl border border-[#4772FA] text-[#4772FA] dark:text-[#6C92FF] text-xs font-semibold whitespace-nowrap cursor-pointer"
                >
                  <PlayCircle className="w-3.5 h-3.5" />
                  <span>Reopen Aim</span>
                </button>
              )}

              {inspectedAim.status === 'ACTIVE' && (
                <button
                  type="button"
                  onClick={() => void onSetAimStatus(inspectedAim, 'PAUSED')}
                  className="px-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] whitespace-nowrap cursor-pointer"
                >
                  Pause
                </button>
              )}
              {inspectedAim.status === 'PAUSED' && (
                <button
                  type="button"
                  onClick={() => void onSetAimStatus(inspectedAim, 'ACTIVE')}
                  className="px-3 py-2 rounded-xl border border-[#149E73] text-xs font-medium text-[#149E73] dark:text-[#34D399] whitespace-nowrap cursor-pointer"
                >
                  Resume
                </button>
              )}

              <button
                type="button"
                onClick={() => openEditModal(inspectedAim)}
                className="px-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] whitespace-nowrap cursor-pointer"
              >
                Edit
              </button>
            </div>
          </aside>
        )}
      </div>

      {/* Create / Edit Aim Modal */}
      {editorOpen && (
        <div
          role="dialog"
          aria-modal="true"
          aria-label={editingAim ? 'Edit Aim' : 'Create Aim'}
          onMouseDown={aimDismissGuard.handleBackdropMouseDown}
          onClick={aimDismissGuard.handleBackdropClick}
          className="fixed inset-0 z-50 bg-[#1A1D24]/40 flex items-center justify-center p-4"
        >
          <div className="w-full max-w-lg bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-6 space-y-5 max-h-[90vh] overflow-y-auto">
            <div className="flex items-center justify-between pb-3 border-b border-[#E7ECF3] dark:border-[#272C38]">
              <div className="flex items-center gap-2">
                <Target className="w-4 h-4 text-[#4772FA]" />
                <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                  {editingAim ? 'Edit Long-Term Aim' : 'New Long-Term Aim'}
                </h2>
              </div>
              <button
                type="button"
                onClick={aimDismissGuard.handleRequestClose}
                aria-label="Close aim editor"
                className="w-8 h-8 rounded-lg flex items-center justify-center text-[#5E6678] dark:text-[#A2ABB9] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] cursor-pointer"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form onSubmit={handleSaveAimModal} className="space-y-4">
              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                  Goal Title
                </span>
                <input
                  type="text"
                  autoFocus
                  required
                  autoCapitalize="sentences"
                  value={formTitle}
                  maxLength={CADENCE_LIMITS.TITLE_MAX}
                  onChange={(e) => setFormTitle(capitalizeLeadingLetter(e.target.value))}
                  placeholder="Ship Med Project v1 & run 10K"
                  className="w-full text-sm bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3.5 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
                />
              </label>

              <label className="block space-y-1">
                <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                  Vision &amp; Success Criteria
                </span>
                <textarea
                  rows={3}
                  autoCapitalize="sentences"
                  value={formDescription}
                  maxLength={CADENCE_LIMITS.AIM_DESC_MAX}
                  onChange={(e) => setFormDescription(capitalizeLeadingLetter(e.target.value))}
                  placeholder="Why this goal matters and what done looks like..."
                  className="w-full text-sm bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl p-3 text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
                />
              </label>

              <div className="grid grid-cols-2 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                    Category
                  </span>
                  <input
                    type="text"
                    required
                    autoCapitalize="sentences"
                    list="cadence-aim-categories"
                    value={formCategory}
                    maxLength={CADENCE_LIMITS.CATEGORY_MAX}
                    onChange={(e) => setFormCategory(capitalizeLeadingLetter(e.target.value))}
                    placeholder="Career, Health, Learning..."
                    className="w-full text-xs bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                  />
                  <datalist id="cadence-aim-categories">
                    {allCategories.map((c) => (
                      <option key={c} value={c} />
                    ))}
                  </datalist>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                    Priority
                  </span>
                  <select
                    value={formPriority}
                    onChange={(e) => setFormPriority(e.target.value as TaskPriority)}
                    className="w-full text-xs bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                  >
                    <option value="HIGH">HIGH</option>
                    <option value="MEDIUM">MEDIUM</option>
                    <option value="LOW">LOW</option>
                  </select>
                </label>
              </div>

              <div className="grid grid-cols-3 gap-3">
                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                    Horizon
                  </span>
                  <select
                    value={formHorizon}
                    onChange={(e) => {
                      const next = e.target.value as AimHorizon;
                      setFormHorizon(next);
                      if (next === 'YEARS' && (!formHorizonYears || formHorizonYears < 2)) {
                        setFormHorizonYears(5);
                      }
                    }}
                    className="w-full text-xs bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                  >
                    {AIM_HORIZONS.map((h) => (
                      <option key={h.id} value={h.id}>
                        {h.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                    Target Date
                  </span>
                  <input
                    type="date"
                    value={formTargetDate}
                    onChange={(e) => setFormTargetDate(e.target.value)}
                    className="w-full text-xs font-mono tabular-nums bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                  />
                </label>

                <label className="block space-y-1">
                  <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                    Status
                  </span>
                  <select
                    value={formStatus}
                    onChange={(e) => setFormStatus(e.target.value as AimStatus)}
                    className="w-full text-xs bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl px-3 py-2.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                  >
                    <option value="ACTIVE">Active</option>
                    <option value="PAUSED">Paused</option>
                    <option value="ACHIEVED">Achieved</option>
                  </select>
                </label>
              </div>

              {formHorizon === 'YEARS' && (
                <div className="bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl p-3.5 space-y-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                      Custom Multi-Year Span (2–200 years)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setFormTargetDate(computeTargetDateYearsAhead(formHorizonYears))
                      }
                      className="text-[11px] font-medium text-[#4772FA] dark:text-[#6C92FF] hover:underline whitespace-nowrap cursor-pointer"
                    >
                      Set target date (+{formHorizonYears}Y)
                    </button>
                  </div>

                  <div className="flex items-center gap-3">
                    <input
                      type="range"
                      min={CADENCE_LIMITS.AIM_YEARS_MIN}
                      max={CADENCE_LIMITS.AIM_YEARS_MAX}
                      value={Math.max(
                        CADENCE_LIMITS.AIM_YEARS_MIN,
                        Math.min(CADENCE_LIMITS.AIM_YEARS_MAX, formHorizonYears || 2),
                      )}
                      onChange={(e) => setFormHorizonYears(Number(e.target.value))}
                      aria-label="Multi-year horizon slider"
                      className="flex-1 accent-[#4772FA] cursor-pointer"
                    />
                    <div className="flex items-center gap-1.5 shrink-0">
                      <input
                        type="number"
                        min={1}
                        max={CADENCE_LIMITS.AIM_YEARS_MAX}
                        value={formHorizonYears}
                        onChange={(e) => {
                          const parsed = Math.round(Number(e.target.value));
                          if (!Number.isFinite(parsed)) {
                            setFormHorizonYears(2);
                            return;
                          }
                          setFormHorizonYears(
                            Math.max(1, Math.min(CADENCE_LIMITS.AIM_YEARS_MAX, parsed)),
                          );
                        }}
                        aria-label="Number of years"
                        className="w-20 text-xs font-mono tabular-nums bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-2.5 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                      />
                      <span className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                        {formHorizonYears === 1 ? 'year' : 'years'}
                      </span>
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {YEAR_SPAN_PRESETS.map((yr) => (
                      <button
                        key={yr}
                        type="button"
                        onClick={() => setFormHorizonYears(yr)}
                        className={`px-2.5 py-1 rounded-lg border text-xs font-mono tabular-nums cursor-pointer ${
                          formHorizonYears === yr
                            ? 'border-[#4772FA] bg-[#E7EEFF] dark:bg-[#1E3272] text-[#153494] dark:text-[#DCE6FF] font-semibold'
                            : 'border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-[#5E6678] dark:text-[#A2ABB9]'
                        }`}
                      >
                        {yr}Y
                      </button>
                    ))}
                  </div>
                </div>
              )}

              {/* Milestones Builder */}
              <div className="bg-[#F6F7FB] dark:bg-[#232732] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl p-3.5 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                    Milestones ({formMilestones.length}/{CADENCE_LIMITS.AIM_MILESTONES_MAX})
                  </span>
                </div>

                {formMilestones.length > 0 && (
                  <ul className="space-y-1.5 max-h-36 overflow-y-auto">
                    {formMilestones.map((ms, idx) => (
                      <li
                        key={ms.id}
                        className="flex items-center justify-between gap-2 text-xs px-2.5 py-1.5 rounded-lg bg-white dark:bg-[#1C2029] border border-[#E7ECF3] dark:border-[#343A48]"
                      >
                        <label className="flex items-center gap-2 min-w-0 flex-1 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={ms.completed}
                            onChange={() =>
                              setFormMilestones((prev) =>
                                prev.map((m) =>
                                  m.id === ms.id ? { ...m, completed: !m.completed } : m,
                                ),
                              )
                            }
                            className="w-3.5 h-3.5 accent-[#149E73] cursor-pointer"
                          />
                          <span
                            className={`truncate ${
                              ms.completed
                                ? 'line-through text-[#5E6678] dark:text-[#A2ABB9]'
                                : 'text-[#1A1D24] dark:text-[#F2F4F8]'
                            }`}
                          >
                            {ms.title}
                          </span>
                        </label>
                        <div className="flex items-center gap-0.5 shrink-0">
                          {formMilestones.length > 1 && (
                            <>
                              <button
                                type="button"
                                disabled={idx === 0}
                                onClick={() =>
                                  setFormMilestones((prev) => reorderListItems(prev, idx, idx - 1))
                                }
                                aria-label={`Move "${ms.title}" up`}
                                className="p-0.5 rounded text-[#5E6678] hover:text-[#1A1D24] dark:text-[#A2ABB9] dark:hover:text-[#F2F4F8] disabled:opacity-25 cursor-pointer disabled:cursor-default"
                              >
                                <ArrowUp className="w-3 h-3" />
                              </button>
                              <button
                                type="button"
                                disabled={idx === formMilestones.length - 1}
                                onClick={() =>
                                  setFormMilestones((prev) => reorderListItems(prev, idx, idx + 1))
                                }
                                aria-label={`Move "${ms.title}" down`}
                                className="p-0.5 rounded text-[#5E6678] hover:text-[#1A1D24] dark:text-[#A2ABB9] dark:hover:text-[#F2F4F8] disabled:opacity-25 cursor-pointer disabled:cursor-default"
                              >
                                <ArrowDown className="w-3 h-3" />
                              </button>
                            </>
                          )}
                          <button
                            type="button"
                            onClick={() =>
                              setFormMilestones((prev) => prev.filter((m) => m.id !== ms.id))
                            }
                            aria-label={`Remove "${ms.title}"`}
                            className="text-[#5E6678] hover:text-[#E13B44] p-0.5 cursor-pointer"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                )}

                {formMilestones.length < CADENCE_LIMITS.AIM_MILESTONES_MAX && (
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      autoCapitalize="sentences"
                      value={newModalMilestone}
                      maxLength={CADENCE_LIMITS.SUBTASK_TITLE_MAX}
                      onChange={(e) => setNewModalMilestone(capitalizeLeadingLetter(e.target.value))}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          e.preventDefault();
                          handleAddModalMilestone();
                        }
                      }}
                      placeholder="Add milestone (Enter or Add)..."
                      className="flex-1 text-xs bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-3 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8]"
                    />
                    <button
                      type="button"
                      onClick={handleAddModalMilestone}
                      disabled={!newModalMilestone.trim()}
                      className="px-3 py-1.5 rounded-lg bg-[#4772FA] disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
                    >
                      Add
                    </button>
                  </div>
                )}
              </div>

              <div className="pt-2 flex items-center justify-end gap-2.5">
                <button
                  type="button"
                  onClick={aimDismissGuard.handleRequestClose}
                  className="px-4 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] cursor-pointer"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  disabled={!formTitle.trim() || isSaving}
                  className="px-4 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3860DF] dark:bg-[#6C92FF] dark:text-[#0B2066] disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
                >
                  {isSaving ? 'Saving...' : editingAim ? 'Save Changes' : 'Create Aim'}
                </button>
              </div>
            </form>
          </div>

          <DiscardConfirmDialog
            open={aimDismissGuard.isConfirmOpen}
            onCancel={aimDismissGuard.cancelClose}
            onConfirm={aimDismissGuard.confirmDiscard}
          />
        </div>
      )}
    </div>
  );
}
