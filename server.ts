import express, { type Request, type Response } from 'express';
import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { WebSocket, WebSocketServer } from 'ws';
import {
  createEmptySyncPayload,
  DEFAULT_CADENCE_LAN_PORT,
  generatePairingToken,
  mergeSyncPayloads,
  normalizeSyncPayload,
  SYNC_PROTOCOL_VERSION,
  validateLocalPeerUrl,
  type HostNetworkInterfaceInfo,
  type LanHostStatusDto,
  type SyncPayloadDto,
} from './src/lib/lanSyncProtocol.ts';

const PRIMARY_PORT = Number(process.env.PORT) || 3000;
const LAN_SYNC_PORT = Number(process.env.CADENCE_LAN_PORT) || DEFAULT_CADENCE_LAN_PORT;
const STATE_FILE = path.resolve(process.cwd(), '.cadence-host-state.json');

interface PersistedHostState {
  pairingToken: string;
  lastSyncAtMillis: number;
  lastSyncSummary: string;
  payload: SyncPayloadDto;
}

function loadHostState(): PersistedHostState {
  try {
    if (fs.existsSync(STATE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(STATE_FILE, 'utf8')) as Partial<PersistedHostState>;
      const pairingToken =
        typeof parsed.pairingToken === 'string' && parsed.pairingToken.trim().length >= 6
          ? parsed.pairingToken.trim()
          : generatePairingToken();
      return {
        pairingToken,
        lastSyncAtMillis: typeof parsed.lastSyncAtMillis === 'number' ? parsed.lastSyncAtMillis : 0,
        lastSyncSummary: typeof parsed.lastSyncSummary === 'string' ? parsed.lastSyncSummary : '',
        payload: normalizeSyncPayload(parsed.payload ?? createEmptySyncPayload()),
      };
    }
  } catch (err) {
    console.warn('Could not load persisted Wi-Fi host state, initializing fresh:', err);
  }
  return {
    pairingToken: generatePairingToken(),
    lastSyncAtMillis: 0,
    lastSyncSummary: '',
    payload: createEmptySyncPayload(),
  };
}

let hostState: PersistedHostState = loadHostState();
let lanSyncPortBound = false;

function saveHostState() {
  try {
    fs.writeFileSync(STATE_FILE, JSON.stringify(hostState, null, 2), 'utf8');
  } catch (err) {
    console.warn('Failed writing Wi-Fi host state:', err);
  }
}

function isTokenAuthorized(req: Request, expectedToken: string): boolean {
  const authHeader = String(req.headers.authorization || '').trim();
  const bearer = authHeader.toLowerCase().startsWith('bearer ')
    ? authHeader.slice(7).trim()
    : '';
  const altToken = String(req.headers['x-cadence-token'] || '').trim();
  const supplied = bearer || altToken;
  if (!supplied || !expectedToken) return false;

  const suppliedBuf = Buffer.from(supplied, 'utf8');
  const expectedBuf = Buffer.from(expectedToken, 'utf8');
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

function broadcastHostEvent(
  source: string,
  payload: SyncPayloadDto,
  lastSyncAtMillis: number,
  lastSyncSummary: string,
) {
  const msg = JSON.stringify({
    type: 'host:sync',
    source,
    lastSyncAtMillis,
    lastSyncSummary,
    payload,
  });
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
    pairingToken: hostState.pairingToken,
    interfaces,
    suggestedHotspotUrl: hotspot
      ? hotspot.lanUrl
      : `http://192.168.137.1:${effectiveLanPort}`,
    lastSyncAtMillis: hostState.lastSyncAtMillis,
    lastSyncSummary: hostState.lastSyncSummary,
    connectedBrowserClients: wsClients.size,
  };
}

function registerLanProtocolRoutes(targetApp: express.Express, reportedPort: number) {
  targetApp.use(express.json({ limit: '2mb' }));

  // Public health endpoint matching Android LanSyncServer.kt
  targetApp.get('/api/v1/health', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      app: 'Cadence',
      protocolVersion: SYNC_PROTOCOL_VERSION,
      platform: 'web-host',
      requiresAuth: true,
      port: reportedPort,
    });
  });

  // Authenticated snapshot endpoint matching Android LanSyncServer.kt
  targetApp.get('/api/v1/snapshot', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isTokenAuthorized(req, hostState.pairingToken)) {
      res.status(401).json({ error: 'Invalid or missing pairing token' });
      return;
    }
    res.json(hostState.payload);
  });

  // Authenticated bi-directional sync endpoint matching Android LanSyncServer.kt
  targetApp.post('/api/v1/sync', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    if (!isTokenAuthorized(req, hostState.pairingToken)) {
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

    const merged = mergeSyncPayloads(hostState.payload, incoming, 'CadenceWebHost');
    const now = Date.now();
    const peerLabel = incoming.clientDevice || 'Mobile';
    const summary = `${merged.mergedPayload.tasks.length} tasks · ${merged.mergedPayload.timeBlocks.length} blocks · ${merged.mergedPayload.journalEntries.length} journal (${peerLabel})`;

    hostState = {
      ...hostState,
      lastSyncAtMillis: now,
      lastSyncSummary: summary,
      payload: merged.mergedPayload,
    };
    saveHostState();

    broadcastHostEvent(peerLabel, hostState.payload, now, summary);
    res.json(merged.mergedPayload);
  });
}

