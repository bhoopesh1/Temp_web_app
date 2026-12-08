import { useState, type FormEvent } from 'react';
import {
  Check,
  Copy,
  Laptop,
  RefreshCw,
  Smartphone,
  Wifi,
  X,
} from 'lucide-react';
import type { LanHostStatusDto, SyncPayloadDto } from '../lib/lanSyncProtocol';
import type { CadencePreferences } from '../types/cadence';

interface WifiHostSyncModalProps {
  isOpen: boolean;
  onClose: () => void;
  hostStatus: LanHostStatusDto | null;
  wsConnected: boolean;
  preferences: CadencePreferences;
  onUpdatePreferences: (patch: Partial<CadencePreferences>) => void;
  buildLocalPayload: () => SyncPayloadDto;
  onApplyMergedPayload: (merged: SyncPayloadDto) => Promise<void>;
  onRefreshHostStatus: () => Promise<void>;
  onNotifyBanner: (message: string) => void;
}

export function WifiHostSyncModal({
  isOpen,
  onClose,
  hostStatus,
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
  const [phoneUrl, setPhoneUrl] = useState(preferences.wifiPhoneUrl);
  const [isCheckingPhone, setIsCheckingPhone] = useState(false);
  const [isSyncingPhone, setIsSyncingPhone] = useState(false);
  const [isUpdatingToken, setIsUpdatingToken] = useState(false);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'error'; text: string } | null>(null);

  if (!isOpen) return null;

  async function copyText(val: string, key: string) {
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
      const res = await fetch('/api/v1/host/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ regenerate: true }),
      });
      if (!res.ok) throw new Error('Could not regenerate pairing key.');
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
      const res = await fetch('/api/v1/host/token', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token: cleaned }),
      });
      if (!res.ok) throw new Error('Could not save custom pairing key.');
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

  async function handleTestPhone() {
    if (!phoneUrl.trim() || isCheckingPhone) return;
    onUpdatePreferences({ wifiPhoneUrl: phoneUrl.trim() });
    setIsCheckingPhone(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/v1/host/check-phone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ phoneUrl: phoneUrl.trim() }),
      });
      const data = (await res.json()) as { ok?: boolean; endpoint?: string; error?: string };
      if (!res.ok) throw new Error(data.error || 'Could not reach Android app.');
      setFeedback({
        type: 'ok',
        text: `Connected to Cadence Android at ${data.endpoint ?? phoneUrl.trim()}.`,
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
    if (!phoneUrl.trim() || isSyncingPhone) return;
    onUpdatePreferences({ wifiPhoneUrl: phoneUrl.trim() });
    setIsSyncingPhone(true);
    setFeedback(null);
    try {
      const res = await fetch('/api/v1/host/sync-with-phone', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          phoneUrl: phoneUrl.trim(),
          pairingToken: hostStatus?.pairingToken ?? '',
          localPayload: buildLocalPayload(),
        }),
      });
      const data = (await res.json()) as {
        payload?: SyncPayloadDto;
        status?: LanHostStatusDto;
        error?: string;
      };
      if (!res.ok || !data.payload) {
        throw new Error(data.error || 'Wi-Fi sync failed.');
      }
      await onApplyMergedPayload(data.payload);
      await onRefreshHostStatus();
      setFeedback({
        type: 'ok',
        text: `Synced ${data.payload.tasks.length} tasks, ${data.payload.timeBlocks.length} blocks & ${data.payload.journalEntries.length} journal entries.`,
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

        {/* Step 1: Host Server Status & LAN URLs */}
        <section className="bg-[#F6F7FB] dark:bg-[#181B22] border border-[#D5DCE6] dark:border-[#343A48] rounded-xl p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2 text-xs font-semibold text-[#1A1D24] dark:text-[#F2F4F8]">
              <Laptop className="w-4 h-4 text-[#4772FA]" />
              <span>1. Connect Mobile to This Wi-Fi Host</span>
            </div>
            <span
              className={`text-[11px] font-medium px-2.5 py-0.5 rounded-md ${
                wsConnected
                  ? 'bg-[#DDF5EC] dark:bg-[#0D4D3A] text-[#0A4D38] dark:text-[#C4FAEA]'
                  : 'bg-[#FEF3C7] dark:bg-[#4B3309] text-[#92400E] dark:text-[#FBBF24]'
              }`}
            >
              {wsConnected ? 'Live WebSocket Ready' : 'Connecting...'}
            </span>
          </div>

          <p className="text-xs text-[#5E6678] dark:text-[#A2ABB9] leading-relaxed">
            Connect your Android phone to the same Wi-Fi or turn on{' '}
            <strong className="text-[#1A1D24] dark:text-[#F2F4F8]">Windows Mobile Hotspot</strong>.
            In Cadence Mobile &rarr; <strong className="text-[#1A1D24] dark:text-[#F2F4F8]">Settings &rarr; Local Wi-Fi &amp; Desktop Sync</strong>,
            enter one of the Host URLs and the Pairing Key below:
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
                  {hostStatus?.pairingToken ?? 'Loading...'}
                </p>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => copyText(hostStatus?.pairingToken ?? '', 'token')}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg border border-[#D5DCE6] dark:border-[#343A48] bg-white dark:bg-[#1C2029] text-xs font-medium cursor-pointer"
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
            or enter your phone&apos;s server URL (e.g. <span className="font-mono">http://192.168.137.45:8765</span>) to trigger sync from desktop:
          </p>

          <div className="flex flex-wrap items-center gap-2">
            <input
              type="text"
              value={phoneUrl}
              onChange={(e) => setPhoneUrl(e.target.value)}
              placeholder="http://192.168.137.X:8765"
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
