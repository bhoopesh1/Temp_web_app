import express, { type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import {
  buildSyncDiffReport,
  commitMasterChoices,
  createEmptySyncPayload,
  DEFAULT_CADENCE_LAN_PORT,
  generatePairingToken,
  mergeSyncPayloads,
  normalizeSyncPayload,
  SYNC_PROTOCOL_VERSION,
  validateLocalPeerUrl,
  type BackupFileInfo,
  type DiscoveredLanPhone,
  type HostNetworkInterfaceInfo,
  type LanHostStatusDto,
  type PendingSyncSessionDto,
  type SyncHistoryRecord,
  type SyncMasterChoice,
  type SyncPayloadDto,
} from './src/lib/lanSyncProtocol.ts';

const PRIMARY_PORT = Number(process.env.PORT) || 3000;
const LAN_SYNC_PORT = Number(process.env.CADENCE_LAN_PORT) || DEFAULT_CADENCE_LAN_PORT;

interface StoragePaths {
  dataDir: string;
  dbFile: string;
  backupsDir: string;
  legacyFile: string;
}

function resolveDesktopStoragePaths(): StoragePaths {
  const customDir = process.env.CADENCE_DATA_DIR?.trim();
  const candidates: string[] = [];
  if (customDir) {
    candidates.push(path.resolve(customDir));
  }
  // Default structured JSON folder inside the local app directory
  candidates.push(path.resolve(process.cwd(), 'cadence-data'));
  // Fallback for read-only packaged installs (e.g. Program Files / macOS App bundle)
  candidates.push(path.join(os.homedir(), '.cadence', 'cadence-data'));

  for (const dir of candidates) {
    try {
      fs.mkdirSync(dir, { recursive: true });
      fs.accessSync(dir, fs.constants.W_OK);
      const backupsDir = path.join(dir, 'backups');
      fs.mkdirSync(backupsDir, { recursive: true });
      return {
        dataDir: dir,
        dbFile: path.join(dir, 'cadence-db.json'),
        backupsDir,
        legacyFile: path.resolve(process.cwd(), '.cadence-host-state.json'),
      };
    } catch {
      // Try next writable directory
    }
  }

  const fallbackDir = path.join(os.tmpdir(), 'cadence-data');
  fs.mkdirSync(path.join(fallbackDir, 'backups'), { recursive: true });
  return {
    dataDir: fallbackDir,
    dbFile: path.join(fallbackDir, 'cadence-db.json'),
    backupsDir: path.join(fallbackDir, 'backups'),
    legacyFile: path.resolve(process.cwd(), '.cadence-host-state.json'),
  };
}

const STORAGE_PATHS = resolveDesktopStoragePaths();

interface PersistedDesktopDatabase {
  schemaVersion: number;
  pairingToken: string;
  requireMasterEachTime: boolean;
  lastPhoneUrl: string;
  lastSyncAtMillis: number;
  lastSyncSummary: string;
  payload: SyncPayloadDto;
  syncHistory: SyncHistoryRecord[];
}

interface InternalPendingSession {
  dto: PendingSyncSessionDto;
  mobilePayload: SyncPayloadDto;
}

function loadDesktopDatabase(): PersistedDesktopDatabase {
  const tryParseFile = (filePath: string): PersistedDesktopDatabase | null => {
    try {
      if (!fs.existsSync(filePath)) return null;
      const parsed = JSON.parse(
        fs.readFileSync(filePath, 'utf8'),
      ) as Partial<PersistedDesktopDatabase>;
      const pairingToken =
        typeof parsed.pairingToken === 'string' && parsed.pairingToken.trim().length >= 6
          ? parsed.pairingToken.trim().toUpperCase()
          : generatePairingToken(6);
      return {
        schemaVersion: 2,
        pairingToken,
        requireMasterEachTime:
          typeof parsed.requireMasterEachTime === 'boolean'
            ? parsed.requireMasterEachTime
            : true,
        lastPhoneUrl: typeof parsed.lastPhoneUrl === 'string' ? parsed.lastPhoneUrl : '',
        lastSyncAtMillis:
          typeof parsed.lastSyncAtMillis === 'number' ? parsed.lastSyncAtMillis : 0,
        lastSyncSummary:
          typeof parsed.lastSyncSummary === 'string' ? parsed.lastSyncSummary : '',
        payload: normalizeSyncPayload(parsed.payload ?? createEmptySyncPayload()),
        syncHistory: Array.isArray(parsed.syncHistory) ? parsed.syncHistory.slice(0, 20) : [],
      };
    } catch (err) {
      console.warn(`Could not read ${filePath}, initializing clean state:`, err);
      return null;
    }
  };

  // Load main structured cadence-db.json or auto-migrate legacy .cadence-host-state.json
  const existing = tryParseFile(STORAGE_PATHS.dbFile) ?? tryParseFile(STORAGE_PATHS.legacyFile);
  if (existing) {
    return existing;
  }

  return {
    schemaVersion: 2,
    pairingToken: generatePairingToken(6),
    requireMasterEachTime: true,
    lastPhoneUrl: '',
    lastSyncAtMillis: 0,
    lastSyncSummary: '',
    payload: createEmptySyncPayload(),
    syncHistory: [],
  };
}

let dbState: PersistedDesktopDatabase = loadDesktopDatabase();
let pendingSession: InternalPendingSession | null = null;
let lanSyncPortBound = false;
let writeChain: Promise<void> = Promise.resolve();

function saveDesktopDatabase(): void {
  const serialized = JSON.stringify(dbState, null, 2);
  const tmpFile = `${STORAGE_PATHS.dbFile}.tmp`;
  writeChain = writeChain
    .then(async () => {
      await fs.promises.writeFile(tmpFile, serialized, 'utf8');
      await fs.promises.rename(tmpFile, STORAGE_PATHS.dbFile);
    })
    .catch((err) => {
      console.warn('Failed writing desktop JSON database:', err);
    });
}

async function createPreSyncBackup(): Promise<string | undefined> {
  try {
    const stamp = new Date().toISOString().replace(/[:.]/g, '-');
    const fileName = `cadence-backup-${stamp}.json`;
    const targetPath = path.resolve(STORAGE_PATHS.backupsDir, fileName);
    if (!targetPath.startsWith(STORAGE_PATHS.backupsDir + path.sep)) {
      return undefined;
    }
    await fs.promises.writeFile(targetPath, JSON.stringify(dbState, null, 2), 'utf8');

    // Keep last 10 pre-sync backups
    const entries = await fs.promises.readdir(STORAGE_PATHS.backupsDir);
    const jsonBackups = entries.filter((f) => f.endsWith('.json')).sort().reverse();
    for (const oldFile of jsonBackups.slice(10)) {
      const oldPath = path.resolve(STORAGE_PATHS.backupsDir, oldFile);
      if (oldPath.startsWith(STORAGE_PATHS.backupsDir + path.sep)) {
        await fs.promises.unlink(oldPath).catch(() => {});
      }
    }
    return fileName;
  } catch {
    return undefined;
  }
}

function listBackups(): BackupFileInfo[] {
  try {
    const entries = fs.readdirSync(STORAGE_PATHS.backupsDir);
    return entries
      .filter((name) => /^cadence-backup-[a-zA-Z0-9_-]+\.json$/.test(name))
      .map((fileName) => {
        const fullPath = path.resolve(STORAGE_PATHS.backupsDir, fileName);
        const st = fs.statSync(fullPath);
        return {
          fileName,
          createdAtMillis: Math.round(st.mtimeMs),
          sizeBytes: st.size,
        };
      })
      .sort((a, b) => b.createdAtMillis - a.createdAtMillis)
      .slice(0, 10);
  } catch {
    return [];
  }
}

function isTokenAuthorized(req: Request, expectedToken: string): boolean {
  const authHeader = String(req.headers.authorization || '').trim();
  const bearer = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  const altToken = String(req.headers['x-cadence-token'] || '').trim();
  const supplied = (bearer || altToken).toUpperCase();
  const expectedUpper = expectedToken.toUpperCase();
  if (!supplied || !expectedUpper) return false;

  const suppliedBuf = Buffer.from(supplied, 'utf8');
  const expectedBuf = Buffer.from(expectedUpper, 'utf8');
  if (suppliedBuf.length !== expectedBuf.length) return false;
  return crypto.timingSafeEqual(suppliedBuf, expectedBuf);
}

function getLocalLanInterfaces(): HostNetworkInterfaceInfo[] {
  const nets = os.networkInterfaces();
  const results: HostNetworkInterfaceInfo[] = [];
  const effectiveLanPort = lanSyncPortBound ? LAN_SYNC_PORT : PRIMARY_PORT;

  for (const [name, addrs] of Object.entries(nets)) {
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family !== 'IPv4' || addr.internal) continue;
      // Skip link-local / cloud container virtual addresses (not reachable over LAN/Wi-Fi)
      if (addr.address.startsWith('169.254.')) continue;
      const isHotspot =
        addr.address.startsWith('192.168.137.') ||
        name.toLowerCase().includes('local area connection') ||
        name.toLowerCase().includes('hotspot');
      results.push({
        name,
        address: addr.address,
        isHotspot,
        lanUrl: `http://${addr.address}:${effectiveLanPort}`,
        webUrl: `http://${addr.address}:${PRIMARY_PORT}`,
      });
    }
  }

  results.sort((a, b) => Number(b.isHotspot) - Number(a.isHotspot));
  return results;
}

