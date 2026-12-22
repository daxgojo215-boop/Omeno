import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import { WebSocket, WebSocketServer } from 'ws';
import {
  DEFAULT_SYNC_RATE,
  PAINT_COLORS,
  SPAWN_POINTS,
  SYNC_RATE_OPTIONS,
  TOTAL_PLAYABLE_TILES,
  TOTAL_TILES,
  VEHICLE_SPECS,
  encodePlowedRle,
  normalizeRoomCode,
  sanitizePlayerName,
  type ClientMessage,
  type PlayerInput,
  type PlayerSnapshot,
  type RoomSummary,
  type ServerMessage,
  type SyncRateHz,
  type TileDelta,
  type VehicleType,
} from './src/shared/gameConstants.ts';
import {
  clamp,
  getPlowTileIndices,
  resolvePlayerCollisions,
  stepVehiclePhysics,
} from './src/shared/physics.ts';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT || 3000);
const IS_PROD = process.env.NODE_ENV === 'production';

interface RoomPlayer {
  id: string;
  ws: WebSocket;
  snapshot: PlayerSnapshot;
  latestInput: PlayerInput;
  pendingInputs: PlayerInput[];
  lastSeenAt: number;
}

interface GameRoom {
  id: string;
  tickHz: SyncRateHz;
  tick: number;
  createdAt: number;
  lastStepNs: bigint;
  accumulatorSec: number;
  plowedGrid: Uint8Array;
  plowedCount: number;
  dirtyTiles: Map<number, number>;
  players: Map<string, RoomPlayer>;
  nextSlot: number;
  nextSpawnIdx: number;
  emptySince: number | null;
}

const rooms = new Map<string, GameRoom>();
let nextPlayerSeq = 1;

function createRoom(roomId: string, preferredHz?: SyncRateHz): GameRoom {
  const validHz: SyncRateHz =
    preferredHz && SYNC_RATE_OPTIONS.includes(preferredHz)
      ? preferredHz
      : DEFAULT_SYNC_RATE;
  const room: GameRoom = {
    id: roomId,
    tickHz: validHz,
    tick: 0,
    createdAt: Date.now(),
    lastStepNs: process.hrtime.bigint(),
    accumulatorSec: 0,
    plowedGrid: new Uint8Array(TOTAL_TILES),
    plowedCount: 0,
    dirtyTiles: new Map(),
    players: new Map(),
    nextSlot: 1,
    nextSpawnIdx: 0,
    emptySince: null,
  };
  rooms.set(roomId, room);
  return room;
}

function getOrCreateRoom(rawRoomId: string, preferredHz?: SyncRateHz): GameRoom {
  const id = normalizeRoomCode(rawRoomId);
  let room = rooms.get(id);
  if (!room) {
    room = createRoom(id, preferredHz);
  }
  room.emptySince = null;
  return room;
}

function sendJson(ws: WebSocket, msg: ServerMessage): void {
  if (ws.readyState === WebSocket.OPEN) {
    ws.send(JSON.stringify(msg));
  }
}

function broadcastRoom(room: GameRoom, msg: ServerMessage, excludeId?: string): void {
  const payload = JSON.stringify(msg);
  for (const player of room.players.values()) {
    if (excludeId && player.id === excludeId) continue;
    if (player.ws.readyState === WebSocket.OPEN) {
      player.ws.send(payload);
    }
  }
}

function validVehicleType(raw: unknown): VehicleType {
  if (raw === 'tractor' || raw === 'crawler' || raw === 'utv') return raw;
  return 'tractor';
}

function validColor(raw: unknown): string {
  if (typeof raw === 'string' && /^#[0-9a-fA-F]{6}$/.test(raw)) {
    return raw;
  }
  return PAINT_COLORS[0].hex;
}

function allocateSlot(room: GameRoom): number {
  const used = new Set<number>();
  for (const p of room.players.values()) {
    used.add(p.snapshot.slot);
  }
  for (let attempt = 0; attempt < 254; attempt++) {
    const candidate = ((room.nextSlot - 1 + attempt) % 254) + 1;
    if (!used.has(candidate)) {
      room.nextSlot = (candidate % 254) + 1;
      return candidate;
    }
  }
  return 1;
}

function removePlayerFromRoom(room: GameRoom, playerId: string): void {
  if (!room.players.has(playerId)) return;
  room.players.delete(playerId);
  broadcastRoom(room, { type: 'player:left', playerId });
  if (room.players.size === 0) {
    room.emptySince = Date.now();
  }
}

