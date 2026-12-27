import { useState, type ChangeEvent, type ReactNode } from 'react';
import {
  Bell,
  BellOff,
  Check,
  ChevronRight,
  Clock,
  Cloud,
  Copy,
  Download,
  FolderOpen,
  HardDrive,
  Moon,
  Save,
  Smartphone,
  Sun,
  Upload,
  User,
  Wallet,
  Wifi,
  X,
} from 'lucide-react';
import { firebaseConfig } from '../lib/firebase';
import {
  formatDurationShort,
  formatLedgerAmount,
  formatMinuteOfDay,
} from '../lib/cadenceLogic';
import { isFileSystemAccessSupported } from '../lib/localWorkspaceStore';
import type { LanHostStatusDto } from '../lib/lanSyncProtocol';
import {
  CADENCE_LIMITS,
  normalizeCustomMoodLabel,
  type AimItem,
  type CadencePreferences,
  type DesktopStorageMode,
  type IntervalNotificationMode,
  type JournalEntryItem,
  type LedgerEntryItem,
  type TaskItem,
  type TimeBlockItem,
} from '../types/cadence';

interface SettingsViewProps {
  uid: string;
  userDisplayName: string;
  userEmail: string;
  isGuest: boolean;
  storageMode: DesktopStorageMode;
  onSwitchStorageMode: (mode: DesktopStorageMode) => void;
  linkedDesktopFileName: string | null;
  onLinkDesktopFile: () => Promise<void>;
  onOpenDesktopFile: () => Promise<void>;
  onSaveToDesktopFileNow: () => Promise<void>;
  hostStatus: LanHostStatusDto | null;
  wsConnected?: boolean;
  isQuickSyncing?: boolean;
  onQuickSyncPhone?: () => void;
  onOpenWifiHost: () => void;
  onLinkGoogleAccount: () => void;
  onOpenTimeBlocks: () => void;
  preferences: CadencePreferences;
  onUpdatePreferences: (patch: Partial<CadencePreferences>) => void;
  tasks: TaskItem[];
  blocks: TimeBlockItem[];
  journalEntries: JournalEntryItem[];
  aims?: AimItem[];
  ledgerEntries?: LedgerEntryItem[];
  onImportTasks: (rawTasks: Array<Partial<TaskItem> & { title?: string }>) => Promise<number>;
  onNotifyBanner: (message: string) => void;
  onSignOut: () => void;
}

type SettingsSegmentId =
  | 'storage'
  | 'wifi'
  | 'blocks'
  | 'ledger'
  | 'notifications'
  | 'appearance'
  | 'backup'
  | 'account';