const wsClients = new Set<WebSocket>();

function broadcastWs(payload: Record<string, unknown>) {
  const msg = JSON.stringify(payload);
  for (const client of wsClients) {
    if (client.readyState === WebSocket.OPEN) {
      client.send(msg);
    }
  }
}

function buildStatusDto(): LanHostStatusDto {
  const interfaces = getLocalLanInterfaces();
  const effectiveLanPort = lanSyncPortBound ? LAN_SYNC_PORT : PRIMARY_PORT;
  const hotspot = interfaces.find((i) => i.isHotspot) ?? interfaces[0];
  return {
    hostRunning: true,
    primaryPort: PRIMARY_PORT,
    lanSyncPort: effectiveLanPort,
    lanSyncPortBound,
    pairingToken: dbState.pairingToken,
    interfaces,
    suggestedHotspotUrl: hotspot
      ? hotspot.lanUrl
      : `http://192.168.137.1:${effectiveLanPort}`,
    lastSyncAtMillis: dbState.lastSyncAtMillis,
    lastSyncSummary: dbState.lastSyncSummary,
    connectedBrowserClients: wsClients.size,
    storageFilePath: STORAGE_PATHS.dbFile,
    dataDirPath: STORAGE_PATHS.dataDir,
    isCloudHosted: Boolean(process.env.K_SERVICE) || interfaces.length === 0,
    requireMasterEachTime: dbState.requireMasterEachTime,
    pendingSession: pendingSession?.dto ?? null,
    syncHistory: dbState.syncHistory.slice(0, 10),
  };
}