function stepRoomSimulation(room: GameRoom, fixedDt: number): void {
  if (room.players.size === 0) return;

  room.tick++;

  const snapshots: PlayerSnapshot[] = [];
  for (const player of room.players.values()) {
    const spec = VEHICLE_SPECS[player.snapshot.vehicleType];

    // Drain queued inputs from this client up to a sane cap to preserve crisp 120Hz steering
    if (player.pendingInputs.length > 0) {
      const inputsToApply = player.pendingInputs.splice(0, 6);
      for (let i = 0; i < inputsToApply.length; i++) {
        const inp = inputsToApply[i];
        player.latestInput = inp;
        const stepDt = clamp(inp.dt || fixedDt, 0.004, 0.035);
        stepVehiclePhysics(player.snapshot, inp, spec, stepDt);
        player.snapshot.ackSeq = inp.seq;

        // Authoritative plowing during each input substep for seamless unbroken furrows
        if (player.snapshot.plowDown && Math.abs(player.snapshot.speed) > 12) {
          applyPlowForPlayer(room, player.snapshot);
        }
      }
    } else {
      stepVehiclePhysics(player.snapshot, player.latestInput, spec, fixedDt);
      if (player.snapshot.plowDown && Math.abs(player.snapshot.speed) > 12) {
        applyPlowForPlayer(room, player.snapshot);
      }
    }

    snapshots.push(player.snapshot);
  }

  // Soft vehicle-to-vehicle collisions so players interact physically
  resolvePlayerCollisions(snapshots);

  // Build compact tile delta list for this tick
  let tilesDelta: TileDelta[] = [];
  if (room.dirtyTiles.size > 0) {
    tilesDelta = Array.from(room.dirtyTiles.entries());
    room.dirtyTiles.clear();
  }

  const msg: ServerMessage = {
    type: 'snapshot',
    tick: room.tick,
    serverTime: Date.now(),
    tickHz: room.tickHz,
    players: snapshots.map((s) => ({
      ...s,
      x: Math.round(s.x * 100) / 100,
      y: Math.round(s.y * 100) / 100,
      vx: Math.round(s.vx * 100) / 100,
      vy: Math.round(s.vy * 100) / 100,
      angle: Math.round(s.angle * 10000) / 10000,
      wheelAngle: Math.round(s.wheelAngle * 1000) / 1000,
      speed: Math.round(s.speed * 100) / 100,
      boostEnergy: Math.round(s.boostEnergy * 1000) / 1000,
    })),
    tilesDelta,
    plowedCount: room.plowedCount,
  };

  broadcastRoom(room, msg);
}

function applyPlowForPlayer(room: GameRoom, snapshot: PlayerSnapshot): void {
  const tileIndices = getPlowTileIndices(snapshot);
  for (let i = 0; i < tileIndices.length; i++) {
    const idx = tileIndices[i];
    const prevOwner = room.plowedGrid[idx];
    if (prevOwner !== snapshot.slot) {
      room.plowedGrid[idx] = snapshot.slot;
      room.dirtyTiles.set(idx, snapshot.slot);
      if (prevOwner === 0) {
        room.plowedCount++;
        snapshot.plowedCount++;
      } else {
        // Re-plowing someone else's tile transfers credit
        snapshot.plowedCount++;
        for (const other of room.players.values()) {
          if (other.snapshot.slot === prevOwner && other.snapshot.plowedCount > 0) {
            other.snapshot.plowedCount--;
            break;
          }
        }
      }
    }
  }
}

// High-resolution simulation scheduler supporting up to 120Hz room tick loops
const MAX_LOOP_INTERVAL_MS = 4;
let loopRunning = true;

function runSimulationLoop(): void {
  if (!loopRunning) return;
  const nowNs = process.hrtime.bigint();
  const nowMs = Date.now();

  for (const [roomId, room] of rooms.entries()) {
    // Cleanup abandoned empty rooms after 10 minutes
    if (room.players.size === 0) {
      if (room.emptySince && nowMs - room.emptySince > 10 * 60 * 1000) {
        rooms.delete(roomId);
      }
      room.lastStepNs = nowNs;
      continue;
    }

    const elapsedSec = Number(nowNs - room.lastStepNs) / 1e9;
    room.lastStepNs = nowNs;
    // Clamp elapsed to avoid spiral of death after GC pause
    room.accumulatorSec += Math.min(elapsedSec, 0.08);

    const fixedDt = 1 / room.tickHz;
    let steps = 0;
    while (room.accumulatorSec >= fixedDt && steps < 4) {
      room.accumulatorSec -= fixedDt;
      stepRoomSimulation(room, fixedDt);
      steps++;
    }
  }

  setTimeout(runSimulationLoop, MAX_LOOP_INTERVAL_MS);
}

