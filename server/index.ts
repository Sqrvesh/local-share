import express from 'express';
import http from 'http';
import https from 'https';
import os from 'os';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';
import { WebSocketServer, WebSocket } from 'ws';
import selfsigned from 'selfsigned';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

type Role = 'sender' | 'receiver';
type DeviceType = 'mobile' | 'desktop';

interface PeerInfo {
  ws: WebSocket;
  role: Role;
  deviceType: DeviceType;
  deviceName: string;
}

interface Room {
  code: string;
  host: PeerInfo;
  guest: PeerInfo | null;
  createdAt: number;
}

const app = express();
const rooms = new Map<string, Room>();

// Allow cross-origin health checks when frontend is hosted on Vercel
app.use('/api', (_req, res, next) => {
  res.setHeader('Access-Control-Allow-Origin', '*');
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS');
  next();
});

const useHttps = process.env.HTTPS === 'true';
const isDev = process.env.NODE_ENV === 'development';
const PORT = Number(process.env.PORT) || (isDev ? 3001 : 3000);

function getLocalIPs(): string[] {
  const interfaces = os.networkInterfaces();
  const ips: string[] = [];
  for (const name of Object.keys(interfaces)) {
    const netIfaces = interfaces[name];
    if (!netIfaces) continue;
    for (const iface of netIfaces) {
      if (iface.family === 'IPv4' && !iface.internal) {
        ips.push(iface.address);
      }
    }
  }
  return ips;
}

app.get('/api/health', (_req, res) => {
  res.json({ ok: true, rooms: rooms.size });
});

app.get('/api/ice-servers', async (_req, res) => {
  const iceServers: Array<{ urls: string | string[]; username?: string; credential?: string }> = [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
    { urls: 'stun:stun.cloudflare.com:3478' },
  ];

  // Optional custom TURN server via environment variables (for strict cross-network NATs)
  if (process.env.TURN_URL) {
    iceServers.push({
      urls: process.env.TURN_URL.split(',').map((u) => u.trim()).filter(Boolean),
      ...(process.env.TURN_USERNAME ? { username: process.env.TURN_USERNAME } : {}),
      ...(process.env.TURN_CREDENTIAL ? { credential: process.env.TURN_CREDENTIAL } : {}),
    });
  }

  // Optional Metered.ca dynamic TURN credentials
  if (process.env.METERED_DOMAIN && process.env.METERED_SECRET_KEY) {
    try {
      const resp = await fetch(
        `https://${process.env.METERED_DOMAIN}/api/v1/turn/credentials?apiKey=${process.env.METERED_SECRET_KEY}`
      );
      if (resp.ok) {
        const turnServers = (await resp.json()) as Array<{
          urls: string | string[];
          username?: string;
          credential?: string;
        }>;
        if (Array.isArray(turnServers)) {
          iceServers.push(...turnServers);
        }
      }
    } catch {
      // fall back to STUN + static TURN
    }
  }

  res.json({ iceServers });
});

app.get('/api/network-info', (req, res) => {
  const ips = getLocalIPs();
  const protocol = req.headers['x-forwarded-proto'] || (useHttps ? 'https' : 'http');
  res.json({
    ips,
    primaryIp: ips[0] || 'localhost',
    port: PORT,
    protocol,
  });
});

// Serve static frontend in production
const distPath = path.resolve(__dirname, '../dist');
if (!isDev && fs.existsSync(distPath)) {
  app.use(express.static(distPath));
  app.get('*', (_req, res) => {
    res.sendFile(path.join(distPath, 'index.html'));
  });
}

let server: http.Server | https.Server;
if (useHttps) {
  const attrs = [{ name: 'commonName', value: 'LocalShare' }];
  const pems = selfsigned.generate(attrs, { days: 30, keySize: 2048 });
  server = https.createServer({ key: pems.private, cert: pems.cert }, app);
} else {
  server = http.createServer(app);
}

const wss = new WebSocketServer({ server, path: '/ws' });

function generateRoomCode(): string {
  for (let attempt = 0; attempt < 50; attempt++) {
    const code = Math.floor(10000 + Math.random() * 90000).toString();
    if (!rooms.has(code)) return code;
  }
  return Math.floor(100000 + Math.random() * 900000).toString();
}

function sendJson(ws: WebSocket, payload: Record<string, unknown>) {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(payload));
  }
}