async function startServer() {
  const app = express();
  registerLanProtocolRoutes(app, PRIMARY_PORT);

  // Web UI Wi-Fi Host management & phone proxy routes
  app.get('/api/v1/host/status', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json(buildStatusDto());
  });

  app.get('/api/v1/host/state', (_req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    res.json({
      payload: hostState.payload,
      status: buildStatusDto(),
    });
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
        ? { ...incoming, clientDevice: 'CadenceWebHost', timestampMillis: Date.now() }
        : mergeSyncPayloads(hostState.payload, incoming, 'CadenceWebHost').mergedPayload;

    hostState = {
      ...hostState,
      payload: nextPayload,
    };
    saveHostState();
    broadcastHostEvent('WebBrowser', hostState.payload, hostState.lastSyncAtMillis, hostState.lastSyncSummary);

    res.json({
      payload: hostState.payload,
      status: buildStatusDto(),
    });
  });

  app.post('/api/v1/host/token', (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    const customToken = typeof req.body?.token === 'string' ? req.body.token.trim().toUpperCase() : '';
    if (customToken && customToken.length >= 6 && customToken.length <= 32) {
      hostState.pairingToken = customToken;
    } else if (req.body?.regenerate) {
      hostState.pairingToken = generatePairingToken();
    } else {
      res.status(400).json({ error: 'Provide regenerate: true or a token (6-32 chars).' });
      return;
    }
    saveHostState();
    res.json(buildStatusDto());
  });

  app.post('/api/v1/host/check-phone', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const endpoint = validateLocalPeerUrl(String(req.body?.phoneUrl ?? ''));
      const response = await fetch(`${endpoint.baseUrl}/api/v1/health`, {
        signal: AbortSignal.timeout(4000),
        headers: { Accept: 'application/json' },
      });
      if (!response.ok) {
        res.status(502).json({ error: `Phone responded with HTTP ${response.status}` });
        return;
      }
      const data = await response.json();
      res.json({ ok: true, endpoint: endpoint.baseUrl, health: data });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Unable to reach phone over Wi-Fi.',
      });
    }
  });

  app.post('/api/v1/host/sync-with-phone', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      const endpoint = validateLocalPeerUrl(String(req.body?.phoneUrl ?? ''));
      const token = String(req.body?.pairingToken ?? hostState.pairingToken).trim();
      if (!token) {
        res.status(400).json({ error: 'Pairing key is required.' });
        return;
      }

      // First merge any fresh snapshot submitted by the active browser tab
      if (req.body?.localPayload) {
        const clientPayload = normalizeSyncPayload(req.body.localPayload);
        hostState.payload = mergeSyncPayloads(
          hostState.payload,
          clientPayload,
          'CadenceWebHost',
        ).mergedPayload;
      }

      const outgoing: SyncPayloadDto = {
        ...hostState.payload,
        protocolVersion: SYNC_PROTOCOL_VERSION,
        clientDevice: 'CadenceWebHost',
        timestampMillis: Date.now(),
      };

      const phoneRes = await fetch(`${endpoint.baseUrl}/api/v1/sync`, {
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
      const merged = mergeSyncPayloads(hostState.payload, remotePayload, 'CadenceWebHost');
      const now = Date.now();
      const summary = `${merged.mergedPayload.tasks.length} tasks · ${merged.mergedPayload.timeBlocks.length} blocks · ${merged.mergedPayload.journalEntries.length} journal (Android Wi-Fi)`;

      hostState = {
        ...hostState,
        lastSyncAtMillis: now,
        lastSyncSummary: summary,
        payload: merged.mergedPayload,
      };
      saveHostState();

      broadcastHostEvent('AndroidPhone', hostState.payload, now, summary);
      res.json({
        payload: hostState.payload,
        status: buildStatusDto(),
      });
    } catch (err) {
      res.status(502).json({
        error: err instanceof Error ? err.message : 'Could not reach Android phone over Wi-Fi.',
      });
    }
  });

  // Mount Vite middlewares in development or serve dist/ in production
  if (process.env.NODE_ENV !== 'production') {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(process.cwd(), 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req: Request, res: Response) => {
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
        payload: hostState.payload,
      }),
    );
    ws.on('close', () => {
      wsClients.delete(ws);
    });
  });

  primaryServer.listen(PRIMARY_PORT, '0.0.0.0', () => {
    console.log(`Cadence Web & Wi-Fi Host listening on http://0.0.0.0:${PRIMARY_PORT}`);
  });

  // Also bind Android's default LAN sync port (8765) on 0.0.0.0 so Windows Hotspot auto-discovery works seamlessly
  if (LAN_SYNC_PORT !== PRIMARY_PORT) {
    try {
      const lanApp = express();
      registerLanProtocolRoutes(lanApp, LAN_SYNC_PORT);
      const lanServer = http.createServer(lanApp);
      lanServer.on('error', (err) => {
        console.warn(`Secondary LAN port ${LAN_SYNC_PORT} unavailable (${err.message}); using port ${PRIMARY_PORT}.`);
        lanSyncPortBound = false;
      });
      lanServer.listen(LAN_SYNC_PORT, '0.0.0.0', () => {
        lanSyncPortBound = true;
        console.log(`Cadence LAN Sync endpoint also listening on http://0.0.0.0:${LAN_SYNC_PORT}`);
      });
    } catch {
      lanSyncPortBound = false;
    }
  }
}

void startServer();