function broadcastHostEvent(
  source: string,
  payload: SyncPayloadDto,
  lastSyncAtMillis: number,
  lastSyncSummary: string,
) {
  broadcastWs({
    type: 'host:sync',
    source,
    lastSyncAtMillis,
    lastSyncSummary,
    status: buildStatusDto(),
    payload,
  });
}

function extractClientPhoneUrl(req: Request): string {
  if (dbState.lastPhoneUrl) return dbState.lastPhoneUrl;
  const rawAddr = String(req.socket.remoteAddress || '').replace(/^::ffff:/, '').trim();
  if (rawAddr && rawAddr !== '127.0.0.1' && rawAddr !== '::1') {
    return `http://${rawAddr}:${DEFAULT_CADENCE_LAN_PORT}`;
  }
  return '';
}

async function fetchLanPeer(
  endpoint: ReturnType<typeof validateLocalPeerUrl>,
  pathname: string,
  init: RequestInit,
): Promise<{ response: globalThis.Response; usedBaseUrl: string }> {
  const primaryUrl = `${endpoint.baseUrl}${pathname}`;
  try {
    const response = await fetch(primaryUrl, init);
    return { response, usedBaseUrl: endpoint.baseUrl };
  } catch (err) {
    // Android LanSyncServer runs plain http:// on port 8765; if user typed https://, retry http://
    if (endpoint.scheme === 'https') {
      const httpBaseUrl = `http://${endpoint.host}:${endpoint.port}`;
      const response = await fetch(`${httpBaseUrl}${pathname}`, init);
      return { response, usedBaseUrl: httpBaseUrl };
    }
    throw err;
  }
}

async function discoverCadencePhonesOnLan(): Promise<DiscoveredLanPhone[]> {
  const interfaces = getLocalLanInterfaces();
  if (Boolean(process.env.K_SERVICE) || interfaces.length === 0) {
    return [];
  }

  const candidateIps = new Set<string>();
  if (dbState.lastPhoneUrl) {
    try {
      const parsed = validateLocalPeerUrl(dbState.lastPhoneUrl);
      candidateIps.add(parsed.host);
    } catch {
      // Ignore invalid saved URL
    }
  }

  // Probe active local subnets (prioritize Hotspot 192.168.137.2-64 and primary LAN /24)
  for (const iface of interfaces.slice(0, 2)) {
    const parts = iface.address.split('.');
    if (parts.length !== 4) continue;
    const prefix = `${parts[0]}.${parts[1]}.${parts[2]}`;
    const selfLast = Number(parts[3]);
    const maxHost = iface.isHotspot ? 64 : 254;
    for (let h = 2; h <= maxHost; h++) {
      if (h === selfLast) continue;
      candidateIps.add(`${prefix}.${h}`);
    }
  }

  const ips = Array.from(candidateIps);
  const found: DiscoveredLanPhone[] = [];
  const batchSize = 36;

  for (let i = 0; i < ips.length; i += batchSize) {
    const batch = ips.slice(i, i + batchSize);
    const results = await Promise.all(
      batch.map(async (ip) => {
        const url = `http://${ip}:${DEFAULT_CADENCE_LAN_PORT}`;
        try {
          const res = await fetch(`${url}/api/v1/health`, {
            signal: AbortSignal.timeout(550),
            headers: { Accept: 'application/json' },
          });
          if (!res.ok) return null;
          const data = (await res.json()) as { app?: string; platform?: string };
          if (data?.app !== 'Cadence') return null;
          return {
            address: ip,
            port: DEFAULT_CADENCE_LAN_PORT,
            url,
            app: data.app,
            platform: data.platform || 'android',
          } satisfies DiscoveredLanPhone;
        } catch {
          return null;
        }
      }),
    );
    for (const r of results) {
      if (r) found.push(r);
    }
    if (found.length > 0) break;
  }

  return found;
}

