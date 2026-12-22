import React, { useRef, useState } from 'react';
import {
  Gamepad2,
  LogOut,
  RotateCcw,
  Volume2,
  VolumeX,
  Wifi,
  Zap,
} from 'lucide-react';
import {
  SYNC_RATE_OPTIONS,
  TOTAL_PLAYABLE_TILES,
  type PlayerSnapshot,
  type SyncRateHz,
} from '../shared/gameConstants.ts';
import type { ConnectionState } from '../game/network.ts';

interface HudOverlayProps {
  roomId: string;
  connectionState: ConnectionState;
  players: PlayerSnapshot[];
  localPlayerId: string | null;
  plowedCount: number;
  fps: number;
  rxHz: number;
  serverTickHz: SyncRateHz;
  rttMs: number;
  plowDown: boolean;
  boosting: boolean;
  boostEnergy: number;
  muted: boolean;
  showTouchControls: boolean;
  onTogglePlow: () => void;
  onToggleMute: () => void;
  onToggleTouchControls: () => void;
  onSetSyncRate: (hz: SyncRateHz) => void;
  onResetField: () => void;
  onOpenWifiModal: () => void;
  onLeave: () => void;
  onHorn: () => void;
  onTouchInputChange: (next: {
    steer?: number;
    throttle?: number;
    brake?: boolean;
    boost?: boolean;
  }) => void;
}