function getLocalLanUrls(port: number): string[] {
  const urls: string[] = [];
  const interfaces = os.networkInterfaces();
  for (const name of Object.keys(interfaces)) {
    const addrs = interfaces[name];
    if (!addrs) continue;
    for (const addr of addrs) {
      if (addr.family === 'IPv4' && !addr.internal) {
        urls.push(`http://${addr.address}:${port}`);
      }
    }
  }
  return urls;
}

async function startServer(): Promise<void> {
  const app = express();
  app.use(express.json());

  app.get('/api/health', (_req, res) => {
    res.json({
      ok: true,
      serverTickHz: DEFAULT_SYNC_RATE,
      activeRooms: rooms.size,
      supportedRates: SYNC_RATE_OPTIONS,
    });
  });

  app.get('/api/rooms', (_req, res) => {
    const list: RoomSummary[] = [];
    for (const room of rooms.values()) {
      if (room.players.size === 0) continue;
      list.push({
        roomId: room.id,
        playerCount: room.players.size,
        tickHz: room.tickHz,
        plowedPercent:
          Math.round((room.plowedCount / TOTAL_PLAYABLE_TILES) * 1000) / 10,
        createdAt: room.createdAt,
      });
    }
    list.sort((a, b) => b.playerCount - a.playerCount || b.createdAt - a.createdAt);
    res.json({ rooms: list });
  });

  app.get('/api/lan-info', (_req, res) => {
    res.json({
      port: PORT,
      lanUrls: getLocalLanUrls(PORT),
      appUrl: process.env.APP_URL || null,
    });
  });

  if (!IS_PROD) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: 'spa',
    });
    app.use(vite.middlewares);
  } else {
    const distDir = path.resolve(__dirname, 'dist');
    app.use(express.static(distDir));
    app.get('*', (_req, res) => {
      const indexFile = path.join(distDir, 'index.html');
      if (fs.existsSync(indexFile)) {
        res.sendFile(indexFile);
      } else {
        res.status(404).send('App build not found. Run npm run build first.');
      }
    });
  }

  const httpServer = http.createServer(app);
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on('upgrade', (req, socket, head) => {
    try {
      const reqUrl = new URL(req.url || '/', `http://${req.headers.host || 'localhost'}`);
      if (reqUrl.pathname === '/ws') {
        wss.handleUpgrade(req, socket, head, (ws) => {
          wss.emit('connection', ws, req);
        });
      }
    } catch {
      socket.destroy();
    }
  });

  wss.on('connection', (ws) => {
    let activeRoom: GameRoom | null = null;
    let activePlayerId: string | null = null;

    ws.on('message', (raw) => {
      let msg: ClientMessage;
      try {
        msg = JSON.parse(raw.toString()) as ClientMessage;
      } catch {
        return;
      }
      if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;

      switch (msg.type) {
        case 'ping': {
          sendJson(ws, {
            type: 'pong',
            t: typeof msg.t === 'number' ? msg.t : Date.now(),
            serverTime: Date.now(),
          });
          break;
        }

        case 'join': {
          if (activeRoom && activePlayerId) {
            removePlayerFromRoom(activeRoom, activePlayerId);
          }

          const room = getOrCreateRoom(msg.roomId || 'FIELD1', msg.preferredHz);
          const playerId = `p_${nextPlayerSeq++}_${Math.random().toString(36).slice(2, 6)}`;
          const slot = allocateSlot(room);
          const spawn = SPAWN_POINTS[room.nextSpawnIdx % SPAWN_POINTS.length];
          room.nextSpawnIdx++;

          const snapshot: PlayerSnapshot = {
            id: playerId,
            slot,
            name: sanitizePlayerName(msg.name || 'Driver'),
            color: validColor(msg.color),
            vehicleType: validVehicleType(msg.vehicleType),
            x: spawn.x,
            y: spawn.y,
            vx: 0,
            vy: 0,
            angle: spawn.angle,
            wheelAngle: 0,
            speed: 0,
            plowDown: false,
            boosting: false,
            boostEnergy: 1,
            ackSeq: 0,
            plowedCount: 0,
          };

          const roomPlayer: RoomPlayer = {
            id: playerId,
            ws,
            snapshot,
            latestInput: {
              seq: 0,
              throttle: 0,
              steer: 0,
              brake: false,
              plowDown: false,
              boost: false,
              dt: 1 / room.tickHz,
            },
            pendingInputs: [],
            lastSeenAt: Date.now(),
          };

          room.players.set(playerId, roomPlayer);
          activeRoom = room;
          activePlayerId = playerId;

          // Send full authoritative initial state
          sendJson(ws, {
            type: 'init',
            playerId,
            roomId: room.id,
            tickHz: room.tickHz,
            serverTime: Date.now(),
            players: Array.from(room.players.values()).map((p) => p.snapshot),
            plowedRle: encodePlowedRle(room.plowedGrid),
            totalPlayableTiles: TOTAL_PLAYABLE_TILES,
            plowedCount: room.plowedCount,
          });

          // Notify others idempotently
          broadcastRoom(room, { type: 'player:joined', player: snapshot }, playerId);
          break;
        }

        case 'input': {
          if (!activeRoom || !activePlayerId) return;
          const player = activeRoom.players.get(activePlayerId);
          if (!player) return;
          player.lastSeenAt = Date.now();
          const cleanInput: PlayerInput = {
            seq: typeof msg.seq === 'number' ? msg.seq : 0,
            throttle: clamp(Number(msg.throttle) || 0, -1, 1),
            steer: clamp(Number(msg.steer) || 0, -1, 1),
            brake: Boolean(msg.brake),
            plowDown: Boolean(msg.plowDown),
            boost: Boolean(msg.boost),
            dt: clamp(Number(msg.dt) || 1 / activeRoom.tickHz, 0.004, 0.04),
          };
          player.pendingInputs.push(cleanInput);
          if (player.pendingInputs.length > 12) {
            player.pendingInputs.splice(0, player.pendingInputs.length - 12);
          }
          break;
        }

        case 'room:setRate': {
          if (!activeRoom) return;
          if (!SYNC_RATE_OPTIONS.includes(msg.hz)) return;
          activeRoom.tickHz = msg.hz;
          broadcastRoom(activeRoom, { type: 'room:rate', tickHz: activeRoom.tickHz });
          break;
        }

        case 'room:resetField': {
          if (!activeRoom) return;
          activeRoom.plowedGrid.fill(0);
          activeRoom.plowedCount = 0;
          activeRoom.dirtyTiles.clear();
          for (const p of activeRoom.players.values()) {
            p.snapshot.plowedCount = 0;
          }
          broadcastRoom(activeRoom, {
            type: 'field:reset',
            serverTime: Date.now(),
            plowedCount: 0,
          });
          break;
        }

        case 'player:update': {
          if (!activeRoom || !activePlayerId) return;
          const player = activeRoom.players.get(activePlayerId);
          if (!player) return;
          if (msg.name !== undefined) player.snapshot.name = sanitizePlayerName(msg.name);
          if (msg.color !== undefined) player.snapshot.color = validColor(msg.color);
          if (msg.vehicleType !== undefined) {
            player.snapshot.vehicleType = validVehicleType(msg.vehicleType);
          }
          break;
        }

        case 'horn': {
          if (!activeRoom || !activePlayerId) return;
          const serverTime = Date.now();
          const player = activeRoom.players.get(activePlayerId);
          if (player) player.snapshot.honkAt = serverTime;
          broadcastRoom(activeRoom, {
            type: 'player:horn',
            playerId: activePlayerId,
            serverTime,
          });
          break;
        }
      }
    });

    ws.on('close', () => {
      if (activeRoom && activePlayerId) {
        removePlayerFromRoom(activeRoom, activePlayerId);
      }
    });

    ws.on('error', () => {
      if (activeRoom && activePlayerId) {
        removePlayerFromRoom(activeRoom, activePlayerId);
      }
    });
  });

  // Start the authoritative high-frequency simulation loop
  runSimulationLoop();

  httpServer.listen(PORT, '0.0.0.0', () => {
    const lanUrls = getLocalLanUrls(PORT);
    console.log(`Furrow Live server listening on http://localhost:${PORT}`);
    if (lanUrls.length > 0) {
      console.log(`Local Wi-Fi addresses: ${lanUrls.join(', ')}`);
    }
  });

  process.on('SIGINT', () => {
    loopRunning = false;
    wss.close();
    httpServer.close(() => process.exit(0));
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
