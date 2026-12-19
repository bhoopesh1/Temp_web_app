import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  History,
  Laptop,
  Radar,
  RefreshCw,
  RotateCcw,
  Smartphone,
  Wifi,
  X,
} from 'lucide-react';
import {
  generatePairingToken,
  validateLocalPeerUrl,
  type DiscoveredLanPhone,
  type LanHostStatusDto,
  type PendingSyncSessionDto,
  type SyncPayloadDto,
} from '../lib/lanSyncProtocol';
import type { CadencePreferences } from '../types/cadence';
import { DiscardConfirmDialog, useModalDismissGuard } from './ModalDismissGuard';

interface WifiHostSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  hostStatus: LanHostStatusDto | null;
  hostBackendAvailable: boolean | null;
  wsConnected: boolean;
  preferences: CadencePreferences;
  onUpdatePreferences: (patch: Partial<CadencePreferences>) => void;
  buildLocalPayload: () => SyncPayloadDto;
  onApplyMergedPayload: (merged: SyncPayloadDto) => Promise<void>;
  onOpenMasterReview: (session: PendingSyncSessionDto) => void;
  onRefreshHostStatus: () => Promise<void>;
  onNotifyBanner: (message: string) => void;
}

type SafeJsonResult<T> =
  | { kind: 'json'; ok: boolean; status: number; data: T }
  | { kind: 'html'; status: number }
  | { kind: 'invalid'; status: number; preview: string };

async function readJsonSafe<T>(res: globalThis.Response): Promise<SafeJsonResult<T>> {
  const text = await res.text();
  const trimmed = text.trimStart();
  const contentType = (res.headers.get('content-type') || '').toLowerCase();
  if (
    trimmed.startsWith('<!doctype') ||
    trimmed.startsWith('<html') ||
    trimmed.startsWith('<') ||
    contentType.includes('text/html')
  ) {
    return { kind: 'html', status: res.status };
  }
  try {
    return { kind: 'json', ok: res.ok, status: res.status, data: JSON.parse(text) as T };
  } catch {
    return { kind: 'invalid', status: res.status, preview: text.slice(0, 120) };
  }
}

function normalizeAndroidLanInput(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) return '';
  if (/^https:\/\/(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.|127\.|localhost)/i.test(trimmed)) {
    return `http://${trimmed.slice('https://'.length)}`;
  }
  return trimmed;
}