export const HudOverlay: React.FC<HudOverlayProps> = ({
  roomId,
  connectionState,
  players,
  localPlayerId,
  plowedCount,
  fps,
  rxHz,
  serverTickHz,
  rttMs,
  plowDown,
  boostEnergy,
  muted,
  showTouchControls,
  onTogglePlow,
  onToggleMute,
  onToggleTouchControls,
  onSetSyncRate,
  onResetField,
  onOpenWifiModal,
  onLeave,
  onHorn,
  onTouchInputChange,
}) => {
  const [confirmReset, setConfirmReset] = useState(false);
  const [showRates, setShowRates] = useState(false);
  const [joyKnob, setJoyKnob] = useState({ x: 0, y: 0 });
  const joyBaseRef = useRef<HTMLDivElement | null>(null);
  const activeJoyPointer = useRef<number | null>(null);

  const sortedPlayers = [...players].sort((a, b) => b.plowedCount - a.plowedCount);
  const plowedPct = Math.min(100, (plowedCount / TOTAL_PLAYABLE_TILES) * 100);

  const updateJoystick = (clientX: number, clientY: number) => {
    const el = joyBaseRef.current;
    if (!el) return;
    const rect = el.getBoundingClientRect();
    const cx = rect.left + rect.width * 0.5;
    const cy = rect.top + rect.height * 0.5;
    const maxR = rect.width * 0.36;
    const dx = clientX - cx;
    const dy = clientY - cy;
    const dist = Math.hypot(dx, dy);
    const clampedDist = Math.min(dist, maxR);
    const ang = Math.atan2(dy, dx);
    const kx = Math.cos(ang) * clampedDist;
    const ky = Math.sin(ang) * clampedDist;
    setJoyKnob({ x: kx, y: ky });

    const normX = Math.max(-1, Math.min(1, kx / maxR));
    onTouchInputChange({ steer: Math.abs(normX) < 0.1 ? 0 : normX });
  };

  const handleJoyDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    activeJoyPointer.current = e.pointerId;
    e.currentTarget.setPointerCapture(e.pointerId);
    updateJoystick(e.clientX, e.clientY);
  };

  const handleJoyMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeJoyPointer.current !== e.pointerId) return;
    e.preventDefault();
    updateJoystick(e.clientX, e.clientY);
  };

  const handleJoyUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (activeJoyPointer.current !== e.pointerId) return;
    activeJoyPointer.current = null;
    setJoyKnob({ x: 0, y: 0 });
    onTouchInputChange({ steer: 0 });
  };

  const connLabel =
    connectionState === 'connected'
      ? 'Connected'
      : connectionState === 'reconnecting'
      ? 'Reconnecting'
      : 'Connecting';

  return (
    <div className="pointer-events-none absolute inset-0 z-10 flex flex-col justify-between p-3 sm:p-3.5">
      {/* Top row */}
      <div className="flex items-start justify-between gap-2">
        {/* Top-left: Room & live players */}
        <div className="pointer-events-auto rounded-xl bg-[#181e14]/84 border border-[#f5f0e0]/15 backdrop-blur-sm px-3 py-2 min-w-[175px] max-w-[235px]">
          <div className="flex items-center justify-between gap-3 text-xs">
            <span className="font-mono-tab font-semibold text-[#f7f4eb]">{roomId}</span>
            <span className="text-[11px] font-mono-tab text-[#c5c4b4]">
              {plowedPct.toFixed(1)}% plowed
            </span>
          </div>
          {connectionState !== 'connected' && (
            <div className="text-[11px] text-[#eab308] mt-0.5">{connLabel}…</div>
          )}

          <div className="mt-1.5 space-y-1 max-h-[112px] overflow-y-auto">
            {sortedPlayers.map((p) => {
              const isMe = p.id === localPlayerId;
              return (
                <div
                  key={p.id}
                  className="flex items-center justify-between gap-2 text-[11px]"
                >
                  <div className="flex items-center gap-1.5 min-w-0">
                    <span
                      className="w-2.5 h-2.5 rounded-sm shrink-0"
                      style={{ backgroundColor: p.color }}
                    />
                    <span className={`truncate ${isMe ? 'text-[#f7f4eb] font-semibold' : 'text-[#c7c6b6]'}`}>
                      {p.name}
                    </span>
                  </div>
                  <span className="font-mono-tab text-[#b8c4a6] shrink-0">{p.plowedCount}</span>
                </div>
              );
            })}
          </div>
        </div>

        {/* Top-right: Real telemetry + compact actions */}
        <div className="pointer-events-auto flex flex-col items-end gap-1.5">
          <div className="flex flex-wrap items-center justify-end gap-1.5">
            {/* Live performance metrics */}
            <div className="relative">
              <button
                type="button"
                onClick={() => setShowRates((s) => !s)}
                title="Change room sync rate"
                className="h-9 px-2.5 rounded-lg bg-[#181e14]/84 border border-[#f5f0e0]/15 backdrop-blur-sm text-[11px] font-mono-tab text-[#e8e5d8] flex items-center gap-2 hover:bg-[#232b1e] transition-colors whitespace-nowrap cursor-pointer"
              >
                <span>{fps} FPS</span>
                <span className="text-[#6e7264]">·</span>
                <span className="text-[#d8a136]">
                  {rxHz}/{serverTickHz}Hz
                </span>
                <span className="text-[#6e7264] hidden sm:inline">·</span>
                <span className="hidden sm:inline">{rttMs}ms</span>
              </button>

              {showRates && (
                <div className="absolute right-0 mt-1.5 rounded-xl bg-[#1a2016] border border-[#f5f0e0]/15 shadow-xl p-1.5 flex gap-1">
                  {SYNC_RATE_OPTIONS.map((hz) => (
                    <button
                      key={hz}
                      type="button"
                      onClick={() => {
                        onSetSyncRate(hz);
                        setShowRates(false);
                      }}
                      className={`px-2.5 py-1.5 rounded-lg text-xs font-mono-tab font-semibold cursor-pointer ${
                        hz === serverTickHz
                          ? 'bg-[#d8a136] text-[#171d12]'
                          : 'text-[#c7c6b6] hover:bg-[#273021] hover:text-[#f7f4eb]'
                      }`}
                    >
                      {hz}Hz
                    </button>
                  ))}
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={onOpenWifiModal}
              title="Wi-Fi invite & install"
              aria-label="Wi-Fi invite and install"
              className="h-9 w-9 inline-flex items-center justify-center rounded-lg bg-[#181e14]/84 hover:bg-[#232b1e] border border-[#f5f0e0]/15 text-[#efece1] transition-colors cursor-pointer"
            >
              <Wifi className="w-4 h-4 text-[#d8a136]" />
            </button>

            <button
              type="button"
              onClick={onToggleTouchControls}
              title={showTouchControls ? 'Hide touch controls' : 'Show touch controls'}
              aria-label={showTouchControls ? 'Hide touch controls' : 'Show touch controls'}
              className={`h-9 w-9 inline-flex items-center justify-center rounded-lg border transition-colors cursor-pointer ${
                showTouchControls
                  ? 'bg-[#2b3822] border-[#d8a136]/60 text-[#f7f4eb]'
                  : 'bg-[#181e14]/84 hover:bg-[#232b1e] border-[#f5f0e0]/15 text-[#c7c6b6]'
              }`}
            >
              <Gamepad2 className="w-4 h-4" />
            </button>

            <button
              type="button"
              onClick={onToggleMute}
              title={muted ? 'Unmute audio' : 'Mute audio'}
              aria-label={muted ? 'Unmute audio' : 'Mute audio'}
              className="h-9 w-9 inline-flex items-center justify-center rounded-lg bg-[#181e14]/84 hover:bg-[#232b1e] border border-[#f5f0e0]/15 text-[#efece1] transition-colors cursor-pointer"
            >
              {muted ? <VolumeX className="w-4 h-4 text-[#b5b6a6]" /> : <Volume2 className="w-4 h-4" />}
            </button>

            {confirmReset ? (
              <div className="flex items-center gap-1 rounded-lg bg-[#3b1f1b] border border-[#d16a5c]/50 px-2 h-9">
                <span className="text-[11px] text-[#f5d5cf] whitespace-nowrap">Reset field?</span>
                <button
                  type="button"
                  onClick={() => {
                    onResetField();
                    setConfirmReset(false);
                  }}
                  className="px-2 py-1 rounded bg-[#b83b2e] hover:bg-[#c94537] text-[11px] font-semibold text-white cursor-pointer"
                >
                  Yes
                </button>
                <button
                  type="button"
                  onClick={() => setConfirmReset(false)}
                  className="px-2 py-1 rounded bg-white/10 hover:bg-white/20 text-[11px] text-[#f5f0e0] cursor-pointer"
                >
                  No
                </button>
              </div>
            ) : (
              <button
                type="button"
                onClick={() => setConfirmReset(true)}
                title="Reset field"
                aria-label="Reset field"
                className="h-9 w-9 inline-flex items-center justify-center rounded-lg bg-[#181e14]/84 hover:bg-[#232b1e] border border-[#f5f0e0]/15 text-[#efece1] transition-colors cursor-pointer"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}

            <button
              type="button"
              onClick={onLeave}
              title="Back to lobby"
              aria-label="Back to lobby"
              className="h-9 w-9 inline-flex items-center justify-center rounded-lg bg-[#181e14]/84 hover:bg-[#232b1e] border border-[#f5f0e0]/15 text-[#efece1] transition-colors cursor-pointer"
            >
              <LogOut className="w-4 h-4" />
            </button>
          </div>
        </div>
      </div>

      {/* Bottom area */}
      <div className="flex items-end justify-between gap-4">
        {showTouchControls ? (
          <>
            {/* Left virtual steering joystick */}
            <div
              ref={joyBaseRef}
              onPointerDown={handleJoyDown}
              onPointerMove={handleJoyMove}
              onPointerUp={handleJoyUp}
              onPointerCancel={handleJoyUp}
              className="pointer-events-auto relative w-28 h-28 sm:w-32 sm:h-32 rounded-full bg-[#181e14]/65 border-2 border-[#f5f0e0]/25 backdrop-blur-sm touch-none flex items-center justify-center ml-1 mb-1"
            >
              <div
                className="w-12 h-12 rounded-full bg-[#f5f0e0]/85 border-2 border-[#181e14] shadow-lg transition-transform duration-75"
                style={{ transform: `translate(${joyKnob.x}px, ${joyKnob.y}px)` }}
              />
            </div>

            {/* Right tactile pedals & plow controls */}
            <div className="pointer-events-auto flex flex-col items-end gap-2 mr-1 mb-1 touch-none">
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    onHorn();
                  }}
                  className="h-11 px-3.5 rounded-xl bg-[#181e14]/80 active:bg-[#2d3825] border border-[#f5f0e0]/20 text-xs font-semibold text-[#f5f0e0]"
                >
                  Horn
                </button>
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    onTouchInputChange({ boost: true });
                  }}
                  onPointerUp={() => onTouchInputChange({ boost: false })}
                  onPointerCancel={() => onTouchInputChange({ boost: false })}
                  onPointerLeave={() => onTouchInputChange({ boost: false })}
                  className="h-11 px-3.5 rounded-xl bg-[#181e14]/80 active:bg-[#b8861e] border border-[#d8a136]/40 text-xs font-semibold text-[#f5f0e0] inline-flex items-center gap-1.5"
                >
                  <Zap className="w-3.5 h-3.5 text-[#d8a136]" />
                  Boost
                </button>
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    onTogglePlow();
                  }}
                  className={`h-11 px-4 rounded-xl border text-xs font-semibold transition-colors ${
                    plowDown
                      ? 'bg-[#d8a136] border-[#f4cc70] text-[#171d12]'
                      : 'bg-[#181e14]/80 border-[#f5f0e0]/20 text-[#f5f0e0]'
                  }`}
                >
                  {plowDown ? 'Plow On' : 'Plow Off'}
                </button>
              </div>

              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    onTouchInputChange({ throttle: -1 });
                  }}
                  onPointerUp={() => onTouchInputChange({ throttle: 0 })}
                  onPointerCancel={() => onTouchInputChange({ throttle: 0 })}
                  onPointerLeave={() => onTouchInputChange({ throttle: 0 })}
                  className="h-16 w-20 rounded-xl bg-[#3a201b]/85 active:bg-[#b83b2e] border border-[#f5f0e0]/20 text-xs font-semibold text-[#f7f4eb]"
                >
                  Rev
                </button>
                <button
                  type="button"
                  onPointerDown={(e) => {
                    e.preventDefault();
                    onTouchInputChange({ throttle: 1 });
                  }}
                  onPointerUp={() => onTouchInputChange({ throttle: 0 })}
                  onPointerCancel={() => onTouchInputChange({ throttle: 0 })}
                  onPointerLeave={() => onTouchInputChange({ throttle: 0 })}
                  className="h-16 w-24 rounded-xl bg-[#265f32]/90 active:bg-[#327c42] border border-[#7bd389]/40 text-sm font-semibold text-[#f7f4eb]"
                >
                  Gas
                </button>
              </div>
            </div>
          </>
        ) : (
          /* Desktop compact center-bottom bar */
          <div className="w-full flex justify-center">
            <div className="pointer-events-auto flex flex-wrap items-center justify-center gap-3 px-4 py-2 rounded-xl bg-[#181e14]/82 border border-[#f5f0e0]/15 backdrop-blur-sm">
              <button
                type="button"
                onClick={onTogglePlow}
                className={`px-3 py-1.5 rounded-lg text-xs font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                  plowDown
                    ? 'bg-[#d8a136] text-[#171d12]'
                    : 'bg-[#283121] text-[#efece1] hover:bg-[#333f2b]'
                }`}
              >
                {plowDown ? 'Plow Lowered (Space)' : 'Lower Plow (Space)'}
              </button>

              <div className="flex items-center gap-2">
                <span className="text-[11px] text-[#b5b6a6]">Boost</span>
                <div className="w-20 h-2 rounded-full bg-[#10140d] overflow-hidden border border-[#f5f0e0]/10">
                  <div
                    className="h-full bg-[#d8a136] transition-transform duration-75 origin-left"
                    style={{ transform: `scaleX(${Math.max(0, Math.min(1, boostEnergy))})` }}
                  />
                </div>
              </div>

              <div className="hidden md:flex items-center gap-2 text-[11px] text-[#b5b6a6] whitespace-nowrap">
                <span>WASD / Arrows Drive</span>
                <span aria-hidden="true">·</span>
                <span>Shift Boost</span>
                <span aria-hidden="true">·</span>
                <span>H Horn</span>
              </div>
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
