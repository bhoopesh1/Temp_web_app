import { lazy, Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { Menu, Undo2 } from 'lucide-react';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './lib/firebase';
import {
  applyMergedLanPayloadToFirestore,
  batchUpdateTaskSortOrders,
  cleanDailyLogs,
  cleanMilestones,
  cleanSubtasks,
  commitMoveTaskBatch,
  createCadenceAim,
  createCadenceMotivation,
  createCadenceTask,
  commitLegacySubtaskMigrationBatch,
  createJournalEntry,
  createLedgerEntry,
  createTimeBlock,
  deleteCadenceAim,
  deleteCadenceAimsBatch,
  deleteCadenceMotivation,
  deleteCadenceTask,
  deleteCadenceTasksBatch,
  deleteJournalEntry,
  deleteLedgerEntry,
  deleteTimeBlock,
  deleteWeeklySnapshot,
  importCadenceTasksBatch,
  markLedgerEntryReturned,
  reparentTasksBatch,
  restoreCadenceTask,
  restoreLedgerEntry,
  setCadenceAimStatus,
  toggleCadenceTaskCompleted,
  toggleJournalPin,
  toggleTimeBlockCompleted,
  updateCadenceAim,
  updateCadenceAimMilestones,
  updateCadenceMotivation,
  updateCadenceTask,
  updateCadenceTaskDailyLogs,
  updateCadenceTaskSubtasks,
  updateJournalEntry,
  updateLedgerEntry,
  updateTimeBlock,
  upsertWeeklySnapshot,
  type AimPayloadInput,
  type JournalEntryInput,
  type LedgerEntryInput,
  type MotivationPayloadInput,
  type TaskPayloadInput,
  type TimeBlockInput,
} from './lib/cadenceFirestore';
import {
  buildWeeklyProgressSnapshot,
  combineDateTimeDefaultEndOfDay,
  computeDailyRandomReminderSlots,
  computeJournalMetrics,
  computeLedgerReminderCheckpoints,
  createInheritedSubtask,
  findFirstAvailableSlot,
  findOverlappingTimeBlock,
  formatLedgerAmount,
  formatNotesForTimeBlock,
  formatRange,
  formatWeekRangeLabel,
  getDailyLogForDay,
  getLastCompletedWeekRange,
  getSubtaskProgress,
  getSubtaskProgressForDay,
  getTodayDayKey,
  hasIncompleteSubtasks,
  hasIncompleteSubtasksForDay,
  isAimInternalTask,
  isGeneralTask,
  isTaskCompletedForDay,
  LEDGER_TYPE_META,
  makeSubtaskChildKey,
  reorderListItems,
  resolveEffectiveTaskPriority,
  resolveLedgerCurrencySymbol,
  resolveSubtaskCategory,
  resolveSubtaskPriority,
  sortTasksBySharedOrder,
  upsertDailyLogEntry,
} from './lib/cadenceLogic';
import { reorderIdsByIndex } from './components/DragReorder';
import {
  buildMoveTaskExecutionPlan,
  type MoveTaskDestination,
} from './lib/moveTaskLogic';
import {
  buildChildrenMap,
  buildReparentPlan,
  collectDescendantIds,
  getTaskTreeProgress,
  type ReparentTarget,
} from './lib/taskTreeLogic';
import {
  buildLegacySubtaskMigrationPlan,
  makeMigratedTaskId,
} from './lib/legacySubtaskMigration';
import {
  mergeSyncPayloads,
  type LanHostStatusDto,
  type PendingSyncSessionDto,
  type SyncMasterChoice,
  type SyncPayloadDto,
} from './lib/lanSyncProtocol';
import {
  fromSyncPayload,
  loadCloudWarmCache,
  loadLastKnownUser,
  loadLocalWorkspaceData,
  loadStorageMode,
  loadTombstones,
  loadWeeklySnapshots,
  pickDesktopOpenFile,
  pickDesktopSaveFile,
  readPayloadFromDesktopFile,
  saveCloudWarmCache,
  saveLastKnownUser,
  saveLocalWorkspaceData,
  saveStorageMode,
  saveTombstones,
  saveWeeklySnapshots,
  toSyncPayload,
  writePayloadToDesktopFile,
  type DesktopLinkedFileHandle,
} from './lib/localWorkspaceStore';
import {
  CADENCE_LIMITS,
  DEFAULT_CADENCE_PREFERENCES,
  PRESET_CATEGORIES,
  normalizeCustomMoodLabel,
  type AimItem,
  type AimStatus,
  type CadencePreferences,
  type CadenceTab,
  type DailyTaskLogEntry,
  type DesktopStorageMode,
  type JournalEntryItem,
  type JournalMood,
  type LedgerEntryItem,
  type MotivationItem,
  type SubtaskItem,
  type TaskFilterScope,
  type TaskItem,
  type TaskPriority,
  type TimeBlockItem,
  type TombstoneMapSnapshot,
  type WeeklyArchivedTask,
  type WeeklyProgressSnapshot,
} from './types/cadence';
import type { JournalSection } from './components/JournalView';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SignInView } from './components/SignInView';
import { CadenceSidebar } from './components/CadenceSidebar';
import { DashboardView } from './components/DashboardView';
import { TasksView } from './components/TasksView';
import { TaskEditorModal } from './components/TaskEditorModal';
import { SubtaskEditorModal } from './components/SubtaskEditorModal';
import { DiscardConfirmDialog } from './components/ModalDismissGuard';
import { BulkSelectProvider, useBulkSelect } from './components/BulkSelectContext';
import { BulkSelectBar } from './components/BulkSelectBar';

// Lazy-load secondary views so initial launch is fast and lightweight
const AimsView = lazy(() =>
  import('./components/AimsView').then((m) => ({ default: m.AimsView })),
);
const AimDetailView = lazy(() =>
  import('./components/AimDetailView').then((m) => ({ default: m.AimDetailView })),
);
const MilestoneDetailView = lazy(() =>
  import('./components/MilestoneDetailView').then((m) => ({
    default: m.MilestoneDetailView,
  })),
);
const TaskProgressJournalView = lazy(() =>
  import('./components/TaskProgressJournalView').then((m) => ({
    default: m.TaskProgressJournalView,
  })),
);
const DayJournalView = lazy(() =>
  import('./components/DayJournalView').then((m) => ({
    default: m.DayJournalView,
  })),
);
const CalendarView = lazy(() =>
  import('./components/CalendarView').then((m) => ({ default: m.CalendarView })),
);
const TimeBlockingView = lazy(() =>
  import('./components/TimeBlockingView').then((m) => ({ default: m.TimeBlockingView })),
);
const JournalView = lazy(() =>
  import('./components/JournalView').then((m) => ({ default: m.JournalView })),
);
const SettingsView = lazy(() =>
  import('./components/SettingsView').then((m) => ({ default: m.SettingsView })),
);
const WifiHostSyncModal = lazy(() =>
  import('./components/WifiHostSyncModal').then((m) => ({ default: m.WifiHostSyncModal })),
);
const SyncMasterReviewWindow = lazy(() =>
  import('./components/SyncMasterReviewWindow').then((m) => ({
    default: m.SyncMasterReviewWindow,
  })),
);
const ActiveOverdueModal = lazy(() =>
  import('./components/ActiveOverdueModal').then((m) => ({
    default: m.ActiveOverdueModal,
  })),
);
const MotivationView = lazy(() =>
  import('./components/MotivationView').then((m) => ({
    default: m.MotivationView,
  })),
);

const LEDGER_ALERTS_STORAGE_KEY = 'cadence_ledger_alerts_v1';

function loadPersistedLedgerAlertKeys(): Set<string> {
  try {
    const raw = localStorage.getItem(LEDGER_ALERTS_STORAGE_KEY);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw) as unknown;
    return Array.isArray(parsed)
      ? new Set(parsed.filter((k): k is string => typeof k === 'string'))
      : new Set();
  } catch {
    return new Set();
  }
}

function savePersistedLedgerAlertKeys(keys: Set<string>) {
  try {
    const arr = Array.from(keys).slice(-500);
    localStorage.setItem(LEDGER_ALERTS_STORAGE_KEY, JSON.stringify(arr));
  } catch {
    // Ignore storage quota errors
  }
}

const TAB_TITLES: Record<CadenceTab, { title: string; subtitle: string }> = {
  dashboard: {
    title: 'Dashboard',
    subtitle: "Today's progress, completion momentum, blocks, and reflection",
  },
  aims: {
    title: 'Aims',
    subtitle: 'Long-term goals categorized by focus area, milestones, and linked execution',
  },
  tasks: {
    title: 'Tasks',
    subtitle: 'Capture tasks, subtasks, and reminders synced with mobile',
  },
  calendar: {
    title: 'Calendar',
    subtitle: '1D to 1Y schedule across tasks, daily reminders, time blocks, and journal',
  },
  blocks: {
    title: 'Time Blocking',
    subtitle: 'Plan focused blocks with customizable slots and planning window',
  },
  journal: {
    title: 'Journal',
    subtitle: 'Daily tasks, progress logs, reflections, and lending records',
  },
  settings: {
    title: 'Settings',
    subtitle: 'Local desktop storage, Wi-Fi Host sync, notifications, and backup',
  },
};

function loadPreferences(scopeKey: string | null): CadencePreferences {
  if (!scopeKey) return DEFAULT_CADENCE_PREFERENCES;
  try {
    const raw = localStorage.getItem(`cadence_prefs_${scopeKey}`);
    if (!raw) return DEFAULT_CADENCE_PREFERENCES;
    return { ...DEFAULT_CADENCE_PREFERENCES, ...JSON.parse(raw) };
  } catch {
    return DEFAULT_CADENCE_PREFERENCES;
  }
}

interface InitialBootSnapshot {
  storageMode: DesktopStorageMode;
  lastUser: ReturnType<typeof loadLastKnownUser>;
  tasks: TaskItem[];
  blocks: TimeBlockItem[];
  journalEntries: JournalEntryItem[];
  aims: AimItem[];
  ledgerEntries: LedgerEntryItem[];
  motivations: MotivationItem[];
  weeklySnapshots: WeeklyProgressSnapshot[];
  tombstones: TombstoneMapSnapshot;
  preferences: CadencePreferences;
  instantReady: boolean;
}

function buildInitialBoot(): InitialBootSnapshot {
  const storageMode = loadStorageMode();
  const lastUser = loadLastKnownUser();

  if (storageMode === 'local') {
    const local = loadLocalWorkspaceData();
    return {
      storageMode,
      lastUser,
      tasks: local.tasks,
      blocks: local.timeBlocks,
      journalEntries: local.journalEntries,
      aims: local.aims,
      ledgerEntries: local.ledgerEntries,
      motivations: local.motivations ?? [],
      weeklySnapshots: loadWeeklySnapshots('guest'),
      tombstones: loadTombstones('guest'),
      preferences: { ...loadPreferences('guest'), storageMode: 'local' },
      instantReady: true,
    };
  }

  if (lastUser) {
    const cached = loadCloudWarmCache(lastUser.uid);
    return {
      storageMode: 'cloud',
      lastUser,
      tasks: cached?.tasks ?? [],
      blocks: cached?.timeBlocks ?? [],
      journalEntries: cached?.journalEntries ?? [],
      aims: cached?.aims ?? [],
      ledgerEntries: cached?.ledgerEntries ?? [],
      motivations: cached?.motivations ?? [],
      weeklySnapshots: loadWeeklySnapshots(lastUser.uid),
      tombstones: loadTombstones(lastUser.uid),
      preferences: { ...loadPreferences(lastUser.uid), storageMode: 'cloud' },
      instantReady: true,
    };
  }

  return {
    storageMode: 'cloud',
    lastUser: null,
    tasks: [],
    blocks: [],
    journalEntries: [],
    aims: [],
    ledgerEntries: [],
    motivations: [],
    weeklySnapshots: [],
    tombstones: {
      deletedTasks: {},
      deletedBlocks: {},
      deletedJournalEntries: {},
      deletedAims: {},
      deletedLedgerIds: {},
      deletedMotivationIds: {},
    },
    preferences: { ...DEFAULT_CADENCE_PREFERENCES, storageMode: 'cloud' },
    instantReady: false,
  };
}

