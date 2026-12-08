import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { onAuthStateChanged, signInWithPopup, signOut, type User } from 'firebase/auth';
import { collection, limit, onSnapshot, orderBy, query } from 'firebase/firestore';
import { Menu, Undo2, Wifi } from 'lucide-react';
import {
  auth,
  db,
  googleProvider,
  handleFirestoreError,
  OperationType,
} from './lib/firebase';
import {
  applyMergedLanPayloadToFirestore,
  cleanSubtasks,
  combineTwoTimeBlocks,
  createCadenceTask,
  createJournalEntry,
  createTimeBlock,
  deleteCadenceTask,
  deleteJournalEntry,
  deleteTimeBlock,
  importCadenceTasksBatch,
  restoreCadenceTask,
  toggleCadenceTaskCompleted,
  toggleJournalPin,
  toggleTimeBlockCompleted,
  updateCadenceTask,
  updateCadenceTaskSubtasks,
  updateJournalEntry,
  updateTimeBlock,
  type JournalEntryInput,
  type TaskPayloadInput,
  type TimeBlockInput,
} from './lib/cadenceFirestore';
import {
  computeJournalMetrics,
  formatNotesForTimeBlock,
  getTodayDayKey,
} from './lib/cadenceLogic';
import {
  mergeSyncPayloads,
  type LanHostStatusDto,
  type SyncPayloadDto,
} from './lib/lanSyncProtocol';
import {
  fromSyncPayload,
  loadLocalWorkspaceData,
  loadTombstones,
  saveLocalWorkspaceData,
  saveTombstones,
  toSyncPayload,
} from './lib/localWorkspaceStore';
import {
  CADENCE_LIMITS,
  DEFAULT_CADENCE_PREFERENCES,
  type CadencePreferences,
  type CadenceTab,
  type JournalEntryItem,
  type SubtaskItem,
  type TaskItem,
  type TaskPriority,
  type TimeBlockItem,
  type TombstoneMapSnapshot,
} from './types/cadence';
import { ErrorBoundary } from './components/ErrorBoundary';
import { SignInView } from './components/SignInView';
import { CadenceSidebar } from './components/CadenceSidebar';
import { DashboardView } from './components/DashboardView';
import { TasksView } from './components/TasksView';
import { CalendarView } from './components/CalendarView';
import { TimeBlockingView } from './components/TimeBlockingView';
import { JournalView } from './components/JournalView';
import { SettingsView } from './components/SettingsView';
import { WifiHostSyncModal } from './components/WifiHostSyncModal';

const GUEST_FLAG_KEY = 'cadence_guest_mode_v1';