function removePeerFromRooms(ws: WebSocket) {
  for (const [code, room] of rooms.entries()) {
    if (room.host.ws === ws) {
      if (room.guest) {
        sendJson(room.guest.ws, { type: 'peer-left', reason: 'Host disconnected' });
      }
      rooms.delete(code);
    } else if (room.guest && room.guest.ws === ws) {
      sendJson(room.host.ws, { type: 'peer-left', reason: 'Peer disconnected' });
      room.guest = null;
    }
  }
}

interface AliveWebSocket extends WebSocket {
  missedPings?: number;
}

wss.on('connection', (ws: AliveWebSocket) => {
  ws.missedPings = 0;
  ws.on('pong', () => {
    ws.missedPings = 0;
  });

  ws.on('message', (raw) => {
    let msg: Record<string, unknown>;
    try {
      msg = JSON.parse(raw.toString());
    } catch {
      return;
    }

    const type = msg.type as string;

    if (type === 'create-room') {
      removePeerFromRooms(ws);
      const code = generateRoomCode();
      const role = (msg.role === 'receiver' ? 'receiver' : 'sender') as Role;
      const deviceType = (msg.deviceType === 'mobile' ? 'mobile' : 'desktop') as DeviceType;
      const deviceName = typeof msg.deviceName === 'string' ? msg.deviceName : 'Unknown Device';

      rooms.set(code, {
        code,
        host: { ws, role, deviceType, deviceName },
        guest: null,
        createdAt: Date.now(),
      });

      sendJson(ws, { type: 'room-created', code });
      return;
    }

    if (type === 'join-room') {
      const code = String(msg.code ?? '').replace(/\s+/g, '').trim();
      const room = rooms.get(code);

      if (!room) {
        sendJson(ws, { type: 'error', message: `Room "${code}" not found. Check the code and try again.` });
        return;
      }

      if (room.guest) {
        sendJson(ws, { type: 'error', message: 'This room already has two connected devices.' });
        return;
      }

      if (room.host.ws === ws) {
        sendJson(ws, { type: 'error', message: 'Cannot join your own room from the same tab.' });
        return;
      }

      const role: Role = msg.role === 'sender' || msg.role === 'receiver'
        ? msg.role
        : room.host.role === 'sender'
          ? 'receiver'
          : 'sender';
      const deviceType = (msg.deviceType === 'mobile' ? 'mobile' : 'desktop') as DeviceType;
      const deviceName = typeof msg.deviceName === 'string' ? msg.deviceName : 'Unknown Device';

      room.guest = { ws, role, deviceType, deviceName };

      sendJson(ws, {
        type: 'room-joined',
        code,
        hostRole: room.host.role,
        hostDeviceType: room.host.deviceType,
        hostDeviceName: room.host.deviceName,
        assignedRole: role,
      });

      sendJson(room.host.ws, {
        type: 'peer-joined',
        role,
        deviceType,
        deviceName,
      });
      return;
    }

    if (type === 'signal') {
      const code = String(msg.code ?? '').trim();
      const room = rooms.get(code);
      if (!room) return;

      const target = room.host.ws === ws ? room.guest?.ws : room.guest?.ws === ws ? room.host.ws : null;
      if (target) {
        sendJson(target, { type: 'signal', data: msg.data });
      }
      return;
    }

    if (type === 'leave-room') {
      removePeerFromRooms(ws);
    }
  });

  ws.on('close', () => {
    removePeerFromRooms(ws);
  });
});

// Heartbeat & stale room cleanup
const interval = setInterval(() => {
  const now = Date.now();
  for (const [code, room] of rooms.entries()) {
    if (now - room.createdAt > 60 * 60 * 1000) {
      rooms.delete(code);
    }
  }
  wss.clients.forEach((client) => {
    const ws = client as AliveWebSocket;
    const missed = (ws.missedPings ?? 0) + 1;
    // Allow up to 3 missed pings (90s) so mobile browsers paused in file pickers aren't dropped
    if (missed > 3) {
      removePeerFromRooms(ws);
      return ws.terminate();
    }
    ws.missedPings = missed;
    ws.ping();
  });
}, 30000);

wss.on('close', () => clearInterval(interval));

server.listen(PORT, '0.0.0.0', () => {
  const proto = useHttps ? 'https' : 'http';
  const ips = getLocalIPs();
  const label = isDev ? 'LocalShare signaling server' : 'LocalShare app & signaling server';
  console.log(`\n${label} running on:`);
  console.log(`  Local:   ${proto}://localhost:${PORT}`);
  ips.forEach((ip) => {
    console.log(`  Network: ${proto}://${ip}:${PORT}`);
  });
  console.log('');
});
