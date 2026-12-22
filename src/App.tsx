import { useCallback, useEffect, useRef, useState } from 'react';
import {
  DEFAULT_SYNC_RATE,
  PAINT_COLORS,
  TOTAL_TILES,
  VEHICLE_SPECS,
  decodePlowedRle,
  normalizeRoomCode,
  sanitizePlayerName,
  type PlayerInput,
  type PlayerSnapshot,
  type SyncRateHz,
  type VehicleType,
} from './shared/gameConstants.ts';
import { clamp, lerpAngle, stepVehiclePhysics } from './shared/physics.ts';
import { MultiplayerNetworkClient, type ConnectionState } from './game/network.ts';
import { FarmCanvasRenderer, type RenderedPlayer } from './game/renderer.ts';
import { FarmAudioEngine } from './game/sound.ts';
import { LobbyModal } from './components/LobbyModal.tsx';
import { HudOverlay } from './components/HudOverlay.tsx';
import { WifiInstallModal } from './components/WifiInstallModal.tsx';

interface SavedPrefs {
  name: string;
  color: string;
  vehicleType: VehicleType;
  syncRateHz: SyncRateHz;
}

const PREFS_KEY = 'furrow_live_prefs_v1';

function loadSavedPrefs(): SavedPrefs {
  try {
    const raw = window.localStorage.getItem(PREFS_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as Partial<SavedPrefs>;
      const validType: VehicleType =
        parsed.vehicleType === 'tractor' ||
        parsed.vehicleType === 'crawler' ||
        parsed.vehicleType === 'utv'
          ? parsed.vehicleType
          : 'tractor';
      const validHz: SyncRateHz =
        parsed.syncRateHz === 30 ||
        parsed.syncRateHz === 60 ||
        parsed.syncRateHz === 90 ||
        parsed.syncRateHz === 120
          ? parsed.syncRateHz
          : DEFAULT_SYNC_RATE;
      return {
        name: typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name : 'Driver',
        color: typeof parsed.color === 'string' && /^#[0-9a-fA-F]{6}$/.test(parsed.color)
          ? parsed.color
          : PAINT_COLORS[Math.floor(Math.random() * PAINT_COLORS.length)].hex,
        vehicleType: validType,
        syncRateHz: validHz,
      };
    }
  } catch {
    // Ignore storage issues
  }
  return {
    name: `Driver ${Math.floor(10 + Math.random() * 89)}`,
    color: PAINT_COLORS[Math.floor(Math.random() * PAINT_COLORS.length)].hex,
    vehicleType: 'tractor',
    syncRateHz: DEFAULT_SYNC_RATE,
  };
}

function getInitialRoomCode(): string {
  try {
    const params = new URLSearchParams(window.location.search);
    const roomParam = params.get('room');
    if (roomParam) return normalizeRoomCode(roomParam);
  } catch {
    // Ignore
  }
  return 'FIELD1';
}

