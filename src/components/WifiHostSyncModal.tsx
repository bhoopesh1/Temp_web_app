import { useEffect, useState, type FormEvent } from 'react';
import {
  AlertTriangle,
  Check,
  Copy,
  Laptop,
  RefreshCw,
  Smartphone,
  Wifi,
  X,
} from 'lucide-react';
import {
  generatePairingToken,
  mergeSyncPayloads,
  normalizeSyncPayload,
  SYNC_PROTOCOL_VERSION,
  validateLocalPeerUrl,
  type LanHostStatusDto,
  type SyncPayloadDto,
} from '../lib/lanSyncProtocol';
import type { CadencePreferences } from '../types/cadence';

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
  // Android LAN server uses plain http://; auto-correct https:// for private IPs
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
  onRefreshHostStatus,
  onNotifyBanner,
}: WifiHostSyncModalProps) {
  const [copiedKey, setCopiedKey] = useState<string | null>(null);
  const [customTokenInput, setCustomTokenInput] = useState('');
  const [localFallbackToken, setLocalFallbackToken] = useState(() => generatePairingToken());
  const [phoneUrl, setPhoneUrl] = useState(preferences.wifiPhoneUrl);
  const [isCheckingPhone, setIsCheckingPhone] = useState(false);
  const [isSyncingPhone, setIsSyncingPhone] = useState(false);
  const [isUpdatingToken, setIsUpdatingToken] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  useEffect(() => {
    if (isOpen) {
      void onRefreshHostStatus();
    }
  }, [isOpen, onRefreshHostStatus]);

  if (!isOpen) return null;

  const isCloudRunUrl =
    typeof window !== 'undefined' && window.location.hostname.endsWith('.run.app');
  const isHttpsPage =
    typeof window !== 'undefined' && window.location.protocol === 'https:';
  const backendMissing = hostBackendAvailable === false;
  const activePairingToken = hostStatus?.pairingToken ?? (backendMissing ? localFallbackToken : null);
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

  async function handleRegenerateToken() {
    setIsUpdatingToken(true);
    setFeedback(null);
    try {
      if (backendMissing) {
        setLocalFallbackToken(generatePairingToken());
        setFeedback({ type: 'ok', text: 'Generated new pairing key.' });
        return;
      }
      const res = await fetch('/api/v1/host/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ regenerate: true }),
      });
      const parsed = await readJsonSafe<{ error?: string }>(res);
      if (parsed.kind === 'html') {
        setLocalFallbackToken(generatePairingToken());
        throw new Error(
          'Local Wi-Fi Host server (server.ts) is not running on this URL. Start the desktop server with "npm run dev" or "npm start".',
        );
      }
      if (parsed.kind !== 'json' || !parsed.ok) {
        throw new Error(
          parsed.kind === 'json' && parsed.data.error
            ? parsed.data.error
            : 'Could not regenerate pairing key.',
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
    if (cleaned.length < 6 || cleaned.length > 32) {
      setFeedback({ type: 'error', text: 'Pairing key must be 6 to 32 characters.' });
      return;
    }
    setIsUpdatingToken(true);
    setFeedback(null);
    try {
      if (backendMissing) {
        setLocalFallbackToken(cleaned);
        setCustomTokenInput('');
        setFeedback({ type: 'ok', text: 'Pairing key set locally to match your mobile app.' });
        return;
      }
      const res = await fetch('/api/v1/host/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ token: cleaned }),
      });
      const parsed = await readJsonSafe<{ error?: string }>(res);
      if (parsed.kind === 'html') {
        setLocalFallbackToken(cleaned);
        setCustomTokenInput('');
        setFeedback({
          type: 'ok',
          text: 'Saved pairing key locally (note: Node host server is not running on this page).',
        });
        return;
      }
      if (parsed.kind !== 'json' || !parsed.ok) {
        throw new Error(
          parsed.kind === 'json' && parsed.data.error
            ? parsed.data.error
            : 'Could not save custom pairing key.',
        );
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

  function explainMissingBackendError(targetBaseUrl: string): string {
    if (isCloudRunUrl || isHttpsPage) {
      return `Cannot reach ${targetBaseUrl} because this page is loaded over HTTPS without the local Node Wi-Fi Host server. Run the app locally on your PC ("npm run dev" or "npm run build && npm start") and open http://localhost:3000, or use Firebase Cloud Sync in Settings.`;
    }
    return `Local Node Wi-Fi Host server (server.ts) is not running on this port, and direct browser requests to ${targetBaseUrl} were blocked. Start the app with "npm run dev" or "npm start" on your computer.`;
  }

  async function tryDirectHttpPhoneCheck(baseUrl: string) {
    const res = await fetch(`${baseUrl}/api/v1/health`, {
      signal: AbortSignal.timeout(4000),
      headers: { Accept: 'application/json' },
    });
    const parsed = await readJsonSafe<Record<string, unknown>>(res);
    if (parsed.kind !== 'json' || !parsed.ok) {
      throw new Error(`Phone responded with HTTP ${res.status}`);
    }
    return parsed.data;
  }

  async function tryDirectHttpPhoneSync(baseUrl: string, token: string): Promise<SyncPayloadDto> {
    const localPayload: SyncPayloadDto = {
      ...buildLocalPayload(),
      protocolVersion: SYNC_PROTOCOL_VERSION,
      clientDevice: 'CadenceDesktop',
      timestampMillis: Date.now(),
    };
    const res = await fetch(`${baseUrl}/api/v1/sync`, {
      method: 'POST',
      signal: AbortSignal.timeout(8000),
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        Authorization: `Bearer ${token}`,
        'X-Cadence-Token': token,
      },
      body: JSON.stringify(localPayload),
    });
    if (res.status === 401) {
      throw new Error('Pairing key rejected by mobile app (HTTP 401). Enter the mobile app key in Use Key.');
    }
    const parsed = await readJsonSafe<unknown>(res);
    if (parsed.kind !== 'json' || !parsed.ok) {
      throw new Error(`Mobile sync failed with HTTP ${res.status}.`);
    }
    const remote = normalizeSyncPayload(parsed.data);
    return mergeSyncPayloads(localPayload, remote, 'CadenceDesktop').mergedPayload;
  }

  async function handleTestPhone() {
    const normalizedInput = normalizeAndroidLanInput(phoneUrl);
    if (!normalizedInput || isCheckingPhone) return;
    if (normalizedInput !== phoneUrl) setPhoneUrl(normalizedInput);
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
        if (isHttpsPage) {
          throw new Error(explainMissingBackendError(endpoint.baseUrl));
        }
        try {
          await tryDirectHttpPhoneCheck(endpoint.baseUrl);
          setFeedback({
            type: 'ok',
            text: `Connected directly to Cadence Android at ${endpoint.baseUrl}.`,
          });
          return;
        } catch {
          throw new Error(explainMissingBackendError(endpoint.baseUrl));
        }
      }

      if (parsed.kind !== 'json') {
        throw new Error('Unexpected response from Wi-Fi Host server.');
      }
      if (!parsed.ok) {
        throw new Error(parsed.data.error || 'Could not reach Android app.');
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

  async function handleSyncWithPhone() {
    const normalizedInput = normalizeAndroidLanInput(phoneUrl);
    if (!normalizedInput || isSyncingPhone) return;
    if (normalizedInput !== phoneUrl) setPhoneUrl(normalizedInput);
    onUpdatePreferences({ wifiPhoneUrl: normalizedInput });
    setIsSyncingPhone(true);
    setFeedback(null);

    try {
      const endpoint = validateLocalPeerUrl(normalizedInput);
      const tokenToUse = activePairingToken ?? '';
      const res = await fetch('/api/v1/host/sync-with-phone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({
          phoneUrl: endpoint.baseUrl,
          pairingToken: tokenToUse,
          localPayload: buildLocalPayload(),
        }),
      });
      const parsed = await readJsonSafe<{
        payload?: SyncPayloadDto;
        status?: LanHostStatusDto;
        error?: string;
      }>(res);

      let mergedPayload: SyncPayloadDto;
      if (parsed.kind === 'html') {
        if (isHttpsPage) {
          throw new Error(explainMissingBackendError(endpoint.baseUrl));
        }
        try {
          mergedPayload = await tryDirectHttpPhoneSync(endpoint.baseUrl, tokenToUse);
        } catch (directErr) {
          throw new Error(
            directErr instanceof Error && directErr.message.includes('HTTP 401')
              ? directErr.message
              : explainMissingBackendError(endpoint.baseUrl),
          );
        }
      } else if (parsed.kind !== 'json') {
        throw new Error('Unexpected non-JSON response from Wi-Fi Host server.');
      } else if (!parsed.ok || !parsed.data.payload) {
        throw new Error(parsed.data.error || 'Wi-Fi sync failed.');
      } else {
        mergedPayload = parsed.data.payload;
      }

      await onApplyMergedPayload(mergedPayload);
      await onRefreshHostStatus();
      setFeedback({
        type: 'ok',
        text: `Synced ${mergedPayload.tasks.length} tasks, ${mergedPayload.timeBlocks.length} blocks & ${mergedPayload.journalEntries.length} journal entries.`,
      });
      onNotifyBanner('Wi-Fi sync with Android completed');
    } catch (err) {
      setFeedback({
        type: 'error',
        text: err instanceof Error ? err.message : 'Wi-Fi sync failed.',
      });
    } finally {
      setIsSyncingPhone(false);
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
    ? 'Host Server Offline'
    : wsConnected
      ? 'Live WebSocket Ready'
      : 'Connecting...';

  return (
    <div
      role="dialog"
      aria-modal="true"
      aria-label="Wi-Fi Host & Mobile Sync"
      className="fixed inset-0 z-50 bg-[#1A1D24]/40 flex items-center justify-center p-4"
    >
      <div className="w-full max-w-2xl bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-2xl p-6 space-y-5 max-h-[90vh] overflow-y-auto">
        <div className="flex items-start justify-between gap-4 pb-3 border-b border-[#E7ECF3] dark:border-[#272C38]">
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-xl bg-[#DDF5EC] dark:bg-[#0D4D3A] flex items-center justify-center text-[#0A4D38] dark:text-[#C4FAEA]">
              <Wifi className="w-5 h-5" />
            </div>
            <div>
              <h2 className="font-display text-base font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
                Local Wi-Fi Host &amp; Mobile Sync
              </h2>
              <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
                This computer acts as the Cadence Wi-Fi / Hotspot Host for your Android app
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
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
          <div className="px-4 py-3 rounded-xl text-xs bg-[#FEF3C7]/70 dark:bg-[#4B3309]/50 border border-[#D97706]/40 text-[#92400E] dark:text-[#FBBF24] space-y-1.5">
            <div className="flex items-center gap-2 font-semibold">
              <AlertTriangle className="w-4 h-4 shrink-0" />
              <span>
                {backendMissing
                  ? 'Local Wi-Fi Host Backend Not Detected'
                  : 'Cloud Preview Active — Run Locally for Wi-Fi Sync'}
              </span>
            </div>
            <p className="leading-relaxed">
              {backendMissing
                ? 'This window is being served without the Cadence Node server (server.ts), so /api/v1/* endpoints returned HTML instead of JSON. Start the app on your PC with "npm run dev" or "npm run build && npm start" and open http://localhost:3000.'
                : 'This preview is running on a cloud server (run.app), so it cannot reach 192.168.137.x on your local Wi-Fi. Download and run the project on your PC for Wi-Fi Sync, or switch to Firebase Cloud Sync in Settings.'}
            </p>
          </div>
        )}

        {/* Step 1: Host Server Status & LAN URLs */}
        <section className="bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
              <Laptop className="w-4 h-4 text-[#4772FA]" />
              <span>1. Connect Mobile to This Wi-Fi Host</span>
            </div>
            <span
              className={`text-[11px] font-medium px-2.5 py-0.5 rounded-md ${
                backendMissing
                  ? 'bg-[#FDE8E9] dark:bg-[#561B21] text-[#E13B44] dark:text-[#FF6B72]'
                  : wsConnected
                    ? 'bg-[#DDF5EC] dark:bg-[#0D4D3A] text-[#0A4D38] dark:text-[#C4FAEA]'
                    : 'bg-[#FEF3C7] dark:bg-[#4B3309] text-[#92400E] dark:text-[#FBBF24]'
              }`}
            >
              {statusBadgeText}
            </span>
          </div>

          <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] leading-relaxed">
            Connect your Android phone to the same Wi-Fi or turn on{' '}
            <strong className="text-[#1A1D24] dark:text-[#F2F4F8]">Windows Mobile Hotspot</strong>.
            In Cadence Mobile &rarr;{' '}
            <strong className="text-[#1A1D24] dark:text-[#F2F4F8]">
              Settings &rarr; Local Wi-Fi &amp; Desktop Sync
            </strong>
            , enter one of the Host URLs and the Pairing Key below:
          </p>

          <div className="space-y-2">
            {hostStatus?.interfaces && hostStatus.interfaces.length > 0 ? (
              hostStatus.interfaces.map((iface) => (
                <div
                  key={`${iface.name}-${iface.address}`}
                  className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs"
                >
                  <div className="min-w-0">
                    <p className="font-medium text-[#1A1D24] dark:text-[#F2F4F8] truncate">
                      {iface.isHotspot ? 'Hotspot Host (Recommended)' : iface.name}
                    </p>
                    <p className="font-mono text-[#4772FA] dark:text-[#6C92FF] truncate">
                      {iface.lanUrl}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => copyText(iface.lanUrl, `url-${iface.address}`)}
                    className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] text-xs font-medium text-[#1A1D24] dark:text-[#F2F4F8] shrink-0 cursor-pointer"
                  >
                    {copiedKey === `url-${iface.address}` ? (
                      <>
                        <Check className="w-3 h-3 text-[#149E73]" />
                        <span>Copied</span>
                      </>
                    ) : (
                      <>
                        <Copy className="w-3 h-3" />
                        <span>Copy URL</span>
                      </>
                    )}
                  </button>
                </div>
              ))
            ) : (
              <div className="bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
                <div>
                  <p className="font-medium text-[#1A1D24] dark:text-[#F2F4F8]">
                    Default Windows Hotspot Host URL
                  </p>
                  <p className="font-mono text-[#4772FA] dark:text-[#6C92FF]">
                    {hostStatus?.suggestedHotspotUrl ?? 'http://192.168.137.1:8765'}
                  </p>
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
          <div className="pt-2 space-y-2">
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
                  <span>{copiedKey === 'token' ? 'Copied' : 'Copy Key'}</span>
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
                placeholder="Or enter mobile app's pairing key (6–32 chars)"
                className="flex-1 text-xs font-mono bg-white dark:bg-[#1C2029] border border-[#D5DCE6] dark:border-[#343A48] rounded-lg px-3 py-1.5 text-[#1A1D24] dark:text-[#F2F4F8]"
              />
              <button
                type="submit"
                disabled={customTokenInput.trim().length < 6 || isUpdatingToken}
                className="px-3 py-1.5 rounded-lg bg-[#4772FA] disabled:opacity-40 text-white text-xs font-medium cursor-pointer"
              >
                Use Key
              </button>
            </form>
          </div>
        </section>

        {/* Step 2: Push / Pull Sync to Mobile Phone IP */}
        <section className="bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl p-4 space-y-3">
          <div className="flex items-center gap-2 text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
            <Smartphone className="w-4 h-4 text-[#149E73]" />
            <span>2. Push or Pull Directly With Phone (Optional)</span>
          </div>
          <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9]">
            You can tap <strong>Sync Now</strong> on Android to sync into this host automatically,
            or enter your phone&apos;s server URL (always{' '}
            <span className="font-mono">http://</span>, e.g.{' '}
            <span className="font-mono">http://192.168.137.15:8765</span>):
          </p>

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
              className="px-3 py-2 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs font-medium disabled:opacity-40 cursor-pointer"
            >
              {isCheckingPhone ? 'Testing...' : 'Test Phone'}
            </button>
            <button
              type="button"
              disabled={!phoneUrl.trim() || isSyncingPhone}
              onClick={() => void handleSyncWithPhone()}
              className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#149E73] hover:bg-[#0F835F] disabled:opacity-40 text-white text-xs font-semibold cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isSyncingPhone ? 'animate-spin' : ''}`} />
              <span>{isSyncingPhone ? 'Syncing...' : 'Sync Now'}</span>
            </button>
          </div>

          {typedHttpsLan && (
            <p className="text-[11px] text-[#92400E] dark:text-[#FBBF24]">
              Note: Cadence Android uses plain <span className="font-mono">http://</span> (not{' '}
              <span className="font-mono">https://</span>). It will be converted to{' '}
              <span className="font-mono">http://</span> automatically when syncing.
            </p>
          )}

          <label className="flex items-center justify-between text-xs pt-1 cursor-pointer">
            <span className="text-[#5E6678] dark:text-[#A2ABB9]">
              Keep Wi-Fi Host snapshot automatically updated as you edit tasks &amp; blocks
            </span>
            <input
              type="checkbox"
              checked={preferences.wifiAutoSync}
              onChange={(e) => onUpdatePreferences({ wifiAutoSync: e.target.checked })}
              className="w-4 h-4 accent-[#149E73]"
            />
          </label>
        </section>

        <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-[#5E6678] dark:text-[#A2ABB9] pt-1">
          <span>Last sync: {lastSyncFormatted}</span>
          {hostStatus?.lastSyncSummary && (
            <span className="font-mono">{hostStatus.lastSyncSummary}</span>
          )}
        </div>
      </div>
    </div>
  );
}