const TAB_TITLES: Record<CadenceTab, { title: string; subtitle: string }> = {
  dashboard: {
    title: 'Dashboard',
    subtitle: "Today's progress, completion momentum, blocks, and reflection",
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
    subtitle: 'Daily reflection, mood check-ins, gratitude, and guided prompts',
  },
  settings: {
    title: 'Settings',
    subtitle: 'Local Wi-Fi Host sync, notifications, appearance, and JSON backup',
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

function readGuestFlag(): boolean {
  try {
    return localStorage.getItem(GUEST_FLAG_KEY) === '1';
  } catch {
    return false;
  }
}

function writeGuestFlag(enabled: boolean) {
  try {
    if (enabled) {
      localStorage.setItem(GUEST_FLAG_KEY, '1');
    } else {
      localStorage.removeItem(GUEST_FLAG_KEY);
    }
  } catch {
    // Ignore storage errors
  }
}

function CadenceWorkspace() {
  const [authReady, setAuthReady] = useState(false);
  const [user, setUser] = useState<User | null>(null);
  const [guestMode, setGuestMode] = useState<boolean>(() => readGuestFlag());
  const [isSigningIn, setIsSigningIn] = useState(false);
  const [authError, setAuthError] = useState<string | null>(null);
  const [fatalError, setFatalError] = useState<Error | null>(null);

  const [tasks, setTasks] = useState<TaskItem[]>([]);
  const [blocks, setBlocks] = useState<TimeBlockItem[]>([]);
  const [journalEntries, setJournalEntries] = useState<JournalEntryItem[]>([]);
  const [tombstones, setTombstones] = useState<TombstoneMapSnapshot>({
    deletedTasks: {},
    deletedBlocks: {},
    deletedJournalEntries: {},
  });
  const [isDataLoading, setIsDataLoading] = useState(true);

  const [activeTab, setActiveTab] = useState<CadenceTab>('dashboard');
  const [selectedDayKey, setSelectedDayKey] = useState<string>(() => getTodayDayKey());
  const [prefillBlockTask, setPrefillBlockTask] = useState<TaskItem | null>(null);
  const [prefillJournalDayKey, setPrefillJournalDayKey] = useState<string | null>(null);
  const [openTaskCreateNonce, setOpenTaskCreateNonce] = useState(0);
  const [prefillCreateDueDate, setPrefillCreateDueDate] = useState<string | null>(null);
  const [isMobileSidebarOpen, setIsMobileSidebarOpen] = useState(false);

  // Wi-Fi Host Sync state
  const [wifiModalOpen, setWifiModalOpen] = useState(false);
  const [hostStatus, setHostStatus] = useState<LanHostStatusDto | null>(null);
  const [wsConnected, setWsConnected] = useState(false);

  const [preferences, setPreferences] = useState<CadencePreferences>(
    DEFAULT_CADENCE_PREFERENCES,
  );

  const [toast, setToast] = useState<{
    message: string;
    undoTask?: TaskItem;
  } | null>(null);

  const alertedTaskKeysRef = useRef<Set<string>>(new Set());
  const digestSentDayRef = useRef<string | null>(null);
  const isApplyingRemoteSyncRef = useRef(false);
  const hasSyncedHostInitRef = useRef(false);

  // Keep latest refs for WebSocket / async merge handlers
  const latestDataRef = useRef({ tasks, blocks, journalEntries, tombstones });
  latestDataRef.current = { tasks, blocks, journalEntries, tombstones };

  if (fatalError) {
    throw fatalError;
  }

  const isGuest = !user && guestMode;
  const workspaceScopeKey = user ? user.uid : isGuest ? 'guest' : null;
  const uid = user?.uid ?? (isGuest ? 'guest' : null);

  // Firebase Auth listener
  useEffect(() => {
    const unsubscribe = onAuthStateChanged(auth, (nextUser) => {
      setUser(nextUser);
      setAuthReady(true);
      if (nextUser) {
        writeGuestFlag(false);
        setGuestMode(false);
        setPreferences(loadPreferences(nextUser.uid));
        setTombstones(loadTombstones(nextUser.uid));
      } else if (readGuestFlag()) {
        setGuestMode(true);
        setPreferences(loadPreferences('guest'));
        setTombstones(loadTombstones('guest'));
      } else {
        setTasks([]);
        setBlocks([]);
        setJournalEntries([]);
        setIsDataLoading(false);
      }
    });
    return unsubscribe;
  }, []);

  // Sync Tailwind dark class with user preference
  useEffect(() => {
    document.documentElement.classList.toggle('dark', preferences.darkMode);
  }, [preferences.darkMode]);

  // Load workspace data: Firestore (when Google signed in) OR localStorage (when Guest)
  useEffect(() => {
    if (!authReady || !workspaceScopeKey) return;

    if (isGuest) {
      const local = loadLocalWorkspaceData();
      setTasks(local.tasks);
      setBlocks(local.timeBlocks);
      setJournalEntries(local.journalEntries);
      setTombstones(loadTombstones('guest'));
      setIsDataLoading(false);
      return;
    }

    if (!user) return;
    const activeUid = user.uid;
    setIsDataLoading(true);

    let tasksReady = false;
    let blocksReady = false;
    let journalReady = false;
    const checkReady = () => {
      if (tasksReady && blocksReady && journalReady) {
        setIsDataLoading(false);
      }
    };

    const tasksPath = `users/${activeUid}/tasks`;
    const unsubTasks = onSnapshot(
      query(collection(db, 'users', activeUid, 'tasks'), orderBy('createdAt', 'desc'), limit(200)),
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

    return () => {
      unsubTasks();
      unsubBlocks();
      unsubJournal();
    };
  }, [authReady, workspaceScopeKey, isGuest, user]);

  // Persist guest workspace whenever tasks/blocks/journal change locally
  useEffect(() => {
    if (!isGuest || isDataLoading) return;
    saveLocalWorkspaceData({
      tasks,
      timeBlocks: blocks,
      journalEntries,
    });
  }, [isGuest, isDataLoading, tasks, blocks, journalEntries]);

  // Persist tombstones
  useEffect(() => {
    if (!workspaceScopeKey) return;
    saveTombstones(workspaceScopeKey, tombstones);
  }, [workspaceScopeKey, tombstones]);

  const buildCurrentSyncPayload = useCallback((): SyncPayloadDto => {
    const cur = latestDataRef.current;
    return toSyncPayload(cur.tasks, cur.blocks, cur.journalEntries, cur.tombstones);
  }, []);

  const applyMergedPayload = useCallback(
    async (incomingPayload: SyncPayloadDto) => {
      if (!workspaceScopeKey) return;
      const cur = latestDataRef.current;
      const localPayload = toSyncPayload(
        cur.tasks,
        cur.blocks,
        cur.journalEntries,
        cur.tombstones,
      );
      const mergeResult = mergeSyncPayloads(localPayload, incomingPayload, 'CadenceWebHost');
      const nextTombstones: TombstoneMapSnapshot = {
        deletedTasks: mergeResult.mergedPayload.deletedTaskIds,
        deletedBlocks: mergeResult.mergedPayload.deletedBlockIds,
        deletedJournalEntries: mergeResult.mergedPayload.deletedJournalIds,
      };

      isApplyingRemoteSyncRef.current = true;
      try {
        setTombstones(nextTombstones);
        saveTombstones(workspaceScopeKey, nextTombstones);

        if (isGuest) {
          const nextLocal = fromSyncPayload(mergeResult.mergedPayload, 'guest');
          setTasks(nextLocal.tasks);
          setBlocks(nextLocal.timeBlocks);
          setJournalEntries(nextLocal.journalEntries);
          saveLocalWorkspaceData(nextLocal);
        } else if (user) {
          await applyMergedLanPayloadToFirestore(
            user.uid,
            cur.tasks,
            cur.blocks,
            cur.journalEntries,
            mergeResult.mergedPayload,
          );
        }
      } finally {
        setTimeout(() => {
          isApplyingRemoteSyncRef.current = false;
        }, 120);
      }
    },
    [workspaceScopeKey, isGuest, user],
  );

  const refreshHostStatus = useCallback(async () => {
    try {
      const res = await fetch('/api/v1/host/status');
      if (res.ok) {
        const dto = (await res.json()) as LanHostStatusDto;
        setHostStatus(dto);
      }
    } catch {
      // Ignore if dev server is restarting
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
          };

          if (msg.status) {
            setHostStatus(msg.status);
          }

          if (msg.type === 'host:init' && msg.payload) {
            const hasRemoteData =
              msg.payload.tasks.length > 0 ||
              msg.payload.timeBlocks.length > 0 ||
              msg.payload.journalEntries.length > 0 ||
              Object.keys(msg.payload.deletedTaskIds ?? {}).length > 0;
            if (hasRemoteData && !hasSyncedHostInitRef.current) {
              hasSyncedHostInitRef.current = true;
              void applyMergedPayload(msg.payload);
            } else {
              hasSyncedHostInitRef.current = true;
            }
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
            if (msg.source !== 'WebBrowser') {
              void applyMergedPayload(msg.payload);
              setToast({ message: `Synced live from ${msg.source || 'Mobile'} over Wi-Fi` });
            }
          }
        } catch {
          // Ignore malformed WS message
        }
      };

      ws.onclose = () => {
        if (disposed) return;
        setWsConnected(false);
        reconnectTimer = setTimeout(connect, 3000);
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
  }, [workspaceScopeKey, isDataLoading, applyMergedPayload, refreshHostStatus]);

  // Push local workspace changes to the Wi-Fi Host endpoint so Android sees updates right away
  useEffect(() => {
    if (
      !workspaceScopeKey ||
      isDataLoading ||
      !preferences.wifiAutoSync ||
      isApplyingRemoteSyncRef.current
    ) {
      return;
    }

    const timer = setTimeout(() => {
      if (isApplyingRemoteSyncRef.current) return;
      const cur = latestDataRef.current;
      const payload = toSyncPayload(cur.tasks, cur.blocks, cur.journalEntries, cur.tombstones);
      const mode = hasSyncedHostInitRef.current ? 'replace' : 'merge';
      void fetch('/api/v1/host/state', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ mode, payload }),
      }).catch(() => {
        // Ignore transient network errors
      });
    }, 300);

    return () => clearTimeout(timer);
  }, [
    workspaceScopeKey,
    isDataLoading,
    preferences.wifiAutoSync,
    tasks,
    blocks,
    journalEntries,
    tombstones,
  ]);

  // Auto-dismiss toast after 5s
  useEffect(() => {
    if (!toast) return;
    const timer = setTimeout(() => setToast(null), 5000);
    return () => clearTimeout(timer);
  }, [toast]);

  // Local browser notification checks for due tasks & morning digest
  useEffect(() => {
    if (!uid || typeof Notification === 'undefined' || Notification.permission !== 'granted') {
      return;
    }

    const checkReminders = () => {
      const now = Date.now();
      const d = new Date(now);
      const todayKey = getTodayDayKey();

      if (preferences.dueTimeAlertsEnabled) {
        for (const t of tasks) {
          if (t.completed || !t.reminderEnabled || t.dueAtMillis == null) continue;
          const diff = now - t.dueAtMillis;
          const alertKey = `${t.id}_${t.dueAtMillis}`;
          if (diff >= 0 && diff <= 120000 && !alertedTaskKeysRef.current.has(alertKey)) {
            alertedTaskKeysRef.current.add(alertKey);
            new Notification('Cadence Task Due', {
              body: `${t.title} (${t.priority} · ${t.category})`,
            });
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
        new Notification('Cadence Morning Digest', {
          body: `You have ${activeCount} active task${activeCount === 1 ? '' : 's'} queued today.`,
        });
      }
    };

    const interval = setInterval(checkReminders, 30000);
    return () => clearInterval(interval);
  }, [
    uid,
    tasks,
    preferences.dueTimeAlertsEnabled,
    preferences.morningDigestEnabled,
    preferences.digestHour,
    preferences.digestMinute,
  ]);

  // Local interval focus reminders
  useEffect(() => {
    if (
      !uid ||
      typeof Notification === 'undefined' ||
      Notification.permission !== 'granted' ||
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
          new Notification('Cadence Focus Check-In', {
            body:
              activeCount > 0
                ? `${activeCount} active task${activeCount === 1 ? '' : 's'} remaining.`
                : 'Take a breath and check your time blocks.',
          });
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
  const activeTasksCount = useMemo(
    () => tasks.filter((t) => !t.completed).length,
    [tasks],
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
    const wasGuest = isGuest;
    const guestSnapshot = wasGuest
      ? toSyncPayload(tasks, blocks, journalEntries, tombstones)
      : null;

    try {
      const cred = await signInWithPopup(auth, googleProvider);
      writeGuestFlag(false);
      setGuestMode(false);
      if (
        wasGuest &&
        guestSnapshot &&
        cred.user &&
        (guestSnapshot.tasks.length > 0 ||
          guestSnapshot.timeBlocks.length > 0 ||
          guestSnapshot.journalEntries.length > 0)
      ) {
        await applyMergedLanPayloadToFirestore(
          cred.user.uid,
          [],
          [],
          [],
          guestSnapshot,
        );
        setToast({ message: 'Linked Google account & synced your Guest workspace to Cloud' });
      }
    } catch (err) {
      setAuthError(err instanceof Error ? err.message : 'Unable to sign in right now.');
    } finally {
      setIsSigningIn(false);
    }
  }

  function handleContinueAsGuest() {
    writeGuestFlag(true);
    setGuestMode(true);
    setPreferences(loadPreferences('guest'));
    setTombstones(loadTombstones('guest'));
  }

  async function handleSignOut() {
    if (isGuest) {
      writeGuestFlag(false);
      setGuestMode(false);
      return;
    }
    await signOut(auth);
  }

  // =====================================
  // TASK OPERATIONS (Cloud or Guest Local)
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

    if (isGuest) {
      const now = Date.now();
      const newId = `task_${now}_${Math.random().toString(36).slice(2, 7)}`;
      const nextTask: TaskItem = {
        id: newId,
        userId: 'guest',
        title: input.title.trim().slice(0, CADENCE_LIMITS.TITLE_MAX),
        notes: (input.notes ?? '').trim().slice(0, CADENCE_LIMITS.NOTES_MAX),
        priority: input.priority,
        category: input.category.trim() || 'Personal',
        dueAtMillis: input.dueAtMillis ?? null,
        reminderEnabled: Boolean(input.reminderEnabled),
        dailyReminderEnabled: Boolean(input.dailyReminderEnabled),
        dailyReminderHour: input.dailyReminderHour ?? 9,
        dailyReminderMinute: input.dailyReminderMinute ?? 0,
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
        const blockId = `blk_${now}_${Math.random().toString(36).slice(2, 7)}`;
        const newBlock: TimeBlockItem = {
          id: blockId,
          userId: 'guest',
          title: nextTask.title,
          notes: dueBlockNote,
          dayKey: todayKey,
          startMinuteOfDay: preferences.timeBlockDefaultStartMinute,
          durationMinutes: Math.max(5, Math.min(2880, preferences.timeBlockSlotMinutes)),
          priority: nextTask.priority,
          category: nextTask.category,
          linkedTaskId: newId,
          completed: false,
          createdAt: null,
          updatedAt: null,
          localCreatedAtMillis: now,
          localUpdatedAtMillis: now,
        };
        setBlocks((prev) => [...prev, newBlock]);
      }
      return;
    }

    try {
      const taskId = await createCadenceTask(uid, { ...input, subtasks: cleanSubs });
      if (options?.alsoCreateTimeBlock) {
        await createTimeBlock(uid, {
          title: input.title,
          notes: dueBlockNote,
          dayKey: todayKey,
          startMinuteOfDay: preferences.timeBlockDefaultStartMinute,
          durationMinutes: Math.max(5, Math.min(2880, preferences.timeBlockSlotMinutes)),
          priority: input.priority,
          category: input.category,
          linkedTaskId: taskId,
        });
      }
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async function handleToggleTask(task: TaskItem) {
    if (!uid) return;
    if (isGuest) {
      const now = Date.now();
      const nextCompleted = !task.completed;
      setTasks((prev) =>
        prev.map((t) =>
          t.id === task.id
            ? {
                ...t,
                completed: nextCompleted,
                completedAtMillis: nextCompleted ? now : null,
                localUpdatedAtMillis: now,
              }
            : t,
        ),
      );
      if (nextCompleted) setToast({ message: `Completed "${task.title}"` });
      return;
    }

    try {
      await toggleCadenceTaskCompleted(uid, task);
      if (!task.completed) {
        setToast({ message: `Completed "${task.title}"` });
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
    if (isGuest) {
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
                dueAtMillis: input.dueAtMillis ?? null,
                reminderEnabled: Boolean(input.reminderEnabled),
                dailyReminderEnabled: Boolean(input.dailyReminderEnabled),
                dailyReminderHour: input.dailyReminderHour ?? 9,
                dailyReminderMinute: input.dailyReminderMinute ?? 0,
                subtasks: cleanSubtasks(input.subtasks),
                completed: Boolean(input.completed),
                completedAtMillis: input.completed ? (input.completedAtMillis ?? now) : null,
                localUpdatedAtMillis: now,
              }
            : t,
        ),
      );
      return;
    }

    try {
      await updateCadenceTask(uid, taskId, input);
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async function handleUpdateSubtasksList(task: TaskItem, nextSubtasks: SubtaskItem[]) {
    if (!uid) return;
    const cleaned = cleanSubtasks(nextSubtasks);
    if (isGuest) {
      const now = Date.now();
      setTasks((prev) =>
        prev.map((t) =>
          t.id === task.id ? { ...t, subtasks: cleaned, localUpdatedAtMillis: now } : t,
        ),
      );
      return;
    }
    try {
      await updateCadenceTaskSubtasks(uid, task.id, cleaned);
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async function handleToggleSubtask(task: TaskItem, subtaskId: string) {
    const next = (task.subtasks ?? []).map((s) =>
      s.id === subtaskId ? { ...s, completed: !s.completed } : s,
    );
    await handleUpdateSubtasksList(task, next);
  }

  async function handleAddSubtask(task: TaskItem, title: string) {
    const cleanTitle = title.trim().slice(0, CADENCE_LIMITS.SUBTASK_TITLE_MAX);
    if (!cleanTitle) return;
    const existing = task.subtasks ?? [];
    if (existing.length >= CADENCE_LIMITS.SUBTASKS_MAX) return;
    const next: SubtaskItem[] = [
      ...existing,
      {
        id: `sub_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        title: cleanTitle,
        completed: false,
      },
    ];
    await handleUpdateSubtasksList(task, next);
  }

  async function handleDeleteSubtask(task: TaskItem, subtaskId: string) {
    const next = (task.subtasks ?? []).filter((s) => s.id !== subtaskId);
    await handleUpdateSubtasksList(task, next);
  }

  async function handleDeleteTask(task: TaskItem) {
    if (!uid) return;
    const now = Date.now();
    setTombstones((prev) => ({
      ...prev,
      deletedTasks: { ...prev.deletedTasks, [task.id]: now },
    }));

    if (isGuest) {
      setTasks((prev) => prev.filter((t) => t.id !== task.id));
      setToast({ message: `Deleted "${task.title}"`, undoTask: task });
      return;
    }

    try {
      await deleteCadenceTask(uid, task.id);
      setToast({ message: `Deleted "${task.title}"`, undoTask: task });
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async function handleUndoDelete() {
    if (!uid || !toast?.undoTask) return;
    const target = toast.undoTask;
    setToast(null);
    setTombstones((prev) => {
      const nextDeleted = { ...prev.deletedTasks };
      delete nextDeleted[target.id];
      return { ...prev, deletedTasks: nextDeleted };
    });

    if (isGuest) {
      const now = Date.now();
      setTasks((prev) => [{ ...target, localUpdatedAtMillis: now }, ...prev]);
      return;
    }

    try {
      await restoreCadenceTask(uid, target);
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  // =====================================
  // TIME BLOCK OPERATIONS
  // =====================================

  async function handleCreateBlock(input: TimeBlockInput) {
    if (!uid) return;
    if (isGuest) {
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
    if (isGuest) {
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
    if (isGuest) {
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

  async function handleCombineTwoBlocks(first: TimeBlockItem, second: TimeBlockItem) {
    if (!uid) return;
    if (isGuest) {
      const now = Date.now();
      const ordered = [first, second].sort((a, b) => a.startMinuteOfDay - b.startMinuteOfDay);
      const primary = ordered[0];
      const secondary = ordered[1];
      setTombstones((prev) => ({
        ...prev,
        deletedBlocks: { ...prev.deletedBlocks, [secondary.id]: now },
      }));
      setBlocks((prev) =>
        prev
          .filter((b) => b.id !== secondary.id)
          .map((b) =>
            b.id === primary.id
              ? {
                  ...b,
                  title: `${primary.title} + ${secondary.title}`.slice(0, CADENCE_LIMITS.TITLE_MAX),
                  notes: [primary.notes, secondary.notes]
                    .filter(Boolean)
                    .join('\n')
                    .slice(0, CADENCE_LIMITS.NOTES_MAX),
                  durationMinutes: Math.min(
                    CADENCE_LIMITS.DURATION_MAX,
                    primary.durationMinutes + secondary.durationMinutes,
                  ),
                  linkedTaskId: primary.linkedTaskId ?? secondary.linkedTaskId ?? null,
                  completed: primary.completed && secondary.completed,
                  localUpdatedAtMillis: now,
                }
              : b,
          ),
      );
      setToast({ message: 'Combined 2 time blocks' });
      return;
    }

    try {
      setTombstones((prev) => ({
        ...prev,
        deletedBlocks: { ...prev.deletedBlocks, [second.id]: Date.now() },
      }));
      await combineTwoTimeBlocks(uid, first, second);
      setToast({ message: 'Combined 2 time blocks' });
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

    if (isGuest) {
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

  async function handleCreateJournalEntry(input: JournalEntryInput) {
    if (!uid) return;
    if (isGuest) {
      const now = Date.now();
      const entryId = `jrn_${now}_${Math.random().toString(36).slice(2, 7)}`;
      const entry: JournalEntryItem = {
        id: entryId,
        userId: 'guest',
        dayKey: input.dayKey,
        title: input.title.trim().slice(0, CADENCE_LIMITS.TITLE_MAX),
        content: input.content.trim().slice(0, CADENCE_LIMITS.JOURNAL_CONTENT_MAX),
        mood: input.mood,
        energyLevel: Math.max(1, Math.min(5, Math.round(input.energyLevel))),
        gratitude: input.gratitude.trim().slice(0, CADENCE_LIMITS.GRATITUDE_MAX),
        promptQuestion: input.promptQuestion.trim().slice(0, CADENCE_LIMITS.PROMPT_Q_MAX),
        promptAnswer: input.promptAnswer.trim().slice(0, CADENCE_LIMITS.PROMPT_A_MAX),
        tags: input.tags,
        pinned: Boolean(input.pinned),
        createdAt: null,
        updatedAt: null,
        localCreatedAtMillis: now,
        localUpdatedAtMillis: now,
      };
      setJournalEntries((prev) => [entry, ...prev]);
      setToast({ message: 'Journal reflection saved' });
      return;
    }

    try {
      await createJournalEntry(uid, input);
      setToast({ message: 'Journal reflection saved' });
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async function handleUpdateJournalEntry(entryId: string, input: JournalEntryInput) {
    if (!uid) return;
    if (isGuest) {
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
                energyLevel: Math.max(1, Math.min(5, Math.round(input.energyLevel))),
                gratitude: input.gratitude.trim().slice(0, CADENCE_LIMITS.GRATITUDE_MAX),
                promptQuestion: input.promptQuestion.trim().slice(0, CADENCE_LIMITS.PROMPT_Q_MAX),
                promptAnswer: input.promptAnswer.trim().slice(0, CADENCE_LIMITS.PROMPT_A_MAX),
                tags: input.tags,
                pinned: Boolean(input.pinned),
                localUpdatedAtMillis: now,
              }
            : j,
        ),
      );
      return;
    }

    try {
      await updateJournalEntry(uid, entryId, input);
    } catch (err) {
      setFatalError(err instanceof Error ? err : new Error(String(err)));
    }
  }

  async function handleToggleJournalPin(entry: JournalEntryItem) {
    if (!uid) return;
    if (isGuest) {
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

    if (isGuest) {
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

  async function handleImportTasks(rawTasks: Array<Partial<TaskItem> & { title?: string }>) {
    if (!uid) return 0;
    if (isGuest) {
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
          dueAtMillis: typeof t.dueAtMillis === 'number' ? t.dueAtMillis : null,
          reminderEnabled: Boolean(t.reminderEnabled),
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

  if (!authReady) {
    return (
      <div className="min-h-screen bg-[#F6F7FB] dark:bg-[#111318] flex items-center justify-center text-sm text-[#5E6678] dark:text-[#A2ABB9]">
        Loading Cadence workspace...
      </div>
    );
  }

  if (!user && !guestMode) {
    return (
      <SignInView
        onSignIn={handleSignIn}
        onContinueAsGuest={handleContinueAsGuest}
        isSigningIn={isSigningIn}
        authError={authError}
      />
    );
  }

  const headerMeta = TAB_TITLES[activeTab];
  const todayFormatted = new Date().toLocaleDateString('en-US', {
    weekday: 'long',
    month: 'short',
    day: 'numeric',
  });

  return (
    <div className="h-screen w-screen overflow-hidden bg-[#F6F7FB] dark:bg-[#111318] text-[#1A1D24] dark:text-[#F2F4F8] flex">
      {/* Mobile Drawer Backdrop */}
      {isMobileSidebarOpen && (
        <div
          onClick={() => setIsMobileSidebarOpen(false)}
          className="fixed inset-0 z-30 bg-[#1A1D24]/40 md:hidden"
        />
      )}

      {/* Left Navigation Sidebar */}
      <div
        className={`fixed inset-y-0 left-0 z-40 md:static md:block h-full transition-transform duration-150 ${
          isMobileSidebarOpen ? 'translate-x-0' : '-translate-x-full md:translate-x-0'
        }`}
      >
        <CadenceSidebar
          activeTab={activeTab}
          onSelectTab={(tab) => {
            setActiveTab(tab);
            setIsMobileSidebarOpen(false);
          }}
          activeTasksCount={activeTasksCount}
          todayBlocksCount={todayBlocksCount}
          journalStreak={journalStreak}
          darkMode={preferences.darkMode}
          onToggleDarkMode={() => handleUpdatePreferences({ darkMode: !preferences.darkMode })}
          userDisplayName={user?.displayName ?? 'Guest User'}
          userEmail={user?.email ?? 'Local Wi-Fi Host'}
          isGuest={isGuest}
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
        <header className="px-5 md:px-8 py-4 border-b border-[#E7ECF3] dark:border-[#272C38] bg-[#F6F7FB] dark:bg-[#111318] flex items-center justify-between gap-4 shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <button
              type="button"
              onClick={() => setIsMobileSidebarOpen(true)}
              aria-label="Open navigation menu"
              className="md:hidden w-9 h-9 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] flex items-center justify-center text-[#1A1D24] dark:text-[#F2F4F8] shrink-0 cursor-pointer"
            >
              <Menu className="w-4 h-4" />
            </button>
            <div className="min-w-0">
              <div className="flex items-baseline gap-3">
                <h1 className="font-display text-xl md:text-2xl font-bold tracking-tight text-[#1A1D24] dark:text-[#F2F4F8] truncate">
                  {headerMeta.title}
                </h1>
                <span className="hidden sm:inline text-xs text-[#5E6678] dark:text-[#A2ABB9] whitespace-nowrap">
                  {todayFormatted}
                </span>
              </div>
              <p className="hidden sm:block text-xs text-[#5E6678] dark:text-[#A2ABB9] truncate mt-0.5">
                {headerMeta.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            <div className="hidden sm:flex items-center gap-2 text-xs font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9] whitespace-nowrap">
              <span>{activeTasksCount} active</span>
              <span aria-hidden="true">·</span>
              <span>{todayBlocksCount} blocks today</span>
            </div>

            <button
              type="button"
              onClick={() => setWifiModalOpen(true)}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap cursor-pointer"
            >
              <Wifi
                className={`w-3.5 h-3.5 ${
                  wsConnected ? 'text-[#149E73]' : 'text-[#D97706]'
                }`}
              />
              <span>Wi-Fi Sync</span>
            </button>
          </div>
        </header>

        <main className="flex-1 min-h-0 overflow-y-auto px-5 md:px-8 py-6">
          {isDataLoading ? (
            <div className="max-w-5xl mx-auto grid grid-cols-1 md:grid-cols-3 gap-4 animate-pulse">
              {[0, 1, 2].map((card) => (
                <div
                  key={card}
                  className="h-32 rounded-2xl bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48]"
                />
              ))}
            </div>
          ) : (
            <>
              {activeTab === 'dashboard' && (
                <DashboardView
                  tasks={tasks}
                  blocks={blocks}
                  journalEntries={journalEntries}
                  scheduledBlockTaskIds={scheduledBlockTaskIds}
                  onToggleTask={handleToggleTask}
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

              {activeTab === 'tasks' && (
                <TasksView
                  tasks={tasks}
                  scheduledBlockTaskIds={scheduledBlockTaskIds}
                  openCreateNonce={openTaskCreateNonce}
                  prefillCreateDueDate={prefillCreateDueDate}
                  onClearPrefillCreateDueDate={() => setPrefillCreateDueDate(null)}
                  onCreateTask={handleCreateTask}
                  onToggleTask={handleToggleTask}
                  onUpdateTask={handleUpdateTask}
                  onToggleSubtask={handleToggleSubtask}
                  onAddSubtask={handleAddSubtask}
                  onDeleteSubtask={handleDeleteSubtask}
                  onDeleteTask={handleDeleteTask}
                  onScheduleTaskAsBlock={(task) => {
                    setSelectedDayKey(todayKey);
                    setPrefillBlockTask(task);
                    setActiveTab('blocks');
                  }}
                />
              )}

              {activeTab === 'calendar' && (
                <CalendarView
                  tasks={tasks}
                  blocks={blocks}
                  journalEntries={journalEntries}
                  onToggleTask={handleToggleTask}
                  onCreateTaskForDay={(dayKey) => {
                    setPrefillCreateDueDate(dayKey);
                    setOpenTaskCreateNonce((n) => n + 1);
                    setActiveTab('tasks');
                  }}
                  onOpenBlocksForDay={(dayKey) => {
                    setSelectedDayKey(dayKey);
                    setActiveTab('blocks');
                  }}
                  onOpenJournalForDay={(dayKey) => {
                    setPrefillJournalDayKey(dayKey);
                    setActiveTab('journal');
                  }}
                />
              )}

              {activeTab === 'blocks' && (
                <TimeBlockingView
                  blocks={blocks}
                  tasks={tasks}
                  selectedDayKey={selectedDayKey}
                  onChangeDayKey={setSelectedDayKey}
                  prefillTask={prefillBlockTask}
                  onClearPrefillTask={() => setPrefillBlockTask(null)}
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
                  onCombineTwoBlocks={handleCombineTwoBlocks}
                  onDeleteBlock={handleDeleteBlock}
                />
              )}

              {activeTab === 'journal' && (
                <JournalView
                  entries={journalEntries}
                  prefillDayKey={prefillJournalDayKey}
                  onClearPrefillDayKey={() => setPrefillJournalDayKey(null)}
                  onCreateEntry={handleCreateJournalEntry}
                  onUpdateEntry={handleUpdateJournalEntry}
                  onTogglePin={handleToggleJournalPin}
                  onDeleteEntry={handleDeleteJournalEntry}
                />
              )}

              {activeTab === 'settings' && (
                <SettingsView
                  uid={uid ?? 'guest'}
                  userDisplayName={user?.displayName ?? 'Guest User'}
                  userEmail={user?.email ?? 'Local Wi-Fi Host'}
                  isGuest={isGuest}
                  hostStatus={hostStatus}
                  onOpenWifiHost={() => setWifiModalOpen(true)}
                  onLinkGoogleAccount={() => void handleSignIn()}
                  onOpenTimeBlocks={() => setActiveTab('blocks')}
                  preferences={preferences}
                  onUpdatePreferences={handleUpdatePreferences}
                  tasks={tasks}
                  blocks={blocks}
                  journalEntries={journalEntries}
                  onImportTasks={handleImportTasks}
                  onNotifyBanner={(message) => setToast({ message })}
                  onSignOut={handleSignOut}
                />
              )}
            </>
          )}
        </main>
      </div>

      {/* Wi-Fi Host & Mobile Sync Modal */}
      <WifiHostSyncModal
        isOpen={wifiModalOpen}
        onClose={() => setWifiModalOpen(false)}
        hostStatus={hostStatus}
        wsConnected={wsConnected}
        preferences={preferences}
        onUpdatePreferences={handleUpdatePreferences}
        buildLocalPayload={buildCurrentSyncPayload}
        onApplyMergedPayload={applyMergedPayload}
        onRefreshHostStatus={refreshHostStatus}
        onNotifyBanner={(message) => setToast({ message })}
      />

      {/* Undo / Status Toast */}
      {toast && (
        <div
          role="status"
          className="fixed bottom-5 right-5 z-50 bg-[#1A1D24] dark:bg-[#232732] text-white border border-[#343A48] px-4 py-2.5 rounded-xl flex items-center gap-4 text-xs shadow-sm"
        >
          <span>{toast.message}</span>
          {toast.undoTask && (
            <button
              type="button"
              onClick={handleUndoDelete}
              className="inline-flex items-center gap-1 text-[#34D399] hover:text-white font-medium whitespace-nowrap cursor-pointer"
            >
              <Undo2 className="w-3.5 h-3.5" />
              <span>Undo</span>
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
      <CadenceWorkspace />
    </ErrorBoundary>
  );
}