function registerLanProtocolRoutes(targetApp: express.Express, reportedPort: number) {
  targetApp.use(express.json({ limit: '4mb' }));

  // Public health endpoint matching Android LanSyncServer.kt
  targetApp.get('/api/v1/health', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      app: 'Cadence',
      protocolVersion: SYNC_PROTOCOL_VERSION,
      platform: 'desktop-host',
      requiresAuth: true,
      port: reportedPort,
    });
  });

  // Authenticated snapshot endpoint matching Android LanSyncServer.kt
  targetApp.get('/api/v1/snapshot', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isTokenAuthorized(req, dbState.pairingToken)) {
      res.status(401).json({ error: 'Invalid or missing pairing token' });
      return;
    }
    res.json(dbState.payload);
  });

  // Authenticated sync endpoint called by Android app
  targetApp.post('/api/v1/sync', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isTokenAuthorized(req, dbState.pairingToken)) {
      res.status(401).json({ error: 'Invalid or missing pairing token' });
      return;
    }

    let incoming: SyncPayloadDto;
    try {
      incoming = normalizeSyncPayload(req.body);
    } catch (err) {
      res.status(400).json({
        error: err instanceof Error ? err.message : 'Invalid sync JSON payload',
      });
      return;
    }

    const peerLabel = incoming.clientDevice || 'AndroidPhone';
    const guessedPhoneUrl = extractClientPhoneUrl(req);
    if (guessedPhoneUrl && !dbState.lastPhoneUrl) {
      dbState.lastPhoneUrl = guessedPhoneUrl;
    }

    const { diffReport, journalPlan, aimPlan } = buildSyncDiffReport(dbState.payload, incoming);
    const now = Date.now();

    // Always auto-merge Journal Entries and Aims immediately
    if (diffReport.autoMergedJournalCount > 0 || diffReport.autoMergedAimCount > 0) {
      dbState = {
        ...dbState,
        payload: {
          ...dbState.payload,
          journalEntries: journalPlan.mergedItems,
          deletedJournalIds: journalPlan.mergedTombstones,
          aims: aimPlan.mergedItems,
          deletedAimIds: aimPlan.mergedTombstones,
          timestampMillis: now,
        },
      };
    }

    // If no Task/Block diffs OR user opted out of per-sync master review, commit immediately
    if (diffReport.items.length === 0 || !dbState.requireMasterEachTime) {
      const merged =
        diffReport.items.length === 0
          ? {
              mergedPayload: {
                ...dbState.payload,
                clientDevice: 'CadenceDesktopHost',
                timestampMillis: now,
                appliedChanges: diffReport.autoMergedJournalCount + diffReport.autoMergedAimCount,
              },
              desktopWins: 0,
              mobileWins: 0,
            }
          : commitMasterChoices(dbState.payload, incoming, {}, 'CadenceDesktopHost');

      const summary = `${merged.mergedPayload.tasks.length} tasks · ${merged.mergedPayload.timeBlocks.length} blocks · ${merged.mergedPayload.journalEntries.length} journal (${peerLabel})`;
      const historyItem: SyncHistoryRecord = {
        id: `sync_${now}`,
        timestampMillis: now,
        source: 'mobile',
        summary,
        tasksTotal: merged.mergedPayload.tasks.length,
        blocksTotal: merged.mergedPayload.timeBlocks.length,
        journalTotal: merged.mergedPayload.journalEntries.length,
        desktopWins: merged.desktopWins,
        mobileWins: merged.mobileWins,
        journalAutoMerged: diffReport.autoMergedJournalCount,
      };

      dbState = {
        ...dbState,
        lastSyncAtMillis: now,
        lastSyncSummary: summary,
        payload: merged.mergedPayload,
        syncHistory: [historyItem, ...dbState.syncHistory].slice(0, 20),
      };
      pendingSession = null;
      saveDesktopDatabase();
      broadcastHostEvent(peerLabel, dbState.payload, now, summary);
      res.json(dbState.payload);
      return;
    }

    // Stage pending review session so desktop user decides Master item-by-item in separate window
    const sessionDto: PendingSyncSessionDto = {
      sessionId: `sess_${now}_${crypto.randomBytes(3).toString('hex')}`,
      source: 'mobile',
      peerLabel,
      phoneUrl: guessedPhoneUrl,
      createdAtMillis: now,
      diffReport,
    };
    pendingSession = {
      dto: sessionDto,
      mobilePayload: incoming,
    };
    saveDesktopDatabase();

    broadcastWs({
      type: 'host:pending-review',
      session: sessionDto,
      payload: dbState.payload,
      status: buildStatusDto(),
    });

    // Return desktop payload (including auto-merged journal & aims) without silently overwriting Tasks/Blocks yet
    res.json({
      ...dbState.payload,
      appliedChanges: diffReport.autoMergedJournalCount + diffReport.autoMergedAimCount,
    });
  });
}