export function SettingsView({
  uid,
  userDisplayName,
  userEmail,
  isGuest,
  storageMode,
  onSwitchStorageMode,
  linkedDesktopFileName,
  onLinkDesktopFile,
  onOpenDesktopFile,
  onSaveToDesktopFileNow,
  hostStatus,
  wsConnected = false,
  isQuickSyncing = false,
  onQuickSyncPhone,
  onOpenWifiHost,
  onLinkGoogleAccount,
  onOpenTimeBlocks,
  preferences,
  onUpdatePreferences,
  tasks,
  blocks,
  journalEntries,
  aims = [],
  ledgerEntries = [],
  onImportTasks,
  onNotifyBanner,
  onSignOut,
}: SettingsViewProps) {
  const [notifPermission, setNotifPermission] = useState<NotificationPermission>(
    typeof Notification !== 'undefined' ? Notification.permission : 'default',
  );
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [importText, setImportText] = useState('');
  const [importStatus, setImportStatus] = useState<string | null>(null);
  const [isImporting, setIsImporting] = useState(false);
  const [newCustomMoodDraft, setNewCustomMoodDraft] = useState('');
  const [openSegments, setOpenSegments] = useState<Record<SettingsSegmentId, boolean>>({
    storage: false,
    wifi: false,
    blocks: false,
    ledger: false,
    notifications: false,
    appearance: false,
    backup: false,
    account: false,
  });

  function toggleSegment(id: SettingsSegmentId) {
    setOpenSegments((prev) => ({ ...prev, [id]: !prev[id] }));
  }

  const fsApiSupported = isFileSystemAccessSupported();

  const digestTimeValue = `${String(preferences.digestHour).padStart(2, '0')}:${String(
    preferences.digestMinute,
  ).padStart(2, '0')}`;

  const androidXmlSnippet = `<resources>\n    <string name="firestore_database_id" translatable="false">${firebaseConfig.firestoreDatabaseId}</string>\n</resources>`;

  async function handleEnableNotifications() {
    if (typeof Notification === 'undefined') {
      onNotifyBanner('Browser notifications are not supported in this browser.');
      return;
    }
    const result = await Notification.requestPermission();
    setNotifPermission(result);
    if (result === 'granted') {
      onNotifyBanner('Notifications enabled for Cadence alerts.');
    }
  }

  function handleSendTestAlert() {
    if (typeof Notification !== 'undefined' && Notification.permission === 'granted') {
      new Notification('Cadence Morning Digest', {
        body: `You have ${tasks.filter((t) => !t.completed).length} active tasks in your workspace.`,
      });
      onNotifyBanner('Sent desktop notification test alert.');
    } else {
      onNotifyBanner(
        `Morning Digest Preview: ${tasks.filter((t) => !t.completed).length} active tasks ready today.`,
      );
    }
  }

  async function handleCopy(val: string, key: string) {
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Clipboard blocked
    }
  }

  function handleExportAll() {
    const payload = {
      exportedAt: new Date().toISOString(),
      app: 'Cadence',
      projectId: firebaseConfig.projectId,
      databaseId: firebaseConfig.firestoreDatabaseId,
      tasks: tasks.map((t) => ({
        title: t.title,
        notes: t.notes,
        priority: t.priority,
        category: t.category,
        dueAtMillis: t.dueAtMillis ?? null,
        reminderEnabled: t.reminderEnabled,
        dailyReminderEnabled: Boolean(t.dailyReminderEnabled),
        dailyReminderHour: t.dailyReminderHour ?? 9,
        dailyReminderMinute: t.dailyReminderMinute ?? 0,
        dailyReminderRandomEnabled: Boolean(t.dailyReminderRandomEnabled),
        dailyReminderRandomCount: t.dailyReminderRandomCount ?? 2,
        dailyReminderRandomStartHour: t.dailyReminderRandomStartHour ?? 9,
        dailyReminderRandomEndHour: t.dailyReminderRandomEndHour ?? 21,
        completed: t.completed,
        completedAtMillis: t.completedAtMillis ?? null,
        subtasks: t.subtasks ?? [],
      })),
      timeBlocks: blocks.map((b) => ({
        title: b.title,
        notes: b.notes,
        dayKey: b.dayKey,
        startMinuteOfDay: b.startMinuteOfDay,
        durationMinutes: b.durationMinutes,
        priority: b.priority,
        category: b.category,
        linkedTaskId: b.linkedTaskId ?? null,
        completed: b.completed,
      })),
      journalEntries: journalEntries.map((j) => ({
        dayKey: j.dayKey,
        title: j.title,
        content: j.content,
        mood: j.mood,
        customMood: j.mood === 'OTHER' ? (j.customMood ?? null) : null,
        energyLevel: j.energyLevel,
        gratitude: j.gratitude,
        promptQuestion: j.promptQuestion,
        promptAnswer: j.promptAnswer,
        tags: j.tags,
        pinned: j.pinned,
      })),
      aims: aims.map((a) => ({
        title: a.title,
        description: a.description,
        category: a.category,
        priority: a.priority,
        horizon: a.horizon,
        horizonYears: a.horizon === 'YEARS' ? (a.horizonYears ?? 5) : null,
        targetDateKey: a.targetDateKey ?? null,
        status: a.status,
        achievedAtMillis: a.achievedAtMillis ?? null,
        milestones: a.milestones ?? [],
      })),
      ledgerEntries: ledgerEntries.map((l) => ({
        type: l.type,
        itemKind: l.itemKind,
        title: l.title,
        counterparty: l.counterparty,
        notes: l.notes,
        principalAmount: l.principalAmount,
        currencySymbol: l.currencySymbol ?? null,
        startDateKey: l.startDateKey,
        dueDateKey: l.dueDateKey,
        dueTimeMinutes: l.dueTimeMinutes ?? null,
        dueAtMillis: l.dueAtMillis,
        returnedDateKey: l.returnedDateKey ?? null,
        status: l.status,
        paymentCycle: l.paymentCycle,
        interestEnabled: Boolean(l.interestEnabled),
        interestType: l.interestType,
        interestRatePercent: l.interestRatePercent,
        interestRatePeriod: l.interestRatePeriod,
        compoundFrequency: l.compoundFrequency,
        reminderEnabled: Boolean(l.reminderEnabled),
      })),
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], { type: 'application/json' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `cadence-backup-${new Date().toISOString().slice(0, 10)}.json`;
    a.click();
    URL.revokeObjectURL(url);
  }

  function handleFileChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setImportText(reader.result);
        setImportStatus(null);
      }
    };
    reader.readAsText(file);
  }

  async function handleImport() {
    if (!importText.trim() || isImporting) return;
    setIsImporting(true);
    setImportStatus(null);
    try {
      const parsed = JSON.parse(importText) as unknown;
      const list = Array.isArray(parsed)
        ? parsed
        : parsed && typeof parsed === 'object' && Array.isArray((parsed as { tasks?: unknown }).tasks)
          ? (parsed as { tasks: unknown[] }).tasks
          : null;
      if (!list) {
        setImportStatus('JSON must be an array of tasks or an object with a "tasks" array.');
        return;
      }
      const count = await onImportTasks(
        list as Array<Partial<TaskItem> & { title?: string }>,
      );
      setImportStatus(
        count > 0
          ? `Imported ${count} task${count === 1 ? '' : 's'} into Cadence.`
          : 'No valid tasks found.',
      );
      if (count > 0) setImportText('');
    } catch {
      setImportStatus('Invalid JSON file or syntax.');
    } finally {
      setIsImporting(false);
    }
  }

  function renderSegmentCard(opts: {
    id: SettingsSegmentId;
    icon: ReactNode;
    iconBgClass: string;
    title: string;
    subtitle: string;
    summary: string;
    summaryToneClass?: string;
    children: ReactNode;
  }) {
    const isOpen = openSegments[opts.id];
    return (
      <section className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl overflow-hidden transition-colors">
        <button
          type="button"
          onClick={() => toggleSegment(opts.id)}
          aria-expanded={isOpen}
          className="w-full px-5 py-4 flex items-center justify-between gap-4 text-left hover:bg-[#F6F7FB] dark:hover:bg-[#232732]/60 transition-colors cursor-pointer"
        >
          <div className="flex items-center gap-3.5 min-w-0">
            <div
              className={`w-10 h-10 rounded-xl flex items-center justify-center shrink-0 ${opts.iconBgClass}`}
            >
              {opts.icon}
            </div>
            <div className="min-w-0">
              <h2 className="font-display text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                {opts.title}
              </h2>
              <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] truncate">
                {opts.subtitle}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3 shrink-0">
            <span
              className={`hidden sm:inline text-xs font-medium whitespace-nowrap ${
                opts.summaryToneClass ?? 'text-[#5E6678] dark:text-[#8E97A6]'
              }`}
            >
              {opts.summary}
            </span>
            <span className="w-7 h-7 rounded-lg bg-[#F6F7FB] dark:bg-[#232834] border border-[#E3E8F0] dark:border-[#2E3442] flex items-center justify-center text-[#5E6678] dark:text-[#9CA5B4] transition-transform duration-150">
              <ChevronRight
                className={`w-4 h-4 transition-transform duration-150 ${
                  isOpen ? 'rotate-90' : ''
                }`}
              />
            </span>
          </div>
        </button>

        {isOpen && (
          <div className="cadence-expand px-5 pb-5 pt-4 border-t border-[#E3E8F0] dark:border-[#272D3B] space-y-4">
            {opts.children}
          </div>
        )}
      </section>
    );
  }

  return (
    <div className="max-w-3xl mx-auto space-y-3 pb-10">
      {/* 1. Desktop App & Local Data Storage */}
      {renderSegmentCard({
        id: 'storage',
        icon: <HardDrive className="w-5 h-5" />,
        iconBgClass:
          'bg-[#E7EEFF] dark:bg-[#1E326E] text-[#153494] dark:text-[#DCE6FF]',
        title: 'Desktop App & Local Data Storage',
        subtitle: 'Choose local disk storage or Firebase Cloud with instant startup cache',
        summary: storageMode === 'local' ? 'Local On-Device' : 'Cloud + Cache',
        summaryToneClass: 'text-[#149E73] dark:text-[#34D399]',
        children: (
          <>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <button
                type="button"
                onClick={() => onSwitchStorageMode('local')}
                className={`p-4 rounded-xl border text-left transition-colors cursor-pointer ${
                  storageMode === 'local'
                    ? 'border-[#149E73] bg-[#DDF5EC]/50 dark:bg-[#0D4D3A]/40'
                    : 'border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#181B22] hover:bg-[#EDF0F7] dark:hover:bg-[#232732]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                    Local On-Device (Desktop)
                  </span>
                  {storageMode === 'local' && <Check className="w-4 h-4 text-[#149E73]" />}
                </div>
                <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] mt-1">
                  Stores everything locally on this computer for instant open and direct Wi-Fi mobile sync.
                </p>
              </button>

              <button
                type="button"
                onClick={() => onSwitchStorageMode('cloud')}
                className={`p-4 rounded-xl border text-left transition-colors cursor-pointer ${
                  storageMode === 'cloud'
                    ? 'border-[#4772FA] bg-[#E7EEFF]/60 dark:bg-[#1E326E]/40'
                    : 'border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#181B22] hover:bg-[#EDF0F7] dark:hover:bg-[#232732]'
                }`}
              >
                <div className="flex items-center justify-between">
                  <span className="text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                    Firebase Cloud + Local Cache
                  </span>
                  {storageMode === 'cloud' && <Check className="w-4 h-4 text-[#4772FA]" />}
                </div>
                <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] mt-1">
                  Syncs via Google Firebase Firestore with an instant local startup cache when opening.
                </p>
              </button>
            </div>

            <div className="bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] rounded-xl p-4 space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-[#5E6678] dark:text-[#A2ABB9]">Desktop Host Disk File:</span>
                <span className="font-mono text-[#1A1D24] dark:text-[#F2F4F8] break-all">
                  {hostStatus?.storageFilePath ?? '.cadence-host-state.json'}
                </span>
              </div>

              <label className="flex items-center justify-between text-xs cursor-pointer">
                <span className="text-[#5E6678] dark:text-[#A2ABB9]">
                  Auto-save workspace changes directly to desktop disk file
                </span>
                <input
                  type="checkbox"
                  checked={preferences.desktopAutoSaveToDisk}
                  onChange={(e) =>
                    onUpdatePreferences({ desktopAutoSaveToDisk: e.target.checked })
                  }
                  className="w-4 h-4 accent-[#149E73]"
                />
              </label>

              {fsApiSupported && (
                <div className="pt-2 border-t border-[#E7ECF3] dark:border-[#272C38] flex flex-wrap items-center justify-between gap-3">
                  <div className="text-xs">
                    <p className="font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                      {linkedDesktopFileName
                        ? `Linked Local File: ${linkedDesktopFileName}`
                        : 'Choose a custom local .json database file'}
                    </p>
                    <p className="text-[#5E6678] dark:text-[#A2ABB9]">
                      {linkedDesktopFileName
                        ? 'Edits automatically write to this file on your computer'
                        : 'Great when packaging as a desktop app to save in Documents/Cadence'}
                    </p>
                  </div>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => void onLinkDesktopFile()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#4772FA] text-white text-xs font-medium cursor-pointer"
                    >
                      <Save className="w-3.5 h-3.5" />
                      <span>{linkedDesktopFileName ? 'Change File' : 'Link New File'}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => void onOpenDesktopFile()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] cursor-pointer"
                    >
                      <FolderOpen className="w-3.5 h-3.5" />
                      <span>Open File</span>
                    </button>
                    {linkedDesktopFileName && (
                      <button
                        type="button"
                        onClick={() => void onSaveToDesktopFileNow()}
                        className="px-3 py-1.5 rounded-lg border border-[#149E73]/40 text-xs font-medium text-[#149E73] cursor-pointer"
                      >
                        Write Now
                      </button>
                    )}
                  </div>
                </div>
              )}
            </div>
          </>
        ),
      })}

      {/* 2. Local Wi-Fi Host & Android Sync */}
      {renderSegmentCard({
        id: 'wifi',
        icon: <Wifi className="w-5 h-5" />,
        iconBgClass:
          'bg-[#DDF5EC] dark:bg-[#0D4D3A] text-[#0A4D38] dark:text-[#C4FAEA]',
        title: 'Local Wi-Fi Host & Android Sync',
        subtitle: 'Pair and sync directly with Cadence Android over Wi-Fi or Windows Hotspot',
        summary: wsConnected
          ? 'Wi-Fi Host Ready'
          : hostStatus?.pairingToken
            ? `Key ${hostStatus.pairingToken}`
            : 'Wi-Fi Connecting',
        summaryToneClass: wsConnected
          ? 'text-[#149E73] dark:text-[#34D399]'
          : 'text-[#D97706] dark:text-[#FBBF24]',
        children: (
          <>
            <button
              type="button"
              onClick={onOpenWifiHost}
              className="w-full min-h-[38px] px-3.5 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#2C3240] bg-[#F6F7FB] dark:bg-[#181B22] hover:bg-white dark:hover:bg-[#232834] hover:border-[#BFC8D8] dark:hover:border-[#3A4254] flex items-center justify-between gap-2 text-xs transition-colors duration-150 cursor-pointer"
            >
              <span className="flex items-center gap-2 min-w-0">
                <Wifi
                  className={`w-3.5 h-3.5 shrink-0 ${
                    wsConnected
                      ? 'text-[#149E73] dark:text-[#34D399]'
                      : 'text-[#D97706] dark:text-[#FBBF24]'
                  }`}
                />
                <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8] truncate">
                  {wsConnected ? 'Wi-Fi Host Ready' : 'Wi-Fi Connecting'}
                </span>
              </span>
              <span
                className={`w-1.5 h-1.5 rounded-full shrink-0 ${
                  wsConnected ? 'bg-[#149E73]' : 'bg-[#D97706]'
                }`}
              />
            </button>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
              <div className="bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] rounded-xl p-3.5">
                <span className="text-[#5E6678] dark:text-[#A2ABB9]">Host URL for Mobile</span>
                <p className="font-mono font-medium text-[#4772FA] dark:text-[#6C92FF] mt-1 break-all">
                  {hostStatus?.suggestedHotspotUrl ?? 'http://192.168.137.1:8765'}
                </p>
              </div>
              <div className="bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] rounded-xl p-3.5">
                <span className="text-[#5E6678] dark:text-[#A2ABB9]">Pairing Key</span>
                <p className="font-mono font-bold tracking-wider text-[#1A1D24] dark:text-[#F2F4F8] mt-1">
                  {hostStatus?.pairingToken ?? 'Loading...'}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2">
              {preferences.wifiPhoneUrl.trim() && onQuickSyncPhone && (
                <button
                  type="button"
                  disabled={isQuickSyncing}
                  onClick={onQuickSyncPhone}
                  className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl bg-[#149E73] hover:bg-[#0F835F] disabled:opacity-50 text-white text-xs font-semibold whitespace-nowrap transition-colors duration-150 cursor-pointer"
                >
                  <Wifi className={`w-3.5 h-3.5 ${isQuickSyncing ? 'animate-pulse' : ''}`} />
                  <span>{isQuickSyncing ? 'Syncing...' : 'Sync Phone'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={onOpenWifiHost}
                className="inline-flex items-center gap-1.5 px-4 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8] whitespace-nowrap transition-colors duration-150 cursor-pointer"
              >
                <Wifi
                  className={`w-3.5 h-3.5 ${
                    wsConnected ? 'text-[#149E73]' : 'text-[#D97706]'
                  }`}
                />
                <span>Wi-Fi Setup</span>
              </button>
            </div>
          </>
        ),
      })}

      {/* 3. Time Blocking Defaults */}
      {renderSegmentCard({
        id: 'blocks',
        icon: <Clock className="w-5 h-5" />,
        iconBgClass:
          'bg-[#E7EEFF] dark:bg-[#1E326E] text-[#4772FA] dark:text-[#6C92FF]',
        title: 'Time Blocking Defaults',
        subtitle: 'Default block size, start minute, and daily planning window',
        summary: `${formatDurationShort(preferences.timeBlockSlotMinutes)} · ${formatMinuteOfDay(
          preferences.timeBlockDefaultStartMinute,
        )}`,
        summaryToneClass: 'font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]',
        children: (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div className="space-y-1 text-xs text-[#5E6678] dark:text-[#A2ABB9]">
              <p>
                Default slot size:{' '}
                <span className="font-mono font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                  {formatDurationShort(preferences.timeBlockSlotMinutes)}
                </span>
              </p>
              <p>
                Default start time:{' '}
                <span className="font-mono font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                  {formatMinuteOfDay(preferences.timeBlockDefaultStartMinute)}
                </span>
              </p>
            </div>
            <button
              type="button"
              onClick={onOpenTimeBlocks}
              className="px-4 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] cursor-pointer"
            >
              Customize in Blocks
            </button>
          </div>
        ),
      })}

      {/* 3b. Lending & Currency */}
      {renderSegmentCard({
        id: 'ledger',
        icon: <Wallet className="w-5 h-5" />,
        iconBgClass:
          'bg-[#FEF3C7] dark:bg-[#4B3309] text-[#D97706] dark:text-[#FBBF24]',
        title: 'Lending & Currency',
        subtitle: 'Default currency symbol for lending, borrowing, leasing, and rentals',
        summary: preferences.defaultCurrencySymbol.trim()
          ? `Symbol: ${preferences.defaultCurrencySymbol.trim()}`
          : 'Plain numbers',
        summaryToneClass: 'font-mono text-[#5E6678] dark:text-[#A2ABB9]',
        children: (
          <div className="space-y-4">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 items-end">
              <label className="space-y-1.5 block">
                <span className="text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                  Default Currency Symbol
                </span>
                <input
                  type="text"
                  maxLength={CADENCE_LIMITS.LEDGER_CURRENCY_MAX}
                  value={preferences.defaultCurrencySymbol}
                  onChange={(e) =>
                    onUpdatePreferences({ defaultCurrencySymbol: e.target.value })
                  }
                  placeholder="Blank = plain numbers (e.g. $, ₹, €)"
                  className="w-full px-3 py-2 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#181B22] text-sm font-mono text-[#1A1D24] dark:text-[#F2F4F8] focus:outline-none focus:border-[#4772FA]"
                />
              </label>

              <div className="px-3.5 py-2 rounded-xl border border-[#E7ECF3] dark:border-[#272C38] bg-[#F6F7FB] dark:bg-[#181B22] flex items-center justify-between text-xs">
                <span className="text-[#5E6678] dark:text-[#A2ABB9]">Preview</span>
                <span className="font-mono tabular-nums font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                  {formatLedgerAmount(1250.5, preferences.defaultCurrencySymbol)}
                </span>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-1.5">
              {['', '$', '₹', '€', '£', '¥'].map((sym) => {
                const active = preferences.defaultCurrencySymbol === sym;
                return (
                  <button
                    key={sym || 'plain'}
                    type="button"
                    onClick={() => onUpdatePreferences({ defaultCurrencySymbol: sym })}
                    className={`px-2.5 py-1 rounded-lg border text-xs font-mono transition-colors cursor-pointer ${
                      active
                        ? 'border-[#4772FA] bg-[#E7EEFF] dark:bg-[#1E326E] text-[#153494] dark:text-[#DCE6FF]'
                        : 'border-[#D5DCE6] dark:border-[#343A48] text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8]'
                    }`}
                  >
                    {sym || 'Plain'}
                  </button>
                );
              })}
            </div>

            <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
              Leave blank to show plain numbers. You can also override the currency symbol on
              individual ledger entries.
            </p>
          </div>
        ),
      })}

      {/* 4. Push Notifications & Morning Digest */}
      {renderSegmentCard({
        id: 'notifications',
        icon:
          notifPermission === 'granted' ? (
            <Bell className="w-5 h-5" />
          ) : (
            <BellOff className="w-5 h-5" />
          ),
        iconBgClass:
          notifPermission === 'granted'
            ? 'bg-[#DDF5EC] dark:bg-[#0D4D3A] text-[#149E73] dark:text-[#34D399]'
            : 'bg-[#FDE8E9] dark:bg-[#4E171B] text-[#E13B44] dark:text-[#FF6B72]',
        title: 'Push Notifications & Reminders',
        subtitle: 'Due alerts, morning digest schedule, and interval check-ins',
        summary: `${preferences.morningDigestEnabled ? `Digest ${digestTimeValue}` : 'Digest Off'} · ${preferences.intervalNotificationMode}`,
        children: (
          <>
            {notifPermission !== 'granted' && (
              <div className="bg-[#FEF3C7]/60 dark:bg-[#4B3309]/40 border border-[#D97706]/30 rounded-xl p-4 space-y-3">
                <p className="text-sm font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                  Desktop browser notifications are currently{' '}
                  {notifPermission === 'denied' ? 'blocked' : 'disabled'}
                </p>
                <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                  Grant notification permission so due-time alerts, daily reminders, and your
                  morning digest reach your desktop notifications.
                </p>
                <button
                  type="button"
                  onClick={handleEnableNotifications}
                  className="px-4 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3860DF] text-white text-xs font-semibold cursor-pointer"
                >
                  Enable notifications
                </button>
              </div>
            )}

            <div className="space-y-4">
              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                    Task due-time alerts
                  </p>
                  <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                    Notify when scheduled tasks or daily reminders are due
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={preferences.dueTimeAlertsEnabled}
                  onChange={(e) => onUpdatePreferences({ dueTimeAlertsEnabled: e.target.checked })}
                  aria-label="Task due-time alerts"
                  className="w-5 h-5 accent-[#4772FA] cursor-pointer"
                />
              </div>

              <div className="flex items-center justify-between gap-4">
                <div>
                  <p className="text-sm font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                    Daily morning digest
                  </p>
                  <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                    Daily summary of today&apos;s tasks and top priority
                  </p>
                </div>
                <input
                  type="checkbox"
                  checked={preferences.morningDigestEnabled}
                  onChange={(e) => onUpdatePreferences({ morningDigestEnabled: e.target.checked })}
                  aria-label="Daily morning digest"
                  className="w-5 h-5 accent-[#4772FA] cursor-pointer"
                />
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <label className="flex items-center justify-between px-4 py-2.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#181B22] text-xs">
                  <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8]">Digest time</span>
                  <input
                    type="time"
                    value={digestTimeValue}
                    onChange={(e) => {
                      const [hh, mm] = e.target.value.split(':').map(Number);
                      onUpdatePreferences({
                        digestHour: Number.isFinite(hh) ? hh : 8,
                        digestMinute: Number.isFinite(mm) ? mm : 0,
                      });
                    }}
                    className="font-mono tabular-nums bg-transparent text-[#1A1D24] dark:text-[#F2F4F8] focus:outline-none"
                  />
                </label>

                <button
                  type="button"
                  onClick={handleSendTestAlert}
                  className="px-4 py-2.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#181B22] hover:bg-[#F6F7FB] dark:hover:bg-[#232732] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] cursor-pointer"
                >
                  Test alert
                </button>
              </div>
            </div>

            <div className="pt-4 border-t border-[#E7ECF3] dark:border-[#272C38] space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-sm font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                    Interval Focus Reminders
                  </p>
                  <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                    Periodic check-ins at fixed or randomized intervals
                  </p>
                </div>
                <div className="flex items-center gap-1 p-1 rounded-xl bg-[#EDF0F7] dark:bg-[#181B22]">
                  {(['OFF', 'SPECIFIED', 'RANDOM'] as IntervalNotificationMode[]).map((mode) => (
                    <button
                      key={mode}
                      type="button"
                      onClick={() =>
                        onUpdatePreferences({
                          intervalNotificationMode: mode,
                          intervalNotificationsEnabled: mode !== 'OFF',
                        })
                      }
                      className={`px-3 py-1 rounded-lg text-xs font-medium cursor-pointer ${
                        preferences.intervalNotificationMode === mode
                          ? 'bg-white dark:bg-[#1C2029] text-[#4772FA] dark:text-[#6C92FF]'
                          : 'text-[#5E6678] dark:text-[#A2ABB9]'
                      }`}
                    >
                      {mode}
                    </button>
                  ))}
                </div>
              </div>

              {preferences.intervalNotificationMode === 'SPECIFIED' && (
                <label className="flex items-center justify-between text-xs bg-[#F6F7FB] dark:bg-[#181B22] rounded-xl px-4 py-2.5">
                  <span className="text-[#1A1D24] dark:text-[#F2F4F8]">Every (minutes)</span>
                  <input
                    type="number"
                    min={5}
                    max={240}
                    value={preferences.specifiedIntervalMinutes}
                    onChange={(e) =>
                      onUpdatePreferences({ specifiedIntervalMinutes: Number(e.target.value) || 30 })
                    }
                    className="w-20 text-right font-mono tabular-nums bg-transparent text-[#1A1D24] dark:text-[#F2F4F8]"
                  />
                </label>
              )}

              {preferences.intervalNotificationMode === 'RANDOM' && (
                <div className="grid grid-cols-2 gap-3 text-xs">
                  <label className="flex items-center justify-between bg-[#F6F7FB] dark:bg-[#181B22] rounded-xl px-4 py-2.5">
                    <span className="text-[#1A1D24] dark:text-[#F2F4F8]">Min (min)</span>
                    <input
                      type="number"
                      min={5}
                      max={180}
                      value={preferences.randomMinIntervalMinutes}
                      onChange={(e) =>
                        onUpdatePreferences({ randomMinIntervalMinutes: Number(e.target.value) || 15 })
                      }
                      className="w-16 text-right font-mono tabular-nums bg-transparent text-[#1A1D24] dark:text-[#F2F4F8]"
                    />
                  </label>
                  <label className="flex items-center justify-between bg-[#F6F7FB] dark:bg-[#181B22] rounded-xl px-4 py-2.5">
                    <span className="text-[#1A1D24] dark:text-[#F2F4F8]">Max (min)</span>
                    <input
                      type="number"
                      min={10}
                      max={360}
                      value={preferences.randomMaxIntervalMinutes}
                      onChange={(e) =>
                        onUpdatePreferences({ randomMaxIntervalMinutes: Number(e.target.value) || 60 })
                      }
                      className="w-16 text-right font-mono tabular-nums bg-transparent text-[#1A1D24] dark:text-[#F2F4F8]"
                    />
                  </label>
                </div>
              )}

              {preferences.intervalNotificationMode !== 'OFF' && (
                <label className="flex items-center justify-between text-xs pt-1 cursor-pointer">
                  <span className="text-[#5E6678] dark:text-[#A2ABB9]">
                    Pause overnight quiet hours (10:00 PM – 8:00 AM)
                  </span>
                  <input
                    type="checkbox"
                    checked={preferences.intervalPauseOvernight}
                    onChange={(e) =>
                      onUpdatePreferences({ intervalPauseOvernight: e.target.checked })
                    }
                    className="w-4 h-4 accent-[#4772FA]"
                  />
                </label>
              )}
            </div>
          </>
        ),
      })}

      {/* 5. Appearance */}
      {renderSegmentCard({
        id: 'appearance',
        icon: preferences.darkMode ? <Moon className="w-5 h-5" /> : <Sun className="w-5 h-5" />,
        iconBgClass: preferences.darkMode
          ? 'bg-[#1E326E] text-[#6C92FF]'
          : 'bg-[#FEF3C7] text-[#D97706]',
        title: 'Appearance',
        subtitle: 'Switch between Cadence Light and Dark modes',
        summary: preferences.darkMode ? 'Dark Mode' : 'Light Mode',
        children: (
          <div className="space-y-4">
            <div className="flex items-center justify-between gap-4">
              <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                Choose your preferred workspace color theme
              </p>
              <div className="flex items-center gap-1 p-1 rounded-xl bg-[#EDF0F7] dark:bg-[#181B22]">
                <button
                  type="button"
                  onClick={() => onUpdatePreferences({ darkMode: false })}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                    !preferences.darkMode
                      ? 'bg-white text-[#1A1D24]'
                      : 'text-[#5E6678] dark:text-[#A2ABB9]'
                  }`}
                >
                  Light
                </button>
                <button
                  type="button"
                  onClick={() => onUpdatePreferences({ darkMode: true })}
                  className={`px-3 py-1.5 rounded-lg text-xs font-medium cursor-pointer ${
                    preferences.darkMode
                      ? 'bg-[#1C2029] text-[#F2F4F8]'
                      : 'text-[#5E6678] dark:text-[#A2ABB9]'
                  }`}
                >
                  Dark
                </button>
              </div>
            </div>

            <div className="pt-4 border-t border-[#E7ECF3] dark:border-[#272C38] flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <label
                  htmlFor="cadence-motivation-label-input"
                  className="block text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8]"
                >
                  Dashboard Motivation Label
                </label>
                <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] mt-0.5">
                  Customize the word shown at the top of your Dashboard
                </p>
              </div>
              <div className="flex items-center gap-2">
                <input
                  id="cadence-motivation-label-input"
                  type="text"
                  maxLength={40}
                  value={preferences.motivationLabel ?? 'Motivation'}
                  onChange={(e) =>
                    onUpdatePreferences({ motivationLabel: e.target.value })
                  }
                  onBlur={(e) => {
                    const trimmed = e.target.value.trim();
                    onUpdatePreferences({
                      motivationLabel: trimmed || 'Motivation',
                    });
                  }}
                  placeholder="Motivation"
                  className="w-44 px-3 py-1.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#181B22] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
                />
                {(preferences.motivationLabel?.trim() || 'Motivation') !== 'Motivation' && (
                  <button
                    type="button"
                    onClick={() => onUpdatePreferences({ motivationLabel: 'Motivation' })}
                    className="px-2.5 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] text-[11px] font-medium text-[#5E6678] dark:text-[#A2ABB9] hover:text-[#1A1D24] dark:hover:text-[#F2F4F8] cursor-pointer"
                  >
                    Reset
                  </button>
                )}
              </div>
            </div>

            <div className="pt-4 border-t border-[#E7ECF3] dark:border-[#272C38] space-y-2.5">
              <div>
                <p className="text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                  Saved Custom Moods
                </p>
                <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9] mt-0.5">
                  Reusable custom moods shown across Journal, Aims, and Tasks mood selectors
                </p>
              </div>
              <div className="flex flex-wrap items-center gap-2">
                <input
                  type="text"
                  maxLength={CADENCE_LIMITS.CUSTOM_MOOD_MAX}
                  value={newCustomMoodDraft}
                  onChange={(e) => setNewCustomMoodDraft(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key !== 'Enter') return;
                    e.preventDefault();
                    const clean = normalizeCustomMoodLabel(newCustomMoodDraft);
                    if (!clean) return;
                    const existing = preferences.customMoods ?? [];
                    if (!existing.some((m) => m.toLowerCase() === clean.toLowerCase())) {
                      onUpdatePreferences({
                        customMoods: [...existing, clean].slice(0, CADENCE_LIMITS.CUSTOM_MOODS_MAX),
                      });
                    }
                    setNewCustomMoodDraft('');
                  }}
                  placeholder="Add custom mood (e.g., Focused)"
                  className="w-56 px-3 py-1.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-[#F6F7FB] dark:bg-[#181B22] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] focus:border-[#4772FA] focus:outline-none"
                />
                <button
                  type="button"
                  onClick={() => {
                    const clean = normalizeCustomMoodLabel(newCustomMoodDraft);
                    if (!clean) return;
                    const existing = preferences.customMoods ?? [];
                    if (!existing.some((m) => m.toLowerCase() === clean.toLowerCase())) {
                      onUpdatePreferences({
                        customMoods: [...existing, clean].slice(0, CADENCE_LIMITS.CUSTOM_MOODS_MAX),
                      });
                    }
                    setNewCustomMoodDraft('');
                  }}
                  className="px-3 py-1.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] cursor-pointer"
                >
                  Add
                </button>
              </div>
              {(preferences.customMoods ?? []).length > 0 && (
                <div className="flex flex-wrap gap-1.5 pt-1">
                  {(preferences.customMoods ?? []).map((moodLabel) => (
                    <span
                      key={moodLabel}
                      className="inline-flex items-center gap-1 pl-2.5 pr-1.5 py-1 rounded-lg border border-[#D8B4FE] dark:border-[#5B21B6] bg-[#F5F3FF] dark:bg-[#2E1065]/40 text-[11px] font-medium text-[#6D28D9] dark:text-[#DDD6FE]"
                    >
                      <span>{moodLabel}</span>
                      <button
                        type="button"
                        onClick={() =>
                          onUpdatePreferences({
                            customMoods: (preferences.customMoods ?? []).filter(
                              (m) => m !== moodLabel,
                            ),
                          })
                        }
                        aria-label={`Remove custom mood "${moodLabel}"`}
                        className="p-0.5 rounded hover:bg-[#EDE9FE] dark:hover:bg-[#4C1D95]/60 cursor-pointer"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </span>
                  ))}
                </div>
              )}
            </div>
          </div>
        ),
      })}

      {/* 6. Cloud Sync & JSON Backup */}
      {renderSegmentCard({
        id: 'backup',
        icon: <Smartphone className="w-5 h-5" />,
        iconBgClass:
          'bg-[#E7EEFF] dark:bg-[#1E326E] text-[#4772FA] dark:text-[#6C92FF]',
        title: 'Cloud Sync & JSON Backup',
        subtitle: isGuest
          ? 'Export full workspace backup or import tasks JSON'
          : 'Shared Firebase schema and JSON export/import backup',
        summary: isGuest ? `${tasks.length} tasks · Backup` : 'Cloud Synced',
        summaryToneClass: 'text-[#149E73] dark:text-[#34D399]',
        children: (
          <>
            {!isGuest && (
              <>
                <div className="flex items-center justify-between text-xs text-[#149E73] dark:text-[#34D399]">
                  <span className="inline-flex items-center gap-1.5 font-medium">
                    <Cloud className="w-4 h-4" />
                    <span>Shared Firebase Cloud Firestore schema</span>
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 text-xs">
                  <div className="bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] rounded-xl p-3.5 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[#5E6678] dark:text-[#A2ABB9]">Firebase Project ID</span>
                      <button
                        type="button"
                        onClick={() => handleCopy(firebaseConfig.projectId, 'proj')}
                        className="text-[#4772FA] dark:text-[#6C92FF] hover:underline cursor-pointer"
                      >
                        {copiedKey === 'proj' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <p className="font-mono text-[#1A1D24] dark:text-[#F2F4F8] break-all">
                      {firebaseConfig.projectId}
                    </p>
                  </div>

                  <div className="bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] rounded-xl p-3.5 space-y-1">
                    <div className="flex items-center justify-between">
                      <span className="text-[#5E6678] dark:text-[#A2ABB9]">Firestore Database ID</span>
                      <button
                        type="button"
                        onClick={() => handleCopy(firebaseConfig.firestoreDatabaseId, 'db')}
                        className="text-[#4772FA] dark:text-[#6C92FF] hover:underline cursor-pointer"
                      >
                        {copiedKey === 'db' ? 'Copied' : 'Copy'}
                      </button>
                    </div>
                    <p className="font-mono text-[#1A1D24] dark:text-[#F2F4F8] break-all">
                      {firebaseConfig.firestoreDatabaseId}
                    </p>
                  </div>
                </div>

                <div className="space-y-2">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-medium text-[#5E6678] dark:text-[#A2ABB9]">
                      Android config XML (<span className="font-mono">firebase_applet_config.xml</span>):
                    </span>
                    <button
                      type="button"
                      onClick={() => handleCopy(androidXmlSnippet, 'xml')}
                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] cursor-pointer"
                    >
                      {copiedKey === 'xml' ? (
                        <>
                          <Check className="w-3 h-3 text-[#149E73]" />
                          <span>Copied</span>
                        </>
                      ) : (
                        <>
                          <Copy className="w-3 h-3" />
                          <span>Copy XML</span>
                        </>
                      )}
                    </button>
                  </div>
                  <pre className="bg-[#F6F7FB] dark:bg-[#181B22] border border-[#E7ECF3] dark:border-[#272C38] rounded-xl p-3.5 text-xs font-mono text-[#1A1D24] dark:text-[#F2F4F8] overflow-x-auto">
                    {androidXmlSnippet}
                  </pre>
                  <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                    Signed in as{' '}
                    <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8]">{userEmail}</span> ·
                    UID: <span className="font-mono">{uid}</span>
                  </p>
                </div>
              </>
            )}

            <div className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                    Backup &amp; Task Import (JSON)
                  </p>
                  <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                    Export all {aims.length} aims, {tasks.length} tasks, {blocks.length} blocks,{' '}
                    {journalEntries.length} journal entries, and {ledgerEntries.length} ledger
                    entries, or import tasks JSON.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={handleExportAll}
                    className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] cursor-pointer"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Export Backup</span>
                  </button>
                  <label className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl border border-[#D5DCE6] dark:border-[#343A48] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] cursor-pointer">
                    <Upload className="w-3.5 h-3.5" />
                    <span>Load JSON</span>
                    <input
                      type="file"
                      accept="application/json,.json"
                      onChange={handleFileChange}
                      className="hidden"
                    />
                  </label>
                </div>
              </div>

              {importText && (
                <div className="space-y-2">
                  <textarea
                    rows={4}
                    value={importText}
                    onChange={(e) => setImportText(e.target.value)}
                    className="w-full text-xs font-mono bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl p-3 text-[#1A1D24] dark:text-[#F2F4F8]"
                  />
                  <button
                    type="button"
                    disabled={isImporting}
                    onClick={handleImport}
                    className="px-4 py-2 rounded-xl bg-[#4772FA] text-white text-xs font-semibold cursor-pointer"
                  >
                    {isImporting ? 'Importing...' : 'Import Tasks'}
                  </button>
                </div>
              )}

              {importStatus && <p className="text-xs font-medium text-[#149E73]">{importStatus}</p>}
            </div>
          </>
        ),
      })}

      {/* 7. Account Session */}
      {renderSegmentCard({
        id: 'account',
        icon: <User className="w-5 h-5" />,
        iconBgClass:
          'bg-[#EDF0F7] dark:bg-[#232732] text-[#1A1D24] dark:text-[#F2F4F8]',
        title: 'Account Session',
        subtitle: isGuest ? 'Local Desktop Session (Wi-Fi Host)' : userDisplayName,
        summary: isGuest ? 'On-Device Mode' : userEmail || 'Signed in',
        children: (
          <div className="flex flex-wrap items-center justify-between gap-4">
            <div>
              <p className="text-sm font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                {isGuest ? 'Local Desktop Session (Wi-Fi Host)' : userDisplayName}
              </p>
              <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                {isGuest
                  ? 'All data stored locally on this computer. Link Google anytime to enable cloud sync.'
                  : userEmail}
              </p>
            </div>
            <div className="flex items-center gap-2.5">
              {isGuest && (
                <button
                  type="button"
                  onClick={onLinkGoogleAccount}
                  className="px-4 py-2 rounded-xl bg-[#4772FA] hover:bg-[#3860DF] text-white text-xs font-semibold cursor-pointer"
                >
                  Link Google Account
                </button>
              )}
              <button
                type="button"
                onClick={onSignOut}
                className="px-4 py-2 rounded-xl border border-[#E13B44]/40 text-xs font-semibold text-[#E13B44] hover:bg-[#FDE8E9]/40 cursor-pointer"
              >
                {isGuest ? 'Switch Account' : 'Sign out'}
              </button>
            </div>
          </div>
        ),
      })}
    </div>
  );
}
