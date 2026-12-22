import type {
  ClientMessage,
  PlayerInput,
  PlayerSnapshot,
  ServerMessage,
  SyncRateHz,
  TileDelta,
  VehicleType,
} from '../shared/gameConstants.ts';

export type ConnectionState = 'disconnected' | 'connecting' | 'connected' | 'reconnecting';

export interface JoinConfig {
  roomId: string;
  name: string;
  color: string;
  vehicleType: VehicleType;
  preferredHz?: SyncRateHz;
}

export interface NetworkCallbacks {
  onStatusChange: (state: ConnectionState) => void;
  onInit: (msg: Extract<ServerMessage, { type: 'init' }>) => void;
  onSnapshot: (msg: Extract<ServerMessage, { type: 'snapshot' }>) => void;
  onPlayerJoined: (player: PlayerSnapshot) => void;
  onPlayerLeft: (playerId: string) => void;
  onPlayerHorn: (playerId: string, serverTime: number) => void;
  onFieldReset: (plowedCount: number) => void;
  onRateChanged: (tickHz: SyncRateHz) => void;
  onRttUpdate: (rttMs: number) => void;
}

export class MultiplayerNetworkClient {
  private ws: WebSocket | null = null;
  private callbacks: NetworkCallbacks;
  private joinConfig: JoinConfig | null = null;
  private intentionalClose = false;
  private reconnectTimer: number | null = null;
  private pingTimer: number | null = null;
  private reconnectAttempt = 0;

  constructor(callbacks: NetworkCallbacks) {
    this.callbacks = callbacks;
  }

  public connect(config: JoinConfig): void {
    this.joinConfig = config;
    this.intentionalClose = false;
    this.reconnectAttempt = 0;
    this.openSocket('connecting');
  }

  private openSocket(initialState: ConnectionState): void {
    this.clearTimers();
    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }

    this.callbacks.onStatusChange(initialState);

    const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
    const url = `${protocol}//${window.location.host}/ws`;
    const ws = new WebSocket(url);
    this.ws = ws;

    ws.onopen = () => {
      if (this.ws !== ws) return;
      this.reconnectAttempt = 0;
      this.callbacks.onStatusChange('connected');
      if (this.joinConfig) {
        this.send({
          type: 'join',
          roomId: this.joinConfig.roomId,
          name: this.joinConfig.name,
          color: this.joinConfig.color,
          vehicleType: this.joinConfig.vehicleType,
          preferredHz: this.joinConfig.preferredHz,
        });
      }
      this.startPingLoop();
    };

    ws.onmessage = (event) => {
      let msg: ServerMessage;
      try {
        msg = JSON.parse(String(event.data)) as ServerMessage;
      } catch {
        return;
      }
      this.handleMessage(msg);
    };

    ws.onclose = () => {
      if (this.ws !== ws) return;
      this.clearTimers();
      if (this.intentionalClose) {
        this.callbacks.onStatusChange('disconnected');
        return;
      }
      this.scheduleReconnect();
    };

    ws.onerror = () => {
      // onclose handles reconnection
    };
  }

  private handleMessage(msg: ServerMessage): void {
    switch (msg.type) {
      case 'init':
        this.callbacks.onInit(msg);
        break;
      case 'snapshot':
        this.callbacks.onSnapshot(msg);
        break;
      case 'player:joined':
        this.callbacks.onPlayerJoined(msg.player);
        break;
      case 'player:left':
        this.callbacks.onPlayerLeft(msg.playerId);
        break;
      case 'player:horn':
        this.callbacks.onPlayerHorn(msg.playerId, msg.serverTime);
        break;
      case 'field:reset':
        this.callbacks.onFieldReset(msg.plowedCount);
        break;
      case 'room:rate':
        this.callbacks.onRateChanged(msg.tickHz);
        break;
      case 'pong': {
        const rtt = Math.max(0, Math.round(performance.now() - msg.t));
        this.callbacks.onRttUpdate(rtt);
        break;
      }
      default:
        break;
    }
  }

  private startPingLoop(): void {
    this.send({ type: 'ping', t: performance.now() });
    this.pingTimer = window.setInterval(() => {
      this.send({ type: 'ping', t: performance.now() });
    }, 1500);
  }

  private scheduleReconnect(): void {
    this.callbacks.onStatusChange('reconnecting');
    const delay = Math.min(4000, 450 * Math.pow(1.6, this.reconnectAttempt++));
    this.reconnectTimer = window.setTimeout(() => {
      if (!this.intentionalClose && this.joinConfig) {
        this.openSocket('reconnecting');
      }
    }, delay);
  }

  private clearTimers(): void {
    if (this.reconnectTimer !== null) {
      window.clearTimeout(this.reconnectTimer);
      this.reconnectTimer = null;
    }
    if (this.pingTimer !== null) {
      window.clearInterval(this.pingTimer);
      this.pingTimer = null;
    }
  }

  public sendInput(input: PlayerInput): void {
    this.send({
      type: 'input',
      seq: input.seq,
      throttle: input.throttle,
      steer: input.steer,
      brake: input.brake,
      plowDown: input.plowDown,
      boost: input.boost,
      dt: input.dt,
    });
  }

  public setSyncRate(hz: SyncRateHz): void {
    if (this.joinConfig) this.joinConfig.preferredHz = hz;
    this.send({ type: 'room:setRate', hz });
  }

  public resetField(): void {
    this.send({ type: 'room:resetField' });
  }

  public honk(): void {
    this.send({ type: 'horn' });
  }

  public updateProfile(partial: { name?: string; color?: string; vehicleType?: VehicleType }): void {
    if (this.joinConfig) {
      if (partial.name !== undefined) this.joinConfig.name = partial.name;
      if (partial.color !== undefined) this.joinConfig.color = partial.color;
      if (partial.vehicleType !== undefined) this.joinConfig.vehicleType = partial.vehicleType;
    }
    this.send({ type: 'player:update', ...partial });
  }

  private send(msg: ClientMessage): void {
    if (this.ws && this.ws.readyState === WebSocket.OPEN) {
      this.ws.send(JSON.stringify(msg));
    }
  }

  public disconnect(): void {
    this.intentionalClose = true;
    this.clearTimers();
    if (this.ws) {
      try {
        this.ws.onclose = null;
        this.ws.close();
      } catch {
        // Ignore
      }
      this.ws = null;
    }
    this.callbacks.onStatusChange('disconnected');
  }
}

export type { TileDelta };