export default function App() {
  const initialPrefs = useRef<SavedPrefs>(loadSavedPrefs()).current;

  const [inGame, setInGame] = useState(false);
  const [playerName, setPlayerName] = useState(initialPrefs.name);
  const [roomId, setRoomId] = useState(getInitialRoomCode);
  const [color, setColor] = useState(initialPrefs.color);
  const [vehicleType, setVehicleType] = useState<VehicleType>(initialPrefs.vehicleType);
  const [syncRateHz, setSyncRateHz] = useState<SyncRateHz>(initialPrefs.syncRateHz);

  const [connectionState, setConnectionState] = useState<ConnectionState>('disconnected');
  const [playersList, setPlayersList] = useState<PlayerSnapshot[]>([]);
  const [localPlayerId, setLocalPlayerId] = useState<string | null>(null);
  const [plowedCount, setPlowedCount] = useState(0);
  const [fps, setFps] = useState(0);
  const [rxHz, setRxHz] = useState(0);
  const [rttMs, setRttMs] = useState(0);
  const [plowDown, setPlowDown] = useState(false);
  const [boosting, setBoosting] = useState(false);
  const [boostEnergy, setBoostEnergy] = useState(1);
  const [muted, setMuted] = useState(false);
  const [showWifiModal, setShowWifiModal] = useState(false);
  const [showTouchControls, setShowTouchControls] = useState(() =>
    typeof window !== 'undefined' ? window.matchMedia('(pointer: coarse)').matches : false
  );

  // Refs for zero-allocation 120fps game loop
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const rendererRef = useRef<FarmCanvasRenderer | null>(null);
  const audioRef = useRef<FarmAudioEngine | null>(null);
  const networkRef = useRef<MultiplayerNetworkClient | null>(null);

  const playersMapRef = useRef<Map<string, RenderedPlayer>>(new Map());
  const localPlayerIdRef = useRef<string | null>(null);
  const inGameRef = useRef(false);
  const plowDownRef = useRef(false);
  const syncRateRef = useRef<SyncRateHz>(initialPrefs.syncRateHz);
  const showTouchRef = useRef(showTouchControls);

  const keysRef = useRef<Set<string>>(new Set());
  const touchInputRef = useRef({ steer: 0, throttle: 0, brake: false, boost: false });
  const inputSeqRef = useRef(0);
  const pendingInputsRef = useRef<PlayerInput[]>([]);
  const lastSendTimeRef = useRef(0);
  const lastUiSyncRef = useRef(0);
  const frameCountRef = useRef(0);
  const rxCountRef = useRef(0);
  const metricWindowRef = useRef(performance.now());

  useEffect(() => {
    inGameRef.current = inGame;
  }, [inGame]);

  useEffect(() => {
    showTouchRef.current = showTouchControls;
  }, [showTouchControls]);

  useEffect(() => {
    syncRateRef.current = syncRateHz;
  }, [syncRateHz]);

  useEffect(() => {
    try {
      const prefs: SavedPrefs = {
        name: sanitizePlayerName(playerName),
        color,
        vehicleType,
        syncRateHz,
      };
      window.localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
    } catch {
      // Ignore
    }
  }, [playerName, color, vehicleType, syncRateHz]);

  const toRenderedPlayer = useCallback((p: PlayerSnapshot): RenderedPlayer => {
    return {
      ...p,
      renderX: p.x,
      renderY: p.y,
      renderAngle: p.angle,
      renderWheelAngle: p.wheelAngle,
      targetX: p.x,
      targetY: p.y,
      targetAngle: p.angle,
      targetWheelAngle: p.wheelAngle,
      lastSnapshotAt: performance.now(),
      exhaustTimer: 0,
      soilTimer: 0,
    };
  }, []);

  // Initialize renderer, audio, and network client once
  useEffect(() => {
    const renderer = new FarmCanvasRenderer();
    rendererRef.current = renderer;

    const audio = new FarmAudioEngine();
    audioRef.current = audio;

    const network = new MultiplayerNetworkClient({
      onStatusChange: (state) => {
        setConnectionState(state);
      },
      onInit: (msg) => {
        localPlayerIdRef.current = msg.playerId;
        setLocalPlayerId(msg.playerId);
        setRoomId(msg.roomId);
        setSyncRateHz(msg.tickHz);
        syncRateRef.current = msg.tickHz;
        setPlowedCount(msg.plowedCount);

        const nextMap = new Map<string, RenderedPlayer>();
        for (const p of msg.players) {
          nextMap.set(p.id, toRenderedPlayer(p));
        }
        playersMapRef.current = nextMap;
        pendingInputsRef.current = [];

        const grid = new Uint8Array(TOTAL_TILES);
        decodePlowedRle(msg.plowedRle, grid);
        renderer.syncSlotColors(msg.players);
        renderer.setFullSoilGrid(grid);

        setPlayersList(msg.players);
        setInGame(true);
        audio.unlock();
        audio.playJoinChime();
      },
      onSnapshot: (msg) => {
        rxCountRef.current++;
        setPlowedCount(msg.plowedCount);
        if (msg.tickHz !== syncRateRef.current) {
          syncRateRef.current = msg.tickHz;
          setSyncRateHz(msg.tickHz);
        }

        const map = playersMapRef.current;
        const presentIds = new Set<string>();
        const localId = localPlayerIdRef.current;
        const now = performance.now();

        for (const snap of msg.players) {
          presentIds.add(snap.id);
          const existing = map.get(snap.id);
          if (!existing) {
            map.set(snap.id, toRenderedPlayer(snap));
            continue;
          }

          existing.slot = snap.slot;
          existing.name = snap.name;
          existing.color = snap.color;
          existing.vehicleType = snap.vehicleType;
          existing.plowedCount = snap.plowedCount;
          existing.lastSnapshotAt = now;

          if (snap.id === localId) {
            // Reconcile local prediction smoothly against authoritative server state
            existing.boostEnergy = snap.boostEnergy;
            existing.boosting = snap.boosting;
            existing.ackSeq = snap.ackSeq;

            const remaining = pendingInputsRef.current.filter((i) => i.seq > snap.ackSeq);
            pendingInputsRef.current = remaining;

            const dx = snap.x - existing.x;
            const dy = snap.y - existing.y;
            const errDist = Math.hypot(dx, dy);

            if (errDist > 38) {
              // Snap & replay unacknowledged inputs if divergence is large
              existing.x = snap.x;
              existing.y = snap.y;
              existing.vx = snap.vx;
              existing.vy = snap.vy;
              existing.angle = snap.angle;
              existing.speed = snap.speed;
              const spec = VEHICLE_SPECS[existing.vehicleType];
              for (let i = 0; i < remaining.length; i++) {
                stepVehiclePhysics(existing, remaining[i], spec, remaining[i].dt);
              }
            } else if (errDist > 1.5) {
              // Gentle drift correction for buttery Wi-Fi play
              existing.x += dx * 0.22;
              existing.y += dy * 0.22;
              existing.angle = lerpAngle(existing.angle, snap.angle, 0.14);
            }
          } else {
            // Remote player target for smooth 120fps interpolation
            existing.vx = snap.vx;
            existing.vy = snap.vy;
            existing.speed = snap.speed;
            existing.plowDown = snap.plowDown;
            existing.boosting = snap.boosting;
            existing.targetX = snap.x;
            existing.targetY = snap.y;
            existing.targetAngle = snap.angle;
            existing.targetWheelAngle = snap.wheelAngle;
          }
        }

        // Remove players no longer present
        for (const id of map.keys()) {
          if (!presentIds.has(id)) {
            map.delete(id);
          }
        }

        renderer.syncSlotColors(msg.players);
        if (msg.tilesDelta.length > 0) {
          renderer.applySoilDeltas(msg.tilesDelta);
        }
      },
      onPlayerJoined: (player) => {
        const map = playersMapRef.current;
        if (!map.has(player.id)) {
          map.set(player.id, toRenderedPlayer(player));
          renderer.syncSlotColors(map.values());
        }
      },
      onPlayerLeft: (playerId) => {
        playersMapRef.current.delete(playerId);
      },
      onPlayerHorn: (playerId) => {
        const p = playersMapRef.current.get(playerId);
        if (p) {
          renderer.addHonkRing(p.renderX, p.renderY, p.color);
          audio.playHorn();
        }
      },
      onFieldReset: (count) => {
        setPlowedCount(count);
        renderer.clearSoil();
        for (const p of playersMapRef.current.values()) {
          p.plowedCount = 0;
        }
      },
      onRateChanged: (tickHz) => {
        syncRateRef.current = tickHz;
        setSyncRateHz(tickHz);
      },
      onRttUpdate: (rtt) => {
        setRttMs(rtt);
      },
    });
    networkRef.current = network;

    return () => {
      network.disconnect();
      audio.dispose();
    };
  }, [toRenderedPlayer]);

  const handleTogglePlow = useCallback(() => {
    plowDownRef.current = !plowDownRef.current;
    setPlowDown(plowDownRef.current);
  }, []);

  const handleHorn = useCallback(() => {
    audioRef.current?.unlock();
    networkRef.current?.honk();
  }, []);

  // Keyboard controls
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      const code = e.code;
      if (
        code === 'ArrowUp' ||
        code === 'ArrowDown' ||
        code === 'ArrowLeft' ||
        code === 'ArrowRight' ||
        code === 'Space'
      ) {
        e.preventDefault();
      }

      if (!inGameRef.current) return;

      audioRef.current?.unlock();
      if (code === 'Space' && !e.repeat) {
        handleTogglePlow();
        return;
      }
      if ((code === 'KeyH') && !e.repeat) {
        handleHorn();
        return;
      }
      keysRef.current.add(code);
    };

    const onKeyUp = (e: KeyboardEvent) => {
      keysRef.current.delete(e.code);
    };

    const onBlur = () => {
      keysRef.current.clear();
      touchInputRef.current = { steer: 0, throttle: 0, brake: false, boost: false };
    };

    window.addEventListener('keydown', onKeyDown, { passive: false });
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [handleHorn, handleTogglePlow]);

  // Main high-FPS animation & prediction loop (runs smoothly at 60/120Hz+)
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const loop = (now: number) => {
      const dt = clamp((now - lastTime) / 1000, 0.001, 0.05);
      lastTime = now;

      const canvas = canvasRef.current;
      const renderer = rendererRef.current;
      if (canvas && renderer) {
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const viewW = canvas.clientWidth || window.innerWidth;
        const viewH = canvas.clientHeight || window.innerHeight;
        const targetW = Math.round(viewW * dpr);
        const targetH = Math.round(viewH * dpr);
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }

        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

          const localId = localPlayerIdRef.current;
          const localPlayer = localId ? playersMapRef.current.get(localId) : null;

          if (inGameRef.current && localPlayer) {
            const keys = keysRef.current;
            const touch = touchInputRef.current;

            let throttle = touch.throttle;
            if (keys.has('KeyW') || keys.has('ArrowUp')) throttle = 1;
            else if (keys.has('KeyS') || keys.has('ArrowDown')) throttle = -1;

            let steer = touch.steer;
            if (keys.has('KeyA') || keys.has('ArrowLeft')) steer -= 1;
            if (keys.has('KeyD') || keys.has('ArrowRight')) steer += 1;
            steer = clamp(steer, -1, 1);

            const brake = touch.brake || keys.has('KeyB');
            const boost = touch.boost || keys.has('ShiftLeft') || keys.has('ShiftRight');

            // Local client-side prediction at full display refresh rate
            const spec = VEHICLE_SPECS[localPlayer.vehicleType];
            stepVehiclePhysics(
              localPlayer,
              {
                throttle,
                steer,
                brake,
                plowDown: plowDownRef.current,
                boost,
              },
              spec,
              dt
            );

            // Send inputs up to room sync rate (e.g. every ~8.3ms at 120Hz)
            const minSendIntervalMs = Math.max(7.5, 1000 / syncRateRef.current - 1);
            if (now - lastSendTimeRef.current >= minSendIntervalMs) {
              const sendDt = clamp((now - lastSendTimeRef.current) / 1000, 0.004, 0.04);
              lastSendTimeRef.current = now;
              const seq = ++inputSeqRef.current;
              const inputMsg: PlayerInput = {
                seq,
                throttle,
                steer,
                brake,
                plowDown: plowDownRef.current,
                boost,
                dt: sendDt,
              };
              pendingInputsRef.current.push(inputMsg);
              if (pendingInputsRef.current.length > 40) {
                pendingInputsRef.current.splice(0, pendingInputsRef.current.length - 40);
              }
              networkRef.current?.sendInput(inputMsg);
            }

            // Drive synthesized audio smoothly
            audioRef.current?.updateDriving(
              Math.abs(localPlayer.speed) / spec.maxSpeed,
              localPlayer.plowDown,
              localPlayer.boosting,
              true
            );
          } else {
            audioRef.current?.updateDriving(0, false, false, false);
          }

          renderer.renderFrame(
            ctx,
            viewW,
            viewH,
            playersMapRef.current,
            localId,
            dt,
            !showTouchRef.current,
            !inGameRef.current
          );
        }
      }

      // Measure real FPS & Rx Hz every second
      frameCountRef.current++;
      if (now - metricWindowRef.current >= 1000) {
        const elapsed = (now - metricWindowRef.current) / 1000;
        setFps(Math.round(frameCountRef.current / elapsed));
        setRxHz(Math.round(rxCountRef.current / elapsed));
        frameCountRef.current = 0;
        rxCountRef.current = 0;
        metricWindowRef.current = now;
      }

      // Sync lightweight HUD React state ~8 times/sec
      if (inGameRef.current && now - lastUiSyncRef.current >= 125) {
        lastUiSyncRef.current = now;
        setPlayersList(Array.from(playersMapRef.current.values()));
        const localId = localPlayerIdRef.current;
        const lp = localId ? playersMapRef.current.get(localId) : null;
        if (lp) {
          setBoosting(lp.boosting);
          setBoostEnergy(lp.boostEnergy);
        }
      }

      rafId = window.requestAnimationFrame(loop);
    };

    rafId = window.requestAnimationFrame(loop);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

  const handleJoin = () => {
    const cleanRoom = normalizeRoomCode(roomId);
    const cleanName = sanitizePlayerName(playerName);
    setRoomId(cleanRoom);
    setPlayerName(cleanName);
    plowDownRef.current = false;
    setPlowDown(false);
    audioRef.current?.unlock();

    // Reflect room in URL for instant sharing
    try {
      const nextUrl = new URL(window.location.href);
      nextUrl.searchParams.set('room', cleanRoom);
      window.history.replaceState({}, '', nextUrl.toString());
    } catch {
      // Ignore
    }

    networkRef.current?.connect({
      roomId: cleanRoom,
      name: cleanName,
      color,
      vehicleType,
      preferredHz: syncRateHz,
    });
  };

  const handleLeave = () => {
    networkRef.current?.disconnect();
    playersMapRef.current.clear();
    localPlayerIdRef.current = null;
    setLocalPlayerId(null);
    setPlayersList([]);
    setPlowedCount(0);
    setInGame(false);
    setFps(0);
    setRxHz(0);
    setRttMs(0);
    plowDownRef.current = false;
    setPlowDown(false);
    rendererRef.current?.clearSoil();
  };

  const handleSetSyncRate = (hz: SyncRateHz) => {
    setSyncRateHz(hz);
    syncRateRef.current = hz;
    if (inGame) {
      networkRef.current?.setSyncRate(hz);
    }
  };

  const handleToggleMute = () => {
    const next = !muted;
    setMuted(next);
    audioRef.current?.unlock();
    audioRef.current?.setMuted(next);
  };

  const handleTouchInputChange = useCallback(
    (next: { steer?: number; throttle?: number; brake?: boolean; boost?: boolean }) => {
      audioRef.current?.unlock();
      if (next.steer !== undefined) touchInputRef.current.steer = next.steer;
      if (next.throttle !== undefined) touchInputRef.current.throttle = next.throttle;
      if (next.brake !== undefined) touchInputRef.current.brake = next.brake;
      if (next.boost !== undefined) touchInputRef.current.boost = next.boost;
    },
    []
  );

  return (
    <div className="relative w-screen h-dvh overflow-hidden bg-[#24301c] touch-none select-none">
      <canvas
        ref={canvasRef}
        className="block w-full h-full touch-none"
      />

      {!inGame ? (
        <LobbyModal
          playerName={playerName}
          onNameChange={setPlayerName}
          roomId={roomId}
          onRoomChange={setRoomId}
          color={color}
          onColorChange={setColor}
          vehicleType={vehicleType}
          onVehicleChange={setVehicleType}
          syncRateHz={syncRateHz}
          onSyncRateChange={handleSetSyncRate}
          onJoin={handleJoin}
          onOpenWifiModal={() => setShowWifiModal(true)}
          isConnecting={connectionState === 'connecting'}
        />
      ) : (
        <HudOverlay
          roomId={roomId}
          connectionState={connectionState}
          players={playersList}
          localPlayerId={localPlayerId}
          plowedCount={plowedCount}
          fps={fps}
          rxHz={rxHz}
          serverTickHz={syncRateHz}
          rttMs={rttMs}
          plowDown={plowDown}
          boosting={boosting}
          boostEnergy={boostEnergy}
          muted={muted}
          showTouchControls={showTouchControls}
          onTogglePlow={handleTogglePlow}
          onToggleMute={handleToggleMute}
          onToggleTouchControls={() => setShowTouchControls((v) => !v)}
          onSetSyncRate={handleSetSyncRate}
          onResetField={() => networkRef.current?.resetField()}
          onOpenWifiModal={() => setShowWifiModal(true)}
          onLeave={handleLeave}
          onHorn={handleHorn}
          onTouchInputChange={handleTouchInputChange}
        />
      )}

      {showWifiModal && (
        <WifiInstallModal
          roomId={roomId}
          onClose={() => setShowWifiModal(false)}
        />
      )}
    </div>
  );
}