async function startServer() {
  const app = express();
  registerLanProtocolRoutes(app, PRIMARY_PORT);

  app.get('/api/v1/host/status', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(buildStatusDto());
  });

  app.get('/api/v1/host/state', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      payload: dbState.payload,
      status: buildStatusDto(),
    });
  });

  app.get('/api/v1/host/storage', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    let sizeBytes = 0;
    try {
      if (fs.existsSync(STORAGE_PATHS.dbFile)) {
        sizeBytes = fs.statSync(STORAGE_PATHS.dbFile).size;
      }
    } catch {
      // Ignore stat errors
    }
    res.json({
      storageFilePath: STORAGE_PATHS.dbFile,
      dataDirPath: STORAGE_PATHS.dataDir,
      sizeBytes,
      tasksCount: dbState.payload.tasks.length,
      blocksCount: dbState.payload.timeBlocks.length,
      journalCount: dbState.payload.journalEntries.length,
      aimsCount: (dbState.payload.aims ?? []).length,
      backups: listBackups(),
    });
  });

  app.get('/api/v1/host/backups', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({ backups: listBackups(), dataDirPath: STORAGE_PATHS.dataDir });
  });

  app.post('/api/v1/host/restore-backup', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const rawName = String(req.body?.fileName ?? '').trim();
    if (!/^cadence-backup-[a-zA-Z0-9_-]+\.json$/.test(rawName)) {
      res.status(400).json({ error: 'Invalid backup file name.' });
      return;
    }
    const targetPath = path.resolve(STORAGE_PATHS.backupsDir, rawName);
    if (!targetPath.startsWith(STORAGE_PATHS.backupsDir + path.sep) || !fs.existsSync(targetPath)) {
      res.status(404).json({ error: 'Backup file not found.' });
      return;
    }
    try {
      const parsed = JSON.parse(fs.readFileSync(targetPath, 'utf8')) as Partial<PersistedDesktopDatabase>;
      dbState = {
        ...dbState,
        payload: normalizeSyncPayload(parsed.payload ?? createEmptySyncPayload()),
      };
      pendingSession = null;
      saveDesktopDatabase();
      broadcastHostEvent('BackupRestore', dbState.payload, dbState.lastSyncAtMillis, `Restored ${rawName}`);
      res.json({ payload: dbState.payload, status: buildStatusDto() });
    } catch {
      res.status(500).json({ error: 'Failed reading backup file.' });
    }
  });

  app.post('/api/v1/host/state', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    let incoming: SyncPayloadDto;
    try {
      incoming = normalizeSyncPayload(req.body?.payload ?? req.body);
    } catch (err) {
      res.status(400).json({ error: err instanceof Error ? err.message : 'Invalid state payload' });
      return;
    }

    const mode = req.body?.mode === 'replace' ? 'replace' : 'merge';
    const nextPayload =
      mode === 'replace'
        ? { ...incoming, clientDevice: 'CadenceDesktopHost', timestampMillis: Date.now() }
        : mergeSyncPayloads(dbState.payload, incoming, 'CadenceDesktopHost').mergedPayload;

    dbState = {
      ...dbState,
      payload: nextPayload,
    };
    saveDesktopDatabase();
    broadcastHostEvent('WebBrowser', dbState.payload, dbState.lastSyncAtMillis, dbState.lastSyncSummary);

    res.json({
      payload: dbState.payload,
      status: buildStatusDto(),
    });
  });

  app.post('/api/v1/host/token', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const customToken = typeof req.body?.token === 'string' ? req.body.token.trim().toUpperCase() : '';
    if (customToken && customToken.length >= 4 && customToken.length <= 32) {
      dbState.pairingToken = customToken;
    } else if (req.body?.regenerate) {
      dbState.pairingToken = generatePairingToken(6);
    } else {
      res.status(400).json({ error: 'Provide regenerate: true or a token (4-32 chars).' });
      return;
    }
    saveDesktopDatabase();
    res.json(buildStatusDto());
  });

  app.post('/api/v1/host/settings', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (typeof req.body?.requireMasterEachTime === 'boolean') {
      dbState.requireMasterEachTime = req.body.requireMasterEachTime;
    }
    if (typeof req.body?.lastPhoneUrl === 'string') {
      dbState.lastPhoneUrl = req.body.lastPhoneUrl.trim();
    }
    saveDesktopDatabase();
    res.json(buildStatusDto());
  });

  app.get('/api/v1/host/discover-phones', async (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const phones = await discoverCadencePhonesOnLan();
      res.json({
        phones,
        cloudHosted: Boolean(process.env.K_SERVICE) || getLocalLanInterfaces().length === 0,
      });
    } catch (err) {
      res.status(500).json({
        phones: [],
        error: err instanceof Error ? err.message : 'LAN scan failed.',
      });
    }
  });

  app.post('/api/v1/host/check-phone', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const endpoint = validateLocalPeerUrl(String(req.body?.phoneUrl ?? ''));
      const { response, usedBaseUrl } = await fetchLanPeer(endpoint, '/api/v1/health', {
        signal: AbortSignal.timeout(4000),
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) {
        res.status(502).json({ error: `Phone responded with HTTP ${response.status}` });
        return;
      }
      const data = await response.json();
      dbState.lastPhoneUrl = usedBaseUrl;
      saveDesktopDatabase();
      res.json({ ok: true, endpoint: usedBaseUrl, health: data });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to reach phone over Wi-Fi.',
      });
    }
  });

  // Two-Phase Sync Step 1: Pull Mobile Snapshot, auto-merge Journal, and stage Diff Report
  app.post('/api/v1/host/prepare-sync', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const endpoint = validateLocalPeerUrl(String(req.body?.phoneUrl ?? dbState.lastPhoneUrl));
      const token = String(req.body?.pairingToken ?? dbState.pairingToken).trim();
      if (!token) {
        res.status(400).json({ error: 'Pairing key is required.' });
        return;
      }

      if (req.body?.localPayload) {
        const clientPayload = normalizeSyncPayload(req.body.localPayload);
        dbState.payload = {
          ...clientPayload,
          clientDevice: 'CadenceDesktopHost',
          timestampMillis: Date.now(),
        };
      }

      // Fetch Mobile snapshot without mutating mobile yet
      let phoneResResult = await fetchLanPeer(endpoint, '/api/v1/snapshot', {
        method: 'GET',
        signal: AbortSignal.timeout(7000),
        headers: {
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Cadence-Token': token,
        },
      });

      if (phoneResResult.response.status === 401) {
        res.status(401).json({ error: 'Pairing key rejected by mobile app (HTTP 401).' });
        return;
      }
      if (!phoneResResult.response.ok) {
        res.status(502).json({
          error: `Could not read mobile snapshot (HTTP ${phoneResResult.response.status}).`,
        });
        return;
      }

      const usedPhoneUrl = phoneResResult.usedBaseUrl;
      dbState.lastPhoneUrl = usedPhoneUrl;

      const remoteRaw = await phoneResResult.response.json();
      const mobilePayload = normalizeSyncPayload(remoteRaw);
      const { diffReport, journalPlan, aimPlan } = buildSyncDiffReport(dbState.payload, mobilePayload);
      const now = Date.now();

      // Auto-merge Journal Entries and Aims immediately regardless of Task/Block conflicts
      if (diffReport.autoMergedJournalCount > 0 || diffReport.autoMergedAimCount > 0) {
        dbState = {
          ...dbState,
          payload: {
            ...dbState.payload,
            journalEntries: journalPlan.mergedItems,
            deletedJournalIds: journalPlan.mergedTombstones,
            aims: aimPlan.mergedItems,
            deletedAimIds: aimPlan.mergedTombstones,
            timestampMillis: now,
          },
        };
      }

      // If zero Task/Block diffs (or master review disabled), finish sync right away!
      if (diffReport.items.length === 0 || !dbState.requireMasterEachTime) {
        const result =
          diffReport.items.length === 0
            ? {
                mergedPayload: {
                  ...dbState.payload,
                  clientDevice: 'CadenceDesktopHost',
                  timestampMillis: now,
                  appliedChanges: diffReport.autoMergedJournalCount + diffReport.autoMergedAimCount,
                },
                desktopWins: 0,
                mobileWins: 0,
              }
            : commitMasterChoices(dbState.payload, mobilePayload, {}, 'CadenceDesktopHost');

        // Push resolved payload back to mobile so mobile also gets desktop updates & merged journal
        await fetchLanPeer(validateLocalPeerUrl(usedPhoneUrl), '/api/v1/sync', {
          method: 'POST',
          signal: AbortSignal.timeout(8000),
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${token}`,
            'X-Cadence-Token': token,
          },
          body: JSON.stringify(result.mergedPayload),
        });

        const summary = `${result.mergedPayload.tasks.length} tasks · ${result.mergedPayload.timeBlocks.length} blocks · ${result.mergedPayload.journalEntries.length} journal (Synced)`;
        const historyItem: SyncHistoryRecord = {
          id: `sync_${now}`,
          timestampMillis: now,
          source: 'desktop',
          summary,
          tasksTotal: result.mergedPayload.tasks.length,
          blocksTotal: result.mergedPayload.timeBlocks.length,
          journalTotal: result.mergedPayload.journalEntries.length,
          desktopWins: result.desktopWins,
          mobileWins: result.mobileWins,
          journalAutoMerged: diffReport.autoMergedJournalCount,
        };

        dbState = {
          ...dbState,
          lastSyncAtMillis: now,
          lastSyncSummary: summary,
          payload: result.mergedPayload,
          syncHistory: [historyItem, ...dbState.syncHistory].slice(0, 20),
        };
        pendingSession = null;
        saveDesktopDatabase();
        broadcastHostEvent('AndroidPhone', dbState.payload, now, summary);

        res.json({
          outcome: 'synced',
          diffReport,
          payload: dbState.payload,
          status: buildStatusDto(),
        });
        return;
      }

      // Stage Diff Review Session so user opens the separate Master Review Window
      const sessionDto: PendingSyncSessionDto = {
        sessionId: `sess_${now}_${crypto.randomBytes(3).toString('hex')}`,
        source: 'desktop',
        peerLabel: mobilePayload.clientDevice || 'AndroidPhone',
        phoneUrl: usedPhoneUrl,
        createdAtMillis: now,
        diffReport,
      };
      pendingSession = {
        dto: sessionDto,
        mobilePayload,
      };
      saveDesktopDatabase();

      if (diffReport.autoMergedJournalCount > 0 || diffReport.autoMergedAimCount > 0) {
        broadcastHostEvent(
          'JournalAutoSync',
          dbState.payload,
          dbState.lastSyncAtMillis,
          dbState.lastSyncSummary,
        );
      }

      res.json({
        outcome: 'review_required',
        session: sessionDto,
        diffReport,
        payload: dbState.payload,
        status: buildStatusDto(),
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Could not reach Android phone over Wi-Fi.',
      });
    }
  });

  // Two-Phase Sync Step 2: Apply user's per-item Master decisions & update both Desktop + Android
  app.post('/api/v1/host/commit-sync', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const sessionId = String(req.body?.sessionId ?? '').trim();
    if (!pendingSession || (sessionId && pendingSession.dto.sessionId !== sessionId)) {
      res.status(404).json({ error: 'Pending sync review session expired or not found.' });
      return;
    }

    const decisions = (req.body?.decisions ?? {}) as Record<string, SyncMasterChoice>;
    const rawPhoneUrl = String(
      req.body?.phoneUrl ?? pendingSession.dto.phoneUrl ?? dbState.lastPhoneUrl ?? '',
    ).trim();
    const token = String(req.body?.pairingToken ?? dbState.pairingToken).trim();

    const backupFile = await createPreSyncBackup();
    const committed = commitMasterChoices(
      dbState.payload,
      pendingSession.mobilePayload,
      decisions,
      'CadenceDesktopHost',
    );

    let phonePushWarning: string | null = null;
    if (rawPhoneUrl) {
      try {
        const endpoint = validateLocalPeerUrl(rawPhoneUrl);
        const pushRes = await fetchLanPeer(endpoint, '/api/v1/sync', {
          method: 'POST',
          signal: AbortSignal.timeout(8000),
          headers: {
            'Content-Type': 'application/json',
            Accept: 'application/json',
            Authorization: `Bearer ${token}`,
            'X-Cadence-Token': token,
          },
          body: JSON.stringify(committed.mergedPayload),
        });
        if (!pushRes.response.ok) {
          phonePushWarning = `Saved on Desktop, but phone returned HTTP ${pushRes.response.status}. Tap Sync Now on phone to pull.`;
        } else {
          dbState.lastPhoneUrl = pushRes.usedBaseUrl;
        }
      } catch {
        phonePushWarning =
          'Saved master choices on Desktop. Phone was unreachable during push — tap Sync Now on Android to pull.';
      }
    }

    const now = Date.now();
    const summary = `${committed.desktopWins} Desktop · ${committed.mobileWins} Mobile · ${committed.journalAutoMerged} Journal auto-merged`;
    const historyItem: SyncHistoryRecord = {
      id: `sync_${now}`,
      timestampMillis: now,
      source: pendingSession.dto.source,
      summary,
      tasksTotal: committed.mergedPayload.tasks.length,
      blocksTotal: committed.mergedPayload.timeBlocks.length,
      journalTotal: committed.mergedPayload.journalEntries.length,
      desktopWins: committed.desktopWins,
      mobileWins: committed.mobileWins,
      journalAutoMerged: committed.journalAutoMerged,
      backupFile,
    };

    dbState = {
      ...dbState,
      lastSyncAtMillis: now,
      lastSyncSummary: summary,
      payload: committed.mergedPayload,
      syncHistory: [historyItem, ...dbState.syncHistory].slice(0, 20),
    };
    pendingSession = null;
    saveDesktopDatabase();

    broadcastHostEvent('MasterCommit', dbState.payload, now, summary);

    res.json({
      payload: dbState.payload,
      status: buildStatusDto(),
      summary,
      warning: phonePushWarning,
    });
  });

  app.post('/api/v1/host/dismiss-sync', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    pendingSession = null;
    broadcastWs({
      type: 'host:pending-cleared',
      status: buildStatusDto(),
    });
    res.json({ status: buildStatusDto() });
  });

  // Legacy one-shot endpoint preserved for backward compatibility
  app.post('/api/v1/host/sync-with-phone', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const endpoint = validateLocalPeerUrl(String(req.body?.phoneUrl ?? ''));
      const token = String(req.body?.pairingToken ?? dbState.pairingToken).trim();
      if (!token) {
        res.status(400).json({ error: 'Pairing key is required.' });
        return;
      }

      if (req.body?.localPayload) {
        const clientPayload = normalizeSyncPayload(req.body.localPayload);
        dbState.payload = mergeSyncPayloads(
          dbState.payload,
          clientPayload,
          'CadenceDesktopHost',
        ).mergedPayload;
      }

      const outgoing: SyncPayloadDto = {
        ...dbState.payload,
        protocolVersion: SYNC_PROTOCOL_VERSION,
        clientDevice: 'CadenceDesktopHost',
        timestampMillis: Date.now(),
      };

      const { response: phoneRes, usedBaseUrl } = await fetchLanPeer(endpoint, '/api/v1/sync', {
        method: 'POST',
        signal: AbortSignal.timeout(8000),
        headers: {
          'Content-Type': 'application/json',
          Accept: 'application/json',
          Authorization: `Bearer ${token}`,
          'X-Cadence-Token': token,
        },
        body: JSON.stringify(outgoing),
      });

      if (phoneRes.status === 401) {
        res.status(401).json({ error: 'Pairing key rejected by mobile app (HTTP 401).' });
        return;
      }
      if (!phoneRes.ok) {
        res.status(502).json({ error: `Mobile sync failed with HTTP ${phoneRes.status}.` });
        return;
      }

      const remoteRaw = await phoneRes.json();
      const remotePayload = normalizeSyncPayload(remoteRaw);
      const merged = mergeSyncPayloads(dbState.payload, remotePayload, 'CadenceDesktopHost');
      const now = Date.now();
      const summary = `${merged.mergedPayload.tasks.length} tasks · ${merged.mergedPayload.timeBlocks.length} blocks · ${merged.mergedPayload.journalEntries.length} journal (Android Wi-Fi)`;

      dbState = {
        ...dbState,
        lastPhoneUrl: usedBaseUrl,
        lastSyncAtMillis: now,
        lastSyncSummary: summary,
        payload: merged.mergedPayload,
      };
      saveDesktopDatabase();

      broadcastHostEvent('AndroidPhone', dbState.payload, now, summary);
      res.json({
        payload: dbState.payload,
        status: buildStatusDto(),
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Could not reach Android phone over Wi-Fi.',
      });
    }
  });

  app.use('/api', (_req: Request, res: Response) => {
    res.status(404).json({ error: 'API route not found' });
  });

  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir, { maxAge: '1d' }));
    app.get('*', (req: Request, res: Response) => {
      if (req.path.startsWith('/api/')) {
        res.status(404).json({ error: 'API route not found' });
        return;
      }
      res.sendFile(path.join(distDir, 'index.html'));
    });
  }

  const primaryServer = http.createServer(app);
  const wss = new WebSocketServer({ server: primaryServer, path: '/ws/host-sync' });

  wss.on('connection', (ws) => {
    wsClients.add(ws);
    ws.send(
      JSON.stringify({
        type: 'host:init',
        status: buildStatusDto(),
        payload: dbState.payload,
        pendingSession: pendingSession?.dto ?? null,
      }),
    );
    ws.on('close', () => {
      wsClients.delete(ws);
    });
  });

  primaryServer.listen(PRIMARY_PORT, '0.0.0.0', () => {
    const ifaces = getLocalLanInterfaces();
    console.log(`Cadence Desktop Backend listening on http://localhost:${PRIMARY_PORT}`);
    console.log(`Cadence Structured JSON Database: ${STORAGE_PATHS.dbFile}`);
    if (ifaces.length > 0) {
      for (const iface of ifaces) {
        console.log(
          `  -> ${iface.isHotspot ? 'Hotspot' : iface.name}: ${iface.lanUrl} (Pairing Key: ${dbState.pairingToken})`,
        );
      }
    }
  });

  if (LAN_SYNC_PORT !== PRIMARY_PORT) {
    try {
      const lanApp = express();
      registerLanProtocolRoutes(lanApp, LAN_SYNC_PORT);
      const lanServer = http.createServer(lanApp);
      lanServer.on('error', (err) => {
        console.warn(
          `Secondary LAN port ${LAN_SYNC_PORT} unavailable (${err.message}); using port ${PRIMARY_PORT}.`,
        );
        lanSyncPortBound = false;
      });
      lanServer.listen(LAN_SYNC_PORT, '0.0.0.0', () => {
        lanSyncPortBound = true;
        console.log(`Cadence Android LAN Sync endpoint listening on http://0.0.0.0:${LAN_SYNC_PORT}`);
      });
    } catch {
      lanSyncPortBound = false;
    }
  }
}

void startServer();