function CadenceWorkspace() {
  const [initialBoot] = useState<InitialBootSnapshot>(() => buildInitialBoot());

  const [authReady, setAuthReady] = useState<boolean>(initialBoot.instantReady);
  const [user, setUser] = useState<User | null>(null);
  const [optimisticUserMeta, setOptimisticUserMeta] = useState(initialBoot.lastUser);
  const [storageMode, setStorageMode] = useState<DesktopStorageMode>(initialBoot.storageMode);
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [fatalError, setFatalError] = useState<Error | null>(null);

  const [tasks, setTasks] = useState<TaskItem[]>(initialBoot.tasks);
  const [blocks, setBlocks] = useState<TimeBlockItem[]>(initialBoot.blocks);
  const [journalEntries, setJournalEntries] = useState<JournalEntryItem[]>(
    initialBoot.journalEntries,
  );
  const [aims, setAims] = useState<AimItem[]>(initialBoot.aims);
  const [ledgerEntries, setLedgerEntries] = useState<LedgerEntryItem[]>(initialBoot.ledgerEntries);
  const [motivations, setMotivations] = useState<MotivationItem[]>(initialBoot.motivations);
  const [weeklySnapshots, setWeeklySnapshots] = useState<WeeklyProgressSnapshot[]>(
    initialBoot.weeklySnapshots,
  );
  const [cloudWeeklySnapshotsLoaded, setCloudWeeklySnapshotsLoaded] = useState<boolean>(false);
  const [tombstones, setTombstones] = useState<TombstoneMapSnapshot>(initialBoot.tombstones);
  const [isDataLoading, setIsDataLoading] = useState<boolean>(!initialBoot.instantReady);

  const [activeTab, setActiveTab] = useState<CadenceTab>('dashboard');
  const [selectedDayKey, setSelectedDayKey] = useState<string>(() => getTodayDayKey());
  const [prefillBlockTask, setPrefillBlockTask] = useState<TaskItem | null>(null);
  const [prefillBlockSubtask, setPrefillBlockSubtask] = useState<{
    parentTask: TaskItem;
    subtask: SubtaskItem;
  } | null>(null);
  const [prefillJournalDayKey, setPrefillJournalDayKey] = useState<string | null>(null);
  const [journalExternalSection, setJournalExternalSection] = useState<JournalSection | null>(null);
  const [externalOpenLedgerEntryId, setExternalOpenLedgerEntryId] = useState<string | null>(null);
  const [externalSelectJournalEntryId, setExternalSelectJournalEntryId] = useState<string | null>(
    null,
  );
  const [tasksFilterScope, setTasksFilterScope] = useState<TaskFilterScope>('TODAY');
  const [aimLastVisitedMap, setAimLastVisitedMap] = useState<Record<string, number>>(() => {
    try {
      const raw = localStorage.getItem('cadence_aim_last_visited_v1');
      if (!raw) return {};
      const parsed = JSON.parse(raw) as unknown;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) return {};
      const clean: Record<string, number> = {};
      for (const [k, v] of Object.entries(parsed)) {
        if (typeof v === 'number' && Number.isFinite(v)) clean[k] = v;
      }
      return clean;
    } catch {
      return {};
    }
  });
  const recordAimVisit = useCallback((aimId: string) => {
    if (!aimId) return;
    const now = Date.now();
    setAimLastVisitedMap((prev) => {
      const next = { ...prev, [aimId]: now };
      try {
        localStorage.setItem('cadence_aim_last_visited_v1', JSON.stringify(next));
      } catch {
        // Ignore storage quota errors
      }
      return next;
    });
  }, []);
  const [dayJournalTarget, setDayJournalTarget] = useState<{
    dayKey: string;
    returnTab: 'calendar' | 'journal';
    returnLabel: string;
  } | null>(null);
  const [activeAimId, setActiveAimId] = useState<string | null>(null);
  const [activeMilestoneTarget, setActiveMilestoneTarget] = useState<{
    aimId: string;
    milestoneId: string;
  } | null>(null);
  const [activeTaskJournalTarget, setActiveTaskJournalTarget] = useState<{
    taskId: string;
    subtaskId: string | null;
    returnTab: CadenceTab;
    returnLabel: string;
    returnMilestone?: { aimId: string; milestoneId: string } | null;
    returnAimId?: string | null;
  } | null>(null);
  const [activeMotivationOpen, setActiveMotivationOpen] = useState(false);
  const [activeOverdueModalMode, setActiveOverdueModalMode] = useState<
    'active' | 'overdue' | null
  >(null);
  const [pendingDeleteConfirm, setPendingDeleteConfirm] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    secondaryAction?: {
      label: string;
      onClick: () => void;
    };
    onConfirm: () => Promise<void> | void;
  } | null>(null);
  const [openTaskCreateNonce, setOpenTaskCreateNonce] = useState(0);
  const [prefillCreateDueDate, setPrefillCreateDueDate] = useState<string | null>(null);
  const [prefillCreateAimId, setPrefillCreateAimId] = useState<string | null>(null);
  const [externalTasksAimFilterId, setExternalTasksAimFilterId] = useState<string | null>(null);
  const [creatingDailyTaskOpen, setCreatingDailyTaskOpen] = useState(false);
  const [calendarCreateDueDate, setCalendarCreateDueDate] = useState<string | null>(null);
  const [editingTaskModalTarget, setEditingTaskModalTarget] = useState<TaskItem | null>(null);
  const [editingSubtaskTarget, setEditingSubtaskTarget] = useState<{
    task: TaskItem;
    subtask: SubtaskItem;
  } | null>(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  // Desktop Local File Link (File System Access API)
  const [linkedDesktopFile, setLinkedDesktopFile] = useState<DesktopLinkedFileHandle | null>(null);

  // Wi-Fi Host Sync & Master Review Window state
  const [wifiModalOpen, setWifiModalOpen] = useState(false);
  const [hostStatus, setHostStatus] = useState<LanHostStatusDto | null>(null);
  const [hostBackendAvailable, setHostBackendAvailable] = useState<boolean | null>(null);
  const [wsConnected, setWsConnected] = useState(false);
  const [activeReviewSession, setActiveReviewSession] =
    useState<PendingSyncSessionDto | null>(null);
  const [isCommittingReview, setIsCommittingReview] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [isQuickSyncing, setIsQuickSyncing] = useState(false);

  const [preferences, setPreferences] = useState<CadencePreferences>(initialBoot.preferences);

  const [toast, setToast] = useState<{
    message: string;
    undoTask?: TaskItem;
    undoTasks?: TaskItem[];
    undoLedgerEntry?: LedgerEntryItem;
    actionLabel?: string;
    onAction?: () => void;
  } | null>(null);

  const alertedTaskKeysRef = useRef<Set<string>>(new Set());
  const alertedLedgerKeysRef = useRef<Set<string> | null>(null);
  const digestSentDayRef = useRef<string | null>(null);
  const isApplyingRemoteSyncRef = useRef(false);
  const hasSyncedHostInitRef = useRef(false);
  const weeklyRefreshAttemptedKeyRef = useRef<string | null>(null);
  const isMigratingLegacySubtasksRef = useRef(false);
  const legacyMigrationFailedSigRef = useRef<string | null>(null);

  const latestDataRef = useRef({ tasks, blocks, journalEntries, aims, ledgerEntries, motivations, tombstones });
  latestDataRef.current = { tasks, blocks, journalEntries, aims, ledgerEntries, motivations, tombstones };

  const {
    session: bulkSession,
    startSelection: startBulkSelection,
    cancelSelection: cancelBulkSelection,
  } = useBulkSelect();

  useEffect(() => {
    if (bulkSession) {
      setEditingSubtaskTarget(null);
    }
  }, [bulkSession]);

  useEffect(() => {
    cancelBulkSelection();
  }, [
    activeTab,
    activeMotivationOpen,
    activeAimId,
    activeMilestoneTarget?.milestoneId,
    activeTaskJournalTarget?.taskId,
    activeTaskJournalTarget?.subtaskId,
    dayJournalTarget?.dayKey,
    activeOverdueModalMode,
    cancelBulkSelection,
  ]);

  const bulkTaskRollup = useMemo(() => {
    if (!bulkSession || bulkSession.scope !== 'tasks' || bulkSession.selectedIds.size === 0) {
      return { rootIds: [] as string[], descendantIds: [] as string[], allIds: [] as string[] };
    }
    const childrenMap = buildChildrenMap(tasks);
    const taskIdSet = new Set(tasks.map((t) => t.id));
    const rootIds = Array.from(bulkSession.selectedIds).filter((id) => taskIdSet.has(id));
    const rootSet = new Set(rootIds);
    const descendantSet = new Set<string>();
    for (const rootId of rootIds) {
      for (const descId of collectDescendantIds(rootId, childrenMap)) {
        if (!rootSet.has(descId)) descendantSet.add(descId);
      }
    }
    const descendantIds = Array.from(descendantSet);
    return {
      rootIds,
      descendantIds,
      allIds: [...rootIds, ...descendantIds],
    };
  }, [bulkSession, tasks]);

  if (fatalError) {
    throw fatalError;
  }

  const isLocalMode = storageMode === 'local';
  const effectiveCloudUid = user?.uid ?? (!isLocalMode ? optimisticUserMeta?.uid ?? null : null);
  const workspaceScopeKey = isLocalMode ? 'guest' : effectiveCloudUid;
  const uid = isLocalMode ? 'guest' : effectiveCloudUid;

  // Apply dark mode immediately without waiting for secondary effects
  useEffect(() => {
    document.documentElement.classList.toggle('dark', preferences.darkMode);
  }, [preferences.darkMode]);

  // Firebase Auth listener (runs silently in background without blocking local/warm-cached startup)
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        const meta = {
          uid: nextUser.uid,
          displayName: nextUser.displayName ?? 'Cadence User',
          email: nextUser.email ?? '',
        };
        setOptimisticUserMeta(meta);
        saveLastKnownUser(meta);
        if (loadStorageMode() === 'cloud') {
          setPreferences((prev) => ({
            ...loadPreferences(nextUser.uid),
            darkMode: prev.darkMode,
            storageMode: 'cloud',
          }));
          setTombstones(loadTombstones(nextUser.uid));
        }
      } else {
        setOptimisticUserMeta(null);
        saveLastKnownUser(null);
        if (loadStorageMode() === 'cloud') {
          setTasks([]);
          setBlocks([]);
          setJournalEntries([]);
          setAims([]);
          setLedgerEntries([]);
          setIsDataLoading(false);
        }
      }
    });
    return unsubscribe;
  }, []);

  // Load workspace data: Local storage OR Firestore live sync
  useEffect(() => {
    if (!workspaceScopeKey) return;

    if (isLocalMode) {
      const local = loadLocalWorkspaceData();
      setTasks(local.tasks);
      setBlocks(local.timeBlocks);
      setJournalEntries(local.journalEntries);
      setAims(local.aims);
      setLedgerEntries(local.ledgerEntries);
      setMotivations(local.motivations ?? []);
      setWeeklySnapshots(loadWeeklySnapshots('guest'));
      setCloudWeeklySnapshotsLoaded(true);
      setTombstones(loadTombstones('guest'));
      setIsDataLoading(false);
      return;
    }

    // If cloud user isn't confirmed by Firebase Auth yet, keep warm cache visible and wait for auth user
    if (!user) return;
    const activeUid = user.uid;

    // Warm cache keeps the UI interactive immediately while Firestore revalidates
    const warm = loadCloudWarmCache(activeUid);
    if (
      warm &&
      tasks.length === 0 &&
      blocks.length === 0 &&
      journalEntries.length === 0 &&
      aims.length === 0 &&
      ledgerEntries.length === 0 &&
      motivations.length === 0
    ) {
      setTasks(warm.tasks);
      setBlocks(warm.timeBlocks);
      setJournalEntries(warm.journalEntries);
      setAims(warm.aims);
      setLedgerEntries(warm.ledgerEntries);
      setMotivations(warm.motivations ?? []);
      setIsDataLoading(false);
    }

    let tasksReady = false;
    let blocksReady = false;
    let journalReady = false;
    let aimsReady = false;
    let ledgerReady = false;
    let motivationsReady = false;
    const checkReady = () => {
      if (
        tasksReady &&
        blocksReady &&
        journalReady &&
        aimsReady &&
        ledgerReady &&
        motivationsReady
      ) {
        setIsDataLoading(false);
      }
    };

    const tasksPath = `users/${activeUid}/tasks`;
    const unsubTasks = onSnapshot(
      query(collection(db, 'users', activeUid, 'tasks'), orderBy('createdAt', 'desc'), limit(2000)),
      (snap) => {
        setTasks(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<TaskItem, 'id'>),
          })),
        );
        tasksReady = true;
        checkReady();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, tasksPath);
        } catch (structuredErr) {
          setFatalError(structuredErr as Error);
        }
      },
    );

    const blocksPath = `users/${activeUid}/timeBlocks`;
    const unsubBlocks = onSnapshot(
      query(
        collection(db, 'users', activeUid, 'timeBlocks'),
        orderBy('startMinuteOfDay', 'asc'),
        limit(200),
      ),
      (snap) => {
        setBlocks(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<TimeBlockItem, 'id'>),
          })),
        );
        blocksReady = true;
        checkReady();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, blocksPath);
        } catch (structuredErr) {
          setFatalError(structuredErr as Error);
        }
      },
    );

    const journalPath = `users/${activeUid}/journalEntries`;
    const unsubJournal = onSnapshot(
      query(
        collection(db, 'users', activeUid, 'journalEntries'),
        orderBy('dayKey', 'desc'),
        limit(200),
      ),
      (snap) => {
        setJournalEntries(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<JournalEntryItem, 'id'>),
          })),
        );
        journalReady = true;
        checkReady();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, journalPath);
        } catch (structuredErr) {
          setFatalError(structuredErr as Error);
        }
      },
    );

    const aimsPath = `users/${activeUid}/aims`;
    const unsubAims = onSnapshot(
      query(collection(db, 'users', activeUid, 'aims'), orderBy('createdAt', 'desc'), limit(200)),
      (snap) => {
        setAims(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<AimItem, 'id'>),
          })),
        );
        aimsReady = true;
        checkReady();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, aimsPath);
        } catch (structuredErr) {
          setFatalError(structuredErr as Error);
        }
      },
    );

    const ledgerPath = `users/${activeUid}/ledgerEntries`;
    const unsubLedger = onSnapshot(
      query(
        collection(db, 'users', activeUid, 'ledgerEntries'),
        orderBy('createdAt', 'desc'),
        limit(200),
      ),
      (snap) => {
        setLedgerEntries(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<LedgerEntryItem, 'id'>),
          })),
        );
        ledgerReady = true;
        checkReady();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, ledgerPath);
        } catch (structuredErr) {
          setFatalError(structuredErr as Error);
        }
      },
    );

    const weeklyPath = `users/${activeUid}/weeklySnapshots`;
    const unsubWeekly = onSnapshot(
      query(
        collection(db, 'users', activeUid, 'weeklySnapshots'),
        orderBy('weekEndKey', 'desc'),
        limit(52),
      ),
      (snap) => {
        setWeeklySnapshots(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<WeeklyProgressSnapshot, 'id'>),
          })),
        );
        setCloudWeeklySnapshotsLoaded(true);
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, weeklyPath);
        } catch (structuredErr) {
          setFatalError(structuredErr as Error);
        }
      },
    );

    const motivationsPath = `users/${activeUid}/motivations`;
    const unsubMotivations = onSnapshot(
      query(
        collection(db, 'users', activeUid, 'motivations'),
        orderBy('slotOrder', 'asc'),
        limit(CADENCE_LIMITS.MOTIVATIONS_MAX),
      ),
      (snap) => {
        setMotivations(
          snap.docs.map((d) => ({
            id: d.id,
            ...(d.data() as Omit<MotivationItem, 'id'>),
          })),
        );
        motivationsReady = true;
        checkReady();
      },
      (err) => {
        try {
          handleFirestoreError(err, OperationType.LIST, motivationsPath);
        } catch (structuredErr) {
          setFatalError(structuredErr as Error);
        }
      },
    );

    return () => {
      unsubTasks();
      unsubBlocks();
      unsubJournal();
      unsubAims();
      unsubLedger();
      unsubWeekly();
      unsubMotivations();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [workspaceScopeKey, isLocalMode, user?.uid]);

  // Persist local mode OR update warm startup cache in cloud mode
  useEffect(() => {
    if (isDataLoading || !workspaceScopeKey) return;
    if (isLocalMode) {
      saveLocalWorkspaceData({
        tasks,
        timeBlocks: blocks,
        journalEntries,
        aims,
        ledgerEntries,
        motivations,
      });
    } else if (user) {
      saveCloudWarmCache(
        user.uid,
        tasks,
        blocks,
        journalEntries,
        tombstones,
        aims,
        ledgerEntries,
        motivations,
      );
    }
  }, [
    isLocalMode,
    isDataLoading,
    workspaceScopeKey,
    user,
    tasks,
    blocks,
    journalEntries,
    aims,
    ledgerEntries,
    motivations,
    tombstones,
  ]);

  // Persist weekly progress snapshots locally in both local and cloud modes for instant startup
  useEffect(() => {
    if (isDataLoading || !workspaceScopeKey) return;
    saveWeeklySnapshots(workspaceScopeKey, weeklySnapshots);
  }, [isDataLoading, workspaceScopeKey, weeklySnapshots]);

  // Silent Sunday-morning Weekly Refresh: archives completed & overdue tasks into Journal → Weekly Progress
  // (Recurring Daily tasks are summarized only and never removed.)
  useEffect(() => {
    if (isDataLoading || !workspaceScopeKey || !uid) return;
    if (!isLocalMode && (!user || !cloudWeeklySnapshotsLoaded)) return;

    const lastCompleted = getLastCompletedWeekRange(Date.now());
    const lastRefreshedKey = preferences.lastRefreshedWeekEndKey ?? '';
    if (lastRefreshedKey >= lastCompleted.weekEndKey) return;
    if (weeklyRefreshAttemptedKeyRef.current === `${workspaceScopeKey}_${lastCompleted.weekEndKey}`) {
      return;
    }

    const alreadyArchived = weeklySnapshots.some((s) => s.weekEndKey === lastCompleted.weekEndKey);
    if (alreadyArchived) {
      weeklyRefreshAttemptedKeyRef.current = `${workspaceScopeKey}_${lastCompleted.weekEndKey}`;
      handleUpdatePreferences({ lastRefreshedWeekEndKey: lastCompleted.weekEndKey });
      return;
    }

    const { snapshot, archivedTaskIds, hasMeaningfulData } = buildWeeklyProgressSnapshot({
      tasks,
      blocks,
      journalEntries,
      weekStartKey: lastCompleted.weekStartKey,
      weekEndKey: lastCompleted.weekEndKey,
      userId: uid,
    });

    weeklyRefreshAttemptedKeyRef.current = `${workspaceScopeKey}_${lastCompleted.weekEndKey}`;

    if (!hasMeaningfulData) {
      handleUpdatePreferences({ lastRefreshedWeekEndKey: lastCompleted.weekEndKey });
      return;
    }

    const runRefresh = async () => {
      try {
        // Archive-then-clear atomicity: save the snapshot FIRST before removing any tasks
        if (!isLocalMode && user) {
          await upsertWeeklySnapshot(user.uid, snapshot);
        } else {
          setWeeklySnapshots((prev) => {
            const next = [snapshot, ...prev.filter((s) => s.id !== snapshot.id)].sort((a, b) =>
              b.weekEndKey.localeCompare(a.weekEndKey),
            );
            saveWeeklySnapshots(workspaceScopeKey, next);
            return next;
          });
        }

        if (archivedTaskIds.length > 0) {
          const archivedSet = new Set(archivedTaskIds);
          const now = Date.now();
          setTombstones((prev) => {
            const deletedTasks = { ...prev.deletedTasks };
            for (const id of archivedTaskIds) {
              deletedTasks[id] = now;
            }
            const next = { ...prev, deletedTasks };
            saveTombstones(workspaceScopeKey, next);
            return next;
          });

          if (!isLocalMode && user) {
            await deleteCadenceTasksBatch(user.uid, archivedTaskIds);
          } else {
            setTasks((prev) => prev.filter((t) => !archivedSet.has(t.id)));
          }
        }

        handleUpdatePreferences({ lastRefreshedWeekEndKey: lastCompleted.weekEndKey });
        const label = formatWeekRangeLabel(lastCompleted.weekStartKey, lastCompleted.weekEndKey);
        setToast({
          message:
            archivedTaskIds.length > 0
              ? `Saved ${label} to Journal · cleared ${archivedTaskIds.length} tasks`
              : `Saved weekly summary (${label}) to Journal`,
          actionLabel: 'View report',
          onAction: () => {
            setJournalExternalSection('weekly');
            setActiveTab('journal');
          },
        });
      } catch (err) {
        // Allow retry on next mount if the archive write failed
        weeklyRefreshAttemptedKeyRef.current = null;
        console.error('Weekly refresh failed:', err);
      }
    };

    void runRefresh();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    isDataLoading,
    workspaceScopeKey,
    uid,
    isLocalMode,
    user,
    cloudWeeklySnapshotsLoaded,
    preferences.lastRefreshedWeekEndKey,
  ]);

  // Auto-write to user's linked local desktop .json file when File System Access handle is active
  useEffect(() => {
    if (!linkedDesktopFile || !workspaceScopeKey || isDataLoading) return;
    const timer = setTimeout(() => {
      const cur = latestDataRef.current;
      const payload = toSyncPayload(
        cur.tasks,
        cur.blocks,
        cur.journalEntries,
        cur.tombstones,
        cur.aims,
        cur.ledgerEntries,
        cur.motivations,
      );
      void writePayloadToDesktopFile(linkedDesktopFile, payload).catch(() => {
        // Ignore if file permission revoked
      });
    }, 350);
    return () => clearTimeout(timer);
  }, [
    linkedDesktopFile,
    workspaceScopeKey,
    isDataLoading,
    tasks,
    blocks,
    journalEntries,
    aims,
    ledgerEntries,
    motivations,
    tombstones,
  ]);

  // Persist tombstones
  useEffect(() => {
    if (!workspaceScopeKey) return;
    saveTombstones(workspaceScopeKey, tombstones);
  }, [workspaceScopeKey, tombstones]);

  const buildCurrentSyncPayload = useCallback((): SyncPayloadDto => {
    const cur = latestDataRef.current;
    return toSyncPayload(
      cur.tasks,
      cur.blocks,
      cur.journalEntries,
      cur.tombstones,
      cur.aims,
      cur.ledgerEntries,
      cur.motivations,
    );
  }, []);

  const applyAuthoritativePayload = useCallback(
    async (resolvedPayload: SyncPayloadDto) => {
      if (!workspaceScopeKey) return;
      const cur = latestDataRef.current;
      const nextTombstones: TombstoneMapSnapshot = {
        deletedTasks: resolvedPayload.deletedTaskIds ?? {},
        deletedBlocks: resolvedPayload.deletedBlockIds ?? {},
        deletedJournalEntries: resolvedPayload.deletedJournalIds ?? {},
        deletedAims: resolvedPayload.deletedAimIds ?? {},
        deletedLedgerIds: resolvedPayload.deletedLedgerIds ?? {},
        deletedMotivationIds: resolvedPayload.deletedMotivationIds ?? {},
      };

      isApplyingRemoteSyncRef.current = true;
      try {
        setTombstones(nextTombstones);
        saveTombstones(workspaceScopeKey, nextTombstones);

        if (isLocalMode) {
          const nextLocal = fromSyncPayload(resolvedPayload, 'guest');
          setTasks(nextLocal.tasks);
          setBlocks(nextLocal.timeBlocks);
          setJournalEntries(nextLocal.journalEntries);
          setAims(nextLocal.aims);
          setLedgerEntries(nextLocal.ledgerEntries);
          setMotivations(nextLocal.motivations ?? []);
          saveLocalWorkspaceData(nextLocal);
        } else if (user) {
          await applyMergedLanPayloadToFirestore(
            user.uid,
            cur.tasks,
            cur.blocks,
            cur.journalEntries,
            resolvedPayload,
            cur.aims,
            cur.ledgerEntries,
            cur.motivations,
          );
        }
      } finally {
        setTimeout(() => {
          isApplyingRemoteSyncRef.current = false;
        }, 120);
      }
    },
    [workspaceScopeKey, isLocalMode, user],
  );

  const applyMergedPayload = useCallback(
    async (incomingPayload: SyncPayloadDto) => {
      if (!workspaceScopeKey) return;
      const cur = latestDataRef.current;
      const localPayload = toSyncPayload(
        cur.tasks,
        cur.blocks,
        cur.journalEntries,
        cur.tombstones,
        cur.aims,
        cur.ledgerEntries,
        cur.motivations,
      );
      const mergeResult = mergeSyncPayloads(localPayload, incomingPayload, 'CadenceWebHost');
      await applyAuthoritativePayload(mergeResult.mergedPayload);
    },
    [workspaceScopeKey, applyAuthoritativePayload],
  );

  const refreshHostStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/host/status', {
        headers: { Accept: 'application/json' },
      });
      const contentType = res.headers.get('content-type') || '';
      if (res.ok && contentType.includes('application/json')) {
        const dto = (await res.json()) as LanHostStatusDto;
        setHostStatus(dto);
        setHostBackendAvailable(true);
      } else {
        setHostBackendAvailable(false);
      }
    } catch {
      setHostBackendAvailable(false);
    }
  }, []);

  // Connect to local Wi-Fi Host WebSocket (/ws/host-sync)
  useEffect(() => {
    if (!workspaceScopeKey || isDataLoading) return;

    let ws: WebSocket | null = null;
    let reconnectTimer: ReturnType<typeof setTimeout> | null = null;
    let disposed = false;

    const connect = () => {
      if (disposed) return;
      const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      try {
        ws = new WebSocket(`${protocol}//${window.location.host}/ws/host-sync`);
      } catch {
        return;
      }

      ws.onopen = () => {
        if (!disposed) {
          setWsConnected(true);
        }
      };

      ws.onmessage = (evt) => {
        if (disposed || typeof evt.data !== 'string') return;
        try {
          const msg = JSON.parse(evt.data) as {
            type?: string;
            source?: string;
            lastSyncAtMillis?: number;
            lastSyncSummary?: string;
            status?: LanHostStatusDto;
            payload?: SyncPayloadDto;
            session?: PendingSyncSessionDto;
          };

          if (msg.status) {
            setHostStatus(msg.status);
          }

          if (msg.type === 'host:init' && msg.payload) {
            const hasRemoteData =
              msg.payload.tasks.length > 0 ||
              msg.payload.timeBlocks.length > 0 ||
              msg.payload.journalEntries.length > 0 ||
              (msg.payload.aims?.length ?? 0) > 0 ||
              (msg.payload.ledgerEntries?.length ?? 0) > 0 ||
              (msg.payload.motivations?.length ?? 0) > 0 ||
              Object.keys(msg.payload.deletedTaskIds ?? {}).length > 0 ||
              Object.keys(msg.payload.deletedAimIds ?? {}).length > 0 ||
              Object.keys(msg.payload.deletedLedgerIds ?? {}).length > 0 ||
              Object.keys(msg.payload.deletedMotivationIds ?? {}).length > 0;
            if (hasRemoteData && !hasSyncedHostInitRef.current) {
              hasSyncedHostInitRef.current = true;
              void applyMergedPayload(msg.payload);
            } else {
              hasSyncedHostInitRef.current = true;
            }
            if (msg.session) {
              setReviewError(null);
              setActiveReviewSession(msg.session);
            }
          } else if (msg.type === 'host:pending-review' && msg.session) {
            if (msg.payload) {
              // Apply auto-merged journal updates immediately while Tasks/Blocks await user decision
              void applyMergedPayload(msg.payload);
            }
            setReviewError(null);
            setActiveReviewSession(msg.session);
            setToast({ message: `Mobile sync ready for review from ${msg.session.peerLabel}` });
          } else if (msg.type === 'host:pending-cleared') {
            setActiveReviewSession(null);
          } else if (msg.type === 'host:sync' && msg.payload) {
            if (msg.lastSyncAtMillis !== undefined || msg.lastSyncSummary !== undefined) {
              setHostStatus((prev) =>
                prev
                  ? {
                      ...prev,
                      lastSyncAtMillis: msg.lastSyncAtMillis ?? prev.lastSyncAtMillis,
                      lastSyncSummary: msg.lastSyncSummary ?? prev.lastSyncSummary,
                    }
                  : prev,
              );
            }
            if (msg.source === 'MasterCommit' || msg.source === 'BackupRestore') {
              void applyAuthoritativePayload(msg.payload);
            } else if (msg.source !== 'WebBrowser') {
              void applyMergedPayload(msg.payload);
              if (msg.source !== 'JournalAutoSync') {
                setToast({ message: `Synced live from ${msg.source || 'Mobile'} over Wi-Fi` });
              }
            }
          }
        } catch {
          // Ignore malformed WS message
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        setWsConnected(false);
        reconnectTimer = setTimeout(connect, 4000);
      };

      ws.onerror = () => {
        ws?.close();
      };
    };

    void refreshHostStatus();
    connect();

    return () => {
      disposed = true;
      if (reconnectTimer) clearTimeout(reconnectTimer);
      ws?.close();
    };
  }, [
    workspaceScopeKey,
    isDataLoading,
    applyMergedPayload,
    applyAuthoritativePayload,
    refreshHostStatus,
  ]);

  // Push local workspace changes to the desktop disk file / Wi-Fi Host endpoint
  useEffect(() => {
    if (
      !workspaceScopeKey ||
      isDataLoading ||
      (!preferences.wifiAutoSync && !preferences.desktopAutoSaveToDisk) ||
      isApplyingRemoteSyncRef.current
    ) {
      return;
    }

    const timer = setTimeout(() => {
      if (isApplyingRemoteSyncRef.current) return;
      const cur = latestDataRef.current;
      const payload = toSyncPayload(
        cur.tasks,
        cur.blocks,
        cur.journalEntries,
        cur.tombstones,
        cur.aims,
        cur.ledgerEntries,
        cur.motivations,
      );
      const mode = hasSyncedHostInitRef.current ? 'replace' : 'merge';
      void fetch('/api/v1/host/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, payload }),
      }).catch(() => {
        // Ignore if running pure static offline client without Node server
      });
    }, 250);

    return () => clearTimeout(timer);
  }, [
    workspaceScopeKey,
    isDataLoading,
    preferences.wifiAutoSync,
    preferences.desktopAutoSaveToDisk,
    tasks,
    blocks,
    journalEntries,
    aims,
    ledgerEntries,
    motivations,
    tombstones,
  ]);

  // Auto-dismiss toast after 5s
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  // Local reminder checks for due tasks, morning digest, fixed daily & random reminders
  useEffect(() => {
    if (!uid) {
      return;
    }

    const notify = (title: string, body: string) => {
      setToast({ message: `${title}: ${body}` });
      if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
        new Notification(title, { body });
      }
    };

    const checkReminders = () => {
      const now = Date.now();
      const d = new Date(now);
      const todayKey = getTodayDayKey();
      const curMin = d.getHours() * 60 + d.getMinutes();

      if (preferences.dueTimeAlertsEnabled) {
        for (const t of tasks) {
          if (t.completed || !t.reminderEnabled || t.dueAtMillis == null) continue;
          const diff = now - t.dueAtMillis;
          const alertKey = `${t.id}_${t.dueAtMillis}`;
          if (diff >= 0 && diff <= 120000 && !alertedTaskKeysRef.current.has(alertKey)) {
            alertedTaskKeysRef.current.add(alertKey);
            notify('Cadence Task Due', `${t.title} (${t.priority} · ${t.category})`);
          }
        }
        for (const t of tasks) {
          if (t.completed) continue;
          for (const sub of t.subtasks ?? []) {
            if (sub.completed || !sub.reminderEnabled || sub.dueAtMillis == null) continue;
            const diff = now - sub.dueAtMillis;
            const alertKey = `sub_${t.id}_${sub.id}_${sub.dueAtMillis}`;
            if (diff >= 0 && diff <= 120000 && !alertedTaskKeysRef.current.has(alertKey)) {
              alertedTaskKeysRef.current.add(alertKey);
              const prio = resolveSubtaskPriority(sub, t);
              const cat = resolveSubtaskCategory(sub, t);
              notify('Cadence Subtask Due', `${sub.title} · ${t.title} (${prio} · ${cat})`);
            }
          }
        }
      }

      for (const t of tasks) {
        if (t.completed) continue;

        if (t.dailyReminderEnabled) {
          const targetMin = (t.dailyReminderHour ?? 9) * 60 + (t.dailyReminderMinute ?? 0);
          const dailyKey = `daily_${t.id}_${todayKey}_${targetMin}`;
          if (
            curMin >= targetMin &&
            curMin <= targetMin + 1 &&
            !alertedTaskKeysRef.current.has(dailyKey)
          ) {
            alertedTaskKeysRef.current.add(dailyKey);
            notify('Cadence Daily Reminder', `${t.title} (${t.priority} · ${t.category})`);
          }
        }

        if (t.dailyReminderRandomEnabled) {
          const slots = computeDailyRandomReminderSlots(
            t.id,
            todayKey,
            t.dailyReminderRandomCount ?? 2,
            t.dailyReminderRandomStartHour ?? 9,
            t.dailyReminderRandomEndHour ?? 21,
          );
          for (const slotMin of slots) {
            const randKey = `random_${t.id}_${todayKey}_${slotMin}`;
            if (
              curMin >= slotMin &&
              curMin <= slotMin + 1 &&
              !alertedTaskKeysRef.current.has(randKey)
            ) {
              alertedTaskKeysRef.current.add(randKey);
              notify('Cadence Random Check-In', `${t.title} (${t.priority} · ${t.category})`);
            }
          }
        }

        for (const sub of t.subtasks ?? []) {
          if (sub.completed) continue;
          const prio = resolveSubtaskPriority(sub, t);
          const cat = resolveSubtaskCategory(sub, t);

          if (sub.dailyReminderEnabled) {
            const targetMin = (sub.dailyReminderHour ?? 9) * 60 + (sub.dailyReminderMinute ?? 0);
            const dailyKey = `sub_daily_${t.id}_${sub.id}_${todayKey}_${targetMin}`;
            if (
              curMin >= targetMin &&
              curMin <= targetMin + 1 &&
              !alertedTaskKeysRef.current.has(dailyKey)
            ) {
              alertedTaskKeysRef.current.add(dailyKey);
              notify(
                'Cadence Subtask Reminder',
                `${sub.title} · ${t.title} (${prio} · ${cat})`,
              );
            }
          }

          if (sub.dailyReminderRandomEnabled) {
            const slots = computeDailyRandomReminderSlots(
              sub.id,
              todayKey,
              sub.dailyReminderRandomCount ?? 2,
              sub.dailyReminderRandomStartHour ?? 9,
              sub.dailyReminderRandomEndHour ?? 21,
            );
            for (const slotMin of slots) {
              const randKey = `sub_rand_${t.id}_${sub.id}_${todayKey}_${slotMin}`;
              if (
                curMin >= slotMin &&
                curMin <= slotMin + 1 &&
                !alertedTaskKeysRef.current.has(randKey)
              ) {
                alertedTaskKeysRef.current.add(randKey);
                notify(
                  'Cadence Subtask Check-In',
                  `${sub.title} · ${t.title} (${prio} · ${cat})`,
                );
              }
            }
          }
        }
      }

      if (
        preferences.morningDigestEnabled &&
        digestSentDayRef.current !== todayKey &&
        d.getHours() === preferences.digestHour &&
        d.getMinutes() === preferences.digestMinute
      ) {
        digestSentDayRef.current = todayKey;
        const activeCount = tasks.filter((t) => !t.completed).length;
        notify(
          'Cadence Morning Digest',
          `You have ${activeCount} active task${activeCount === 1 ? '' : 's'} queued today.`,
        );
      }

      // 5-stage Lending, Borrowing, Leasing & Renting reminder engine
      // (7D, 3D, 1D, 12H before, and on due day — deduplicated in localStorage)
      if (!alertedLedgerKeysRef.current) {
        alertedLedgerKeysRef.current = loadPersistedLedgerAlertKeys();
      }
      const ledgerAlerted = alertedLedgerKeysRef.current;
      let ledgerAlertsDirty = false;
      for (const entry of ledgerEntries) {
        const checkpoints = computeLedgerReminderCheckpoints(entry, now);
        for (const cp of checkpoints) {
          if (
            now >= cp.triggerAtMillis &&
            now < cp.windowEndMillis &&
            !ledgerAlerted.has(cp.dedupKey)
          ) {
            ledgerAlerted.add(cp.dedupKey);
            ledgerAlertsDirty = true;
            const sym = resolveLedgerCurrencySymbol(
              entry.currencySymbol,
              preferences.defaultCurrencySymbol,
            );
            const amtPart =
              entry.principalAmount > 0 ? ` · ${formatLedgerAmount(entry.principalAmount, sym)}` : '';
            const kindLabel = cp.isPaymentCycle ? 'payment cycle' : 'due date';
            const typeLabel = LEDGER_TYPE_META[entry.type].label;
            notify(
              `${typeLabel} Reminder (${cp.stageLabel})`,
              `${entry.title}${amtPart}${entry.counterparty ? ` · ${entry.counterparty}` : ''} (${kindLabel} ${cp.targetDateKey})`,
            );
          }
        }
      }
      if (ledgerAlertsDirty) {
        savePersistedLedgerAlertKeys(ledgerAlerted);
      }
    };

    checkReminders();
    const interval = setInterval(checkReminders, 30000);
    return () => clearInterval(interval);
  }, [
    uid,
    tasks,
    ledgerEntries,
    preferences.defaultCurrencySymbol,
    preferences.dueTimeAlertsEnabled,
    preferences.morningDigestEnabled,
    preferences.digestHour,
    preferences.digestMinute,
  ]);

  // Local interval focus reminders
  useEffect(() => {
    if (
      !uid ||
      !preferences.intervalNotificationsEnabled ||
      preferences.intervalNotificationMode === 'OFF'
    ) {
      return;
    }

    const computeNextDelayMs = () => {
      if (preferences.intervalNotificationMode === 'SPECIFIED') {
        return Math.max(5, preferences.specifiedIntervalMinutes) * 60_000;
      }
      const min = Math.max(5, preferences.randomMinIntervalMinutes);
      const max = Math.max(min, preferences.randomMaxIntervalMinutes);
      const chosen = min + Math.floor(Math.random() * (max - min + 1));
      return chosen * 60_000;
    };

    let timerId: ReturnType<typeof setTimeout>;
    const scheduleNext = () => {
      timerId = setTimeout(() => {
        const hour = new Date().getHours();
        const isOvernight = hour >= 22 || hour < 7;
        if (!preferences.intervalPauseOvernight || !isOvernight) {
          const activeCount = tasks.filter((t) => !t.completed).length;
          const body =
            activeCount > 0
              ? `${activeCount} active task${activeCount === 1 ? '' : 's'} remaining.`
              : 'Take a breath and check your time blocks.';
          setToast({ message: `Focus Check-In: ${body}` });
          if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
            new Notification('Cadence Focus Check-In', { body });
          }
        }
        scheduleNext();
      }, computeNextDelayMs());
    };

    scheduleNext();
    return () => clearTimeout(timerId);
  }, [
    uid,
    tasks,
    preferences.intervalNotificationsEnabled,
    preferences.intervalNotificationMode,
    preferences.specifiedIntervalMinutes,
    preferences.randomMinIntervalMinutes,
    preferences.randomMaxIntervalMinutes,
    preferences.intervalPauseOvernight,
  ]);

  const todayKey = getTodayDayKey();
  const allTaskIds = useMemo(() => new Set(tasks.map((t) => t.id)), [tasks]);
  const normalTasks = useMemo(
    () =>
      tasks.filter((t) => {
        if (isAimInternalTask(t)) return false;
        const isExplicitlySurfaced = Boolean(t.manualActive) || t.dueAtMillis != null;
        if (!isExplicitlySurfaced && t.parentTaskId && allTaskIds.has(t.parentTaskId)) {
          return false;
        }
        return true;
      }),
    [tasks, allTaskIds],
  );
  const activeTasksCount = useMemo(
    () => normalTasks.filter((t) => !isGeneralTask(t) && !t.completed).length,
    [normalTasks],
  );
  const todayBlocksCount = useMemo(
    () => blocks.filter((b) => b.dayKey === todayKey).length,
    [blocks, todayKey],
  );
  const journalStreak = useMemo(
    () => computeJournalMetrics(journalEntries, todayKey).currentStreak,
    [journalEntries, todayKey],
  );
  const scheduledBlockTaskIds = useMemo(() => {
    const ids = new Set<string>();
    for (const b of blocks) {
      if (b.linkedTaskId) ids.add(b.linkedTaskId);
    }
    return ids;
  }, [blocks]);
  const activeAimsCount = useMemo(
    () => aims.filter((a) => a.status === 'ACTIVE').length,
    [aims],
  );
  const allTaskCategories = useMemo(() => {
    const set = new Set<string>(PRESET_CATEGORIES);
    for (const a of aims) {
      if (a.category) set.add(a.category);
    }
    for (const t of tasks) {
      if (t.category) set.add(t.category);
    }
    return Array.from(set);
  }, [aims, tasks]);

  function handleUpdatePreferences(patch: Partial<CadencePreferences>) {
    setPreferences((prev) => {
      const next = { ...prev, ...patch };
      if (workspaceScopeKey) {
        try {
          localStorage.setItem(`cadence_prefs_${workspaceScopeKey}`, JSON.stringify(next));
        } catch {
          // Ignore storage quota errors
        }
      }
      return next;
    });
  }

  async function handleSignIn() {
    setIsSigningIn(true);
    setAuthError(null);
    const wasLocal = isLocalMode;
    const localSnapshot = wasLocal
      ? toSyncPayload(tasks, blocks, journalEntries, tombstones, aims, ledgerEntries, motivations)
      : null;

    try {
      const cred = await signInWithPopup(auth, googleProvider);
      saveStorageMode('cloud');
      setStorageMode('cloud');
      handleUpdatePreferences({ storageMode: 'cloud' });

      if (
        wasLocal &&
        localSnapshot &&
        cred.user &&
        (localSnapshot.tasks.length > 0 ||
          localSnapshot.timeBlocks.length > 0 ||
          localSnapshot.journalEntries.length > 0 ||
          (localSnapshot.aims?.length ?? 0) > 0 ||
          (localSnapshot.ledgerEntries?.length ?? 0) > 0 ||
          (localSnapshot.motivations?.length ?? 0) > 0)
      ) {
        await applyMergedLanPayloadToFirestore(
          cred.user.uid,
          [],
          [],
          [],
          localSnapshot,
          [],
          [],
          [],
        );
        setToast({ message: 'Switched to Cloud Mode & synced your local workspace' });
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sign in right now.');
    } finally {
      setIsSigningIn(false);
    }
  }

  function handleContinueLocal() {
    saveStorageMode('local');
    setStorageMode('local');
    const local = loadLocalWorkspaceData();
    setTasks(local.tasks);
    setBlocks(local.timeBlocks);
    setJournalEntries(local.journalEntries);
    setAims(local.aims);
    setLedgerEntries(local.ledgerEntries);
    setMotivations(local.motivations ?? []);
    setTombstones(loadTombstones('guest'));
    setPreferences({ ...loadPreferences('guest'), storageMode: 'local' });
    setIsDataLoading(false);
    setAuthReady(true);
  }

  async function handleSwitchStorageMode(nextMode: DesktopStorageMode) {
    if (nextMode === storageMode) return;
    if (nextMode === 'local') {
      // Copy current Cloud workspace locally so switching is completely lossless
      const snapshotData = {
        tasks: tasks.map((t) => ({ ...t, userId: 'guest' })),
        timeBlocks: blocks.map((b) => ({ ...b, userId: 'guest' })),
        journalEntries: journalEntries.map((j) => ({ ...j, userId: 'guest' })),
        aims: aims.map((a) => ({ ...a, userId: 'guest' })),
        ledgerEntries: ledgerEntries.map((l) => ({ ...l, userId: 'guest' })),
        motivations: motivations.map((m) => ({ ...m, userId: 'guest' })),
      };
      saveLocalWorkspaceData(snapshotData);
      saveTombstones('guest', tombstones);
      saveStorageMode('local');
      setStorageMode('local');
      handleUpdatePreferences({ storageMode: 'local' });
      setToast({ message: 'Switched to Local On-Device Storage (copied all current data)' });
      return;
    }

    // Switching to Cloud mode
    if (user) {
      const localSnapshot = toSyncPayload(
        tasks,
        blocks,
        journalEntries,
        tombstones,
        aims,
        ledgerEntries,
        motivations,
      );
      saveStorageMode('cloud');
      setStorageMode('cloud');
      handleUpdatePreferences({ storageMode: 'cloud' });
      if (
        localSnapshot.tasks.length > 0 ||
        localSnapshot.timeBlocks.length > 0 ||
        localSnapshot.journalEntries.length > 0 ||
        (localSnapshot.aims?.length ?? 0) > 0 ||
        (localSnapshot.ledgerEntries?.length ?? 0) > 0 ||
        (localSnapshot.motivations?.length ?? 0) > 0
      ) {
        await applyMergedLanPayloadToFirestore(user.uid, [], [], [], localSnapshot, [], [], []);
      }
      setToast({ message: 'Switched to Firebase Cloud + Local Cache' });
    } else {
      await handleSignIn();
    }
  }

  async function handleLinkDesktopFile() {
    try {
      const handle = await pickDesktopSaveFile();
      if (!handle) return;
      const payload = buildCurrentSyncPayload();
      await writePayloadToDesktopFile(handle, payload);
      setLinkedDesktopFile(handle);
      setToast({ message: `Linked desktop file "${handle.name}" — auto-saving changes` });
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        setToast({ message: 'Could not link local desktop file' });
      }
    }
  }

  async function handleOpenDesktopFile() {
    try {
      const handle = await pickDesktopOpenFile();
      if (!handle) return;
      const incoming = await readPayloadFromDesktopFile(handle);
      await applyMergedPayload(incoming);
      setLinkedDesktopFile(handle);
      setToast({ message: `Loaded & linked "${handle.name}" (${incoming.tasks.length} tasks)` });
    } catch (err) {
      if ((err as { name?: string })?.name !== 'AbortError') {
        setToast({ message: 'Could not open selected JSON file' });
      }
    }
  }

  async function handleSaveToDesktopFileNow() {
    if (!linkedDesktopFile) return;
    try {
      await writePayloadToDesktopFile(linkedDesktopFile, buildCurrentSyncPayload());
      setToast({ message: `Saved latest data to "${linkedDesktopFile.name}"` });
    } catch {
      setToast({ message: 'Failed writing to linked file' });
    }
  }

  async function handleSignOut() {
    if (isLocalMode) {
      saveStorageMode('cloud');
      setStorageMode('cloud');
      if (!user) {
        setTasks([]);
        setBlocks([]);
        setJournalEntries([]);
        setAims([]);
        setLedgerEntries([]);
      }
      return;
    }
    saveLastKnownUser(null);
    await signOut(auth);
  }

  const handleConsumeOpenCreate = useCallback(() => {
    setOpenTaskCreateNonce(0);
    setPrefillCreateDueDate(null);
    setPrefillCreateAimId(null);
  }, []);

  const handleConsumeExternalAimFilter = useCallback(() => {
    setExternalTasksAimFilterId(null);
  }, []);

  const handleClearPrefillBlockTask = useCallback(() => {
    setPrefillBlockTask(null);
  }, []);

  const handleClearPrefillBlockSubtask = useCallback(() => {
    setPrefillBlockSubtask(null);
  }, []);

  const handleScheduleSubtaskAsBlock = useCallback(
    (parentTask: TaskItem, subtask: SubtaskItem) => {
      setSelectedDayKey(todayKey);
      setPrefillBlockSubtask({ parentTask, subtask });
      setActiveTab('blocks');
    },
    [todayKey],
  );

  const handleClearPrefillJournalDayKey = useCallback(() => {
    setPrefillJournalDayKey(null);
  }, []);

  const handleClearJournalExternalSection = useCallback(() => {
    setJournalExternalSection(null);
  }, []);

  const handleClearExternalOpenLedgerEntryId = useCallback(() => {
    setExternalOpenLedgerEntryId(null);
  }, []);

  const handleClearExternalSelectJournalEntryId = useCallback(() => {
    setExternalSelectJournalEntryId(null);
  }, []);

  const handleOpenLedgerEntryFromCalendar = useCallback((entryId: string) => {
    setJournalExternalSection('ledger');
    setExternalOpenLedgerEntryId(entryId);
    setActiveTab('journal');
  }, []);

  const handleOpenMilestoneFromJournal = useCallback(
    (aimId: string, milestoneId: string) => {
      recordAimVisit(aimId);
      setActiveMilestoneTarget({ aimId, milestoneId });
      setActiveTab('aims');
    },
    [recordAimVisit],
  );

  const resolvedActiveAim = useMemo(() => {
    if (!activeAimId) return null;
    return aims.find((a) => a.id === activeAimId) ?? null;
  }, [activeAimId, aims]);

  const resolvedActiveMilestone = useMemo(() => {
    if (!activeMilestoneTarget) return null;
    const aim = aims.find((a) => a.id === activeMilestoneTarget.aimId);
    if (!aim) return null;
    const milestone = (aim.milestones ?? []).find(
      (m) => m.id === activeMilestoneTarget.milestoneId,
    );
    if (!milestone) return null;
    return { aim, milestone };
  }, [activeMilestoneTarget, aims]);

  // Auto-upgrade any legacy embedded subtasks / sub-steps into real infinitely nestable TaskItem records
  useEffect(() => {
    if (!uid || isDataLoading || isMigratingLegacySubtasksRef.current) return;
    const hasLegacy = tasks.some((t) => (t.subtasks ?? []).length > 0);
    if (!hasLegacy) return;

    const plan = buildLegacySubtaskMigrationPlan(tasks, journalEntries, blocks, uid, Date.now());
    const totalChanges =
      plan.newTasks.length +
      plan.parentTaskIdsToClear.length +
      plan.journalUpdates.length +
      plan.blockUpdates.length;
    if (totalChanges === 0) return;

    const sig = `${plan.parentTaskIdsToClear.join(',')}:${plan.newTasks.length}`;
    if (legacyMigrationFailedSigRef.current === sig) return;

    isMigratingLegacySubtasksRef.current = true;

    const applyRedirectsAndToast = () => {
      if (plan.subtaskIdToNewTaskId.size > 0) {
        setActiveTaskJournalTarget((prev) => {
          if (!prev || !prev.subtaskId) return prev;
          const mapped = plan.subtaskIdToNewTaskId.get(`${prev.taskId}::${prev.subtaskId}`);
          return mapped ? { ...prev, taskId: mapped, subtaskId: null } : prev;
        });
      }
      if (plan.convertedCount > 0) {
        setToast({
          message: `Upgraded ${plan.convertedCount} ${plan.convertedCount === 1 ? 'subtask' : 'subtasks'} to unlimited nested tasks`,
        });
      }
    };

    if (isLocalMode) {
      const clearSet = new Set(plan.parentTaskIdsToClear);
      const journalMap = new Map(plan.journalUpdates.map((u) => [u.entryId, u.taskId]));
      const blockMap = new Map(plan.blockUpdates.map((u) => [u.blockId, u.linkedTaskId]));

      setTasks((prev) => {
        const existingIds = new Set(prev.map((t) => t.id));
        const cleared = prev.map((t) =>
          clearSet.has(t.id) ? { ...t, subtasks: [], localUpdatedAtMillis: Date.now() } : t,
        );
        const toAdd = plan.newTasks.filter((t) => !existingIds.has(t.id));
        return toAdd.length > 0 ? [...cleared, ...toAdd] : cleared;
      });
      if (journalMap.size > 0) {
        setJournalEntries((prev) =>
          prev.map((j) => {
            const nextTaskId = journalMap.get(j.id);
            return nextTaskId ? { ...j, taskId: nextTaskId, subtaskId: null } : j;
          }),
        );
      }
      if (blockMap.size > 0) {
        setBlocks((prev) =>
          prev.map((b) => {
            const nextTaskId = blockMap.get(b.id);
            return nextTaskId ? { ...b, linkedTaskId: nextTaskId, linkedSubtaskId: null } : b;
          }),
        );
      }
      applyRedirectsAndToast();
      isMigratingLegacySubtasksRef.current = false;
      return;
    }

    void commitLegacySubtaskMigrationBatch(uid, plan)
      .then(() => {
        legacyMigrationFailedSigRef.current = null;
        applyRedirectsAndToast();
      })
      .catch(() => {
        legacyMigrationFailedSigRef.current = sig;
      })
      .finally(() => {
        isMigratingLegacySubtasksRef.current = false;
      });
  }, [uid, isDataLoading, isLocalMode, tasks, journalEntries, blocks]);

  const resolvedActiveTaskJournal = useMemo(() => {
    if (!activeTaskJournalTarget) return null;
    if (activeTaskJournalTarget.subtaskId) {
      const migratedId = makeMigratedTaskId(
        activeTaskJournalTarget.taskId,
        activeTaskJournalTarget.subtaskId,
      );
      const migratedTask = tasks.find((t) => t.id === migratedId);
      if (migratedTask) {
        return {
          task: migratedTask,
          subtask: null,
          returnTab: activeTaskJournalTarget.returnTab,
          returnLabel: activeTaskJournalTarget.returnLabel,
          returnMilestone: activeTaskJournalTarget.returnMilestone ?? null,
          returnAimId: activeTaskJournalTarget.returnAimId ?? null,
        };
      }
    }
    const task = tasks.find((t) => t.id === activeTaskJournalTarget.taskId);
    if (!task) return null;
    const subtask = activeTaskJournalTarget.subtaskId
      ? (task.subtasks ?? []).find((s) => s.id === activeTaskJournalTarget.subtaskId) ?? null
      : null;
    return {
      task,
      subtask,
      returnTab: activeTaskJournalTarget.returnTab,
      returnLabel: activeTaskJournalTarget.returnLabel,
      returnMilestone: activeTaskJournalTarget.returnMilestone ?? null,
      returnAimId: activeTaskJournalTarget.returnAimId ?? null,
    };
  }, [activeTaskJournalTarget, tasks]);

  const handleOpenTaskJournal = useCallback(
    (
      task: TaskItem,
      subtask: SubtaskItem | null | undefined,
      originTab: CadenceTab,
      originLabel: string,
      originMilestone?: { aimId: string; milestoneId: string } | null,
      originAimId?: string | null,
    ) => {
      if (subtask?.id) {
        const migratedId = makeMigratedTaskId(task.id, subtask.id);
        if (latestDataRef.current.tasks.some((t) => t.id === migratedId)) {
          setActiveTaskJournalTarget({
            taskId: migratedId,
            subtaskId: null,
            returnTab: originTab,
            returnLabel: originLabel,
            returnMilestone: originMilestone ?? null,
            returnAimId: originAimId ?? null,
          });
          return;
        }
      }
      setActiveTaskJournalTarget({
        taskId: task.id,
        subtaskId: subtask?.id ?? null,
        returnTab: originTab,
        returnLabel: originLabel,
        returnMilestone: originMilestone ?? null,
        returnAimId: originAimId ?? null,
      });
    },
    [],
  );

  const handleOpenTaskJournalById = useCallback(
    (taskId: string, subtaskId?: string | null) => {
      if (subtaskId) {
        const migratedId = makeMigratedTaskId(taskId, subtaskId);
        if (latestDataRef.current.tasks.some((t) => t.id === migratedId)) {
          setActiveTaskJournalTarget({
            taskId: migratedId,
            subtaskId: null,
            returnTab: 'journal',
            returnLabel: 'Journal',
            returnMilestone: null,
          });
          return;
        }
      }
      setActiveTaskJournalTarget({
        taskId,
        subtaskId: subtaskId ?? null,
        returnTab: 'journal',
        returnLabel: 'Journal',
        returnMilestone: null,
      });
    },
    [],
  );

  async function handleQuickSyncFromHeader() {
    if (activeReviewSession) {
      setReviewError(null);
      return;
    }
    const targetUrl = preferences.wifiPhoneUrl.trim();
    if (!targetUrl || !hostBackendAvailable) {
      setWifiModalOpen(true);
      return;
    }
    setIsQuickSyncing(true);
    try {
      const res = await fetch('/api/v1/host/prepare-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          phoneUrl: targetUrl,
          pairingToken: hostStatus?.pairingToken ?? '',
          localPayload: buildCurrentSyncPayload(),
        }),
      });
      const ct = (res.headers.get('content-type') || '').toLowerCase();
      if (!ct.includes('application/json')) {
        setWifiModalOpen(true);
        return;
      }
      const data = (await res.json()) as {
        outcome?: 'synced' | 'review_required';
        session?: PendingSyncSessionDto;
        diffReport?: { autoMergedJournalCount?: number };
        payload?: SyncPayloadDto;
        error?: string;
      };
      if (!res.ok) {
        setToast({ message: data.error || 'Could not reach phone — opening Wi-Fi setup' });
        setWifiModalOpen(true);
        return;
      }
      if (data.payload) {
        await applyAuthoritativePayload(data.payload);
      }
      await refreshHostStatus();
      if (data.outcome === 'review_required' && data.session) {
        setReviewError(null);
        setActiveReviewSession(data.session);
      } else {
        const jc = data.diffReport?.autoMergedJournalCount ?? 0;
        setToast({
          message:
            jc > 0
              ? `Synced · ${jc} journal change${jc === 1 ? '' : 's'} merged automatically`
              : 'Desktop & Android are already in sync',
        });
      }
    } catch {
      setWifiModalOpen(true);
    } finally {
      setIsQuickSyncing(false);
    }
  }

  async function handleCommitMasterReview(
    sessionId: string,
    decisions: Record<string, SyncMasterChoice>,
  ) {
    setIsCommittingReview(true);
    setReviewError(null);
    try {
      const res = await fetch('/api/v1/host/commit-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          sessionId,
          decisions,
          phoneUrl: activeReviewSession?.phoneUrl || preferences.wifiPhoneUrl,
          pairingToken: hostStatus?.pairingToken ?? '',
        }),
      });
      const data = (await res.json()) as {
        payload?: SyncPayloadDto;
        summary?: string;
        warning?: string | null;
        error?: string;
      };
      if (!res.ok || !data.payload) {
        throw new Error(data.error || 'Failed saving master decisions.');
      }
      await applyAuthoritativePayload(data.payload);
      await refreshHostStatus();
      setActiveReviewSession(null);
      setToast({
        message: data.warning || `Synced cleanly (${data.summary ?? 'master applied'})`,
      });
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Failed committing sync choices.');
    } finally {
      setIsCommittingReview(false);
    }
  }

  async function handleDismissMasterReview() {
    setActiveReviewSession(null);
    setReviewError(null);
    try {
      await fetch('/api/v1/host/dismiss-sync', { method: 'POST' });
    } catch {
      // Ignore network errors on dismiss
    }
  }

  // =====================================
  // TASK OPERATIONS (Local or Cloud)
  // =====================================

  async function handleCreateTask(
    input: TaskPayloadInput,
    options?: { alsoCreateTimeBlock?: boolean },
  ) {
    if (!uid) return;
    const cleanSubs = cleanSubtasks(input.subtasks);
    const dueBlockNote = formatNotesForTimeBlock({
      notes: input.notes ?? '',
      subtasks: cleanSubs,
    });

    if (isLocalMode) {
      const now = Date.now();
      const newId = `task_${now}_${Math.random().toString(36).slice(2, 7)}`;
      const nextTask: TaskItem = {
        id: newId,
        userId: 'guest',
        title: input.title.trim().slice(0, CADENCE_LIMITS.TITLE_MAX),
        notes: (input.notes ?? '').trim().slice(0, CADENCE_LIMITS.NOTES_MAX),
        priority: input.priority,
        category: input.category.trim() || 'Personal',
        aimId: input.aimId ?? null,
        milestoneId: input.milestoneId ?? null,
        aimOnly: Boolean(input.aimOnly),
        manualActive: Boolean(input.manualActive),
        parentTaskId: input.parentTaskId ? input.parentTaskId.slice(0, 128) : null,
        sortOrder:
          typeof input.sortOrder === 'number' && Number.isFinite(input.sortOrder)
            ? Math.max(0, Math.min(1000000, Math.round(input.sortOrder)))
            : null,
        dueAtMillis: input.dueAtMillis ?? null,
        reminderEnabled: Boolean(input.reminderEnabled),
        dailyReminderEnabled: Boolean(input.dailyReminderEnabled),
        dailyReminderHour: input.dailyReminderHour ?? 9,
        dailyReminderMinute: input.dailyReminderMinute ?? 0,
        dailyReminderRandomEnabled: Boolean(input.dailyReminderRandomEnabled),
        dailyReminderRandomCount: Math.max(
          1,
          Math.min(6, Math.round(input.dailyReminderRandomCount ?? 2)),
        ),
        dailyReminderRandomStartHour: Math.max(
          0,
          Math.min(23, Math.round(input.dailyReminderRandomStartHour ?? 9)),
        ),
        dailyReminderRandomEndHour: Math.max(
          Math.max(0, Math.min(23, Math.round(input.dailyReminderRandomStartHour ?? 9))),
          Math.min(23, Math.round(input.dailyReminderRandomEndHour ?? 21)),
        ),
        taskType: input.taskType === 'GENERAL' ? 'GENERAL' : 'STANDARD',
        priorityBySubtasks: Boolean(input.priorityBySubtasks),
        dailyLogs: cleanDailyLogs(input.dailyLogs),
        completed: false,
        completedAtMillis: null,
        subtasks: cleanSubs,
        createdAt: null,
        updatedAt: null,
        localCreatedAtMillis: now,
        localUpdatedAtMillis: now,
      };
      setTasks((prev) => [nextTask, ...prev]);

      if (options?.alsoCreateTimeBlock) {
        const slot = findFirstAvailableSlot(
          todayKey,
          preferences.timeBlockDefaultStartMinute,
          Math.max(5, Math.min(2880, preferences.timeBlockSlotMinutes)),
          latestDataRef.current.blocks,
          preferences.timeBlockDayStartMinute,
          preferences.timeBlockDayEndMinute,
        );
        if (slot) {
          const blockId = `blk_${now}_${Math.random().toString(36).slice(2, 7)}`;
          const newBlock: TimeBlockItem = {
            id: blockId,
            userId: 'guest',
            title: nextTask.title,
            notes: dueBlockNote,
            dayKey: todayKey,
            startMinuteOfDay: slot.startMinute,
            durationMinutes: slot.durationMinutes,
            priority: resolveEffectiveTaskPriority(nextTask),
            category: nextTask.category,
            linkedTaskId: newId,
            linkedSubtaskId: null,
            aimId: nextTask.aimId ?? null,
            completed: false,
            createdAt: null,
            updatedAt: null,
            localCreatedAtMillis: now,
            localUpdatedAtMillis: now,
          };
          setBlocks((prev) => [...prev, newBlock]);
        } else {
          setToast({ message: 'Task saved, but today has no open non-overlapping slot' });
        }
      } else if (nextTask.taskType === 'GENERAL' && activeTab !== 'journal') {
        setToast({ message: 'Saved Daily task to Journal' });
      }
      return;
    }

    try {
      const taskId = await createCadenceTask(uid, { ...input, subtasks: cleanSubs });
      if (options?.alsoCreateTimeBlock) {
        const slot = findFirstAvailableSlot(
          todayKey,
          preferences.timeBlockDefaultStartMinute,
          Math.max(5, Math.min(2880, preferences.timeBlockSlotMinutes)),
          latestDataRef.current.blocks,
          preferences.timeBlockDayStartMinute,
          preferences.timeBlockDayEndMinute,
        );
        if (slot) {
          await createTimeBlock(uid, {
            title: input.title,
            notes: dueBlockNote,
            dayKey: todayKey,
            startMinuteOfDay: slot.startMinute,
            durationMinutes: slot.durationMinutes,
            priority: resolveEffectiveTaskPriority({
              priority: input.priority,
              taskType: input.taskType,
              priorityBySubtasks: input.priorityBySubtasks,
              subtasks: cleanSubs,
            }),
            category: input.category,
            linkedTaskId: taskId,
            aimId: input.aimId ?? null,
          });
        } else {
          setToast({ message: 'Task saved, but today has no open non-overlapping slot' });
        }
      } else if (input.taskType === 'GENERAL' && activeTab !== 'journal') {
        setToast({ message: 'Saved Daily task to Journal' });
      }
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async function handleQuickCreateTaskForDay(title: string, dayKey: string) {
    const cleanTitle = title.trim();
    if (!cleanTitle) return;
    const dueAtMillis = combineDateTimeDefaultEndOfDay(dayKey, '') ?? Date.now();
    await handleCreateTask({
      title: cleanTitle,
      notes: '',
      priority: 'MEDIUM',
      category: 'Personal',
      dueAtMillis,
      reminderEnabled: false,
      dailyReminderEnabled: false,
      taskType: 'STANDARD',
      subtasks: [],
    });
    setToast({ message: `Added "${cleanTitle}" for ${dayKey}` });
  }

  async function handleRestoreArchivedTask(archived: WeeklyArchivedTask) {
    await handleCreateTask({
      title: archived.title,
      notes: archived.notes ?? '',
      priority: archived.priority,
      category: archived.category || 'Personal',
      aimId: archived.aimId ?? null,
      dueAtMillis: null,
      reminderEnabled: false,
      dailyReminderEnabled: false,
      taskType: 'STANDARD',
      subtasks: archived.subtasks ?? [],
    });
    setToast({ message: `Restored "${archived.title}" to Tasks` });
  }

  async function handleDeleteWeeklySnapshot(snapshotId: string) {
    if (!workspaceScopeKey) return;
    setWeeklySnapshots((prev) => {
      const next = prev.filter((s) => s.id !== snapshotId);
      saveWeeklySnapshots(workspaceScopeKey, next);
      return next;
    });
    if (!isLocalMode && user) {
      try {
        await deleteWeeklySnapshot(user.uid, snapshotId);
      } catch (err) {
        setFatalError(err instanceof Error ? err : new Error(String(err)));
      }
    }
    setToast({ message: 'Removed archived week' });
  }

  async function handleToggleTask(task: TaskItem, dayKey?: string) {
    if (!uid) return;
    const freshTask = latestDataRef.current.tasks.find((t) => t.id === task.id) ?? task;
    const targetDay = dayKey ?? todayKey;

    if (isGeneralTask(freshTask)) {
      const doneToday = isTaskCompletedForDay(freshTask, targetDay);
      if (!doneToday) {
        const treeProgress = getTaskTreeProgress(
          freshTask,
          buildChildrenMap(latestDataRef.current.tasks),
        );
        if (treeProgress.hasIncompleteChildren) {
          setToast({
            message: `Complete all nested subtasks first (${treeProgress.directDone}/${treeProgress.directTotal} done) before clearing "${freshTask.title}"`,
          });
          return;
        }
        if (hasIncompleteSubtasksForDay(freshTask, targetDay)) {
          const { done, total } = getSubtaskProgressForDay(freshTask, targetDay);
          setToast({
            message: `Complete all subtasks first (${done}/${total} done) before clearing "${freshTask.title}"`,
          });
          return;
        }
      }
      const existingLog = getDailyLogForDay(freshTask, targetDay);
      const nextCompleted = !doneToday;
      const nextLogs = upsertDailyLogEntry(freshTask.dailyLogs, {
        dayKey: targetDay,
        note: existingLog?.note ?? '',
        completed: nextCompleted,
        completedSubtaskIds: existingLog?.completedSubtaskIds ?? [],
        completedChildKeys: existingLog?.completedChildKeys ?? [],
        updatedAtMillis: Date.now(),
      });
      if (isLocalMode) {
        const now = Date.now();
        setTasks((prev) =>
          prev.map((t) =>
            t.id === freshTask.id
              ? { ...t, completed: false, dailyLogs: nextLogs, localUpdatedAtMillis: now }
              : t,
          ),
        );
        if (nextCompleted) setToast({ message: `Completed "${freshTask.title}" for ${targetDay}` });
        return;
      }
      try {
        await updateCadenceTaskDailyLogs(uid, freshTask.id, nextLogs);
        if (nextCompleted) setToast({ message: `Completed "${freshTask.title}" for ${targetDay}` });
      } catch (err) {
        setFatalError(err instanceof Error ? err : new Error(String(err)));
      }
      return;
    }

    if (!freshTask.completed) {
      const treeProgress = getTaskTreeProgress(
        freshTask,
        buildChildrenMap(latestDataRef.current.tasks),
      );
      if (treeProgress.hasIncompleteChildren) {
        setToast({
          message: `Complete all nested subtasks first (${treeProgress.directDone}/${treeProgress.directTotal} done) before clearing "${freshTask.title}"`,
        });
        return;
      }
      if (hasIncompleteSubtasks(freshTask)) {
        const { done, total } = getSubtaskProgress(freshTask);
        setToast({
          message: `Complete all subtasks first (${done}/${total} done) before clearing "${freshTask.title}"`,
        });
        return;
      }
    }

    if (isLocalMode) {
      const now = Date.now();
      const nextCompleted = !freshTask.completed;
      setTasks((prev) =>
        prev.map((t) =>
          t.id === freshTask.id
            ? {
                ...t,
                completed: nextCompleted,
                completedAtMillis: nextCompleted ? now : null,
                localUpdatedAtMillis: now,
              }
            : t,
        ),
      );
      if (nextCompleted) setToast({ message: `Completed "${freshTask.title}"` });
      return;
    }

    try {
      await toggleCadenceTaskCompleted(uid, freshTask);
      if (!freshTask.completed) {
        setToast({ message: `Completed "${freshTask.title}"` });
      }
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async function handleUpdateTask(
    taskId: string,
    input: TaskPayloadInput & { completed: boolean; completedAtMillis?: number | null },
  ) {
    if (!uid) return;
    const isGeneral = input.taskType === 'GENERAL';
    if (isLocalMode) {
      const now = Date.now();
      setTasks((prev) =>
        prev.map((t) =>
          t.id === taskId
            ? {
                ...t,
                title: input.title.trim().slice(0, CADENCE_LIMITS.TITLE_MAX),
                notes: (input.notes ?? '').trim().slice(0, CADENCE_LIMITS.NOTES_MAX),
                priority: input.priority,
                category: input.category.trim() || 'Personal',
                aimId: input.aimId ?? null,
                milestoneId:
                  input.milestoneId !== undefined ? input.milestoneId : (t.milestoneId ?? null),
                aimOnly: input.aimOnly !== undefined ? Boolean(input.aimOnly) : Boolean(t.aimOnly),
                manualActive:
                  input.manualActive !== undefined
                    ? Boolean(input.manualActive)
                    : Boolean(t.manualActive),
                parentTaskId:
                  input.parentTaskId !== undefined
                    ? input.parentTaskId
                    : (t.parentTaskId ?? null),
                dueAtMillis: input.dueAtMillis ?? null,
                reminderEnabled: Boolean(input.reminderEnabled),
                dailyReminderEnabled: Boolean(input.dailyReminderEnabled),
                dailyReminderHour: input.dailyReminderHour ?? 9,
                dailyReminderMinute: input.dailyReminderMinute ?? 0,
                dailyReminderRandomEnabled: Boolean(input.dailyReminderRandomEnabled),
                dailyReminderRandomCount: Math.max(
                  1,
                  Math.min(6, Math.round(input.dailyReminderRandomCount ?? 2)),
                ),
                dailyReminderRandomStartHour: Math.max(
                  0,
                  Math.min(23, Math.round(input.dailyReminderRandomStartHour ?? 9)),
                ),
                dailyReminderRandomEndHour: Math.max(
                  Math.max(0, Math.min(23, Math.round(input.dailyReminderRandomStartHour ?? 9))),
                  Math.min(23, Math.round(input.dailyReminderRandomEndHour ?? 21)),
                ),
                taskType: isGeneral ? 'GENERAL' : 'STANDARD',
                priorityBySubtasks: Boolean(input.priorityBySubtasks),
                dailyLogs: cleanDailyLogs(input.dailyLogs),
                subtasks: cleanSubtasks(input.subtasks),
                completed: isGeneral ? false : Boolean(input.completed),
                completedAtMillis: isGeneral
                  ? null
                  : input.completed
                    ? (input.completedAtMillis ?? now)
                    : null,
                localUpdatedAtMillis: now,
              }
            : t,
        ),
      );
      return;
    }

    try {
      await updateCadenceTask(uid, taskId, {
        ...input,
        completed: isGeneral ? false : input.completed,
        completedAtMillis: isGeneral ? null : input.completedAtMillis,
      });
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async function handleUpdateSubtasksList(
    task: TaskItem,
    nextSubtasks: SubtaskItem[],
    options?: { reopenParent?: boolean; dailyLogs?: DailyTaskLogEntry[] },
  ) {
    if (!uid) return;
    const cleaned = cleanSubtasks(nextSubtasks);
    const cleanedLogs =
      options?.dailyLogs !== undefined ? cleanDailyLogs(options.dailyLogs) : undefined;
    const shouldReopen =
      !isGeneralTask(task) && Boolean(options?.reopenParent && task.completed);
    if (isLocalMode) {
      const now = Date.now();
      setTasks((prev) =>
        prev.map((t) =>
          t.id === task.id
            ? {
                ...t,
                subtasks: cleaned,
                ...(cleanedLogs !== undefined ? { dailyLogs: cleanedLogs } : {}),
                ...(shouldReopen ? { completed: false, completedAtMillis: null } : {}),
                localUpdatedAtMillis: now,
              }
            : t,
        ),
      );
      return;
    }
    try {
      await updateCadenceTaskSubtasks(uid, task.id, cleaned, cleanedLogs);
      if (shouldReopen) {
        await updateCadenceTask(uid, task.id, {
          title: task.title,
          notes: task.notes,
          priority: task.priority,
          category: task.category,
          aimId: task.aimId ?? null,
          milestoneId: task.milestoneId ?? null,
          aimOnly: Boolean(task.aimOnly),
          manualActive: Boolean(task.manualActive),
          parentTaskId: task.parentTaskId ?? null,
          dueAtMillis: task.dueAtMillis ?? null,
          reminderEnabled: task.reminderEnabled,
          dailyReminderEnabled: task.dailyReminderEnabled,
          dailyReminderHour: task.dailyReminderHour,
          dailyReminderMinute: task.dailyReminderMinute,
          dailyReminderRandomEnabled: task.dailyReminderRandomEnabled,
          dailyReminderRandomCount: task.dailyReminderRandomCount,
          dailyReminderRandomStartHour: task.dailyReminderRandomStartHour,
          dailyReminderRandomEndHour: task.dailyReminderRandomEndHour,
          taskType: task.taskType ?? 'STANDARD',
          priorityBySubtasks: Boolean(task.priorityBySubtasks),
          dailyLogs: cleanedLogs ?? task.dailyLogs ?? [],
          subtasks: cleaned,
          completed: false,
          completedAtMillis: null,
        });
      }
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async function handleSaveDailyLogNote(task: TaskItem, dayKey: string, note: string) {
    if (!uid) return;
    const freshTask = latestDataRef.current.tasks.find((t) => t.id === task.id) ?? task;
    const existingLog = getDailyLogForDay(freshTask, dayKey);
    const trimmed = note.trim().slice(0, CADENCE_LIMITS.DAILY_LOG_NOTE_MAX);
    const nextLogs = upsertDailyLogEntry(freshTask.dailyLogs, {
      dayKey,
      note: trimmed,
      completed: Boolean(existingLog?.completed),
      completedSubtaskIds: existingLog?.completedSubtaskIds ?? [],
      completedChildKeys: existingLog?.completedChildKeys ?? [],
      updatedAtMillis: Date.now(),
    });
    if (isLocalMode) {
      const now = Date.now();
      setTasks((prev) =>
        prev.map((t) =>
          t.id === freshTask.id
            ? { ...t, dailyLogs: nextLogs, localUpdatedAtMillis: now }
            : t,
        ),
      );
      setToast({ message: 'Daily progress note saved' });
      return;
    }
    try {
      await updateCadenceTaskDailyLogs(uid, freshTask.id, nextLogs);
      setToast({ message: 'Daily progress note saved' });
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async function handleToggleSubtask(task: TaskItem, subtaskId: string, dayKey?: string) {
    const freshTask = latestDataRef.current.tasks.find((t) => t.id === task.id) ?? task;
    const targetDay = dayKey ?? todayKey;

    if (isGeneralTask(freshTask)) {
      const existingLog = getDailyLogForDay(freshTask, targetDay);
      const completedIds = new Set(existingLog?.completedSubtaskIds ?? []);
      const wasDone = completedIds.has(subtaskId);
      if (wasDone) {
        completedIds.delete(subtaskId);
      } else {
        completedIds.add(subtaskId);
      }
      const nextLogs = upsertDailyLogEntry(freshTask.dailyLogs, {
        dayKey: targetDay,
        note: existingLog?.note ?? '',
        completed: wasDone ? false : Boolean(existingLog?.completed),
        completedSubtaskIds: Array.from(completedIds),
        completedChildKeys: existingLog?.completedChildKeys ?? [],
        updatedAtMillis: Date.now(),
      });
      await handleUpdateSubtasksList(freshTask, freshTask.subtasks ?? [], {
        dailyLogs: nextLogs,
      });
      return;
    }

    let reopened = false;
    const next = (freshTask.subtasks ?? []).map((s) => {
      if (s.id !== subtaskId) return s;
      const nextCompleted = !s.completed;
      if (!nextCompleted && freshTask.completed) reopened = true;
      return {
        ...s,
        completed: nextCompleted,
        completedAtMillis: nextCompleted ? Date.now() : null,
      };
    });
    await handleUpdateSubtasksList(freshTask, next, { reopenParent: reopened });
  }

  async function handleToggleSubtaskChild(
    task: TaskItem,
    subtaskId: string,
    childId: string,
    dayKey?: string,
  ) {
    const freshTask = latestDataRef.current.tasks.find((t) => t.id === task.id) ?? task;
    const targetDay = dayKey ?? todayKey;

    if (isGeneralTask(freshTask)) {
      const existingLog = getDailyLogForDay(freshTask, targetDay);
      const childKey = makeSubtaskChildKey(subtaskId, childId);
      const childKeys = new Set(existingLog?.completedChildKeys ?? []);
      const subIds = new Set(existingLog?.completedSubtaskIds ?? []);
      const wasDone = childKeys.has(childKey);
      if (wasDone) {
        childKeys.delete(childKey);
        subIds.delete(subtaskId);
      } else {
        childKeys.add(childKey);
      }
      const nextLogs = upsertDailyLogEntry(freshTask.dailyLogs, {
        dayKey: targetDay,
        note: existingLog?.note ?? '',
        completed: wasDone ? false : Boolean(existingLog?.completed),
        completedSubtaskIds: Array.from(subIds),
        completedChildKeys: Array.from(childKeys),
        updatedAtMillis: Date.now(),
      });
      await handleUpdateSubtasksList(freshTask, freshTask.subtasks ?? [], {
        dailyLogs: nextLogs,
      });
      return;
    }

    let reopened = false;
    const now = Date.now();
    const next = (freshTask.subtasks ?? []).map((s) => {
      if (s.id !== subtaskId) return s;
      let uncheckedChild = false;
      const nextChildren = (s.children ?? []).map((ch) => {
        if (ch.id !== childId) return ch;
        const nextCompleted = !ch.completed;
        if (!nextCompleted) uncheckedChild = true;
        return {
          ...ch,
          completed: nextCompleted,
          completedAtMillis: nextCompleted ? now : null,
        };
      });
      if (uncheckedChild && freshTask.completed) reopened = true;
      return {
        ...s,
        children: nextChildren,
        ...(uncheckedChild && s.completed ? { completed: false, completedAtMillis: null } : {}),
      };
    });
    await handleUpdateSubtasksList(freshTask, next, { reopenParent: reopened });
  }

  async function handleAddSubtask(task: TaskItem, title: string) {
    const freshTask = latestDataRef.current.tasks.find((t) => t.id === task.id) ?? task;
    const existing = freshTask.subtasks ?? [];
    if (existing.length >= CADENCE_LIMITS.SUBTASKS_MAX) return;
    const inherited = createInheritedSubtask(freshTask, title);
    if (!inherited.title) return;
    await handleUpdateSubtasksList(freshTask, [...existing, inherited]);
  }

  async function handleUpdateSubtask(task: TaskItem, updatedSubtask: SubtaskItem) {
    const freshTask = latestDataRef.current.tasks.find((t) => t.id === task.id) ?? task;
    const next = (freshTask.subtasks ?? []).map((s) =>
      s.id === updatedSubtask.id ? updatedSubtask : s,
    );
    const shouldReopen = !isGeneralTask(freshTask) && !updatedSubtask.completed && freshTask.completed;
    await handleUpdateSubtasksList(freshTask, next, { reopenParent: shouldReopen });
  }

  async function handleDeleteSubtask(task: TaskItem, subtaskId: string) {
    const freshTask = latestDataRef.current.tasks.find((t) => t.id === task.id) ?? task;
    const next = (freshTask.subtasks ?? []).filter((s) => s.id !== subtaskId);
    await handleUpdateSubtasksList(freshTask, next);

    // Clear linkedSubtaskId on any scheduled time blocks pointing to this deleted subtask
    const linkedBlocks = latestDataRef.current.blocks.filter(
      (b) => b.linkedTaskId === freshTask.id && b.linkedSubtaskId === subtaskId,
    );
    for (const blk of linkedBlocks) {
      await handleUpdateBlock(blk.id, {
        title: blk.title,
        notes: blk.notes,
        dayKey: blk.dayKey,
        startMinuteOfDay: blk.startMinuteOfDay,
        durationMinutes: blk.durationMinutes,
        priority: blk.priority,
        category: blk.category,
        linkedTaskId: blk.linkedTaskId ?? null,
        linkedSubtaskId: null,
        aimId: blk.aimId ?? null,
        completed: blk.completed,
      });
    }
  }

  async function handleDeleteSubtaskChild(task: TaskItem, subtaskId: string, childId: string) {
    const freshTask = latestDataRef.current.tasks.find((t) => t.id === task.id) ?? task;
    const next = (freshTask.subtasks ?? []).map((s) =>
      s.id === subtaskId
        ? { ...s, children: (s.children ?? []).filter((ch) => ch.id !== childId) }
        : s,
    );
    await handleUpdateSubtasksList(freshTask, next);
  }

  async function handleMoveOverdueSubtaskToActive(
    task: TaskItem,
    subtask: SubtaskItem,
    newDueAtMillis: number,
  ) {
    const updated: SubtaskItem = {
      ...subtask,
      dueAtMillis: newDueAtMillis,
      completed: false,
      completedAtMillis: null,
    };
    await handleUpdateSubtask(task, updated);
    setToast({ message: `Moved "${subtask.title}" to Active` });
  }

  async function handleReorderSubtasks(task: TaskItem, fromIndex: number, toIndex: number) {
    const freshTask = latestDataRef.current.tasks.find((t) => t.id === task.id) ?? task;
    const next = reorderListItems(freshTask.subtasks ?? [], fromIndex, toIndex);
    await handleUpdateSubtasksList(freshTask, next);
  }

  async function handleDeleteTask(task: TaskItem) {
    if (!uid) return;
    const curTasks = latestDataRef.current.tasks;
    const descendantIds = collectDescendantIds(task.id, buildChildrenMap(curTasks));
    const allIds = [task.id, ...descendantIds];
    const idSet = new Set(allIds);
    const now = Date.now();
    setTombstones((prev) => {
      const nextDeleted = { ...prev.deletedTasks };
      for (const id of allIds) nextDeleted[id] = now;
      return { ...prev, deletedTasks: nextDeleted };
    });

    setActiveTaskJournalTarget((prev) => {
      if (!prev || !idSet.has(prev.taskId)) return prev;
      if (task.parentTaskId && !idSet.has(task.parentTaskId)) {
        return { ...prev, taskId: task.parentTaskId, subtaskId: null };
      }
      return null;
    });

    const deletedTasksSnapshot = curTasks.filter((t) => idSet.has(t.id));
    const suffix =
      descendantIds.length > 0
        ? ` and ${descendantIds.length} nested ${descendantIds.length === 1 ? 'subtask' : 'subtasks'}`
        : '';

    if (isLocalMode) {
      setTasks((prev) => prev.filter((t) => !idSet.has(t.id)));
      setToast({
        message: `Deleted "${task.title}"${suffix}`,
        undoTask: task,
        undoTasks: deletedTasksSnapshot,
      });
      return;
    }

    try {
      if (allIds.length > 1) {
        await deleteCadenceTasksBatch(uid, allIds);
      } else {
        await deleteCadenceTask(uid, task.id);
      }
      setToast({
        message: `Deleted "${task.title}"${suffix}`,
        undoTask: task,
        undoTasks: deletedTasksSnapshot,
      });
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async function handleMoveOverdueTaskToActive(task: TaskItem, newDueAtMillis: number) {
    await handleUpdateTask(task.id, {
      title: task.title,
      notes: task.notes,
      priority: task.priority,
      category: task.category,
      aimId: task.aimId ?? null,
      milestoneId: task.milestoneId ?? null,
      aimOnly: Boolean(task.aimOnly),
      manualActive: false,
      parentTaskId: task.parentTaskId ?? null,
      dueAtMillis: newDueAtMillis,
      reminderEnabled: task.reminderEnabled,
      dailyReminderEnabled: task.dailyReminderEnabled,
      dailyReminderHour: task.dailyReminderHour,
      dailyReminderMinute: task.dailyReminderMinute,
      dailyReminderRandomEnabled: task.dailyReminderRandomEnabled,
      dailyReminderRandomCount: task.dailyReminderRandomCount,
      dailyReminderRandomStartHour: task.dailyReminderRandomStartHour,
      dailyReminderRandomEndHour: task.dailyReminderRandomEndHour,
      taskType: task.taskType ?? 'STANDARD',
      priorityBySubtasks: Boolean(task.priorityBySubtasks),
      dailyLogs: task.dailyLogs ?? [],
      subtasks: task.subtasks ?? [],
      completed: false,
      completedAtMillis: null,
    });
    setToast({ message: `Moved "${task.title}" to Active` });
  }

  async function handleUndoDelete() {
    if (!uid || !toast) return;

    if (toast.undoLedgerEntry) {
      const target = toast.undoLedgerEntry;
      setToast(null);
      setTombstones((prev) => {
        const nextDeleted = { ...(prev.deletedLedgerIds ?? {}) };
        delete nextDeleted[target.id];
        return { ...prev, deletedLedgerIds: nextDeleted };
      });
      if (isLocalMode) {
        const now = Date.now();
        setLedgerEntries((prev) => [{ ...target, localUpdatedAtMillis: now }, ...prev]);
        return;
      }
      try {
        await restoreLedgerEntry(uid, target);
      } catch (err) {
        setFatalError(err instanceof Error ? err : new Error(String(err)));
      }
      return;
    }

    const targets =
      toast.undoTasks && toast.undoTasks.length > 0
        ? toast.undoTasks
        : toast.undoTask
          ? [toast.undoTask]
          : [];
    if (targets.length === 0) return;
    setToast(null);
    setTombstones((prev) => {
      const nextDeleted = { ...prev.deletedTasks };
      for (const item of targets) delete nextDeleted[item.id];
      return { ...prev, deletedTasks: nextDeleted };
    });

    if (isLocalMode) {
      const now = Date.now();
      const restoredIds = new Set(targets.map((item) => item.id));
      const restored = targets.map((item) => ({ ...item, localUpdatedAtMillis: now }));
      setTasks((prev) => [...restored, ...prev.filter((t) => !restoredIds.has(t.id))]);
      return;
    }

    try {
      await Promise.all(targets.map((item) => restoreCadenceTask(uid, item)));
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  // =====================================
  // TIME BLOCK OPERATIONS
  // =====================================

  async function handleCreateBlock(input: TimeBlockInput) {
    if (!uid) return;
    const conflict = findOverlappingTimeBlock(
      input.dayKey,
      Math.max(0, Math.min(1439, Math.round(input.startMinuteOfDay))),
      Math.max(5, Math.min(2880, Math.round(input.durationMinutes))),
      latestDataRef.current.blocks,
    );
    if (conflict) {
      setToast({
        message: `Time overlap with "${conflict.title}" (${formatRange(
          conflict.startMinuteOfDay,
          conflict.durationMinutes,
        )})`,
      });
      return;
    }

    if (isLocalMode) {
      const now = Date.now();
      const blockId = `blk_${now}_${Math.random().toString(36).slice(2, 7)}`;
      const item: TimeBlockItem = {
        id: blockId,
        userId: 'guest',
        title: input.title.trim().slice(0, CADENCE_LIMITS.TITLE_MAX),
        notes: (input.notes ?? '').trim().slice(0, CADENCE_LIMITS.NOTES_MAX),
        dayKey: input.dayKey,
        startMinuteOfDay: Math.max(0, Math.min(1439, Math.round(input.startMinuteOfDay))),
        durationMinutes: Math.max(5, Math.min(2880, Math.round(input.durationMinutes))),
        priority: input.priority,
        category: input.category.trim() || 'Work',
        linkedTaskId: input.linkedTaskId ?? null,
        linkedSubtaskId: input.linkedTaskId ? (input.linkedSubtaskId ?? null) : null,
        aimId: input.aimId ?? null,
        completed: false,
        createdAt: null,
        updatedAt: null,
        localCreatedAtMillis: now,
        localUpdatedAtMillis: now,
      };
      setBlocks((prev) => [...prev, item]);
      return;
    }

    try {
      await createTimeBlock(uid, input);
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async function handleUpdateBlock(
    blockId: string,
    input: TimeBlockInput & { completed: boolean },
  ) {
    if (!uid) return;
    const conflict = findOverlappingTimeBlock(
      input.dayKey,
      Math.max(0, Math.min(1439, Math.round(input.startMinuteOfDay))),
      Math.max(5, Math.min(2880, Math.round(input.durationMinutes))),
      latestDataRef.current.blocks,
      blockId,
    );
    if (conflict) {
      setToast({
        message: `Time overlap with "${conflict.title}" (${formatRange(
          conflict.startMinuteOfDay,
          conflict.durationMinutes,
        )})`,
      });
      return;
    }

    if (isLocalMode) {
      const now = Date.now();
      setBlocks((prev) =>
        prev.map((b) =>
          b.id === blockId
            ? {
                ...b,
                title: input.title.trim().slice(0, CADENCE_LIMITS.TITLE_MAX),
                notes: (input.notes ?? '').trim().slice(0, CADENCE_LIMITS.NOTES_MAX),
                dayKey: input.dayKey,
                startMinuteOfDay: Math.max(0, Math.min(1439, Math.round(input.startMinuteOfDay))),
                durationMinutes: Math.max(5, Math.min(2880, Math.round(input.durationMinutes))),
                priority: input.priority,
                category: input.category.trim() || 'Work',
                linkedTaskId: input.linkedTaskId ?? null,
                linkedSubtaskId: input.linkedTaskId ? (input.linkedSubtaskId ?? null) : null,
                aimId: input.aimId ?? null,
                completed: Boolean(input.completed),
                localUpdatedAtMillis: now,
              }
            : b,
        ),
      );
      return;
    }

    try {
      await updateTimeBlock(uid, blockId, input);
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async function handleToggleBlockCompleted(block: TimeBlockItem) {
    if (!uid) return;
    if (!block.completed && block.linkedTaskId) {
      const linkedTask = latestDataRef.current.tasks.find((t) => t.id === block.linkedTaskId);
      if (linkedTask) {
        const treeProgress = getTaskTreeProgress(
          linkedTask,
          buildChildrenMap(latestDataRef.current.tasks),
        );
        if (treeProgress.hasIncompleteChildren) {
          setToast({
            message: `Complete all nested subtasks first (${treeProgress.directDone}/${treeProgress.directTotal} done) before clearing "${block.title}"`,
          });
          return;
        }
        if (hasIncompleteSubtasksForDay(linkedTask, block.dayKey)) {
          const { done, total } = getSubtaskProgressForDay(linkedTask, block.dayKey);
          setToast({
            message: `Complete all subtasks first (${done}/${total} done) before clearing "${block.title}"`,
          });
          return;
        }
      }
    }

    if (isLocalMode) {
      const now = Date.now();
      setBlocks((prev) =>
        prev.map((b) =>
          b.id === block.id
            ? { ...b, completed: !b.completed, localUpdatedAtMillis: now }
            : b,
        ),
      );
      return;
    }

    try {
      await toggleTimeBlockCompleted(uid, block);
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async function handleDeleteBlock(block: TimeBlockItem) {
    if (!uid) return;
    const now = Date.now();
    setTombstones((prev) => ({
      ...prev,
      deletedBlocks: { ...prev.deletedBlocks, [block.id]: now },
    }));

    if (isLocalMode) {
      setBlocks((prev) => prev.filter((b) => b.id !== block.id));
      setToast({ message: `Removed block "${block.title}"` });
      return;
    }

    try {
      await deleteTimeBlock(uid, block.id);
      setToast({ message: `Removed block "${block.title}"` });
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  // =====================================
  // JOURNAL OPERATIONS
  // =====================================

  function rememberCustomMood(mood: JournalMood, rawCustomMood?: string | null) {
    if (mood !== 'OTHER') return;
    const clean = normalizeCustomMoodLabel(rawCustomMood ?? '');
    if (!clean) return;
    const existing = preferences.customMoods ?? [];
    if (existing.some((m) => m.toLowerCase() === clean.toLowerCase())) return;
    const next = [...existing, clean].slice(-CADENCE_LIMITS.CUSTOM_MOODS_MAX);
    handleUpdatePreferences({ customMoods: next });
  }

  async function handleCreateJournalEntry(input: JournalEntryInput) {
    if (!uid) return;
    const cleanCustomMood =
      input.mood === 'OTHER' && input.customMood
        ? normalizeCustomMoodLabel(input.customMood) || null
        : null;
    if (isLocalMode) {
      const now = Date.now();
      const entryId = `jrn_${now}_${Math.random().toString(36).slice(2, 7)}`;
      const entry: JournalEntryItem = {
        id: entryId,
        userId: 'guest',
        dayKey: input.dayKey,
        title: input.title.trim().slice(0, CADENCE_LIMITS.TITLE_MAX),
        content: input.content.trim().slice(0, CADENCE_LIMITS.JOURNAL_CONTENT_MAX),
        mood: input.mood,
        customMood: cleanCustomMood,
        energyLevel: Math.max(1, Math.min(5, Math.round(input.energyLevel))),
        gratitude: input.gratitude.trim().slice(0, CADENCE_LIMITS.GRATITUDE_MAX),
        promptQuestion: input.promptQuestion.trim().slice(0, CADENCE_LIMITS.PROMPT_Q_MAX),
        promptAnswer: input.promptAnswer.trim().slice(0, CADENCE_LIMITS.PROMPT_A_MAX),
        tags: input.tags,
        pinned: Boolean(input.pinned),
        aimId: input.aimId ?? null,
        milestoneId: input.milestoneId ?? null,
        taskId: input.taskId ?? null,
        subtaskId: input.subtaskId ?? null,
        progressPercent:
          typeof input.progressPercent === 'number'
            ? Math.max(0, Math.min(100, Math.round(input.progressPercent)))
            : null,
        createdAt: null,
        updatedAt: null,
        localCreatedAtMillis: now,
        localUpdatedAtMillis: now,
      };
      setJournalEntries((prev) => [entry, ...prev]);
      rememberCustomMood(input.mood, cleanCustomMood);
      setToast({ message: 'Journal reflection saved' });
      return;
    }

    try {
      await createJournalEntry(uid, { ...input, customMood: cleanCustomMood });
      rememberCustomMood(input.mood, cleanCustomMood);
      setToast({ message: 'Journal reflection saved' });
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async function handleUpdateJournalEntry(entryId: string, input: JournalEntryInput) {
    if (!uid) return;
    const cleanCustomMood =
      input.mood === 'OTHER' && input.customMood
        ? normalizeCustomMoodLabel(input.customMood) || null
        : null;
    if (isLocalMode) {
      const now = Date.now();
      setJournalEntries((prev) =>
        prev.map((j) =>
          j.id === entryId
            ? {
                ...j,
                dayKey: input.dayKey,
                title: input.title.trim().slice(0, CADENCE_LIMITS.TITLE_MAX),
                content: input.content.trim().slice(0, CADENCE_LIMITS.JOURNAL_CONTENT_MAX),
                mood: input.mood,
                customMood: cleanCustomMood,
                energyLevel: Math.max(1, Math.min(5, Math.round(input.energyLevel))),
                gratitude: input.gratitude.trim().slice(0, CADENCE_LIMITS.GRATITUDE_MAX),
                promptQuestion: input.promptQuestion.trim().slice(0, CADENCE_LIMITS.PROMPT_Q_MAX),
                promptAnswer: input.promptAnswer.trim().slice(0, CADENCE_LIMITS.PROMPT_A_MAX),
                tags: input.tags,
                pinned: Boolean(input.pinned),
                aimId: input.aimId !== undefined ? input.aimId : (j.aimId ?? null),
                milestoneId:
                  input.milestoneId !== undefined ? input.milestoneId : (j.milestoneId ?? null),
                taskId: input.taskId !== undefined ? input.taskId : (j.taskId ?? null),
                subtaskId: input.subtaskId !== undefined ? input.subtaskId : (j.subtaskId ?? null),
                progressPercent:
                  input.progressPercent !== undefined
                    ? typeof input.progressPercent === 'number'
                      ? Math.max(0, Math.min(100, Math.round(input.progressPercent)))
                      : null
                    : (j.progressPercent ?? null),
                localUpdatedAtMillis: now,
              }
            : j,
        ),
      );
      rememberCustomMood(input.mood, cleanCustomMood);
      return;
    }

    try {
      await updateJournalEntry(uid, entryId, { ...input, customMood: cleanCustomMood });
      rememberCustomMood(input.mood, cleanCustomMood);
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async function handleToggleJournalPin(entry: JournalEntryItem) {
    if (!uid) return;
    if (isLocalMode) {
      const now = Date.now();
      setJournalEntries((prev) =>
        prev.map((j) =>
          j.id === entry.id ? { ...j, pinned: !j.pinned, localUpdatedAtMillis: now } : j,
        ),
      );
      return;
    }

    try {
      await toggleJournalPin(uid, entry);
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async function handleDeleteJournalEntry(entry: JournalEntryItem) {
    if (!uid) return;
    const now = Date.now();
    setTombstones((prev) => ({
      ...prev,
      deletedJournalEntries: { ...prev.deletedJournalEntries, [entry.id]: now },
    }));

    if (isLocalMode) {
      setJournalEntries((prev) => prev.filter((j) => j.id !== entry.id));
      setToast({ message: `Deleted journal entry "${entry.title}"` });
      return;
    }

    try {
      await deleteJournalEntry(uid, entry.id);
      setToast({ message: `Deleted journal entry "${entry.title}"` });
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  // =====================================
  // LENDING, BORROWING, LEASING & RENTING LEDGER OPERATIONS
  // =====================================

  async function handleCreateLedgerEntry(input: LedgerEntryInput) {
    if (!uid) return;
    if (isLocalMode) {
      const now = Date.now();
      const entryId = `ldg_${now}_${Math.random().toString(36).slice(2, 7)}`;
      const next: LedgerEntryItem = {
        id: entryId,
        userId: 'guest',
        type: input.type,
        itemKind: input.itemKind,
        title: input.title.trim().slice(0, CADENCE_LIMITS.TITLE_MAX),
        counterparty: (input.counterparty ?? '').trim().slice(0, CADENCE_LIMITS.LEDGER_COUNTERPARTY_MAX),
        notes: (input.notes ?? '').trim().slice(0, CADENCE_LIMITS.NOTES_MAX),
        principalAmount: Math.max(0, Math.min(CADENCE_LIMITS.LEDGER_AMOUNT_MAX, Number(input.principalAmount) || 0)),
        currencySymbol: input.currencySymbol
          ? input.currencySymbol.trim().slice(0, CADENCE_LIMITS.LEDGER_CURRENCY_MAX) || null
          : null,
        startDateKey: input.startDateKey,
        dueDateKey: input.dueDateKey,
        dueTimeMinutes: input.dueTimeMinutes ?? null,
        dueAtMillis: Math.max(0, Math.round(input.dueAtMillis)),
        returnedDateKey: input.status === 'RETURNED' ? (input.returnedDateKey ?? null) : null,
        status: input.status,
        paymentCycle: input.paymentCycle,
        interestEnabled: Boolean(input.interestEnabled),
        interestType: input.interestType,
        interestRatePercent: Math.max(0, Math.min(CADENCE_LIMITS.LEDGER_RATE_MAX, Number(input.interestRatePercent) || 0)),
        interestRatePeriod: input.interestRatePeriod,
        compoundFrequency: input.compoundFrequency,
        reminderEnabled: Boolean(input.reminderEnabled),
        createdAt: null,
        updatedAt: null,
        localCreatedAtMillis: now,
        localUpdatedAtMillis: now,
      };
      setLedgerEntries((prev) => [next, ...prev]);
      setToast({ message: `Saved "${next.title}" to Lending & Rentals` });
      return;
    }

    try {
      await createLedgerEntry(uid, input);
      setToast({ message: `Saved "${input.title.trim()}" to Lending & Rentals` });
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async function handleUpdateLedgerEntry(entryId: string, input: LedgerEntryInput) {
    if (!uid) return;
    if (isLocalMode) {
      const now = Date.now();
      setLedgerEntries((prev) =>
        prev.map((l) =>
          l.id === entryId
            ? {
                ...l,
                type: input.type,
                itemKind: input.itemKind,
                title: input.title.trim().slice(0, CADENCE_LIMITS.TITLE_MAX),
                counterparty: (input.counterparty ?? '')
                  .trim()
                  .slice(0, CADENCE_LIMITS.LEDGER_COUNTERPARTY_MAX),
                notes: (input.notes ?? '').trim().slice(0, CADENCE_LIMITS.NOTES_MAX),
                principalAmount: Math.max(
                  0,
                  Math.min(CADENCE_LIMITS.LEDGER_AMOUNT_MAX, Number(input.principalAmount) || 0),
                ),
                currencySymbol: input.currencySymbol
                  ? input.currencySymbol.trim().slice(0, CADENCE_LIMITS.LEDGER_CURRENCY_MAX) || null
                  : null,
                startDateKey: input.startDateKey,
                dueDateKey: input.dueDateKey,
                dueTimeMinutes: input.dueTimeMinutes ?? null,
                dueAtMillis: Math.max(0, Math.round(input.dueAtMillis)),
                returnedDateKey: input.status === 'RETURNED' ? (input.returnedDateKey ?? null) : null,
                status: input.status,
                paymentCycle: input.paymentCycle,
                interestEnabled: Boolean(input.interestEnabled),
                interestType: input.interestType,
                interestRatePercent: Math.max(
                  0,
                  Math.min(CADENCE_LIMITS.LEDGER_RATE_MAX, Number(input.interestRatePercent) || 0),
                ),
                interestRatePeriod: input.interestRatePeriod,
                compoundFrequency: input.compoundFrequency,
                reminderEnabled: Boolean(input.reminderEnabled),
                localUpdatedAtMillis: now,
              }
            : l,
        ),
      );
      setToast({ message: `Updated "${input.title.trim()}"` });
      return;
    }

    try {
      await updateLedgerEntry(uid, entryId, input);
      setToast({ message: `Updated "${input.title.trim()}"` });
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async function handleMarkLedgerReturned(entry: LedgerEntryItem, returnedDateKey: string | null) {
    if (!uid) return;
    if (isLocalMode) {
      const now = Date.now();
      setLedgerEntries((prev) =>
        prev.map((l) =>
          l.id === entry.id
            ? {
                ...l,
                status: returnedDateKey ? 'RETURNED' : 'ACTIVE',
                returnedDateKey: returnedDateKey || null,
                localUpdatedAtMillis: now,
              }
            : l,
        ),
      );
      setToast({
        message: returnedDateKey
          ? `Marked "${entry.title}" returned on ${returnedDateKey}`
          : `Reopened "${entry.title}"`,
      });
      return;
    }

    try {
      await markLedgerEntryReturned(uid, entry.id, returnedDateKey);
      setToast({
        message: returnedDateKey
          ? `Marked "${entry.title}" returned on ${returnedDateKey}`
          : `Reopened "${entry.title}"`,
      });
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async function handleDeleteLedgerEntry(entry: LedgerEntryItem) {
    if (!uid) return;
    const now = Date.now();
    setTombstones((prev) => ({
      ...prev,
      deletedLedgerIds: { ...(prev.deletedLedgerIds ?? {}), [entry.id]: now },
    }));

    if (isLocalMode) {
      setLedgerEntries((prev) => prev.filter((l) => l.id !== entry.id));
      setToast({ message: `Deleted "${entry.title}"`, undoLedgerEntry: entry });
      return;
    }

    try {
      await deleteLedgerEntry(uid, entry.id);
      setToast({ message: `Deleted "${entry.title}"`, undoLedgerEntry: entry });
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  // =====================================
  // MOTIVATION (MAX 3 DRIVING FORCES) OPERATIONS
  // =====================================
  async function handleCreateMotivation(input: MotivationPayloadInput) {
    if (!uid) return;
    if (motivations.length >= CADENCE_LIMITS.MOTIVATIONS_MAX) {
      throw new Error('You can keep up to 3 driving forces. Edit or delete one first.');
    }
    const now = Date.now();
    const clampedSlot = Math.max(
      0,
      Math.min(CADENCE_LIMITS.MOTIVATIONS_MAX - 1, Math.round(input.slotOrder)),
    );
    if (isLocalMode) {
      const newItem: MotivationItem = {
        id: `mot_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        userId: 'guest',
        title: input.title.trim().slice(0, CADENCE_LIMITS.MOTIVATION_TITLE_MAX),
        body: (input.body ?? '').trim().slice(0, CADENCE_LIMITS.MOTIVATION_BODY_MAX),
        imageDataUrl: input.imageDataUrl ?? null,
        imageUrl: input.imageUrl ?? null,
        slotOrder: clampedSlot,
        createdAt: null,
        updatedAt: null,
        localCreatedAtMillis: now,
        localUpdatedAtMillis: now,
      };
      setMotivations((prev) => [...prev, newItem].slice(0, CADENCE_LIMITS.MOTIVATIONS_MAX));
      setToast({ message: `Saved "${newItem.title}"` });
      return;
    }

    const id = await createCadenceMotivation(uid, { ...input, slotOrder: clampedSlot });
    if (id) {
      setTombstones((prev) => {
        if (!prev.deletedMotivationIds?.[id]) return prev;
        const nextDeleted = { ...prev.deletedMotivationIds };
        delete nextDeleted[id];
        return { ...prev, deletedMotivationIds: nextDeleted };
      });
    }
    setToast({ message: `Saved "${input.title.trim()}"` });
  }

  async function handleUpdateMotivation(
    motivationId: string,
    input: MotivationPayloadInput,
  ) {
    if (!uid) return;
    const now = Date.now();
    const clampedSlot = Math.max(
      0,
      Math.min(CADENCE_LIMITS.MOTIVATIONS_MAX - 1, Math.round(input.slotOrder)),
    );
    if (isLocalMode) {
      setMotivations((prev) =>
        prev.map((m) =>
          m.id === motivationId
            ? {
                ...m,
                title: input.title.trim().slice(0, CADENCE_LIMITS.MOTIVATION_TITLE_MAX),
                body: (input.body ?? '').trim().slice(0, CADENCE_LIMITS.MOTIVATION_BODY_MAX),
                imageDataUrl: input.imageDataUrl ?? null,
                imageUrl: input.imageUrl ?? null,
                slotOrder: clampedSlot,
                localUpdatedAtMillis: now,
              }
            : m,
        ),
      );
      setToast({ message: `Updated "${input.title.trim()}"` });
      return;
    }

    await updateCadenceMotivation(uid, motivationId, { ...input, slotOrder: clampedSlot });
    setToast({ message: `Updated "${input.title.trim()}"` });
  }

  async function handleDeleteMotivation(motivationId: string) {
    if (!uid) return;
    const target = motivations.find((m) => m.id === motivationId);
    const now = Date.now();
    setTombstones((prev) => ({
      ...prev,
      deletedMotivationIds: { ...(prev.deletedMotivationIds ?? {}), [motivationId]: now },
    }));

    if (isLocalMode) {
      setMotivations((prev) => prev.filter((m) => m.id !== motivationId));
      setToast({ message: target ? `Removed "${target.title}"` : 'Removed driving force' });
      return;
    }

    try {
      await deleteCadenceMotivation(uid, motivationId);
      setToast({ message: target ? `Removed "${target.title}"` : 'Removed driving force' });
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  // =====================================
  // AIM (LONG-TERM GOAL) OPERATIONS
  // =====================================

  async function handleCreateAim(input: AimPayloadInput) {
    if (!uid) return;
    const cleanedMilestones = cleanMilestones(input.milestones);
    const status: AimStatus = input.status ?? 'ACTIVE';

    if (isLocalMode) {
      const now = Date.now();
      const newAim: AimItem = {
        id: `aim_${now}_${Math.random().toString(36).slice(2, 7)}`,
        userId: 'guest',
        title: input.title.trim().slice(0, CADENCE_LIMITS.TITLE_MAX),
        description: (input.description ?? '').trim().slice(0, CADENCE_LIMITS.AIM_DESC_MAX),
        category: input.category.trim().slice(0, CADENCE_LIMITS.CATEGORY_MAX) || 'Personal',
        priority: input.priority,
        horizon: input.horizon,
        horizonYears:
          input.horizon === 'YEARS'
            ? Math.max(
                CADENCE_LIMITS.AIM_YEARS_MIN,
                Math.min(CADENCE_LIMITS.AIM_YEARS_MAX, Math.round(input.horizonYears ?? 5)),
              )
            : null,
        targetDateKey:
          input.targetDateKey && /^\d{4}-\d{2}-\d{2}$/.test(input.targetDateKey)
            ? input.targetDateKey
            : null,
        status,
        achievedAtMillis: status === 'ACHIEVED' ? (input.achievedAtMillis ?? now) : null,
        milestones: cleanedMilestones,
        createdAt: null,
        updatedAt: null,
        localCreatedAtMillis: now,
        localUpdatedAtMillis: now,
      };
      setAims((prev) => [newAim, ...prev]);
      setToast({ message: `Created aim "${newAim.title}"` });
      return;
    }

    try {
      await createCadenceAim(uid, { ...input, milestones: cleanedMilestones });
      setToast({ message: `Created aim "${input.title.trim()}"` });
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async function handleUpdateAim(aimId: string, input: AimPayloadInput) {
    if (!uid) return;
    const cleanedMilestones = cleanMilestones(input.milestones);
    const status: AimStatus = input.status ?? 'ACTIVE';

    if (isLocalMode) {
      const now = Date.now();
      setAims((prev) =>
        prev.map((a) =>
          a.id === aimId
            ? {
                ...a,
                title: input.title.trim().slice(0, CADENCE_LIMITS.TITLE_MAX),
                description: (input.description ?? '').trim().slice(0, CADENCE_LIMITS.AIM_DESC_MAX),
                category: input.category.trim().slice(0, CADENCE_LIMITS.CATEGORY_MAX) || 'Personal',
                priority: input.priority,
                horizon: input.horizon,
                horizonYears:
                  input.horizon === 'YEARS'
                    ? Math.max(
                        CADENCE_LIMITS.AIM_YEARS_MIN,
                        Math.min(CADENCE_LIMITS.AIM_YEARS_MAX, Math.round(input.horizonYears ?? 5)),
                      )
                    : null,
                targetDateKey:
                  input.targetDateKey && /^\d{4}-\d{2}-\d{2}$/.test(input.targetDateKey)
                    ? input.targetDateKey
                    : null,
                status,
                achievedAtMillis:
                  status === 'ACHIEVED' ? (input.achievedAtMillis ?? a.achievedAtMillis ?? now) : null,
                milestones: cleanedMilestones,
                localUpdatedAtMillis: now,
              }
            : a,
        ),
      );
      setToast({ message: `Updated aim "${input.title.trim()}"` });
      return;
    }

    try {
      await updateCadenceAim(uid, aimId, { ...input, milestones: cleanedMilestones });
      setToast({ message: `Updated aim "${input.title.trim()}"` });
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async function handleSetAimStatus(aim: AimItem, status: AimStatus) {
    if (!uid) return;
    if (isLocalMode) {
      const now = Date.now();
      setAims((prev) =>
        prev.map((a) =>
          a.id === aim.id
            ? {
                ...a,
                status,
                achievedAtMillis: status === 'ACHIEVED' ? now : null,
                localUpdatedAtMillis: now,
              }
            : a,
        ),
      );
    } else {
      try {
        await setCadenceAimStatus(uid, aim.id, status);
      } catch (err) {
        setFatalError(err instanceof Error ? err : new Error(String(err)));
        return;
      }
    }

    if (status === 'ACHIEVED') {
      setToast({ message: `Achieved aim "${aim.title}"` });
    } else if (status === 'PAUSED') {
      setToast({ message: `Paused aim "${aim.title}"` });
    } else {
      setToast({ message: `Activated aim "${aim.title}"` });
    }
  }

  async function handleUpdateAimMilestonesList(aim: AimItem, nextMilestones: SubtaskItem[]) {
    if (!uid) return;
    const cleaned = cleanMilestones(nextMilestones);
    if (isLocalMode) {
      const now = Date.now();
      setAims((prev) =>
        prev.map((a) =>
          a.id === aim.id ? { ...a, milestones: cleaned, localUpdatedAtMillis: now } : a,
        ),
      );
      return;
    }

    try {
      await updateCadenceAimMilestones(uid, aim.id, cleaned);
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async function handleToggleAimMilestone(aim: AimItem, milestoneId: string) {
    const next = (aim.milestones ?? []).map((m) =>
      m.id === milestoneId
        ? {
            ...m,
            completed: !m.completed,
            completedAtMillis: !m.completed ? Date.now() : null,
          }
        : m,
    );
    await handleUpdateAimMilestonesList(aim, next);
  }

  async function handleReorderAimMilestones(aim: AimItem, fromIndex: number, toIndex: number) {
    const next = reorderIdsByIndex(aim.milestones ?? [], fromIndex, toIndex);
    await handleUpdateAimMilestonesList(aim, next);
  }

  async function handleReorderTasks(orderedSubsetIds: string[]) {
    if (!uid || orderedSubsetIds.length < 2) return;
    const latestTasks = latestDataRef.current.tasks;
    const currentGlobal = sortTasksBySharedOrder(latestTasks);
    const taskById = new Map(currentGlobal.map((t) => [t.id, t]));
    const validOrderedIds = orderedSubsetIds.filter((id) => taskById.has(id));
    if (validOrderedIds.length < 2) return;

    const subsetSet = new Set(validOrderedIds);
    const slots: number[] = [];
    for (let i = 0; i < currentGlobal.length; i += 1) {
      if (subsetSet.has(currentGlobal[i].id)) {
        slots.push(i);
      }
    }
    if (slots.length !== validOrderedIds.length) return;

    const nextGlobal = [...currentGlobal];
    for (let i = 0; i < slots.length; i += 1) {
      const task = taskById.get(validOrderedIds[i]);
      if (task) {
        nextGlobal[slots[i]] = task;
      }
    }

    const updates: Array<{ taskId: string; sortOrder: number }> = [];
    const nextOrderMap = new Map<string, number>();
    for (let i = 0; i < nextGlobal.length; i += 1) {
      const t = nextGlobal[i];
      if (t.sortOrder !== i) {
        updates.push({ taskId: t.id, sortOrder: i });
        nextOrderMap.set(t.id, i);
      }
    }
    if (updates.length === 0) return;

    const prevTasks = latestTasks;
    const now = Date.now();
    setTasks((prev) =>
      prev.map((t) =>
        nextOrderMap.has(t.id)
          ? {
              ...t,
              sortOrder: nextOrderMap.get(t.id)!,
              ...(isLocalMode ? { localUpdatedAtMillis: now } : {}),
            }
          : t,
      ),
    );

    if (isLocalMode) return;

    try {
      await batchUpdateTaskSortOrders(uid, updates);
    } catch (err) {
      setTasks(prevTasks);
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async function handleUpdateAimMilestone(
    aim: AimItem,
    milestoneId: string,
    patch: { title?: string; notes?: string; targetDateKey?: string | null; completed?: boolean },
  ) {
    const next = (aim.milestones ?? []).map((m) => {
      if (m.id !== milestoneId) return m;
      const nextCompleted = patch.completed !== undefined ? patch.completed : m.completed;
      const completedChanged = patch.completed !== undefined && patch.completed !== m.completed;
      return {
        ...m,
        ...(patch.title !== undefined
          ? { title: patch.title.trim().slice(0, CADENCE_LIMITS.SUBTASK_TITLE_MAX) || m.title }
          : {}),
        ...(patch.notes !== undefined
          ? { notes: patch.notes.slice(0, CADENCE_LIMITS.MILESTONE_NOTES_MAX) }
          : {}),
        ...(patch.targetDateKey !== undefined ? { targetDateKey: patch.targetDateKey } : {}),
        completed: nextCompleted,
        completedAtMillis: completedChanged
          ? nextCompleted
            ? Date.now()
            : null
          : (m.completedAtMillis ?? null),
      };
    });
    await handleUpdateAimMilestonesList(aim, next);
  }

  async function handleCreateTaskForMilestone(
    aim: AimItem,
    milestone: SubtaskItem,
    title: string,
  ) {
    const cleanTitle = title.trim().slice(0, CADENCE_LIMITS.TITLE_MAX);
    if (!cleanTitle) return;
    await handleCreateTask({
      title: cleanTitle,
      notes: '',
      priority: aim.priority ?? 'MEDIUM',
      category: aim.category || 'Personal',
      aimId: aim.id,
      milestoneId: milestone.id,
      aimOnly: true,
      dueAtMillis: null,
      reminderEnabled: false,
      taskType: 'STANDARD',
      subtasks: [],
    });
    setToast({ message: `Added "${cleanTitle}" to milestone "${milestone.title}"` });
  }

  async function handleLinkTaskToMilestone(
    task: TaskItem,
    aimId: string | null,
    milestoneId: string | null,
  ) {
    await handleUpdateTask(task.id, {
      title: task.title,
      notes: task.notes,
      priority: task.priority,
      category: task.category,
      aimId,
      milestoneId,
      aimOnly: Boolean(task.aimOnly),
      manualActive: Boolean(task.manualActive),
      parentTaskId: task.parentTaskId ?? null,
      dueAtMillis: task.dueAtMillis,
      reminderEnabled: task.reminderEnabled,
      dailyReminderEnabled: task.dailyReminderEnabled,
      dailyReminderHour: task.dailyReminderHour,
      dailyReminderMinute: task.dailyReminderMinute,
      dailyReminderRandomEnabled: task.dailyReminderRandomEnabled,
      dailyReminderRandomCount: task.dailyReminderRandomCount,
      dailyReminderRandomStartHour: task.dailyReminderRandomStartHour,
      dailyReminderRandomEndHour: task.dailyReminderRandomEndHour,
      taskType: task.taskType,
      priorityBySubtasks: task.priorityBySubtasks,
      dailyLogs: task.dailyLogs,
      subtasks: task.subtasks,
      completed: task.completed,
      completedAtMillis: task.completedAtMillis,
    });
    setToast({
      message: milestoneId
        ? `Linked "${task.title}" to milestone`
        : `Unlinked "${task.title}" from milestone`,
    });
  }

  async function handleMoveTaskWithHierarchy(
    sourceTask: TaskItem,
    destination: MoveTaskDestination,
  ) {
    if (!uid) return;
    const cur = latestDataRef.current;
    const freshSource = cur.tasks.find((t) => t.id === sourceTask.id) ?? sourceTask;
    const now = Date.now();
    const plan = buildMoveTaskExecutionPlan(
      freshSource,
      destination,
      cur.tasks,
      cur.journalEntries,
      cur.blocks,
      now,
    );

    const aim = aims.find((a) => a.id === destination.aimId);
    const msTitle =
      aim?.milestones?.find((m) => m.id === destination.milestoneId)?.title ?? 'milestone';

    if (!isLocalMode) {
      await commitMoveTaskBatch(uid, plan);
    }

    if (plan.deletedSourceTaskId) {
      setTombstones((prev) => ({
        ...prev,
        deletedTasks: { ...prev.deletedTasks, [plan.deletedSourceTaskId!]: now },
      }));
    }

    setTasks((prev) =>
      prev
        .filter((t) => t.id !== plan.deletedSourceTaskId)
        .map((t) => (t.id === plan.updatedTargetTask.id ? plan.updatedTargetTask : t)),
    );

    if (plan.journalUpdates.length > 0) {
      const journalMap = new Map(plan.journalUpdates.map((u) => [u.entryId, u]));
      setJournalEntries((prev) =>
        prev.map((j) => {
          const upd = journalMap.get(j.id);
          if (!upd) return j;
          return {
            ...j,
            aimId: upd.aimId,
            milestoneId: upd.milestoneId,
            taskId: upd.taskId,
            subtaskId: upd.subtaskId,
            localUpdatedAtMillis: now,
          };
        }),
      );
    }

    if (plan.blockUpdates.length > 0) {
      const blockMap = new Map(plan.blockUpdates.map((u) => [u.blockId, u]));
      setBlocks((prev) =>
        prev.map((b) => {
          const upd = blockMap.get(b.id);
          if (!upd) return b;
          return {
            ...b,
            aimId: upd.aimId,
            linkedTaskId: upd.linkedTaskId,
            linkedSubtaskId: upd.linkedSubtaskId,
            localUpdatedAtMillis: now,
          };
        }),
      );
    }

    if (plan.deletedSourceTaskId && activeTaskJournalTarget?.taskId === plan.deletedSourceTaskId) {
      const redirectedSubId =
        destination.kind === 'SUBSTEP'
          ? destination.targetSubtaskId
          : destination.kind === 'SUBTASK'
            ? plan.journalUpdates[0]?.subtaskId ?? null
            : null;
      setActiveTaskJournalTarget({
        ...activeTaskJournalTarget,
        taskId: plan.updatedTargetTask.id,
        subtaskId: redirectedSubId,
      });
    }

    const toastMessage =
      destination.kind === 'MAIN'
        ? `Moved "${freshSource.title}" to ${msTitle}`
        : destination.kind === 'SUBTASK'
          ? `Moved "${freshSource.title}" into "${plan.updatedTargetTask.title}" as a subtask`
          : `Moved "${freshSource.title}" into a subtask of "${plan.updatedTargetTask.title}"`;
    setToast({ message: toastMessage });
  }

  async function handleCreateChildTask(parentTask: TaskItem, title: string) {
    if (!uid) return;
    const cleanTitle = title.trim().slice(0, CADENCE_LIMITS.TITLE_MAX);
    if (!cleanTitle) return;
    const curTasks = latestDataRef.current.tasks;
    const freshParent = curTasks.find((t) => t.id === parentTask.id) ?? parentTask;
    await handleCreateTask({
      title: cleanTitle,
      notes: '',
      priority: freshParent.priority,
      category: freshParent.category || 'Personal',
      aimId: freshParent.aimId ?? null,
      milestoneId: freshParent.aimId ? (freshParent.milestoneId ?? null) : null,
      aimOnly: freshParent.aimId ? Boolean(freshParent.aimOnly) : false,
      manualActive: false,
      parentTaskId: freshParent.id,
      dueAtMillis: null,
      reminderEnabled: false,
      taskType: 'STANDARD',
      subtasks: [],
    });
    // If parent was marked completed, reopen it so completion locks stay consistent
    if (freshParent.completed && !isGeneralTask(freshParent)) {
      await handleUpdateTask(freshParent.id, {
        title: freshParent.title,
        notes: freshParent.notes,
        priority: freshParent.priority,
        category: freshParent.category,
        aimId: freshParent.aimId ?? null,
        milestoneId: freshParent.milestoneId ?? null,
        aimOnly: Boolean(freshParent.aimOnly),
        manualActive: Boolean(freshParent.manualActive),
        parentTaskId: freshParent.parentTaskId ?? null,
        dueAtMillis: freshParent.dueAtMillis,
        reminderEnabled: freshParent.reminderEnabled,
        dailyReminderEnabled: freshParent.dailyReminderEnabled,
        dailyReminderHour: freshParent.dailyReminderHour,
        dailyReminderMinute: freshParent.dailyReminderMinute,
        dailyReminderRandomEnabled: freshParent.dailyReminderRandomEnabled,
        dailyReminderRandomCount: freshParent.dailyReminderRandomCount,
        dailyReminderRandomStartHour: freshParent.dailyReminderRandomStartHour,
        dailyReminderRandomEndHour: freshParent.dailyReminderRandomEndHour,
        taskType: freshParent.taskType,
        priorityBySubtasks: freshParent.priorityBySubtasks,
        dailyLogs: freshParent.dailyLogs,
        subtasks: freshParent.subtasks,
        completed: false,
        completedAtMillis: null,
      });
    }
    setToast({ message: `Added "${cleanTitle}" inside "${freshParent.title}"` });
  }

  async function handleReparentTask(sourceTask: TaskItem, target: ReparentTarget) {
    if (!uid) return;
    const cur = latestDataRef.current;
    const freshSource = cur.tasks.find((t) => t.id === sourceTask.id) ?? sourceTask;
    const plan = buildReparentPlan(
      freshSource,
      target,
      cur.tasks,
      cur.journalEntries,
      cur.blocks,
    );
    if (!plan.valid) {
      throw new Error(plan.errorMessage || 'Cannot move task to the selected destination.');
    }
    const now = Date.now();

    if (!isLocalMode) {
      await reparentTasksBatch(
        uid,
        plan.taskUpdates,
        plan.journalUpdates,
        plan.blockUpdates,
      );
    }

    const taskUpdateMap = new Map(plan.taskUpdates.map((u) => [u.taskId, u]));
    setTasks((prev) =>
      prev.map((t) => {
        const upd = taskUpdateMap.get(t.id);
        if (!upd) return t;
        return {
          ...t,
          aimId: upd.aimId,
          milestoneId: upd.milestoneId,
          parentTaskId: upd.parentTaskId,
          ...(upd.reopen ? { completed: false, completedAtMillis: null } : {}),
          localUpdatedAtMillis: now,
        };
      }),
    );

    if (plan.journalUpdates.length > 0) {
      const journalMap = new Map(plan.journalUpdates.map((u) => [u.entryId, u]));
      setJournalEntries((prev) =>
        prev.map((j) => {
          const upd = journalMap.get(j.id);
          if (!upd) return j;
          return {
            ...j,
            aimId: upd.aimId,
            milestoneId: upd.milestoneId,
            localUpdatedAtMillis: now,
          };
        }),
      );
    }

    if (plan.blockUpdates.length > 0) {
      const blockMap = new Map(plan.blockUpdates.map((u) => [u.blockId, u]));
      setBlocks((prev) =>
        prev.map((b) => {
          const upd = blockMap.get(b.id);
          if (!upd) return b;
          return {
            ...b,
            aimId: upd.aimId,
            localUpdatedAtMillis: now,
          };
        }),
      );
    }

    const destLabel =
      target.kind === 'ROOT_TASK'
        ? 'top-level Tasks'
        : target.kind === 'ROOT_AIM'
          ? aims.find((a) => a.id === target.aimId)?.title ?? 'aim'
          : target.kind === 'ROOT_MILESTONE'
            ? aims
                .find((a) => a.id === target.aimId)
                ?.milestones?.find((m) => m.id === target.milestoneId)?.title ?? 'milestone'
            : cur.tasks.find((t) => t.id === target.parentTaskId)?.title ?? 'task';

    setToast({
      message:
        target.kind === 'CHILD_TASK'
          ? `Moved "${freshSource.title}" inside "${destLabel}"`
          : `Moved "${freshSource.title}" to ${destLabel}`,
    });
  }

  async function handleCreateMilestoneJournalLog(input: JournalEntryInput) {
    await handleCreateJournalEntry(input);
    setToast({
      message: 'Saved milestone progress log to Journal',
      actionLabel: 'Open Journal',
      onAction: () => {
        setJournalExternalSection('reflections');
        setActiveTab('journal');
      },
    });
  }

  async function handleCreateTaskForAimInline(aim: AimItem, title: string) {
    const cleanTitle = title.trim().slice(0, CADENCE_LIMITS.TITLE_MAX);
    if (!cleanTitle) return;
    await handleCreateTask({
      title: cleanTitle,
      notes: '',
      priority: aim.priority ?? 'MEDIUM',
      category: aim.category || 'Personal',
      aimId: aim.id,
      milestoneId: null,
      aimOnly: true,
      dueAtMillis: null,
      reminderEnabled: false,
      taskType: 'STANDARD',
      subtasks: [],
    });
    setToast({ message: `Added "${cleanTitle}" to aim "${aim.title}"` });
  }

  async function handleLinkTaskToAim(task: TaskItem, aimId: string | null) {
    const keepMilestone =
      aimId && task.aimId === aimId ? (task.milestoneId ?? null) : null;
    await handleUpdateTask(task.id, {
      title: task.title,
      notes: task.notes,
      priority: task.priority,
      category: task.category,
      aimId,
      milestoneId: keepMilestone,
      aimOnly: aimId ? Boolean(task.aimOnly) : false,
      manualActive: Boolean(task.manualActive),
      parentTaskId: task.parentTaskId ?? null,
      dueAtMillis: task.dueAtMillis,
      reminderEnabled: task.reminderEnabled,
      dailyReminderEnabled: task.dailyReminderEnabled,
      dailyReminderHour: task.dailyReminderHour,
      dailyReminderMinute: task.dailyReminderMinute,
      dailyReminderRandomEnabled: task.dailyReminderRandomEnabled,
      dailyReminderRandomCount: task.dailyReminderRandomCount,
      dailyReminderRandomStartHour: task.dailyReminderRandomStartHour,
      dailyReminderRandomEndHour: task.dailyReminderRandomEndHour,
      taskType: task.taskType,
      priorityBySubtasks: task.priorityBySubtasks,
      dailyLogs: task.dailyLogs,
      subtasks: task.subtasks,
      completed: task.completed,
      completedAtMillis: task.completedAtMillis,
    });
    setToast({
      message: aimId ? `Linked "${task.title}" to aim` : `Unlinked "${task.title}" from aim`,
    });
  }

  async function handleCreateAimJournalLog(input: JournalEntryInput) {
    await handleCreateJournalEntry(input);
    setToast({
      message: 'Saved aim progress log to Journal',
      actionLabel: 'Open Journal',
      onAction: () => {
        setJournalExternalSection('reflections');
        setActiveTab('journal');
      },
    });
  }

  async function handleAddAimMilestone(aim: AimItem, title: string) {
    const cleanTitle = title.trim().slice(0, CADENCE_LIMITS.SUBTASK_TITLE_MAX);
    if (!cleanTitle) return;
    const existing = aim.milestones ?? [];
    if (existing.length >= CADENCE_LIMITS.AIM_MILESTONES_MAX) return;
    const next: SubtaskItem[] = [
      ...existing,
      {
        id: `ms_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: cleanTitle,
        completed: false,
      },
    ];
    await handleUpdateAimMilestonesList(aim, next);
  }

  async function handleDeleteAimMilestone(aim: AimItem, milestoneId: string) {
    const next = (aim.milestones ?? []).filter((m) => m.id !== milestoneId);
    await handleUpdateAimMilestonesList(aim, next);
    setActiveMilestoneTarget((prev) =>
      prev && prev.aimId === aim.id && prev.milestoneId === milestoneId ? null : prev,
    );
  }

  const handleDeleteTasksBatch = useCallback(
    async (selectedIds: string[]) => {
      if (!uid || selectedIds.length === 0) return;
      const curTasks = latestDataRef.current.tasks;
      const childrenMap = buildChildrenMap(curTasks);
      const taskIdSet = new Set(curTasks.map((t) => t.id));
      const validRoots = selectedIds.filter((id) => taskIdSet.has(id));
      if (validRoots.length === 0) return;
      const allIdSet = new Set<string>(validRoots);
      for (const rootId of validRoots) {
        for (const descId of collectDescendantIds(rootId, childrenMap)) {
          allIdSet.add(descId);
        }
      }
      const allIds = Array.from(allIdSet);
      const now = Date.now();
      setTombstones((prev) => {
        const nextDeleted = { ...prev.deletedTasks };
        for (const id of allIds) nextDeleted[id] = now;
        return { ...prev, deletedTasks: nextDeleted };
      });
      setActiveTaskJournalTarget((prev) => (prev && allIdSet.has(prev.taskId) ? null : prev));

      if (isLocalMode) {
        setTasks((prev) => prev.filter((t) => !allIdSet.has(t.id)));
        setToast({
          message: `Deleted ${allIds.length} ${allIds.length === 1 ? 'item' : 'items'}`,
        });
        return;
      }

      try {
        await deleteCadenceTasksBatch(uid, allIds);
        setToast({
          message: `Deleted ${allIds.length} ${allIds.length === 1 ? 'item' : 'items'}`,
        });
      } catch (err) {
        setFatalError(err instanceof Error ? err : new Error(String(err)));
      }
    },
    [uid, isLocalMode],
  );

  const handleDeleteAimsBatch = useCallback(
    async (selectedIds: string[]) => {
      if (!uid || selectedIds.length === 0) return;
      const idSet = new Set(selectedIds);
      const now = Date.now();
      setTombstones((prev) => {
        const nextDeleted = { ...(prev.deletedAims ?? {}) };
        for (const id of selectedIds) nextDeleted[id] = now;
        return { ...prev, deletedAims: nextDeleted };
      });
      setActiveAimId((prev) => (prev && idSet.has(prev) ? null : prev));
      setActiveMilestoneTarget((prev) => (prev && idSet.has(prev.aimId) ? null : prev));

      if (isLocalMode) {
        setAims((prev) => prev.filter((a) => !idSet.has(a.id)));
        setToast({
          message: `Deleted ${selectedIds.length} ${selectedIds.length === 1 ? 'aim' : 'aims'}`,
        });
        return;
      }

      try {
        await deleteCadenceAimsBatch(uid, selectedIds);
        setToast({
          message: `Deleted ${selectedIds.length} ${selectedIds.length === 1 ? 'aim' : 'aims'}`,
        });
      } catch (err) {
        setFatalError(err instanceof Error ? err : new Error(String(err)));
      }
    },
    [uid, isLocalMode],
  );

  const handleDeleteMilestonesBatch = useCallback(
    async (aimId: string, milestoneIds: string[]) => {
      if (!uid || milestoneIds.length === 0) return;
      const aim = latestDataRef.current.aims.find((a) => a.id === aimId);
      if (!aim) return;
      const idSet = new Set(milestoneIds);
      const nextMilestones = (aim.milestones ?? []).filter((m) => !idSet.has(m.id));
      await handleUpdateAimMilestonesList(aim, nextMilestones);
      setActiveMilestoneTarget((prev) =>
        prev && prev.aimId === aimId && idSet.has(prev.milestoneId) ? null : prev,
      );
      setToast({
        message: `Deleted ${milestoneIds.length} ${milestoneIds.length === 1 ? 'milestone' : 'milestones'}`,
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [uid, isLocalMode],
  );

  const handleDeleteLegacySubtasksBatch = useCallback(
    async (taskId: string, subtaskIds: string[]) => {
      if (!uid || subtaskIds.length === 0) return;
      const task = latestDataRef.current.tasks.find((t) => t.id === taskId);
      if (!task) return;
      const idSet = new Set(subtaskIds);
      const nextSubtasks = (task.subtasks ?? []).filter((s) => !idSet.has(s.id));
      if (isLocalMode) {
        const now = Date.now();
        setTasks((prev) =>
          prev.map((t) =>
            t.id === taskId ? { ...t, subtasks: nextSubtasks, localUpdatedAtMillis: now } : t,
          ),
        );
      } else {
        try {
          await updateCadenceTaskSubtasks(uid, taskId, cleanSubtasks(nextSubtasks));
        } catch (err) {
          setFatalError(err instanceof Error ? err : new Error(String(err)));
          return;
        }
      }
      setToast({
        message: `Deleted ${subtaskIds.length} ${subtaskIds.length === 1 ? 'subtask' : 'subtasks'}`,
      });
    },
    [uid, isLocalMode],
  );

  const handleDeleteLegacySubtaskChildrenBatch = useCallback(
    async (taskId: string, subtaskId: string, childIds: string[]) => {
      if (!uid || childIds.length === 0) return;
      const task = latestDataRef.current.tasks.find((t) => t.id === taskId);
      if (!task) return;
      const idSet = new Set(childIds);
      const nextSubtasks = (task.subtasks ?? []).map((s) =>
        s.id === subtaskId
          ? { ...s, children: (s.children ?? []).filter((ch) => !idSet.has(ch.id)) }
          : s,
      );
      if (isLocalMode) {
        const now = Date.now();
        setTasks((prev) =>
          prev.map((t) =>
            t.id === taskId ? { ...t, subtasks: nextSubtasks, localUpdatedAtMillis: now } : t,
          ),
        );
      } else {
        try {
          await updateCadenceTaskSubtasks(uid, taskId, cleanSubtasks(nextSubtasks));
        } catch (err) {
          setFatalError(err instanceof Error ? err : new Error(String(err)));
          return;
        }
      }
      setToast({
        message: `Deleted ${childIds.length} ${childIds.length === 1 ? 'subtask' : 'subtasks'}`,
      });
    },
    [uid, isLocalMode],
  );

  const handleRequestBulkDeleteConfirm = useCallback(() => {
    if (!bulkSession || bulkSession.selectedIds.size === 0) return;
    const ids = Array.from(bulkSession.selectedIds);
    const count = ids.length;
    if (bulkSession.scope === 'tasks') {
      const descCount = bulkTaskRollup.descendantIds.length;
      const total = bulkTaskRollup.allIds.length || count;
      const extraNote =
        descCount > 0
          ? ` This also deletes ${descCount} nested ${descCount === 1 ? 'subtask' : 'subtasks'} underneath (${total} total).`
          : '';
      setPendingDeleteConfirm({
        title: `Delete ${total} ${total === 1 ? 'item' : 'items'}?`,
        message: `Are you sure you want to permanently delete ${count} selected ${count === 1 ? 'item' : 'items'}?${extraNote}`,
        confirmLabel: `Delete ${total}`,
        onConfirm: async () => {
          const toDelete = [...bulkTaskRollup.allIds];
          cancelBulkSelection();
          await handleDeleteTasksBatch(toDelete);
        },
      });
      return;
    }

    if (bulkSession.scope === 'aims') {
      setPendingDeleteConfirm({
        title: `Delete ${count} ${count === 1 ? 'aim' : 'aims'}?`,
        message: `Are you sure you want to permanently delete ${count} selected ${count === 1 ? 'aim' : 'aims'} and their milestones?`,
        confirmLabel: `Delete ${count} ${count === 1 ? 'aim' : 'aims'}`,
        onConfirm: async () => {
          cancelBulkSelection();
          await handleDeleteAimsBatch(ids);
        },
      });
      return;
    }

    if (bulkSession.scope === 'milestones' && bulkSession.containerId) {
      const aimId = bulkSession.containerId;
      const label = bulkSession.containerLabel ? ` from "${bulkSession.containerLabel}"` : '';
      setPendingDeleteConfirm({
        title: `Delete ${count} ${count === 1 ? 'milestone' : 'milestones'}?`,
        message: `Are you sure you want to permanently delete ${count} selected ${count === 1 ? 'milestone' : 'milestones'}${label}?`,
        confirmLabel: `Delete ${count}`,
        onConfirm: async () => {
          cancelBulkSelection();
          await handleDeleteMilestonesBatch(aimId, ids);
        },
      });
      return;
    }

    if (bulkSession.scope === 'legacySubtasks' && bulkSession.containerId) {
      const taskId = bulkSession.containerId;
      const label = bulkSession.containerLabel ? ` from "${bulkSession.containerLabel}"` : '';
      setPendingDeleteConfirm({
        title: `Delete ${count} ${count === 1 ? 'subtask' : 'subtasks'}?`,
        message: `Are you sure you want to permanently delete ${count} selected ${count === 1 ? 'subtask' : 'subtasks'}${label}?`,
        confirmLabel: `Delete ${count}`,
        onConfirm: async () => {
          cancelBulkSelection();
          await handleDeleteLegacySubtasksBatch(taskId, ids);
        },
      });
      return;
    }

    if (
      bulkSession.scope === 'legacySubtaskChildren' &&
      bulkSession.containerId &&
      bulkSession.subContainerId
    ) {
      const taskId = bulkSession.containerId;
      const subId = bulkSession.subContainerId;
      const label = bulkSession.containerLabel ? ` from "${bulkSession.containerLabel}"` : '';
      setPendingDeleteConfirm({
        title: `Delete ${count} ${count === 1 ? 'subtask' : 'subtasks'}?`,
        message: `Are you sure you want to permanently delete ${count} selected ${count === 1 ? 'subtask' : 'subtasks'}${label}?`,
        confirmLabel: `Delete ${count}`,
        onConfirm: async () => {
          cancelBulkSelection();
          await handleDeleteLegacySubtaskChildrenBatch(taskId, subId, ids);
        },
      });
    }
  }, [
    bulkSession,
    bulkTaskRollup,
    cancelBulkSelection,
    handleDeleteTasksBatch,
    handleDeleteAimsBatch,
    handleDeleteMilestonesBatch,
    handleDeleteLegacySubtasksBatch,
    handleDeleteLegacySubtaskChildrenBatch,
  ]);

  const confirmDeleteTask = useCallback(
    (task: TaskItem) => {
      const descendantCount = collectDescendantIds(
        task.id,
        buildChildrenMap(latestDataRef.current.tasks),
      ).length;
      const extraNote =
        descendantCount > 0
          ? ` This will also delete ${descendantCount} nested ${descendantCount === 1 ? 'subtask' : 'subtasks'} underneath it.`
          : '';
      setPendingDeleteConfirm({
        title: 'Delete task?',
        message: `Are you sure you want to delete "${task.title}"?${extraNote}`,
        confirmLabel: descendantCount > 0 ? `Delete task (${descendantCount + 1})` : 'Delete task',
        secondaryAction: {
          label: 'Select multiple',
          onClick: () => {
            setPendingDeleteConfirm(null);
            startBulkSelection({
              scope: 'tasks',
              initialId: task.id,
            });
          },
        },
        onConfirm: () => handleDeleteTask(task),
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [uid, isLocalMode, startBulkSelection],
  );

  const confirmDeleteSubtask = useCallback(
    async (task: TaskItem, subtaskId: string): Promise<void> => {
      const subTitle = (task.subtasks ?? []).find((s) => s.id === subtaskId)?.title ?? 'this subtask';
      setPendingDeleteConfirm({
        title: 'Delete subtask?',
        message: `Are you sure you want to delete "${subTitle}" from "${task.title}"?`,
        confirmLabel: 'Delete subtask',
        secondaryAction: {
          label: 'Select multiple',
          onClick: () => {
            setPendingDeleteConfirm(null);
            startBulkSelection({
              scope: 'legacySubtasks',
              containerId: task.id,
              containerLabel: task.title,
              initialId: subtaskId,
            });
          },
        },
        onConfirm: () => handleDeleteSubtask(task, subtaskId),
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [uid, isLocalMode, tasks, startBulkSelection],
  );

  const confirmDeleteSubtaskChild = useCallback(
    async (task: TaskItem, subtaskId: string, childId: string): Promise<void> => {
      const parentSub = (task.subtasks ?? []).find((s) => s.id === subtaskId);
      const childTitle =
        (parentSub?.children ?? []).find((ch) => ch.id === childId)?.title ?? 'this subtask';
      setPendingDeleteConfirm({
        title: 'Delete subtask?',
        message: `Are you sure you want to delete "${childTitle}" from "${parentSub?.title ?? task.title}"?`,
        confirmLabel: 'Delete subtask',
        secondaryAction: {
          label: 'Select multiple',
          onClick: () => {
            setPendingDeleteConfirm(null);
            startBulkSelection({
              scope: 'legacySubtaskChildren',
              containerId: task.id,
              subContainerId: subtaskId,
              containerLabel: parentSub?.title ?? task.title,
              initialId: childId,
            });
          },
        },
        onConfirm: () => handleDeleteSubtaskChild(task, subtaskId, childId),
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [uid, isLocalMode, tasks, startBulkSelection],
  );

  const confirmDeleteBlock = useCallback(
    (block: TimeBlockItem) => {
      setPendingDeleteConfirm({
        title: 'Delete time block?',
        message: `Are you sure you want to delete "${block.title}"?`,
        confirmLabel: 'Delete block',
        onConfirm: () => handleDeleteBlock(block),
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [uid, isLocalMode],
  );

  const confirmDeleteJournalEntry = useCallback(
    (entry: JournalEntryItem) => {
      setPendingDeleteConfirm({
        title: 'Delete journal entry?',
        message: `Are you sure you want to delete "${entry.title}"?`,
        confirmLabel: 'Delete entry',
        onConfirm: () => handleDeleteJournalEntry(entry),
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [uid, isLocalMode],
  );

  const confirmDeleteLedgerEntry = useCallback(
    (entry: LedgerEntryItem) => {
      setPendingDeleteConfirm({
        title: 'Delete ledger entry?',
        message: `Are you sure you want to delete "${entry.title}"?`,
        confirmLabel: 'Delete entry',
        onConfirm: () => handleDeleteLedgerEntry(entry),
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [uid, isLocalMode],
  );

  const confirmDeleteAimMilestone = useCallback(
    (aim: AimItem, milestoneId: string) => {
      const msTitle = (aim.milestones ?? []).find((m) => m.id === milestoneId)?.title ?? 'this milestone';
      setPendingDeleteConfirm({
        title: 'Delete milestone?',
        message: `Are you sure you want to delete "${msTitle}" from "${aim.title}"?`,
        confirmLabel: 'Delete milestone',
        secondaryAction: {
          label: 'Select multiple',
          onClick: () => {
            setPendingDeleteConfirm(null);
            startBulkSelection({
              scope: 'milestones',
              containerId: aim.id,
              containerLabel: aim.title,
              initialId: milestoneId,
            });
          },
        },
        onConfirm: () => handleDeleteAimMilestone(aim, milestoneId),
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [uid, isLocalMode, aims, startBulkSelection],
  );

  const confirmDeleteAim = useCallback(
    (aim: AimItem) => {
      setPendingDeleteConfirm({
        title: 'Delete aim?',
        message: `Are you sure you want to delete "${aim.title}" and its milestones?`,
        confirmLabel: 'Delete aim',
        secondaryAction: {
          label: 'Select multiple',
          onClick: () => {
            setPendingDeleteConfirm(null);
            startBulkSelection({
              scope: 'aims',
              initialId: aim.id,
            });
          },
        },
        onConfirm: () => handleDeleteAim(aim),
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [uid, isLocalMode, startBulkSelection],
  );

  async function handleDeleteAim(aim: AimItem) {
    if (!uid) return;
    const now = Date.now();
    setTombstones((prev) => ({
      ...prev,
      deletedAims: { ...(prev.deletedAims ?? {}), [aim.id]: now },
    }));

    if (isLocalMode) {
      setAims((prev) => prev.filter((a) => a.id !== aim.id));
      setToast({ message: `Removed aim "${aim.title}"` });
      return;
    }

    try {
      await deleteCadenceAim(uid, aim.id);
      setToast({ message: `Removed aim "${aim.title}"` });
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async function handleImportTasks(rawTasks: Array<Partial<TaskItem> & { title?: string }>) {
    if (!uid) return 0;
    if (isLocalMode) {
      const now = Date.now();
      const priorities = new Set<TaskPriority>(['HIGH', 'MEDIUM', 'LOW']);
      const imported: TaskItem[] = [];
      for (const t of rawTasks.slice(0, 50)) {
        const title = typeof t.title === 'string' ? t.title.trim().slice(0, CADENCE_LIMITS.TITLE_MAX) : '';
        if (!title) continue;
        const p: TaskPriority =
          typeof t.priority === 'string' && priorities.has(t.priority.toUpperCase() as TaskPriority)
            ? (t.priority.toUpperCase() as TaskPriority)
            : 'MEDIUM';
        imported.push({
          id: `task_${now}_${Math.random().toString(36).slice(2, 7)}`,
          userId: 'guest',
          title,
          notes: typeof t.notes === 'string' ? t.notes.slice(0, CADENCE_LIMITS.NOTES_MAX) : '',
          priority: p,
          category: typeof t.category === 'string' && t.category.trim() ? t.category.trim() : 'Personal',
          aimId: typeof t.aimId === 'string' && t.aimId.trim() ? t.aimId.trim() : null,
          milestoneId:
            typeof t.milestoneId === 'string' && t.milestoneId.trim()
              ? t.milestoneId.trim()
              : null,
          aimOnly: Boolean(t.aimOnly),
          manualActive: Boolean(t.manualActive),
          parentTaskId:
            typeof t.parentTaskId === 'string' && t.parentTaskId.trim()
              ? t.parentTaskId.trim().slice(0, 128)
              : null,
          sortOrder:
            typeof t.sortOrder === 'number' && Number.isFinite(t.sortOrder)
              ? Math.max(0, Math.min(1000000, Math.round(t.sortOrder)))
              : null,
          dueAtMillis: typeof t.dueAtMillis === 'number' ? t.dueAtMillis : null,
          reminderEnabled: Boolean(t.reminderEnabled),
          dailyReminderEnabled: Boolean(t.dailyReminderEnabled),
          dailyReminderHour: typeof t.dailyReminderHour === 'number' ? t.dailyReminderHour : 9,
          dailyReminderMinute: typeof t.dailyReminderMinute === 'number' ? t.dailyReminderMinute : 0,
          dailyReminderRandomEnabled: Boolean(t.dailyReminderRandomEnabled),
          dailyReminderRandomCount:
            typeof t.dailyReminderRandomCount === 'number' ? t.dailyReminderRandomCount : 2,
          dailyReminderRandomStartHour:
            typeof t.dailyReminderRandomStartHour === 'number'
              ? t.dailyReminderRandomStartHour
              : 9,
          dailyReminderRandomEndHour:
            typeof t.dailyReminderRandomEndHour === 'number' ? t.dailyReminderRandomEndHour : 21,
          completed: Boolean(t.completed),
          completedAtMillis: typeof t.completedAtMillis === 'number' ? t.completedAtMillis : null,
          subtasks: cleanSubtasks(Array.isArray(t.subtasks) ? t.subtasks : []),
          createdAt: null,
          updatedAt: null,
          localCreatedAtMillis: now,
          localUpdatedAtMillis: now,
        });
      }
      if (imported.length > 0) {
        setTasks((prev) => [...imported, ...prev]);
        setToast({ message: `Imported ${imported.length} task${imported.length === 1 ? '' : 's'}` });
      }
      return imported.length;
    }

    try {
      const count = await importCadenceTasksBatch(uid, rawTasks);
      if (count > 0) {
        setToast({ message: `Imported ${count} task${count === 1 ? '' : 's'}` });
      }
      return count;
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
      return 0;
    }
  }

  if (!authReady && !isLocalMode) {
    return (
      <div className="min-h-screen bg-[#F6F7FB] dark:bg-[#111318] flex items-center justify-center text-sm text-[#5E6678] dark:text-[#A2ABB9]">
        Opening Cadence...
      </div>
    );
  }

  if (!isLocalMode && !user && !optimisticUserMeta) {
    return (
      <SignInView
        onSignIn={handleSignIn}
        onContinueAsGuest={handleContinueLocal}
        isSigningIn={isSigningIn}
        authError={authError}
      />
    );
  }

  const resolvedMotivationLabel = preferences.motivationLabel?.trim() || 'Motivation';
  const headerMeta = activeMotivationOpen
    ? { title: resolvedMotivationLabel, subtitle: 'Your 3 driving forces — saved locally, in cloud, and synced to Android' }
    : TAB_TITLES[activeTab];
  const todayFormatted = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });

  const displayName = user?.displayName ?? optimisticUserMeta?.displayName ?? 'Desktop Local User';
  const displayEmail = user?.email ?? optimisticUserMeta?.email ?? 'Local On-Device Storage';

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#F6F7FB] dark:bg-[#111318] text-[#1A1D24] dark:text-[#F2F4F8] flex">
      {/* Mobile Drawer Backdrop */}
      {isMobileSidebarOpen && (
        <div
          onClick={() => setIsMobileSidebarOpen(false)}
          className="fixed inset-0 z-30 bg-[#111318]/45 backdrop-blur-[2px] md:hidden cadence-backdrop"
        />
      )}

      {/* Left Navigation Sidebar */}
      <div
        className={`fixed inset-y-0 left-0 z-40 md:static md:block h-full transition-transform duration-200 ease-out ${
          isMobileSidebarOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        }`}
      >
        <CadenceSidebar
          activeTab={activeTab}
          onSelectTab={(tab) => {
            cancelBulkSelection();
            setActiveTaskJournalTarget(null);
            setDayJournalTarget(null);
            setActiveMotivationOpen(false);
            if (tab === 'aims') {
              setActiveMilestoneTarget(null);
              setActiveAimId(null);
            }
            setActiveTab(tab);
            setIsMobileSidebarOpen(false);
          }}
          activeAimsCount={activeAimsCount}
          activeTasksCount={activeTasksCount}
          todayBlocksCount={todayBlocksCount}
          journalStreak={journalStreak}
          darkMode={preferences.darkMode}
          onToggleDarkMode={() => handleUpdatePreferences({ darkMode: !preferences.darkMode })}
          userDisplayName={displayName}
          userEmail={displayEmail}
          isGuest={isLocalMode}
          wifiHostOnline={wsConnected}
          onOpenWifiHost={() => {
            setIsMobileSidebarOpen(false);
            setWifiModalOpen(true);
          }}
          onSignOut={handleSignOut}
        />
      </div>

      {/* Main Content Area */}
      <div className="flex-1 min-w-0 h-full flex flex-col">
        <header className="px-4 sm:px-6 md:px-8 py-3.5 border-b border-[#E3E8F0] dark:border-[#232834] bg-[#F6F7FB]/95 dark:bg-[#111318]/95 backdrop-blur-sm flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              aria-label="Open navigation menu"
              className="md:hidden w-10 h-10 rounded-xl border border-[#D5DCE6] dark:border-[#2E3442] bg-white dark:bg-[#1C2029] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] flex items-center justify-center text-[#1A1D24] dark:text-[#F2F4F8] shrink-0 transition-colors cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-baseline gap-2.5">
                <h1 className="font-display text-lg sm:text-xl md:text-[22px] font-bold tracking-tight text-[#1A1D24] dark:text-[#F2F4F8] truncate">
                  {headerMeta.title}
                </h1>
                <span className="hidden sm:inline text-xs font-medium text-[#5E6678] dark:text-[#8E97A6] whitespace-nowrap">
                  {todayFormatted}
                </span>
              </div>
              <p className="hidden sm:block text-xs text-[#5E6678] dark:text-[#8E97A6] truncate mt-0.5">
                {headerMeta.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-2 shrink-0">
            <div className="hidden lg:flex items-center gap-2 text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#9CA5B4] whitespace-nowrap mr-1.5">
              <span>{activeTasksCount} active</span>
              <span aria-hidden="true" className="opacity-50">
                ·
              </span>
              <span>
                {todayBlocksCount} {todayBlocksCount === 1 ? 'block' : 'blocks'} today
              </span>
            </div>
          </div>
        </header>

        <main className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 md:px-8 py-6">
          {isDataLoading ? (
            <div className="max-w-6xl mx-auto space-y-6 animate-pulse">
              <div className="h-24 rounded-2xl bg-white dark:bg-[#1C2029] border border-[#DCE2EC] dark:border-[#2A303E]" />
              <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
                {[0, 1, 2, 3].map((card) => (
                  <div
                    key={card}
                    className="h-28 rounded-2xl bg-white dark:bg-[#1C2029] border border-[#DCE2EC] dark:border-[#2A303E]"
                  />
                ))}
              </div>
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-6">
                <div className="lg:col-span-5 h-64 rounded-2xl bg-white dark:bg-[#1C2029] border border-[#DCE2EC] dark:border-[#2A303E]" />
                <div className="lg:col-span-7 h-64 rounded-2xl bg-white dark:bg-[#1C2029] border border-[#DCE2EC] dark:border-[#2A303E]" />
              </div>
            </div>
          ) : (
            <Suspense
              fallback={
                <div className="max-w-5xl mx-auto py-8 text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                  Loading view...
                </div>
              }
            >
              {activeMotivationOpen ? (
                <MotivationView
                  motivations={motivations}
                  label={resolvedMotivationLabel}
                  onBack={() => setActiveMotivationOpen(false)}
                  onCreate={handleCreateMotivation}
                  onUpdate={handleUpdateMotivation}
                  onDelete={handleDeleteMotivation}
                />
              ) : resolvedActiveTaskJournal ? (
                <TaskProgressJournalView
                  task={resolvedActiveTaskJournal.task}
                  subtask={resolvedActiveTaskJournal.subtask}
                  allTasks={tasks}
                  aims={aims}
                  blocks={blocks}
                  journalEntries={journalEntries}
                  customMoods={preferences.customMoods ?? []}
                  backLabel={resolvedActiveTaskJournal.returnLabel}
                  onBack={() => {
                    const ret = resolvedActiveTaskJournal;
                    setActiveTaskJournalTarget(null);
                    if (ret.returnAimId !== undefined) {
                      setActiveAimId(ret.returnAimId);
                    }
                    if (ret.returnMilestone) {
                      setActiveMilestoneTarget(ret.returnMilestone);
                    }
                    setActiveTab(ret.returnTab);
                  }}
                  onSwitchTarget={(nextTask, nextSubtask) => {
                    setActiveTaskJournalTarget((prev) =>
                      prev
                        ? {
                            ...prev,
                            taskId: nextTask.id,
                            subtaskId: nextSubtask?.id ?? null,
                          }
                        : {
                            taskId: nextTask.id,
                            subtaskId: nextSubtask?.id ?? null,
                            returnTab: activeTab,
                            returnLabel: TAB_TITLES[activeTab].title,
                          },
                    );
                  }}
                  onToggleTask={handleToggleTask}
                  onToggleSubtask={handleToggleSubtask}
                  onToggleSubtaskChild={handleToggleSubtaskChild}
                  onAddSubtask={handleAddSubtask}
                  onCreateChildTask={handleCreateChildTask}
                  onReparentTask={handleReparentTask}
                  onDeleteTask={confirmDeleteTask}
                  onDeleteSubtask={confirmDeleteSubtask}
                  onDeleteSubtaskChild={confirmDeleteSubtaskChild}
                  onOpenTaskEditor={(task) => setEditingTaskModalTarget(task)}
                  onOpenSubtaskEditor={(task, subtask) =>
                    setEditingSubtaskTarget({ task, subtask })
                  }
                  onScheduleTaskBlock={(task) => {
                    setActiveTaskJournalTarget(null);
                    setSelectedDayKey(todayKey);
                    setPrefillBlockTask(task);
                    setActiveTab('blocks');
                  }}
                  onScheduleSubtaskBlock={(parentTask, subtask) => {
                    setActiveTaskJournalTarget(null);
                    handleScheduleSubtaskAsBlock(parentTask, subtask);
                  }}
                  onCreateJournalLog={async (input) => {
                    await handleCreateJournalEntry(input);
                    setToast({
                      message: input.subtaskId
                        ? 'Saved subtask progress log to Journal'
                        : 'Saved task progress log to Journal',
                      actionLabel: 'Open Journal',
                      onAction: () => {
                        setActiveTaskJournalTarget(null);
                        setJournalExternalSection('reflections');
                        setActiveTab('journal');
                      },
                    });
                  }}
                  onUpdateJournalLog={handleUpdateJournalEntry}
                  onTogglePinJournal={handleToggleJournalPin}
                  onDeleteJournalLog={handleDeleteJournalEntry}
                  onOpenJournalEntry={(entry) => {
                    setActiveTaskJournalTarget(null);
                    setExternalSelectJournalEntryId(entry.id);
                    setJournalExternalSection('reflections');
                    setActiveTab('journal');
                  }}
                  onSaveDailyLogNote={handleSaveDailyLogNote}
                  onReorderTasks={handleReorderTasks}
                  onReorderSubtasks={handleReorderSubtasks}
                />
              ) : dayJournalTarget ? (
                <DayJournalView
                  dayKey={dayJournalTarget.dayKey}
                  backLabel={dayJournalTarget.returnLabel}
                  aims={aims}
                  tasks={tasks}
                  journalEntries={journalEntries}
                  customMoods={preferences.customMoods ?? []}
                  onBack={() => {
                    const retTab = dayJournalTarget.returnTab;
                    setDayJournalTarget(null);
                    setActiveTab(retTab);
                  }}
                  onChangeDayKey={(nextDayKey) =>
                    setDayJournalTarget((prev) =>
                      prev ? { ...prev, dayKey: nextDayKey } : null,
                    )
                  }
                  onCreateEntry={handleCreateJournalEntry}
                  onUpdateEntry={handleUpdateJournalEntry}
                  onTogglePin={handleToggleJournalPin}
                  onDeleteEntry={confirmDeleteJournalEntry}
                  onToggleTask={handleToggleTask}
                  onToggleSubtask={handleToggleSubtask}
                  onToggleSubtaskChild={handleToggleSubtaskChild}
                  onSaveDailyLogNote={handleSaveDailyLogNote}
                  onOpenAim={(aim) => {
                    recordAimVisit(aim.id);
                    setDayJournalTarget(null);
                    setActiveMilestoneTarget(null);
                    setActiveAimId(aim.id);
                    setActiveTab('aims');
                  }}
                  onOpenMilestone={(aim, ms) => {
                    recordAimVisit(aim.id);
                    setDayJournalTarget(null);
                    setActiveAimId(aim.id);
                    setActiveMilestoneTarget({ aimId: aim.id, milestoneId: ms.id });
                    setActiveTab('aims');
                  }}
                  onOpenTaskJournal={(task, subtask) => {
                    handleOpenTaskJournal(
                      task,
                      subtask ?? null,
                      dayJournalTarget.returnTab,
                      `Day Journal (${dayJournalTarget.dayKey})`,
                    );
                  }}
                  onOpenTaskEditor={(task) => setEditingTaskModalTarget(task)}
                />
              ) : (
                <>
              {activeTab === 'dashboard' && (
                <DashboardView
                  tasks={normalTasks}
                  allTasks={tasks}
                  blocks={blocks}
                  journalEntries={journalEntries}
                  aims={aims}
                  motivations={motivations}
                  motivationLabel={preferences.motivationLabel}
                  onOpenMotivation={() => setActiveMotivationOpen(true)}
                  scheduledBlockTaskIds={scheduledBlockTaskIds}
                  onToggleTask={handleToggleTask}
                  onToggleSubtask={handleToggleSubtask}
                  onToggleSubtaskChild={handleToggleSubtaskChild}
                  onAddSubtask={handleAddSubtask}
                  onDeleteSubtask={confirmDeleteSubtask}
                  onReorderSubtasks={handleReorderSubtasks}
                  onReorderTasks={handleReorderTasks}
                  onToggleBlockCompleted={handleToggleBlockCompleted}
                  onUpdateBlock={handleUpdateBlock}
                  onDeleteBlock={confirmDeleteBlock}
                  onOpenTaskEditor={(task) => setEditingTaskModalTarget(task)}
                  onOpenSubtaskEditor={(task, subtask) =>
                    setEditingSubtaskTarget({ task, subtask })
                  }
                  onOpenTaskJournal={(task, subtask) =>
                    handleOpenTaskJournal(task, subtask ?? null, 'dashboard', 'Dashboard')
                  }
                  onOpenActiveOverdueModal={(mode) => setActiveOverdueModalMode(mode)}
                  onNavigate={setActiveTab}
                  onQuickNewTask={() => {
                    setOpenTaskCreateNonce((n) => n + 1);
                    setActiveTab('tasks');
                  }}
                  onScheduleTaskAsBlock={(task) => {
                    setSelectedDayKey(todayKey);
                    setPrefillBlockTask(task);
                    setActiveTab('blocks');
                  }}
                />
              )}

              {activeTab === 'aims' &&
                (resolvedActiveMilestone ? (
                  <MilestoneDetailView
                    aim={resolvedActiveMilestone.aim}
                    milestone={resolvedActiveMilestone.milestone}
                    tasks={tasks}
                    blocks={blocks}
                    journalEntries={journalEntries}
                    customMoods={preferences.customMoods ?? []}
                    backLabel={
                      resolvedActiveAim && resolvedActiveAim.id === resolvedActiveMilestone.aim.id
                        ? `Back to ${resolvedActiveAim.title}`
                        : 'Back to Aims'
                    }
                    onBack={() => setActiveMilestoneTarget(null)}
                    onUpdateMilestone={handleUpdateAimMilestone}
                    onCreateTaskForMilestone={handleCreateTaskForMilestone}
                    onCreateChildTask={handleCreateChildTask}
                    onLinkTaskToMilestone={handleLinkTaskToMilestone}
                    onMoveTask={handleMoveTaskWithHierarchy}
                    onReparentTask={handleReparentTask}
                    onToggleTask={handleToggleTask}
                    onDeleteTask={confirmDeleteTask}
                    onToggleSubtask={handleToggleSubtask}
                    onToggleSubtaskChild={handleToggleSubtaskChild}
                    onAddSubtask={handleAddSubtask}
                    onDeleteSubtask={confirmDeleteSubtask}
                    onDeleteSubtaskChild={confirmDeleteSubtaskChild}
                    onOpenTaskEditor={(task) => setEditingTaskModalTarget(task)}
                    onOpenSubtaskEditor={(task, subtask) =>
                      setEditingSubtaskTarget({ task, subtask })
                    }
                    onScheduleTaskBlock={(task) => {
                      setSelectedDayKey(todayKey);
                      setPrefillBlockTask(task);
                      setActiveTab('blocks');
                    }}
                    onCreateJournalLog={handleCreateMilestoneJournalLog}
                    onTogglePinJournal={handleToggleJournalPin}
                    onDeleteJournalLog={handleDeleteJournalEntry}
                    onOpenJournalEntry={(entry) => {
                      setExternalSelectJournalEntryId(entry.id);
                      setJournalExternalSection('reflections');
                      setActiveTab('journal');
                    }}
                    onOpenTaskJournal={(task, subtask) =>
                      handleOpenTaskJournal(
                        task,
                        subtask,
                        'aims',
                        resolvedActiveMilestone.milestone.title,
                        activeMilestoneTarget,
                        activeAimId,
                      )
                    }
                    onReorderTasks={handleReorderTasks}
                  />
                ) : resolvedActiveAim ? (
                  <AimDetailView
                    aim={resolvedActiveAim}
                    tasks={tasks}
                    blocks={blocks}
                    journalEntries={journalEntries}
                    customMoods={preferences.customMoods ?? []}
                    onBack={() => setActiveAimId(null)}
                    onUpdateAim={handleUpdateAim}
                    onSetAimStatus={handleSetAimStatus}
                    onAddMilestone={handleAddAimMilestone}
                    onToggleMilestone={handleToggleAimMilestone}
                    onDeleteMilestone={async (aim, msId) => confirmDeleteAimMilestone(aim, msId)}
                    onOpenMilestone={(aim, ms) => {
                      setActiveAimId(aim.id);
                      setActiveMilestoneTarget({ aimId: aim.id, milestoneId: ms.id });
                    }}
                    onCreateTaskForAim={handleCreateTaskForAimInline}
                    onCreateChildTask={handleCreateChildTask}
                    onLinkTaskToAim={handleLinkTaskToAim}
                    onLinkTaskToMilestone={handleLinkTaskToMilestone}
                    onMoveTask={handleMoveTaskWithHierarchy}
                    onReparentTask={handleReparentTask}
                    onToggleTask={handleToggleTask}
                    onDeleteTask={confirmDeleteTask}
                    onOpenTaskEditor={(task) => setEditingTaskModalTarget(task)}
                    onScheduleTaskBlock={(task) => {
                      setSelectedDayKey(todayKey);
                      setPrefillBlockTask(task);
                      setActiveTab('blocks');
                    }}
                    onOpenTaskJournal={(task, subtask) =>
                      handleOpenTaskJournal(
                        task,
                        subtask,
                        'aims',
                        resolvedActiveAim.title,
                        null,
                        resolvedActiveAim.id,
                      )
                    }
                    onCreateJournalLog={handleCreateAimJournalLog}
                    onTogglePinJournal={handleToggleJournalPin}
                    onDeleteJournalLog={handleDeleteJournalEntry}
                    onOpenJournalEntry={(entry) => {
                      setExternalSelectJournalEntryId(entry.id);
                      setJournalExternalSection('reflections');
                      setActiveTab('journal');
                    }}
                    onReorderTasks={handleReorderTasks}
                    onReorderMilestones={handleReorderAimMilestones}
                  />
                ) : (
                  <AimsView
                    aims={aims}
                    tasks={tasks}
                    blocks={blocks}
                    journalEntries={journalEntries}
                    onCreateAim={handleCreateAim}
                    onUpdateAim={handleUpdateAim}
                    onSetAimStatus={handleSetAimStatus}
                    onToggleMilestone={handleToggleAimMilestone}
                    onAddMilestone={handleAddAimMilestone}
                    onDeleteMilestone={async (aim, msId) => confirmDeleteAimMilestone(aim, msId)}
                    onDeleteAim={async (aim) => confirmDeleteAim(aim)}
                    onToggleTask={handleToggleTask}
                    onDeleteTask={confirmDeleteTask}
                    onOpenTaskEditor={(task) => setEditingTaskModalTarget(task)}
                    onCreateTaskForAim={(aim) => {
                      setPrefillCreateAimId(aim.id);
                      setOpenTaskCreateNonce((n) => n + 1);
                      setActiveTab('tasks');
                    }}
                    onScheduleTaskAsBlock={(task) => {
                      setSelectedDayKey(todayKey);
                      setPrefillBlockTask(task);
                      setActiveTab('blocks');
                    }}
                    onFilterTasksByAim={(aim) => {
                      setExternalTasksAimFilterId(aim.id);
                      setActiveTab('tasks');
                    }}
                    onOpenAim={(aim) => {
                      recordAimVisit(aim.id);
                      setActiveAimId(aim.id);
                    }}
                    onOpenMilestone={(aim, ms) => {
                      recordAimVisit(aim.id);
                      setActiveMilestoneTarget({ aimId: aim.id, milestoneId: ms.id });
                    }}
                    aimLastVisitedMap={aimLastVisitedMap}
                    onRecordAimVisit={recordAimVisit}
                  />
                ))}

              {activeTab === 'tasks' && (
                <TasksView
                  tasks={normalTasks}
                  allTasks={tasks}
                  aims={aims}
                  journalEntries={journalEntries}
                  blocks={blocks}
                  scheduledBlockTaskIds={scheduledBlockTaskIds}
                  scope={tasksFilterScope}
                  onScopeChange={setTasksFilterScope}
                  openCreateNonce={openTaskCreateNonce}
                  prefillCreateDueDate={prefillCreateDueDate}
                  prefillCreateAimId={prefillCreateAimId}
                  externalAimFilterId={externalTasksAimFilterId}
                  onConsumeExternalAimFilter={handleConsumeExternalAimFilter}
                  onConsumeOpenCreate={handleConsumeOpenCreate}
                  onCreateTask={handleCreateTask}
                  onCreateChildTask={handleCreateChildTask}
                  onReparentTask={handleReparentTask}
                  onToggleTask={handleToggleTask}
                  onUpdateTask={handleUpdateTask}
                  onToggleSubtask={handleToggleSubtask}
                  onToggleSubtaskChild={handleToggleSubtaskChild}
                  onSaveDailyLogNote={handleSaveDailyLogNote}
                  onAddSubtask={handleAddSubtask}
                  onDeleteSubtask={confirmDeleteSubtask}
                  onReorderSubtasks={handleReorderSubtasks}
                  onDeleteTask={confirmDeleteTask}
                  onMoveOverdueToActive={handleMoveOverdueTaskToActive}
                  onMoveOverdueSubtaskToActive={handleMoveOverdueSubtaskToActive}
                  onOpenTaskEditor={(task) => setEditingTaskModalTarget(task)}
                  onOpenSubtaskEditor={(task, subtask) =>
                    setEditingSubtaskTarget({ task, subtask })
                  }
                  onScheduleTaskAsBlock={(task) => {
                    setSelectedDayKey(todayKey);
                    setPrefillBlockTask(task);
                    setActiveTab('blocks');
                  }}
                  onScheduleSubtaskAsBlock={handleScheduleSubtaskAsBlock}
                  onOpenTaskJournal={(task, subtask) =>
                    handleOpenTaskJournal(task, subtask, 'tasks', 'Tasks')
                  }
                  onReorderTasks={handleReorderTasks}
                />
              )}

              {activeTab === 'calendar' && (
                <CalendarView
                  tasks={tasks}
                  blocks={blocks}
                  journalEntries={journalEntries}
                  ledgerEntries={ledgerEntries}
                  defaultCurrencySymbol={preferences.defaultCurrencySymbol}
                  onToggleTask={handleToggleTask}
                  onToggleSubtask={handleToggleSubtask}
                  onOpenTaskEditor={(task) => setEditingTaskModalTarget(task)}
                  onOpenSubtaskEditor={(task, subtask) =>
                    setEditingSubtaskTarget({ task, subtask })
                  }
                  onCreateTaskForDay={(dayKey) => {
                    setCalendarCreateDueDate(dayKey);
                  }}
                  onQuickCreateTaskForDay={handleQuickCreateTaskForDay}
                  onOpenBlocksForDay={(dayKey) => {
                    setSelectedDayKey(dayKey);
                    setActiveTab('blocks');
                  }}
                  onOpenJournalForDay={(dayKey) => {
                    setPrefillJournalDayKey(dayKey);
                    setJournalExternalSection('reflections');
                    setActiveTab('journal');
                  }}
                  onOpenDayJournal={(dayKey) => {
                    setDayJournalTarget({
                      dayKey,
                      returnTab: 'calendar',
                      returnLabel: 'Calendar',
                    });
                  }}
                  onOpenLedgerEntry={handleOpenLedgerEntryFromCalendar}
                />
              )}

              {activeTab === 'blocks' && (
                <TimeBlockingView
                  blocks={blocks}
                  tasks={tasks}
                  aims={aims}
                  selectedDayKey={selectedDayKey}
                  onChangeDayKey={setSelectedDayKey}
                  prefillTask={prefillBlockTask}
                  onClearPrefillTask={handleClearPrefillBlockTask}
                  prefillSubtask={prefillBlockSubtask}
                  onClearPrefillSubtask={handleClearPrefillBlockSubtask}
                  slotMinutes={preferences.timeBlockSlotMinutes}
                  defaultStartMinute={preferences.timeBlockDefaultStartMinute}
                  dayStartMinute={preferences.timeBlockDayStartMinute}
                  dayEndMinute={preferences.timeBlockDayEndMinute}
                  onUpdateTimeBlockSettings={(patch) => handleUpdatePreferences(patch)}
                  onResetTimeBlockSettings={() =>
                    handleUpdatePreferences({
                      timeBlockSlotMinutes: DEFAULT_CADENCE_PREFERENCES.timeBlockSlotMinutes,
                      timeBlockDefaultStartMinute:
                        DEFAULT_CADENCE_PREFERENCES.timeBlockDefaultStartMinute,
                      timeBlockDayStartMinute: DEFAULT_CADENCE_PREFERENCES.timeBlockDayStartMinute,
                      timeBlockDayEndMinute: DEFAULT_CADENCE_PREFERENCES.timeBlockDayEndMinute,
                    })
                  }
                  onCreateBlock={handleCreateBlock}
                  onUpdateBlock={handleUpdateBlock}
                  onToggleBlockCompleted={handleToggleBlockCompleted}
                  onDeleteBlock={confirmDeleteBlock}
                  onToggleTask={handleToggleTask}
                  onToggleSubtask={handleToggleSubtask}
                  onAddSubtask={handleAddSubtask}
                  onDeleteSubtask={confirmDeleteSubtask}
                  onReorderSubtasks={handleReorderSubtasks}
                  onOpenTaskEditor={(task) => setEditingTaskModalTarget(task)}
                  onOpenSubtaskEditor={(task, subtask) =>
                    setEditingSubtaskTarget({ task, subtask })
                  }
                />
              )}

              {activeTab === 'journal' && (
                <JournalView
                  entries={journalEntries}
                  customMoods={preferences.customMoods ?? []}
                  ledgerEntries={ledgerEntries}
                  aims={aims}
                  tasks={tasks}
                  blocks={blocks}
                  weeklySnapshots={weeklySnapshots}
                  defaultCurrencySymbol={preferences.defaultCurrencySymbol}
                  prefillDayKey={prefillJournalDayKey}
                  onClearPrefillDayKey={handleClearPrefillJournalDayKey}
                  externalSection={journalExternalSection}
                  onClearExternalSection={handleClearJournalExternalSection}
                  externalOpenLedgerEntryId={externalOpenLedgerEntryId}
                  onClearExternalOpenLedgerEntryId={handleClearExternalOpenLedgerEntryId}
                  externalSelectEntryId={externalSelectJournalEntryId}
                  onClearExternalSelectEntryId={handleClearExternalSelectJournalEntryId}
                  onOpenMilestone={handleOpenMilestoneFromJournal}
                  onOpenTaskJournal={(task, subtask) =>
                    handleOpenTaskJournal(task, subtask, 'journal', 'Journal')
                  }
                  onOpenTaskJournalById={handleOpenTaskJournalById}
                  onOpenDayJournal={(dayKey) => {
                    setDayJournalTarget({
                      dayKey,
                      returnTab: 'journal',
                      returnLabel: 'Journal',
                    });
                  }}
                  onCreateEntry={handleCreateJournalEntry}
                  onUpdateEntry={handleUpdateJournalEntry}
                  onTogglePin={handleToggleJournalPin}
                  onDeleteEntry={confirmDeleteJournalEntry}
                  onCreateLedgerEntry={handleCreateLedgerEntry}
                  onUpdateLedgerEntry={handleUpdateLedgerEntry}
                  onMarkLedgerReturned={handleMarkLedgerReturned}
                  onDeleteLedgerEntry={confirmDeleteLedgerEntry}
                  onRestoreArchivedTask={handleRestoreArchivedTask}
                  onDeleteWeeklySnapshot={handleDeleteWeeklySnapshot}
                  onToggleTask={handleToggleTask}
                  onToggleSubtask={handleToggleSubtask}
                  onToggleSubtaskChild={handleToggleSubtaskChild}
                  onSaveDailyLogNote={handleSaveDailyLogNote}
                  onOpenTaskEditor={(task) => setEditingTaskModalTarget(task)}
                  onOpenSubtaskEditor={(task, subtask) =>
                    setEditingSubtaskTarget({ task, subtask })
                  }
                  onCreateDailyTask={() => setCreatingDailyTaskOpen(true)}
                />
              )}

              {activeTab === 'settings' && (
                <SettingsView
                  uid={uid ?? 'guest'}
                  userDisplayName={displayName}
                  userEmail={displayEmail}
                  isGuest={isLocalMode}
                  storageMode={storageMode}
                  onSwitchStorageMode={(m) => void handleSwitchStorageMode(m)}
                  linkedDesktopFileName={linkedDesktopFile?.name ?? null}
                  onLinkDesktopFile={handleLinkDesktopFile}
                  onOpenDesktopFile={handleOpenDesktopFile}
                  onSaveToDesktopFileNow={handleSaveToDesktopFileNow}
                  hostStatus={hostStatus}
                  wsConnected={wsConnected}
                  isQuickSyncing={isQuickSyncing}
                  onQuickSyncPhone={() => void handleQuickSyncFromHeader()}
                  onOpenWifiHost={() => setWifiModalOpen(true)}
                  onLinkGoogleAccount={() => void handleSignIn()}
                  onOpenTimeBlocks={() => setActiveTab('blocks')}
                  preferences={preferences}
                  onUpdatePreferences={handleUpdatePreferences}
                  tasks={tasks}
                  blocks={blocks}
                  journalEntries={journalEntries}
                  aims={aims}
                  ledgerEntries={ledgerEntries}
                  onImportTasks={handleImportTasks}
                  onNotifyBanner={(message) => setToast({ message })}
                  onSignOut={handleSignOut}
                />
              )}
                </>
              )}
            </Suspense>
          )}
        </main>
      </div>

      {/* Wi-Fi Host & Mobile Sync Modal (lazy-loaded on open) */}
      {wifiModalOpen && (
        <Suspense fallback={null}>
          <WifiHostSyncModal
            isOpen={wifiModalOpen}
            onClose={() => setWifiModalOpen(false)}
            hostStatus={hostStatus}
            hostBackendAvailable={hostBackendAvailable}
            wsConnected={wsConnected}
            preferences={preferences}
            onUpdatePreferences={handleUpdatePreferences}
            buildLocalPayload={buildCurrentSyncPayload}
            onApplyMergedPayload={applyAuthoritativePayload}
            onOpenMasterReview={(session) => {
              setReviewError(null);
              setActiveReviewSession(session);
            }}
            onRefreshHostStatus={refreshHostStatus}
            onNotifyBanner={(message) => setToast({ message })}
          />
        </Suspense>
      )}

      {/* Separate Master Selection Review Window (opens whenever Tasks/Blocks differ) */}
      {activeReviewSession && (
        <Suspense fallback={null}>
          <SyncMasterReviewWindow
            session={activeReviewSession}
            isCommitting={isCommittingReview}
            errorMessage={reviewError}
            onCommit={handleCommitMasterReview}
            onDismiss={handleDismissMasterReview}
          />
        </Suspense>
      )}

      {/* Active Tasks Today or Overdue Tasks Modal (opened on double-tap Dashboard KPI) */}
      {activeOverdueModalMode && (
        <Suspense fallback={null}>
          <ActiveOverdueModal
            mode={activeOverdueModalMode}
            tasks={normalTasks}
            onClose={() => setActiveOverdueModalMode(null)}
            onToggleTask={handleToggleTask}
            onToggleSubtask={handleToggleSubtask}
            onDeleteTask={confirmDeleteTask}
            onMoveOverdueToActive={handleMoveOverdueTaskToActive}
            onMoveOverdueSubtaskToActive={handleMoveOverdueSubtaskToActive}
            onDeleteSubtask={confirmDeleteSubtask}
            onOpenTaskEditor={(task) => {
              setActiveOverdueModalMode(null);
              setEditingTaskModalTarget(task);
            }}
            onOpenSubtaskEditor={(task, subtask) => {
              setActiveOverdueModalMode(null);
              setEditingSubtaskTarget({ task, subtask });
            }}
            onOpenTaskJournal={(task, subtask) => {
              setActiveOverdueModalMode(null);
              handleOpenTaskJournal(task, subtask ?? null, activeTab, TAB_TITLES[activeTab].title);
            }}
          />
        </Suspense>
      )}

      {/* Create Daily Task Modal (opened from Journal) */}
      {creatingDailyTaskOpen && (
        <TaskEditorModal
          mode="create"
          initialTaskType="GENERAL"
          aims={aims}
          categories={allTaskCategories}
          onClose={() => setCreatingDailyTaskOpen(false)}
          onCreateTask={handleCreateTask}
          onUpdateTask={handleUpdateTask}
          onScheduleSubtaskAsBlock={(parentTask, subtask) => {
            setCreatingDailyTaskOpen(false);
            handleScheduleSubtaskAsBlock(parentTask, subtask);
          }}
        />
      )}

      {/* Create Task Modal (opened directly on Calendar page) */}
      {calendarCreateDueDate && (
        <TaskEditorModal
          key={`calendar_create_${calendarCreateDueDate}`}
          mode="create"
          initialDueDate={calendarCreateDueDate}
          aims={aims}
          categories={allTaskCategories}
          onClose={() => setCalendarCreateDueDate(null)}
          onCreateTask={handleCreateTask}
          onUpdateTask={handleUpdateTask}
          onScheduleSubtaskAsBlock={(parentTask, subtask) => {
            setCalendarCreateDueDate(null);
            handleScheduleSubtaskAsBlock(parentTask, subtask);
          }}
        />
      )}

      {/* Global Task Editor Modal (opened by double-tapping tasks or linked time blocks anywhere) */}
      {editingTaskModalTarget && (
        <TaskEditorModal
          key={editingTaskModalTarget.id}
          mode="edit"
          editingTask={
            tasks.find((t) => t.id === editingTaskModalTarget.id) ?? editingTaskModalTarget
          }
          parentTaskTitle={
            editingTaskModalTarget.parentTaskId
              ? tasks.find((t) => t.id === editingTaskModalTarget.parentTaskId)?.title ?? null
              : null
          }
          aims={aims}
          categories={allTaskCategories}
          onClose={() => setEditingTaskModalTarget(null)}
          onCreateTask={handleCreateTask}
          onUpdateTask={handleUpdateTask}
          onScheduleSubtaskAsBlock={(parentTask, subtask) => {
            setEditingTaskModalTarget(null);
            handleScheduleSubtaskAsBlock(parentTask, subtask);
          }}
        />
      )}

      {/* Global Subtask Editor Modal (opened by double-tapping or clicking edit on any subtask) */}
      {editingSubtaskTarget && (() => {
        const freshParent =
          tasks.find((t) => t.id === editingSubtaskTarget.task.id) ?? editingSubtaskTarget.task;
        const freshSub =
          (freshParent.subtasks ?? []).find((s) => s.id === editingSubtaskTarget.subtask.id) ??
          editingSubtaskTarget.subtask;
        return (
          <SubtaskEditorModal
            key={`${freshParent.id}_${freshSub.id}`}
            parentTaskTitle={freshParent.title}
            parentTaskPriority={resolveEffectiveTaskPriority(freshParent)}
            parentTaskCategory={freshParent.category}
            subtask={freshSub}
            categories={allTaskCategories}
            onClose={() => setEditingSubtaskTarget(null)}
            onSave={(updated) => handleUpdateSubtask(freshParent, updated)}
            onDelete={(subId) => confirmDeleteSubtask(freshParent, subId)}
            onScheduleBlock={(sub) => {
              setEditingSubtaskTarget(null);
              handleScheduleSubtaskAsBlock(freshParent, sub);
            }}
          />
        );
      })()}

      {/* Shared Sticky Bottom Multi-Select Action Bar */}
      <BulkSelectBar
        nestedDescendantCount={bulkTaskRollup.descendantIds.length}
        confirmDialogOpen={pendingDeleteConfirm !== null}
        onRequestDelete={handleRequestBulkDeleteConfirm}
      />

      {/* Shared In-App Delete Confirmation Dialog */}
      <DiscardConfirmDialog
        open={pendingDeleteConfirm !== null}
        title={pendingDeleteConfirm?.title ?? 'Confirm deletion'}
        message={
          pendingDeleteConfirm?.message ??
          'Are you sure you want to delete this item?'
        }
        confirmLabel={pendingDeleteConfirm?.confirmLabel ?? 'Delete'}
        cancelLabel="Cancel"
        secondaryAction={pendingDeleteConfirm?.secondaryAction}
        onCancel={() => setPendingDeleteConfirm(null)}
        onConfirm={() => {
          const current = pendingDeleteConfirm;
          setPendingDeleteConfirm(null);
          if (current) void current.onConfirm();
        }}
      />

      {/* Undo / Status Toast */}
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className={`cadence-toast fixed right-5 z-50 bg-[#181B22] dark:bg-[#232834] text-white border border-[#2E3442] dark:border-[#3A4254] px-4 py-2.5 rounded-xl flex items-center gap-3.5 text-xs font-medium shadow-lg ${
            bulkSession ? 'bottom-20' : 'bottom-5'
          }`}
        >
          <span className="max-w-[320px] truncate">{toast.message}</span>
          {(toast.undoTask || (toast.undoTasks && toast.undoTasks.length > 0) || toast.undoLedgerEntry) && (
            <button
              type="button"
              onClick={handleUndoDelete}
              className="inline-flex items-center gap-1 pl-3 border-l border-white/15 text-[#34D399] hover:text-white font-semibold whitespace-nowrap transition-colors cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>Undo</span>
            </button>
          )}
          {toast.actionLabel && toast.onAction && (
            <button
              type="button"
              onClick={() => {
                const fn = toast.onAction;
                setToast(null);
                fn?.();
              }}
              className="pl-3 border-l border-white/15 text-[#6C92FF] hover:text-white font-semibold whitespace-nowrap transition-colors cursor-pointer"
            >
              {toast.actionLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}

export default function App() {
  return (
    <ErrorBoundary>
      <BulkSelectProvider>
        <CadenceWorkspace />
      </BulkSelectProvider>
    </ErrorBoundary>
  );
}