export function WifiHostSyncModal({
  isOpen,
  onClose,
  hostStatus,
  hostBackendAvailable,
  wsConnected,
  preferences,
  onUpdatePreferences,
  buildLocalPayload,
  onApplyMergedPayload,
  onOpenMasterReview,
  onRefreshHostStatus,
  onNotifyBanner,
}: WifiHostSyncModalProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [customTokenInput, setCustomTokenInput] = useState('');
  const [localFallbackToken, setLocalFallbackToken] = useState(() => generatePairingToken(6));
  const [phoneUrl, setPhoneUrl] = useState(preferences.wifiPhoneUrl);
  const [discoveredPhones, setDiscoveredPhones] = useState<DiscoveredLanPhone[]>([]);
  const [isScanningPhones, setIsScanningPhones] = useState(false);
  const [isCheckingPhone, setIsCheckingPhone] = useState(false);
  const [isSyncingPhone, setIsSyncingPhone] = useState(false);
  const [isUpdatingToken, setIsUpdatingToken] = useState(false);
  const [isRestoringBackup, setIsRestoringBackup] = useState<string | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);
  const [baselinePhoneUrl, setBaselinePhoneUrl] = useState(preferences.wifiPhoneUrl);

  useEffect(() => {
    if (isOpen) {
      setPhoneUrl(preferences.wifiPhoneUrl);
      setBaselinePhoneUrl(preferences.wifiPhoneUrl);
      setCustomTokenInput('');
      void onRefreshHostStatus();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, onRefreshHostStatus]);

  const isDirty = customTokenInput.trim().length > 0 || phoneUrl !== baselinePhoneUrl;

  const dismissGuard = useModalDismissGuard({
    isDirty,
    onClose,
    enabled: isOpen,
    busy: isSyncingPhone || isUpdatingToken || isCheckingPhone,
  });

  if (!isOpen) return null;

  const isCloudRunUrl =
    typeof window !== 'undefined' && window.location.hostname.endsWith('.run.app');
  const isHttpsPage =
    typeof window !== 'undefined' && window.location.protocol === 'https:';
  const backendMissing = hostBackendAvailable === false;
  const activePairingToken =
    hostStatus?.pairingToken ?? (backendMissing ? localFallbackToken : null);
  const typedHttpsLan = /^https:\/\/(192\.168\.|10\.|172\.(1[6-9]|2\d|3[01])\.|127\.|localhost)/i.test(
    phoneUrl.trim(),
  );

  async function copyText(val: string, key: string) {
    if (!val) return;
    try {
      await navigator.clipboard.writeText(val);
      setCopiedKey(key);
      setTimeout(() => setCopiedKey(null), 2000);
    } catch {
      // Clipboard blocked
    }
  }

  async function handleDiscoverPhones() {
    setIsScanningPhones(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/v1/host/discover-phones', {
        headers: { Accept: 'application/json' },
      });
      const parsed = await readJsonSafe<{
        phones?: DiscoveredLanPhone[];
        cloudHosted?: boolean;
        error?: string;
      }>(res);
      if (parsed.kind !== 'json' || !parsed.ok) {
        throw new Error('Auto-scan requires running the desktop backend locally on your PC.');
      }
      const list = parsed.data.phones ?? [];
      setDiscoveredPhones(list);
      if (list.length > 0) {
        setPhoneUrl(list[0].url);
        setBaselinePhoneUrl(list[0].url);
        onUpdatePreferences({ wifiPhoneUrl: list[0].url });
        setFeedback({
          type: 'ok',
          text: `Found ${list.length} Cadence Android device${list.length === 1 ? '' : 's'} on Wi-Fi (${list[0].url}).`,
        });
      } else {
        setFeedback({
          type: 'error',
          text: parsed.data.cloudHosted
            ? 'Cannot scan local Wi-Fi from a cloud preview. Start the desktop backend on your PC.'
            : 'No Cadence Android server detected yet. Open Cadence on your phone so its Wi-Fi server is active, or type its URL below.',
        });
      }
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Wi-Fi scan failed.',
      });
    } finally {
      setIsScanningPhones(false);
    }
  }

  async function handleRegenerateToken() {
    setIsUpdatingToken(true);
    setFeedback(null);
    try {
      if (backendMissing) {
        setLocalFallbackToken(generatePairingToken(6));
        setFeedback({ type: 'ok', text: 'Generated new pairing key.' });
        return;
      }
      const res = await fetch('/api/v1/host/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ regenerate: true }),
      });
      const parsed = await readJsonSafe<{ error?: string }>(res);
      if (parsed.kind !== 'json' || !parsed.ok) {
        throw new Error(
          parsed.kind === 'json' && parsed.data.error
            ? parsed.data.error
            : 'Could not update pairing key.',
        );
      }
      await onRefreshHostStatus();
      setFeedback({ type: 'ok', text: 'Generated new pairing key for Android.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed updating pairing key.',
      });
    } finally {
      setIsUpdatingToken(false);
    }
  }

  async function handleSetCustomToken(e: FormEvent) {
    e.preventDefault();
    const cleaned = customTokenInput.trim().toUpperCase();
    if (cleaned.length < 4 || cleaned.length > 32) {
      setFeedback({ type: 'error', text: 'Pairing key must be 4 to 32 characters.' });
      return;
    }
    setIsUpdatingToken(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/v1/host/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ token: cleaned }),
      });
      const parsed = await readJsonSafe<{ error?: string }>(res);
      if (parsed.kind !== 'json' || !parsed.ok) {
        throw new Error('Could not save custom pairing key.');
      }
      setCustomTokenInput('');
      await onRefreshHostStatus();
      setFeedback({ type: 'ok', text: 'Updated pairing key to match your mobile app.' });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Failed setting pairing key.',
      });
    } finally {
      setIsUpdatingToken(false);
    }
  }

  async function handleToggleRequireMaster(nextVal: boolean) {
    try {
      await fetch('/api/v1/host/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ requireMasterEachTime: nextVal }),
      });
      await onRefreshHostStatus();
    } catch {
      // Ignore network errors
    }
  }

  function explainMissingBackendError(targetBaseUrl: string): string {
    if (isCloudRunUrl || isHttpsPage) {
      return `Cannot reach ${targetBaseUrl} because this page is loaded over HTTPS without the local Desktop Backend. Start the standalone desktop server on your PC (run start-desktop.bat / start-desktop.sh or "npm start") and open http://localhost:3000.`;
    }
    return `Desktop Backend server (server.ts) is not running on this port. Start it with "npm run dev" or "npm start".`;
  }

  async function handleTestPhone() {
    const normalizedInput = normalizeAndroidLanInput(phoneUrl);
    if (!normalizedInput || isCheckingPhone) return;
    if (normalizedInput !== phoneUrl) setPhoneUrl(normalizedInput);
    setBaselinePhoneUrl(normalizedInput);
    onUpdatePreferences({ wifiPhoneUrl: normalizedInput });
    setIsCheckingPhone(true);
    setFeedback(null);

    try {
      const endpoint = validateLocalPeerUrl(normalizedInput);
      const res = await fetch('/api/v1/host/check-phone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ phoneUrl: endpoint.baseUrl }),
      });
      const parsed = await readJsonSafe<{ ok?: boolean; endpoint?: string; error?: string }>(res);
      if (parsed.kind === 'html') {
        throw new Error(explainMissingBackendError(endpoint.baseUrl));
      }
      if (parsed.kind !== 'json' || !parsed.ok) {
        throw new Error(
          parsed.kind === 'json' && parsed.data.error
            ? parsed.data.error
            : 'Could not reach Android app.',
        );
      }
      setFeedback({
        type: 'ok',
        text: `Connected to Cadence Android at ${parsed.data.endpoint ?? endpoint.baseUrl}.`,
      });
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Phone check failed.',
      });
    } finally {
      setIsCheckingPhone(false);
    }
  }

  async function handleStartEasySync(overrideUrl?: string) {
    const targetInput = normalizeAndroidLanInput(overrideUrl ?? phoneUrl);
    if (!targetInput || isSyncingPhone) return;
    if (targetInput !== phoneUrl) setPhoneUrl(targetInput);
    setBaselinePhoneUrl(targetInput);
    onUpdatePreferences({ wifiPhoneUrl: targetInput });
    setIsSyncingPhone(true);
    setFeedback(null);

    try {
      const endpoint = validateLocalPeerUrl(targetInput);
      const tokenToUse = activePairingToken ?? '';
      const res = await fetch('/api/v1/host/prepare-sync', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          phoneUrl: endpoint.baseUrl,
          pairingToken: tokenToUse,
          localPayload: buildLocalPayload(),
        }),
      });
      const parsed = await readJsonSafe<{
        outcome?: 'synced' | 'review_required';
        session?: PendingSyncSessionDto;
        diffReport?: { autoMergedJournalCount?: number };
        payload?: SyncPayloadDto;
        error?: string;
      }>(res);

      if (parsed.kind === 'html') {
        throw new Error(explainMissingBackendError(endpoint.baseUrl));
      }
      if (parsed.kind !== 'json' || !parsed.ok) {
        throw new Error(
          parsed.kind === 'json' && parsed.data.error
            ? parsed.data.error
            : 'Wi-Fi sync failed.',
        );
      }

      if (parsed.data.payload) {
        await onApplyMergedPayload(parsed.data.payload);
      }
      await onRefreshHostStatus();

      if (parsed.data.outcome === 'review_required' && parsed.data.session) {
        // Close setup drawer and pop open the dedicated Master Review Window!
        onClose();
        onOpenMasterReview(parsed.data.session);
        return;
      }

      const journalCount = parsed.data.diffReport?.autoMergedJournalCount ?? 0;
      const msg =
        journalCount > 0
          ? `Already in sync · ${journalCount} journal change${journalCount === 1 ? '' : 's'} merged automatically.`
          : 'Desktop & Android are already 100% in sync!';
      setFeedback({ type: 'ok', text: msg });
      onNotifyBanner(msg);
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Wi-Fi sync failed.',
      });
    } finally {
      setIsSyncingPhone(false);
    }
  }

  async function handleRestoreBackup(fileName: string) {
    setIsRestoringBackup(fileName);
    setFeedback(null);
    try {
      const res = await fetch('/api/v1/host/restore-backup', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ fileName }),
      });
      const parsed = await readJsonSafe<{ payload?: SyncPayloadDto; error?: string }>(res);
      if (parsed.kind !== 'json' || !parsed.ok || !parsed.data.payload) {
        throw new Error(
          parsed.kind === 'json' && parsed.data.error
            ? parsed.data.error
            : 'Failed restoring backup.',
        );
      }
      await onApplyMergedPayload(parsed.data.payload);
      await onRefreshHostStatus();
      setFeedback({ type: 'ok', text: `Restored snapshot ${fileName}` });
      onNotifyBanner('Restored pre-sync backup snapshot');
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Restore failed.',
      });
    } finally {
      setIsRestoringBackup(null);
    }
  }

  const lastSyncFormatted =
    hostStatus && hostStatus.lastSyncAtMillis > 0
      ? new Date(hostStatus.lastSyncAtMillis).toLocaleTimeString('en-US', {
          hour: 'numeric',
          minute: '2-digit',
          second: '2-digit',
        })
      : 'No mobile sync recorded yet';

  const statusBadgeText = backendMissing
    ? 'Backend Not Running'
    : wsConnected
      ? 'Desktop Backend Ready'
      : 'Connecting...';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Wi-Fi Host & Mobile Sync"
      onMouseDown={dismissGuard.handleBackdropMouseDown}
      onClick={dismissGuard.handleBackdropClick}
      className="fixed inset-0 z-50 bg-[#1A1D24]/45 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-6 space-y-5 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 pb-3 border-b border-[#E7ECF3] dark:border-[#272C38]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#DDF5EC] dark:bg-[#0D4D3A] flex items-center justify-center text-[#0A4D38] dark:text-[#C4FAEA]">
              <Wifi className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                Desktop Sync &amp; Mobile Connection
              </h2>
              <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                Auto-find your phone, review Task/Block master side by side, and auto-sync Journal
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={dismissGuard.handleRequestClose}
            aria-label="Close Wi-Fi sync window"
            className="w-8 h-8 rounded-lg flex items-center justify-center text-[#5E6678] hover:bg-[#EDF0F7] dark:hover:bg-[#232732] cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {feedback && (
          <div
            role="status"
            className={`px-4 py-3 rounded-xl text-xs font-medium border ${
              feedback.type === 'ok'
                ? 'bg-[#DDF5EC]/70 dark:bg-[#0D4D3A]/60 border-[#149E73]/40 text-[#0A4D38] dark:text-[#C4FAEA]'
                : 'bg-[#FDE8E9]/70 dark:bg-[#561B21]/60 border-[#E13B44]/40 text-[#E13B44] dark:text-[#FF6B72]'
            }`}
          >
            {feedback.text}
          </div>
        )}

        {(backendMissing || hostStatus?.isCloudHosted || isCloudRunUrl) && (
          <div className="px-4 py-3 rounded-xl text-xs bg-[#FEF3C7]/70 dark:bg-[#4B3309]/50 border border-[#D97706]/40 text-[#92400E] dark:text-[#FBBF24] space-y-1">
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                {backendMissing
                  ? 'Standalone Desktop Backend Offline'
                  : 'Cloud Preview — Deploy Locally on PC for Wi-Fi Sync'}
              </span>
            </div>
            <p className="leading-relaxed">
              {backendMissing
                ? 'Start the desktop server using start-desktop.bat (Windows) or "npm start", then open http://localhost:3000.'
                : 'Wi-Fi sync requires running the standalone backend on your Windows/Mac PC (port 8765 & 3000). Download the project and run start-desktop.bat / start-desktop.sh.'}
            </p>
          </div>
        )}

        {/* Quick 1-Click Sync & Phone Auto-Discovery */}
        <section className="bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
              <Smartphone className="w-4 h-4 text-[#149E73]" />
              <span>Easiest 1-Click Sync With Android</span>
            </div>
            <button
              type="button"
              disabled={isScanningPhones || backendMissing}
              onClick={() => void handleDiscoverPhones()}
              className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#4772FA] hover:bg-[#3860DF] disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <Radar className={`w-3.5 h-3.5 ${isScanningPhones ? 'animate-spin' : ''}`} />
              <span>{isScanningPhones ? 'Scanning Wi-Fi...' : 'Auto-Find Phone'}</span>
            </button>
          </div>

          {discoveredPhones.length > 0 && (
            <div className="space-y-1.5">
              {discoveredPhones.map((phone) => (
                <div
                  key={phone.url}
                  className="bg-white dark:bg-[#1C2029] border border-[#149E73]/40 rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div>
                    <p className="font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                      Cadence Android Found
                    </p>
                    <p className="font-mono text-[#149E73] dark:text-[#34D399]">{phone.url}</p>
                  </div>
                  <button
                    type="button"
                    disabled={isSyncingPhone}
                    onClick={() => void handleStartEasySync(phone.url)}
                    className="px-3.5 py-1.5 rounded-lg bg-[#149E73] hover:bg-[#0F835F] text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
                  >
                    Connect &amp; Sync
                  </button>
                </div>
              ))}
            </div>
          )}

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={phoneUrl}
              onChange={(e) => setPhoneUrl(e.target.value)}
              placeholder="http://192.168.137.15:8765"
              className="flex-1 min-w-[200px] text-xs font-mono bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-3 py-2 text-[#1A1D24] dark:text-[#F2F4F8]"
            />
            <button
              type="button"
              disabled={!phoneUrl.trim() || isCheckingPhone}
              onClick={() => void handleTestPhone()}
              className="px-3 py-2 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs font-medium disabled:opacity-40 whitespace-nowrap shrink-0 cursor-pointer"
            >
              {isCheckingPhone ? 'Testing...' : 'Test'}
            </button>
            <button
              type="button"
              disabled={!phoneUrl.trim() || isSyncingPhone}
              onClick={() => void handleStartEasySync()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#149E73] hover:bg-[#0F835F] disabled:opacity-40 text-white text-xs font-semibold whitespace-nowrap shrink-0 cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncingPhone ? 'animate-spin' : ''}`} />
              <span>{isSyncingPhone ? 'Comparing...' : 'Sync & Choose Master'}</span>
            </button>
          </div>

          {typedHttpsLan && (
            <p className="text-[11px] text-[#92400E] dark:text-[#FBBF24]">
              Note: Cadence Android uses plain <span className="font-mono">http://</span> — will be
              auto-corrected to <span className="font-mono">http://</span> when syncing.
            </p>
          )}

          <label className="flex items-center justify-between text-xs pt-1 cursor-pointer">
            <span className="text-[#5E6678] dark:text-[#A2ABB9]">
              Always open separate Master Review window when Tasks or Blocks differ (Journal auto-merges)
            </span>
            <input
              type="checkbox"
              checked={hostStatus?.requireMasterEachTime ?? true}
              onChange={(e) => void handleToggleRequireMaster(e.target.checked)}
              className="w-4 h-4 accent-[#4772FA]"
            />
          </label>
        </section>

        {/* Desktop Host URL & Pairing Key */}
        <section className="bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
              <Laptop className="w-4 h-4 text-[#4772FA]" />
              <span>Desktop Backend Host Info (Enter in Android)</span>
            </div>
            <span
              className={`text-[11px] font-medium ${
                backendMissing
                  ? 'text-[#E13B44] dark:text-[#FF6B72]'
                  : wsConnected
                    ? 'text-[#149E73] dark:text-[#34D399]'
                    : 'text-[#D97706]'
              }`}
            >
              {statusBadgeText}
            </span>
          </div>

          <div className="space-y-2">
            {hostStatus?.interfaces && hostStatus.interfaces.length > 0 ? (
              hostStatus.interfaces.map((iface) => (
                <div
                  key={`${iface.name}-${iface.address}`}
                  className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-3.5 py-2 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                      {iface.isHotspot ? 'Hotspot Host' : iface.name}
                    </span>
                    <span aria-hidden="true" className="mx-1.5 text-[#5E6678]">·</span>
                    <span className="font-mono text-[#4772FA] dark:text-[#6C92FF]">
                      {iface.lanUrl}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText(iface.lanUrl, `url-${iface.address}`)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] text-xs font-medium shrink-0 cursor-pointer"
                  >
                    {copiedKey === `url-${iface.address}` ? (
                      <>
                        <Check className="w-3 h-3 text-[#149E73]" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy</span>
                      </>
                    )}
                  </button>
                </div>
              ))
            ) : (
              <div className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-3.5 py-2 flex items-center justify-between gap-3 text-xs">
                <div>
                  <span className="font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                    Hotspot Default
                  </span>
                  <span aria-hidden="true" className="mx-1.5 text-[#5E6678]">·</span>
                  <span className="font-mono text-[#4772FA] dark:text-[#6C92FF]">
                    {hostStatus?.suggestedHotspotUrl ?? 'http://192.168.137.1:8765'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() =>
                    copyText(
                      hostStatus?.suggestedHotspotUrl ?? 'http://192.168.137.1:8765',
                      'url-default',
                    )
                  }
                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] text-xs font-medium cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  <span>{copiedKey === 'url-default' ? 'Copied' : 'Copy'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Pairing Token */}
          <div className="pt-1 space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <p className="text-[11px] text-[#5E6678] dark:text-[#A2ABB9]">Shared Pairing Key</p>
                <p className="font-mono text-base font-bold tracking-wider text-[#1A1D24] dark:text-[#F2F4F8]">
                  {activePairingToken ?? 'Checking...'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  disabled={!activePairingToken}
                  onClick={() => copyText(activePairingToken ?? '', 'token')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs font-medium disabled:opacity-40 cursor-pointer"
                >
                  <Copy className="w-3 h-3" />
                  <span>{copiedKey === 'token' ? 'Copied' : 'Copy'}</span>
                </button>
                <button
                  type="button"
                  disabled={isUpdatingToken}
                  onClick={() => void handleRegenerateToken()}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs font-medium cursor-pointer"
                >
                  <RefreshCw className="w-3 h-3" />
                  <span>New Key</span>
                </button>
              </div>
            </div>

            <form onSubmit={handleSetCustomToken} className="flex items-center gap-2">
              <input
                type="text"
                value={customTokenInput}
                maxLength={32}
                onChange={(e) => setCustomTokenInput(e.target.value.toUpperCase())}
                placeholder="Or enter Android key (4–32 chars)"
                className="flex-1 text-xs font-mono bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-3 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8]"
              />
              <button
                type="submit"
                disabled={customTokenInput.trim().length < 4 || isUpdatingToken}
                className="px-3 py-1.5 rounded-lg bg-[#4772FA] disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
              >
                Use Key
              </button>
            </form>
          </div>
        </section>

        {/* Recent Sync History & Rollback Backups */}
        {hostStatus?.syncHistory && hostStatus.syncHistory.length > 0 && (
          <section className="space-y-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
              <History className="w-3.5 h-3.5 text-[#5E6678]" />
              <span>Recent Sync History &amp; Pre-Sync Backups</span>
            </div>
            <div className="border border-[#E7ECF3] dark:border-[#272C38] rounded-xl divide-y divide-[#E7ECF3] dark:divide-[#272C38] bg-[#F6F7FB] dark:bg-[#181B22]">
              {hostStatus.syncHistory.slice(0, 4).map((entry) => (
                <div
                  key={entry.id}
                  className="px-3.5 py-2 flex flex-wrap items-center justify-between gap-2 text-xs"
                >
                  <div className="min-w-0">
                    <span className="font-mono tabular-nums text-[#5E6678] dark:text-[#A2ABB9]">
                      {new Date(entry.timestampMillis).toLocaleTimeString('en-US', {
                        hour: 'numeric',
                        minute: '2-digit',
                      })}
                    </span>
                    <span aria-hidden="true" className="mx-1.5 text-[#5E6678]">·</span>
                    <span className="text-[#1A1D24] dark:text-[#F2F4F8]">{entry.summary}</span>
                  </div>
                  {entry.backupFile && (
                    <button
                      type="button"
                      disabled={isRestoringBackup === entry.backupFile}
                      onClick={() => void handleRestoreBackup(entry.backupFile!)}
                      className="inline-flex items-center gap-1 text-[11px] font-medium text-[#4772FA] dark:text-[#6C92FF] hover:underline whitespace-nowrap shrink-0 cursor-pointer"
                    >
                      <RotateCcw className="w-3 h-3" />
                      <span>
                        {isRestoringBackup === entry.backupFile ? 'Restoring...' : 'Restore Pre-Sync'}
                      </span>
                    </button>
                  )}
                </div>
              ))}
            </div>
          </section>
        )}

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5E6678] dark:text-[#A2ABB9] pt-1">
          <span>Last sync: {lastSyncFormatted}</span>
          {hostStatus?.storageFilePath && (
            <span className="font-mono truncate max-w-xs" title={hostStatus.storageFilePath}>
              DB: {hostStatus.storageFilePath}
            </span>
          )}
        </div>
      </div>

      <DiscardConfirmDialog
        open={dismissGuard.isConfirmOpen}
        onCancel={dismissGuard.cancelClose}
        onConfirm={dismissGuard.confirmDiscard}
      />
    </div>
  );
}
