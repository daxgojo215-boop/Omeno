import React, { useEffect, useState } from 'react';
import { Check, Copy, Play, RefreshCw, Smartphone, Wifi } from 'lucide-react';
import {
  PAINT_COLORS,
  SYNC_RATE_OPTIONS,
  VEHICLE_SPECS,
  normalizeRoomCode,
  type RoomSummary,
  type SyncRateHz,
  type VehicleType,
} from '../shared/gameConstants.ts';

interface LobbyModalProps {
  playerName: string;
  onNameChange: (name: string) => void;
  roomId: string;
  onRoomChange: (roomId: string) => void;
  color: string;
  onColorChange: (color: string) => void;
  vehicleType: VehicleType;
  onVehicleChange: (type: VehicleType) => void;
  syncRateHz: SyncRateHz;
  onSyncRateChange: (hz: SyncRateHz) => void;
  onJoin: () => void;
  onOpenWifiModal: () => void;
  isConnecting: boolean;
}

export const LobbyModal: React.FC<LobbyModalProps> = ({
  playerName,
  onNameChange,
  roomId,
  onRoomChange,
  color,
  onColorChange,
  vehicleType,
  onVehicleChange,
  syncRateHz,
  onSyncRateChange,
  onJoin,
  onOpenWifiModal,
  isConnecting,
}) => {
  const [rooms, setRooms] = useState<RoomSummary[]>([]);
  const [loadingRooms, setLoadingRooms] = useState(false);
  const [copied, setCopied] = useState(false);

  const fetchRooms = async () => {
    setLoadingRooms(true);
    try {
      const res = await fetch('/api/rooms');
      if (res.ok) {
        const data = (await res.json()) as { rooms?: RoomSummary[] };
        setRooms(Array.isArray(data.rooms) ? data.rooms : []);
      }
    } catch {
      // Ignore transient network errors in lobby refresh
    } finally {
      setLoadingRooms(false);
    }
  };

  useEffect(() => {
    void fetchRooms();
    const timer = window.setInterval(() => {
      void fetchRooms();
    }, 5000);
    return () => window.clearInterval(timer);
  }, []);

  const handleCopyInvite = async () => {
    const code = normalizeRoomCode(roomId);
    const shareUrl = `${window.location.origin}/?room=${encodeURIComponent(code)}`;
    try {
      await navigator.clipboard.writeText(shareUrl);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1800);
    } catch {
      // Fallback noop if clipboard denied
    }
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    onJoin();
  };

  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center p-4 bg-[#171d12]/45 backdrop-blur-[2px] overflow-y-auto">
      <div className="w-full max-w-[820px] rounded-2xl bg-[#1a2016]/94 border border-[#f5f0e0]/15 shadow-2xl p-6 sm:p-7 animate-overlay-enter my-auto">
        {/* Header */}
        <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-[#f5f0e0]/10">
          <div className="flex items-center gap-3.5">
            <img
              src="/src/assets/images/app_icon_tractor_1797962134411.jpg"
              alt="Furrow Live icon"
              referrerPolicy="no-referrer"
              className="w-11 h-11 rounded-xl object-cover shrink-0 border border-[#f5f0e0]/15"
            />
            <div>
              <h1 className="font-display text-2xl sm:text-[26px] font-bold tracking-tight text-[#f7f4eb] leading-tight">
                Furrow Live
              </h1>
              <p className="text-xs sm:text-sm text-[#b9baa9]">
                Real-time Wi-Fi multiplayer driving &amp; plowing · up to 120Hz sync
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onOpenWifiModal}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-[#273021] hover:bg-[#313c2a] border border-[#f5f0e0]/15 text-xs font-medium text-[#efece1] transition-colors whitespace-nowrap shrink-0 cursor-pointer"
          >
            <Smartphone className="w-3.5 h-3.5 text-[#d8a136]" />
            Wi-Fi &amp; Install
          </button>
        </div>

        <form onSubmit={handleSubmit} className="grid grid-cols-1 md:grid-cols-12 gap-6 pt-5">
          {/* Left column: Driver & Vehicle */}
          <div className="md:col-span-7 space-y-5">
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs font-medium text-[#c5c4b4] mb-1.5" htmlFor="driver-name">
                  Driver name
                </label>
                <input
                  id="driver-name"
                  type="text"
                  maxLength={18}
                  value={playerName}
                  onChange={(e) => onNameChange(e.target.value)}
                  placeholder="Enter your name"
                  className="w-full h-10 px-3 rounded-lg bg-[#12160f] border border-[#f5f0e0]/15 text-sm text-[#f7f4eb] placeholder-[#737668] focus:outline-none focus:border-[#d8a136]"
                />
              </div>

              <div>
                <label className="block text-xs font-medium text-[#c5c4b4] mb-1.5" htmlFor="room-code">
                  Field room code
                </label>
                <div className="flex gap-1.5">
                  <input
                    id="room-code"
                    type="text"
                    maxLength={8}
                    value={roomId}
                    onChange={(e) => onRoomChange(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ''))}
                    placeholder="FIELD1"
                    className="w-full h-10 px-3 rounded-lg bg-[#12160f] border border-[#f5f0e0]/15 text-sm font-mono-tab text-[#f7f4eb] tracking-wider uppercase focus:outline-none focus:border-[#d8a136]"
                  />
                  <button
                    type="button"
                    onClick={handleCopyInvite}
                    title="Copy room link"
                    aria-label="Copy room link"
                    className="h-10 w-10 inline-flex items-center justify-center rounded-lg bg-[#273021] hover:bg-[#313c2a] border border-[#f5f0e0]/15 text-[#efece1] transition-colors shrink-0 cursor-pointer"
                  >
                    {copied ? <Check className="w-4 h-4 text-[#7bd389]" /> : <Copy className="w-4 h-4" />}
                  </button>
                </div>
              </div>
            </div>

            {/* Vehicle Selector */}
            <div>
              <span className="block text-xs font-medium text-[#c5c4b4] mb-2">Vehicle</span>
              <div className="grid grid-cols-3 gap-2">
                {(Object.keys(VEHICLE_SPECS) as VehicleType[]).map((type) => {
                  const spec = VEHICLE_SPECS[type];
                  const active = vehicleType === type;
                  return (
                    <button
                      key={type}
                      type="button"
                      onClick={() => onVehicleChange(type)}
                      className={`text-left p-2.5 rounded-lg border transition-colors cursor-pointer ${
                        active
                          ? 'bg-[#2a3622] border-[#d8a136] text-[#f7f4eb]'
                          : 'bg-[#141911] border-[#f5f0e0]/10 text-[#b7b8a8] hover:border-[#f5f0e0]/25 hover:text-[#efece1]'
                      }`}
                    >
                      <div className="text-xs font-semibold whitespace-nowrap truncate">{spec.label}</div>
                      <div className="text-[11px] text-[#9b9e8d] mt-0.5 leading-snug">{spec.tagline}</div>
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Paint Color & Sync Rate */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div>
                <span className="block text-xs font-medium text-[#c5c4b4] mb-2">Paint</span>
                <div className="flex items-center gap-2">
                  {PAINT_COLORS.map((c) => {
                    const active = color.toLowerCase() === c.hex.toLowerCase();
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() => onColorChange(c.hex)}
                        title={c.label}
                        aria-label={c.label}
                        className={`w-8 h-8 rounded-lg transition-transform cursor-pointer ${
                          active ? 'ring-2 ring-[#f7f4eb] scale-105' : 'opacity-80 hover:opacity-100'
                        }`}
                        style={{ backgroundColor: c.hex }}
                      />
                    );
                  })}
                </div>
              </div>

              <div>
                <span className="block text-xs font-medium text-[#c5c4b4] mb-2">Sync rate target</span>
                <div className="grid grid-cols-4 gap-1 p-1 rounded-lg bg-[#12160f] border border-[#f5f0e0]/10">
                  {SYNC_RATE_OPTIONS.map((hz) => {
                    const active = syncRateHz === hz;
                    return (
                      <button
                        key={hz}
                        type="button"
                        onClick={() => onSyncRateChange(hz)}
                        className={`py-1.5 rounded-md text-xs font-mono-tab font-semibold transition-colors whitespace-nowrap cursor-pointer ${
                          active
                            ? 'bg-[#d8a136] text-[#171d12]'
                            : 'text-[#b5b6a6] hover:text-[#f7f4eb]'
                        }`}
                      >
                        {hz}Hz
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>

          {/* Right column: Active Rooms & Launch */}
          <div className="md:col-span-5 flex flex-col justify-between gap-4 md:border-l md:border-[#f5f0e0]/10 md:pl-6">
            <div>
              <div className="flex items-center justify-between mb-2">
                <span className="text-xs font-medium text-[#c5c4b4]">Active fields</span>
                <button
                  type="button"
                  onClick={() => void fetchRooms()}
                  className="inline-flex items-center gap-1 text-xs text-[#b5b6a6] hover:text-[#f7f4eb] transition-colors cursor-pointer"
                >
                  <RefreshCw className={`w-3 h-3 ${loadingRooms ? 'animate-spin' : ''}`} />
                  Refresh
                </button>
              </div>

              <div className="space-y-1.5 max-h-[146px] overflow-y-auto pr-0.5">
                {rooms.length === 0 ? (
                  <div className="rounded-lg bg-[#12160f] border border-[#f5f0e0]/10 p-3.5 text-xs text-[#9b9e8d] leading-relaxed">
                    No active fields yet. Enter a room code to start a new multiplayer session on this server.
                  </div>
                ) : (
                  rooms.map((r) => (
                    <button
                      key={r.roomId}
                      type="button"
                      onClick={() => onRoomChange(r.roomId)}
                      className={`w-full flex items-center justify-between px-3 py-2 rounded-lg border text-left transition-colors cursor-pointer ${
                        normalizeRoomCode(roomId) === r.roomId
                          ? 'bg-[#2a3622] border-[#d8a136]'
                          : 'bg-[#12160f] border-[#f5f0e0]/10 hover:border-[#f5f0e0]/25'
                      }`}
                    >
                      <div>
                        <div className="text-xs font-mono-tab font-semibold text-[#f7f4eb]">
                          {r.roomId}
                        </div>
                        <div className="text-[11px] text-[#9b9e8d] font-mono-tab">
                          {r.tickHz}Hz · {r.plowedPercent}% plowed
                        </div>
                      </div>
                      <span className="text-xs font-mono-tab text-[#c7d7b8]">
                        {r.playerCount} {r.playerCount === 1 ? 'driver' : 'drivers'}
                      </span>
                    </button>
                  ))
                )}
              </div>
            </div>

            <div className="space-y-2.5">
              <button
                type="submit"
                disabled={isConnecting}
                className="w-full h-11 inline-flex items-center justify-center gap-2 rounded-lg bg-[#d8a136] hover:bg-[#e5af44] active:scale-[0.99] text-[#171d12] font-semibold text-sm transition-all disabled:opacity-60 cursor-pointer"
              >
                <Play className="w-4 h-4 fill-current" />
                {isConnecting ? 'Joining field...' : `Enter ${normalizeRoomCode(roomId)}`}
              </button>

              <div className="flex items-center gap-2 text-[11px] text-[#9b9e8d] justify-center">
                <Wifi className="w-3.5 h-3.5 shrink-0" />
                <span>Share room code or link with players on Wi-Fi</span>
              </div>
            </div>
          </div>
        </form>
      </div>
    </div>
  );
};
