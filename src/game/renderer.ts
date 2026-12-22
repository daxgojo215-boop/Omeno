import {
  CIRCLE_OBSTACLES,
  FIELD_RECT,
  GRID_COLS,
  GRID_ROWS,
  RECT_OBSTACLES,
  TILE_SIZE,
  TOTAL_TILES,
  VEHICLE_SPECS,
  WORLD_HEIGHT,
  WORLD_WIDTH,
  type PlayerSnapshot,
  type TileDelta,
} from '../shared/gameConstants.ts';
import { clamp, lerpAngle } from '../shared/physics.ts';

interface Particle {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  life: number;
  maxLife: number;
  color: string;
  kind: 'soil' | 'smoke' | 'dust';
}

interface HonkRing {
  x: number;
  y: number;
  startedAt: number;
  color: string;
}

export interface RenderedPlayer extends PlayerSnapshot {
  renderX: number;
  renderY: number;
  renderAngle: number;
  renderWheelAngle: number;
  targetX: number;
  targetY: number;
  targetAngle: number;
  targetWheelAngle: number;
  lastSnapshotAt: number;
  exhaustTimer: number;
  soilTimer: number;
}

function shadeHex(hex: string, factor: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const r = clamp(Math.round(parseInt(clean.slice(0, 2), 16) * factor), 0, 255);
  const g = clamp(Math.round(parseInt(clean.slice(2, 4), 16) * factor), 0, 255);
  const b = clamp(Math.round(parseInt(clean.slice(4, 6), 16) * factor), 0, 255);
  return `rgb(${r}, ${g}, ${b})`;
}

export class FarmCanvasRenderer {
  private staticCanvas: HTMLCanvasElement;
  private staticCtx: CanvasRenderingContext2D;
  private soilCanvas: HTMLCanvasElement;
  private soilCtx: CanvasRenderingContext2D;
  private soilGrid = new Uint8Array(TOTAL_TILES);
  private slotColors = new Map<number, string>();
  private particles: Particle[] = [];
  private honkRings: HonkRing[] = [];
  private camX = WORLD_WIDTH * 0.5;
  private camY = WORLD_HEIGHT * 0.5;
  private camZoom = 1;
  private viewInitialized = false;
  private trackTick = 0;

  constructor() {
    this.staticCanvas = document.createElement('canvas');
    this.staticCanvas.width = WORLD_WIDTH;
    this.staticCanvas.height = WORLD_HEIGHT;
    this.staticCtx = this.staticCanvas.getContext('2d')!;

    this.soilCanvas = document.createElement('canvas');
    this.soilCanvas.width = WORLD_WIDTH;
    this.soilCanvas.height = WORLD_HEIGHT;
    this.soilCtx = this.soilCanvas.getContext('2d')!;

    this.buildStaticTerrain();
  }

  private buildStaticTerrain(): void {
    const ctx = this.staticCtx;

    // 1. Outer sunlit meadow border
    ctx.fillStyle = '#557335';
    ctx.fillRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);

    // Subtle organic lawn bands across outer perimeter
    ctx.fillStyle = '#4e6b30';
    for (let x = 0; x < WORLD_WIDTH; x += 64) {
      if ((x / 64) % 2 === 0) {
        ctx.fillRect(x, 0, 64, WORLD_HEIGHT);
      }
    }

    // 2. Warm gravel / loam perimeter driving road
    const roadPad = 94;
    ctx.fillStyle = '#c4a77b';
    this.roundRect(
      ctx,
      FIELD_RECT.x - roadPad,
      FIELD_RECT.y - roadPad,
      FIELD_RECT.w + roadPad * 2,
      FIELD_RECT.h + roadPad * 2,
      36
    );
    ctx.fill();

    // Subtle gravel wheel track highlight along road center
    ctx.strokeStyle = 'rgba(138, 110, 74, 0.35)';
    ctx.lineWidth = 22;
    this.roundRect(
      ctx,
      FIELD_RECT.x - roadPad * 0.5,
      FIELD_RECT.y - roadPad * 0.5,
      FIELD_RECT.w + roadPad,
      FIELD_RECT.h + roadPad,
      26
    );
    ctx.stroke();

    // Subtle pebbles / grain on perimeter road
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };
    ctx.fillStyle = 'rgba(96, 76, 52, 0.25)';
    for (let i = 0; i < 650; i++) {
      const px = rand() * WORLD_WIDTH;
      const py = rand() * WORLD_HEIGHT;
      const insideField =
        px > FIELD_RECT.x - 4 &&
        px < FIELD_RECT.x + FIELD_RECT.w + 4 &&
        py > FIELD_RECT.y - 4 &&
        py < FIELD_RECT.y + FIELD_RECT.h + 4;
      if (!insideField && px > 80 && px < WORLD_WIDTH - 80 && py > 80 && py < WORLD_HEIGHT - 80) {
        const s = 2 + rand() * 3;
        ctx.fillRect(px, py, s, s * 0.8);
      }
    }

    // 3. Soft soil edge apron framing the arable field
    ctx.fillStyle = '#7e6742';
    ctx.fillRect(FIELD_RECT.x - 6, FIELD_RECT.y - 6, FIELD_RECT.w + 12, FIELD_RECT.h + 12);

    // 4. Main arable field with crisp alternating mown grass / stubble stripes
    const stripeWidth = 40;
    for (let sx = 0; sx < FIELD_RECT.w; sx += stripeWidth) {
      const isEven = Math.floor(sx / stripeWidth) % 2 === 0;
      ctx.fillStyle = isEven ? '#739749' : '#688a41';
      ctx.fillRect(
        FIELD_RECT.x + sx,
        FIELD_RECT.y,
        Math.min(stripeWidth, FIELD_RECT.w - sx),
        FIELD_RECT.h
      );
    }

    // Subtle planting grid lines matching 20px tile scale
    ctx.strokeStyle = 'rgba(42, 60, 22, 0.08)';
    ctx.lineWidth = 1;
    ctx.beginPath();
    for (let x = FIELD_RECT.x; x <= FIELD_RECT.x + FIELD_RECT.w; x += TILE_SIZE) {
      ctx.moveTo(x + 0.5, FIELD_RECT.y);
      ctx.lineTo(x + 0.5, FIELD_RECT.y + FIELD_RECT.h);
    }
    for (let y = FIELD_RECT.y; y <= FIELD_RECT.y + FIELD_RECT.h; y += TILE_SIZE) {
      ctx.moveTo(FIELD_RECT.x, y + 0.5);
      ctx.lineTo(FIELD_RECT.x + FIELD_RECT.w, y + 0.5);
    }
    ctx.stroke();

    // Subtle golden grass tufts scattered on the arable field
    ctx.fillStyle = 'rgba(195, 212, 128, 0.35)';
    for (let i = 0; i < 420; i++) {
      const fx = FIELD_RECT.x + 12 + rand() * (FIELD_RECT.w - 24);
      const fy = FIELD_RECT.y + 12 + rand() * (FIELD_RECT.h - 24);
      ctx.fillRect(fx, fy, 4, 2);
      ctx.fillRect(fx + 2, fy - 2, 2, 3);
    }

    // 5. Outer wooden perimeter fence
    this.drawFence(ctx);

    // 6. Subtle ground shadows for barn, shed, silos, troughs (bases beneath vehicles)
    for (const r of RECT_OBSTACLES) {
      ctx.fillStyle = 'rgba(20, 28, 12, 0.28)';
      ctx.fillRect(r.x + 10, r.y + 12, r.w, r.h);
    }
    for (const c of CIRCLE_OBSTACLES) {
      if (c.kind === 'tree') {
        ctx.fillStyle = 'rgba(20, 28, 12, 0.26)';
        ctx.beginPath();
        ctx.arc(c.x + 12, c.y + 14, c.r * 1.15, 0, Math.PI * 2);
        ctx.fill();
      } else {
        ctx.fillStyle = 'rgba(20, 28, 12, 0.25)';
        ctx.beginPath();
        ctx.arc(c.x + 8, c.y + 9, c.r, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private drawFence(ctx: CanvasRenderingContext2D): void {
    const pad = 12;
    const x1 = pad;
    const y1 = pad;
    const x2 = WORLD_WIDTH - pad;
    const y2 = WORLD_HEIGHT - pad;

    // Shadow
    ctx.strokeStyle = 'rgba(18, 25, 10, 0.35)';
    ctx.lineWidth = 8;
    ctx.strokeRect(x1 + 3, y1 + 4, x2 - x1, y2 - y1);

    // Fence rails
    ctx.strokeStyle = '#8b6844';
    ctx.lineWidth = 6;
    ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);

    ctx.strokeStyle = '#ab845a';
    ctx.lineWidth = 2;
    ctx.strokeRect(x1, y1, x2 - x1, y2 - y1);

    // Posts
    const step = 72;
    ctx.fillStyle = '#6f4f31';
    for (let x = x1; x <= x2; x += step) {
      ctx.fillRect(x - 5, y1 - 5, 10, 10);
      ctx.fillRect(x - 5, y2 - 5, 10, 10);
    }
    for (let y = y1; y <= y2; y += step) {
      ctx.fillRect(x1 - 5, y - 5, 10, 10);
      ctx.fillRect(x2 - 5, y - 5, 10, 10);
    }
  }

  public syncSlotColors(players: Iterable<PlayerSnapshot>): void {
    let colorChanged = false;
    for (const p of players) {
      const prev = this.slotColors.get(p.slot);
      if (prev !== p.color) {
        this.slotColors.set(p.slot, p.color);
        colorChanged = true;
      }
    }
    if (colorChanged) {
      this.repaintAllPlowedTiles();
    }
  }

  public setFullSoilGrid(grid: Uint8Array): void {
    this.soilGrid.set(grid);
    this.repaintAllPlowedTiles();
  }

  public applySoilDeltas(deltas: TileDelta[]): void {
    for (let i = 0; i < deltas.length; i++) {
      const [idx, slot] = deltas[i];
      if (idx >= 0 && idx < this.soilGrid.length) {
        this.soilGrid[idx] = slot;
        this.paintTile(idx, slot);
      }
    }
  }

  public clearSoil(): void {
    this.soilGrid.fill(0);
    this.soilCtx.clearRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
  }

  private repaintAllPlowedTiles(): void {
    this.soilCtx.clearRect(0, 0, WORLD_WIDTH, WORLD_HEIGHT);
    for (let i = 0; i < this.soilGrid.length; i++) {
      const slot = this.soilGrid[i];
      if (slot > 0) {
        this.paintTile(i, slot);
      }
    }
  }

  private paintTile(idx: number, slot: number): void {
    const col = idx % GRID_COLS;
    const row = Math.floor(idx / GRID_COLS);
    const x = col * TILE_SIZE;
    const y = row * TILE_SIZE;
    const ctx = this.soilCtx;

    if (slot === 0) {
      ctx.clearRect(x, y, TILE_SIZE, TILE_SIZE);
      return;
    }

    // Rich freshly tilled espresso loam
    const shade = (col + row) % 2 === 0 ? '#4b3322' : '#452e1e';
    ctx.fillStyle = shade;
    ctx.fillRect(x, y, TILE_SIZE, TILE_SIZE);

    // Subtle furrow ridge highlights & troughs
    ctx.fillStyle = '#5e412b';
    ctx.fillRect(x, y + 3, TILE_SIZE, 3);
    ctx.fillRect(x, y + 12, TILE_SIZE, 3);

    ctx.fillStyle = '#2e1e12';
    ctx.fillRect(x, y + 7, TILE_SIZE, 2);
    ctx.fillRect(x, y + 16, TILE_SIZE, 2);

    // Subtle owner lane sheen so multiple players can recognize their plowed rows
    const ownerHex = this.slotColors.get(slot);
    if (ownerHex) {
      ctx.fillStyle = ownerHex;
      ctx.globalAlpha = 0.2;
      ctx.fillRect(x + 1, y + 1, TILE_SIZE - 2, TILE_SIZE - 2);
      ctx.globalAlpha = 1;
    }
  }

  public addHonkRing(x: number, y: number, color: string): void {
    this.honkRings.push({ x, y, startedAt: performance.now(), color });
  }

  public emitPlayerParticles(player: RenderedPlayer, dt: number): void {
    const spec = VEHICLE_SPECS[player.vehicleType];
    const absSpeed = Math.abs(player.speed);
    const cosA = Math.cos(player.renderAngle);
    const sinA = Math.sin(player.renderAngle);

    // Exhaust puffs scaling with throttle/boost
    player.exhaustTimer += dt;
    const exhaustInterval = player.boosting ? 0.045 : absSpeed > 30 ? 0.11 : 0.3;
    if (player.exhaustTimer >= exhaustInterval) {
      player.exhaustTimer = 0;
      const exX = player.renderX + cosA * (spec.length * 0.22) - sinA * (spec.width * 0.28);
      const exY = player.renderY + sinA * (spec.length * 0.22) + cosA * (spec.width * 0.28);
      this.particles.push({
        x: exX,
        y: exY,
        vx: -cosA * 14 + (Math.random() - 0.5) * 18,
        vy: -sinA * 14 - 10 + (Math.random() - 0.5) * 18,
        size: player.boosting ? 6 : 4,
        life: 0,
        maxLife: player.boosting ? 0.55 : 0.45,
        color: player.boosting ? '#e5dfd0' : '#d6d2c8',
        kind: 'smoke',
      });
    }

    // Soil clod particles behind active plow blade
    if (player.plowDown && absSpeed > 18) {
      player.soilTimer += dt;
      const interval = player.boosting ? 0.018 : 0.032;
      if (player.soilTimer >= interval) {
        player.soilTimer = 0;
        const px = player.renderX - cosA * spec.plowOffset;
        const py = player.renderY - sinA * spec.plowOffset;
        const perpX = -sinA;
        const perpY = cosA;
        const count = player.boosting ? 3 : 2;
        for (let i = 0; i < count; i++) {
          const offset = (Math.random() - 0.5) * spec.plowWidth * 0.92;
          this.particles.push({
            x: px + perpX * offset,
            y: py + perpY * offset,
            vx: -cosA * (25 + Math.random() * 35) + perpX * offset * 0.9 + (Math.random() - 0.5) * 28,
            vy: -sinA * (25 + Math.random() * 35) + perpY * offset * 0.9 + (Math.random() - 0.5) * 28,
            size: 3 + Math.random() * 3.5,
            life: 0,
            maxLife: 0.36 + Math.random() * 0.22,
            color: Math.random() > 0.35 ? '#4a311f' : '#6c492f',
            kind: 'soil',
          });
        }
      }
    } else if (absSpeed > 110) {
      // Subtle dust behind wheels when speeding
      player.soilTimer += dt;
      if (player.soilTimer >= 0.05) {
        player.soilTimer = 0;
        const side = Math.random() > 0.5 ? 1 : -1;
        this.particles.push({
          x: player.renderX - cosA * (spec.length * 0.38) - sinA * side * (spec.width * 0.42),
          y: player.renderY - sinA * (spec.length * 0.38) + cosA * side * (spec.width * 0.42),
          vx: (Math.random() - 0.5) * 20,
          vy: (Math.random() - 0.5) * 20,
          size: 5 + Math.random() * 3,
          life: 0,
          maxLife: 0.42,
          color: '#c9b38c',
          kind: 'dust',
        });
      }
    }

    if (this.particles.length > 420) {
      this.particles.splice(0, this.particles.length - 420);
    }
  }

  public renderFrame(
    ctx: CanvasRenderingContext2D,
    viewW: number,
    viewH: number,
    players: Map<string, RenderedPlayer>,
    localPlayerId: string | null,
    dt: number,
    showMinimap: boolean,
    isLobby: boolean
  ): void {
    this.trackTick += dt;

    // 1. Update smooth interpolation for remote players
    for (const p of players.values()) {
      if (p.id === localPlayerId) {
        p.renderX = p.x;
        p.renderY = p.y;
        p.renderAngle = p.angle;
        p.renderWheelAngle = p.wheelAngle;
      } else {
        const blend = clamp(dt * 18, 0.05, 0.65);
        p.renderX += (p.targetX - p.renderX) * blend;
        p.renderY += (p.targetY - p.renderY) * blend;
        p.renderAngle = lerpAngle(p.renderAngle, p.targetAngle, blend);
        p.renderWheelAngle += (p.targetWheelAngle - p.renderWheelAngle) * blend;
      }
      this.emitPlayerParticles(p, dt);
    }

    // 2. Smooth camera follow with velocity look-ahead
    const localPlayer = localPlayerId ? players.get(localPlayerId) : null;
    const isSmallScreen = viewW < 700;
    const targetZoom = isLobby ? (isSmallScreen ? 0.52 : 0.72) : isSmallScreen ? 0.78 : 1.0;
    this.camZoom += (targetZoom - this.camZoom) * clamp(dt * 4, 0, 1);

    let desiredX = WORLD_WIDTH * 0.5;
    let desiredY = WORLD_HEIGHT * 0.5;
    if (localPlayer && !isLobby) {
      desiredX = localPlayer.renderX + localPlayer.vx * 0.24;
      desiredY = localPlayer.renderY + localPlayer.vy * 0.24;
    } else {
      // Gentle scenic pan across the sunlit farmyard in lobby
      desiredX = WORLD_WIDTH * 0.5 + Math.cos(this.trackTick * 0.14) * 280;
      desiredY = WORLD_HEIGHT * 0.5 + Math.sin(this.trackTick * 0.11) * 180;
    }

    if (!this.viewInitialized) {
      this.camX = desiredX;
      this.camY = desiredY;
      this.viewInitialized = true;
    } else {
      const followBlend = clamp(dt * 7.5, 0, 1);
      this.camX += (desiredX - this.camX) * followBlend;
      this.camY += (desiredY - this.camY) * followBlend;
    }

    // Keep camera inside world bounds when zoomed in
    const halfViewW = (viewW * 0.5) / this.camZoom;
    const halfViewH = (viewH * 0.5) / this.camZoom;
    if (halfViewW < WORLD_WIDTH * 0.5) {
      this.camX = clamp(this.camX, halfViewW - 20, WORLD_WIDTH - halfViewW + 20);
    } else {
      this.camX = WORLD_WIDTH * 0.5;
    }
    if (halfViewH < WORLD_HEIGHT * 0.5) {
      this.camY = clamp(this.camY, halfViewH - 20, WORLD_HEIGHT - halfViewH + 20);
    } else {
      this.camY = WORLD_HEIGHT * 0.5;
    }

    // 3. Draw background sky/forest outer bleed
    ctx.fillStyle = '#334620';
    ctx.fillRect(0, 0, viewW, viewH);

    ctx.save();
    ctx.translate(viewW * 0.5, viewH * 0.5);
    ctx.scale(this.camZoom, this.camZoom);
    ctx.translate(-this.camX, -this.camY);

    // 4. Static terrain + dynamic plowed soil layer
    ctx.drawImage(this.staticCanvas, 0, 0);
    ctx.drawImage(this.soilCanvas, 0, 0);

    // 5. Honk sound wave rings
    const nowMs = performance.now();
    for (let i = this.honkRings.length - 1; i >= 0; i--) {
      const ring = this.honkRings[i];
      const age = (nowMs - ring.startedAt) / 600;
      if (age >= 1) {
        this.honkRings.splice(i, 1);
        continue;
      }
      ctx.save();
      ctx.strokeStyle = ring.color;
      ctx.globalAlpha = (1 - age) * 0.85;
      ctx.lineWidth = 4 * (1 - age * 0.5);
      ctx.beginPath();
      ctx.arc(ring.x, ring.y, 26 + age * 95, 0, Math.PI * 2);
      ctx.stroke();
      ctx.restore();
    }

    // 6. Soil / dust particles beneath vehicles
    this.updateAndDrawParticles(ctx, dt, 'soil');
    this.updateAndDrawParticles(ctx, dt, 'dust');

    // 7. Determine current leader for subtle crown badge when >= 2 players
    let leaderId: string | null = null;
    let bestPlow = 0;
    if (players.size >= 2) {
      for (const p of players.values()) {
        if (p.plowedCount > bestPlow) {
          bestPlow = p.plowedCount;
          leaderId = p.id;
        }
      }
    }

    // 8. Draw vehicles (remote players first, local player on top)
    for (const p of players.values()) {
      if (p.id === localPlayerId) continue;
      this.drawVehicle(ctx, p, false, p.id === leaderId);
    }
    if (localPlayer) {
      this.drawVehicle(ctx, localPlayer, true, localPlayer.id === leaderId);
    }

    // 9. Smoke particles above vehicles
    this.updateAndDrawParticles(ctx, dt, 'smoke');

    // 10. Farmyard overhead landmarks (barn, shed, silos, troughs, hay bales, windbreak trees)
    this.drawLandmarks(ctx);

    // 11. Draw player nameplates clearly above foliage if close
    for (const p of players.values()) {
      this.drawNameplate(ctx, p, p.id === localPlayerId, p.id === leaderId);
    }

    ctx.restore();

    // 12. Off-screen directional arrows for remote players
    if (!isLobby && localPlayer) {
      this.drawOffscreenIndicators(ctx, viewW, viewH, players, localPlayerId);
    }

    // 13. Clean compact minimap
    if (showMinimap && !isLobby) {
      this.drawMinimap(ctx, viewW, viewH, players, localPlayerId);
    }
  }

  private updateAndDrawParticles(
    ctx: CanvasRenderingContext2D,
    dt: number,
    kind: Particle['kind']
  ): void {
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const pt = this.particles[i];
      if (pt.kind !== kind) continue;
      if (kind === 'soil') {
        pt.life += dt;
      } else {
        pt.life += dt;
      }
      if (pt.life >= pt.maxLife) {
        this.particles.splice(i, 1);
        continue;
      }
      pt.x += pt.vx * dt;
      pt.y += pt.vy * dt;
      pt.vx *= 0.94;
      pt.vy *= 0.94;
      const t = pt.life / pt.maxLife;
      ctx.globalAlpha = kind === 'smoke' ? (1 - t) * 0.48 : (1 - t) * 0.85;
      ctx.fillStyle = pt.color;
      ctx.beginPath();
      const rad = kind === 'smoke' ? pt.size * (1 + t * 1.4) : pt.size * (1 - t * 0.35);
      ctx.arc(pt.x, pt.y, Math.max(1, rad), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.globalAlpha = 1;
  }

  private drawVehicle(
    ctx: CanvasRenderingContext2D,
    p: RenderedPlayer,
    isLocal: boolean,
    isLeader: boolean
  ): void {
    const spec = VEHICLE_SPECS[p.vehicleType];
    ctx.save();
    ctx.translate(p.renderX, p.renderY);

    // Subtle local player ring for instant readability in crowded fields
    if (isLocal) {
      ctx.strokeStyle = 'rgba(255, 250, 230, 0.32)';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.arc(0, 0, spec.radius + 9, 0, Math.PI * 2);
      ctx.stroke();
    }

    // Contact shadow offset (golden-hour top-left sun)
    ctx.save();
    ctx.translate(5, 7);
    ctx.rotate(p.renderAngle);
    ctx.fillStyle = 'rgba(18, 22, 12, 0.35)';
    this.roundRect(ctx, -spec.length * 0.5, -spec.width * 0.5, spec.length, spec.width, 7);
    ctx.fill();
    ctx.restore();

    ctx.rotate(p.renderAngle);

    // Rear hydraulic hitch & steel plow blade
    this.drawPlowAttachment(ctx, spec.plowOffset, spec.plowWidth, p.plowDown);

    const paintMain = p.color;
    const paintDark = shadeHex(p.color, 0.65);
    const paintLight = shadeHex(p.color, 1.18);

    if (p.vehicleType === 'crawler') {
      // Heavy rubber/steel tracks
      const trackLen = spec.length * 0.88;
      const trackW = 10;
      const treadShift = (Math.abs(p.speed) > 2 ? (this.trackTick * p.speed * 0.14) : 0) % 8;
      for (const side of [-1, 1]) {
        const ty = side * (spec.width * 0.5 - trackW * 0.5);
        ctx.fillStyle = '#1b1d1a';
        this.roundRect(ctx, -trackLen * 0.5, ty - trackW * 0.5, trackLen, trackW, 3);
        ctx.fill();
        ctx.fillStyle = '#3a3e38';
        for (let tx = -trackLen * 0.45; tx < trackLen * 0.45; tx += 8) {
          const offsetX = tx + treadShift;
          if (offsetX > -trackLen * 0.48 && offsetX < trackLen * 0.46) {
            ctx.fillRect(offsetX, ty - trackW * 0.4, 3, trackW * 0.8);
          }
        }
      }
      // Muscular chassis
      ctx.fillStyle = paintMain;
      ctx.strokeStyle = paintDark;
      ctx.lineWidth = 2;
      this.roundRect(ctx, -spec.length * 0.44, -spec.width * 0.34, spec.length * 0.88, spec.width * 0.68, 6);
      ctx.fill();
      ctx.stroke();

      // Hood stripes
      ctx.fillStyle = paintLight;
      ctx.fillRect(6, -8, spec.length * 0.3, 16);
      ctx.fillStyle = '#252923';
      ctx.fillRect(spec.length * 0.38, -8, 4, 16);

      // Cab roof
      ctx.fillStyle = '#ebe6d9';
      ctx.strokeStyle = '#3c3a32';
      ctx.lineWidth = 1.5;
      this.roundRect(ctx, -20, -11, 24, 22, 4);
      ctx.fill();
      ctx.stroke();

      // Exhaust stack
      ctx.fillStyle = '#232622';
      ctx.beginPath();
      ctx.arc(10, -10, 3.2, 0, Math.PI * 2);
      ctx.fill();
    } else if (p.vehicleType === 'utv') {
      // Nimble front steering wheels
      this.drawSteerableWheel(ctx, 13, -13, 13, 6, p.renderWheelAngle);
      this.drawSteerableWheel(ctx, 13, 13, 13, 6, p.renderWheelAngle);
      // Rear wheels
      this.drawWheel(ctx, -13, -14, 14, 7);
      this.drawWheel(ctx, -13, 14, 14, 7);

      // Sporty chassis
      ctx.fillStyle = paintMain;
      ctx.strokeStyle = paintDark;
      ctx.lineWidth = 1.8;
      this.roundRect(ctx, -spec.length * 0.46, -spec.width * 0.4, spec.length * 0.92, spec.width * 0.8, 7);
      ctx.fill();
      ctx.stroke();

      // Hood
      ctx.fillStyle = paintLight;
      this.roundRect(ctx, 4, -8, 13, 16, 4);
      ctx.fill();

      // Open roll-cage roof
      ctx.fillStyle = '#232824';
      this.roundRect(ctx, -15, -9, 18, 18, 3);
      ctx.fill();
      ctx.strokeStyle = '#e8e4da';
      ctx.lineWidth = 2;
      ctx.strokeRect(-14, -8, 16, 16);
    } else {
      // Classic Tractor
      // Large lugged rear wheels
      this.drawWheel(ctx, -13, -16, 20, 9);
      this.drawWheel(ctx, -13, 16, 20, 9);
      // Smaller steering front wheels
      this.drawSteerableWheel(ctx, 16, -12, 13, 5.5, p.renderWheelAngle);
      this.drawSteerableWheel(ctx, 16, 12, 13, 5.5, p.renderWheelAngle);

      // Rear fenders
      ctx.fillStyle = paintDark;
      this.roundRect(ctx, -23, -18, 22, 7, 3);
      ctx.fill();
      this.roundRect(ctx, -23, 11, 22, 7, 3);
      ctx.fill();

      // Engine hood & body
      ctx.fillStyle = paintMain;
      ctx.strokeStyle = paintDark;
      ctx.lineWidth = 2;
      this.roundRect(ctx, -22, -11, 46, 22, 6);
      ctx.fill();
      ctx.stroke();

      // Hood grille & nose
      ctx.fillStyle = paintLight;
      ctx.fillRect(6, -6, 16, 12);
      ctx.fillStyle = '#232622';
      ctx.fillRect(22, -6, 3, 12);

      // Classic cab roof
      ctx.fillStyle = '#f2ede1';
      ctx.strokeStyle = paintDark;
      ctx.lineWidth = 1.5;
      this.roundRect(ctx, -20, -10, 21, 20, 4);
      ctx.fill();
      ctx.stroke();

      // Exhaust stack
      ctx.fillStyle = '#1f211e';
      ctx.beginPath();
      ctx.arc(10, -8, 3, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = '#6c726a';
      ctx.lineWidth = 1;
      ctx.stroke();
    }

    // Dual front headlights (subtle warm glow when boosting)
    ctx.fillStyle = p.boosting ? '#fff4b8' : '#e8e0c2';
    ctx.beginPath();
    ctx.arc(spec.length * 0.44, -6.5, 2.3, 0, Math.PI * 2);
    ctx.arc(spec.length * 0.44, 6.5, 2.3, 0, Math.PI * 2);
    ctx.fill();

    // Subtle leader roof marker light
    if (isLeader) {
      ctx.fillStyle = '#f4b938';
      ctx.beginPath();
      ctx.arc(-10, 0, 3.2, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.restore();
  }

  private drawWheel(ctx: CanvasRenderingContext2D, x: number, y: number, len: number, thick: number): void {
    ctx.fillStyle = '#1b1d19';
    this.roundRect(ctx, x - len * 0.5, y - thick * 0.5, len, thick, 2.5);
    ctx.fill();
    ctx.fillStyle = '#363b33';
    for (let dx = -len * 0.36; dx <= len * 0.36; dx += 5) {
      ctx.fillRect(x + dx - 1, y - thick * 0.48, 2, thick * 0.96);
    }
  }

  private drawSteerableWheel(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    len: number,
    thick: number,
    wheelAngle: number
  ): void {
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(wheelAngle);
    this.drawWheel(ctx, 0, 0, len, thick);
    ctx.restore();
  }

  private drawPlowAttachment(
    ctx: CanvasRenderingContext2D,
    offset: number,
    bladeWidth: number,
    isDown: boolean
  ): void {
    const beamX = -offset;
    const halfW = bladeWidth * 0.5;

    // Hydraulic hitch arms
    ctx.strokeStyle = isDown ? '#d8d2c3' : '#969a94';
    ctx.lineWidth = 3.2;
    ctx.beginPath();
    ctx.moveTo(-18, -7);
    ctx.lineTo(beamX + 3, -9);
    ctx.moveTo(-18, 7);
    ctx.lineTo(beamX + 3, 9);
    ctx.stroke();

    // Raised/lowered steel blade shadow
    if (isDown) {
      ctx.fillStyle = 'rgba(20, 14, 8, 0.4)';
      ctx.fillRect(beamX - 4, -halfW + 1, 9, bladeWidth);
    } else {
      ctx.fillStyle = 'rgba(20, 24, 12, 0.25)';
      ctx.fillRect(beamX + 2, -halfW + 4, 8, bladeWidth);
    }

    // Main toolbar beam
    ctx.fillStyle = isDown ? '#8a3929' : '#6c726d';
    ctx.strokeStyle = '#262320';
    ctx.lineWidth = 1.4;
    this.roundRect(ctx, beamX - 3.5, -halfW, 7, bladeWidth, 2);
    ctx.fill();
    ctx.stroke();

    // Steel plowshares/mouldboards angled behind toolbar
    const shareCount = Math.max(2, Math.round(bladeWidth / 20));
    for (let i = 0; i < shareCount; i++) {
      const sy = -halfW + (i + 0.5) * (bladeWidth / shareCount);
      ctx.fillStyle = isDown ? '#cfd4d8' : '#9aa1a5';
      ctx.beginPath();
      ctx.moveTo(beamX - 2, sy - 4);
      ctx.lineTo(beamX - 10, sy + 2);
      ctx.lineTo(beamX - 6, sy + 6);
      ctx.lineTo(beamX - 2, sy + 3);
      ctx.closePath();
      ctx.fill();
    }

    // Active blade indicator tint bar on top
    ctx.fillStyle = isDown ? '#f5b83d' : 'rgba(255,255,255,0.2)';
    ctx.fillRect(beamX - 1, -halfW + 3, 2, bladeWidth - 6);
  }

  private drawLandmarks(ctx: CanvasRenderingContext2D): void {
    // Rect landmarks
    for (const r of RECT_OBSTACLES) {
      if (r.kind === 'barn') {
        // Classic gable red barn roof
        ctx.fillStyle = '#9e3328';
        ctx.strokeStyle = '#4e1610';
        ctx.lineWidth = 3;
        ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.strokeRect(r.x, r.y, r.w, r.h);

        ctx.fillStyle = '#b63f32';
        ctx.fillRect(r.x + 3, r.y + 3, r.w - 6, r.h * 0.5 - 3);

        // White ridge beam & trim
        ctx.fillStyle = '#f1ebe0';
        ctx.fillRect(r.x, r.y + r.h * 0.5 - 2.5, r.w, 5);
        ctx.strokeStyle = '#f1ebe0';
        ctx.lineWidth = 2;
        ctx.strokeRect(r.x + 4, r.y + 4, r.w - 8, r.h - 8);
      } else if (r.kind === 'shed') {
        ctx.fillStyle = '#687378';
        ctx.strokeStyle = '#333b3f';
        ctx.lineWidth = 2.5;
        ctx.fillRect(r.x, r.y, r.w, r.h);
        ctx.strokeRect(r.x, r.y, r.w, r.h);
        // Corrugated steel roof ribs
        ctx.fillStyle = 'rgba(255,255,255,0.12)';
        for (let sx = r.x + 6; sx < r.x + r.w - 4; sx += 10) {
          ctx.fillRect(sx, r.y + 3, 4, r.h - 6);
        }
      } else {
        // Water trough
        ctx.fillStyle = '#8b959a';
        this.roundRect(ctx, r.x, r.y, r.w, r.h, 5);
        ctx.fill();
        ctx.fillStyle = '#3f84a8';
        this.roundRect(ctx, r.x + 5, r.y + 5, r.w - 10, r.h - 10, 3);
        ctx.fill();
        // Gentle water glint
        const glintX = r.x + 18 + Math.sin(this.trackTick * 2.2 + r.x) * 8;
        ctx.fillStyle = 'rgba(220, 245, 255, 0.35)';
        ctx.fillRect(glintX, r.y + 9, 28, 3);
      }
    }

    // Circle landmarks
    for (const c of CIRCLE_OBSTACLES) {
      if (c.kind === 'silo') {
        const grad = ctx.createRadialGradient(c.x - c.r * 0.3, c.y - c.r * 0.3, 4, c.x, c.y, c.r);
        grad.addColorStop(0, '#eef1f2');
        grad.addColorStop(0.65, '#aab4b8');
        grad.addColorStop(1, '#5d676b');
        ctx.fillStyle = grad;
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#474f52';
        ctx.lineWidth = 2;
        ctx.stroke();
        // Cap knob
        ctx.fillStyle = '#7b8488';
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.r * 0.22, 0, Math.PI * 2);
        ctx.fill();
      } else if (c.kind === 'bale') {
        ctx.fillStyle = '#c8a653';
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.r, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = '#997a32';
        ctx.lineWidth = 2;
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.r * 0.62, 0, Math.PI * 2);
        ctx.stroke();
        ctx.beginPath();
        ctx.arc(c.x, c.y, c.r * 0.3, 0, Math.PI * 2);
        ctx.stroke();
      } else {
        // Windbreak tree with subtle canopy sway
        const swayX = Math.sin(this.trackTick * 1.1 + (c.variant || 0) * 1.7 + c.x * 0.01) * 1.6;
        const swayY = Math.cos(this.trackTick * 0.9 + c.y * 0.01) * 1.2;
        const baseColors = ['#3b5e29', '#456b2e', '#325224'];
        const topColors = ['#547c37', '#618a3f', '#4b7333'];
        const v = (c.variant || 0) % 3;

        ctx.fillStyle = baseColors[v];
        ctx.beginPath();
        ctx.arc(c.x + swayX * 0.5, c.y + swayY * 0.5, c.r * 1.12, 0, Math.PI * 2);
        ctx.fill();

        ctx.fillStyle = topColors[v];
        ctx.beginPath();
        ctx.arc(c.x - 4 + swayX, c.y - 5 + swayY, c.r * 0.78, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  }

  private drawNameplate(
    ctx: CanvasRenderingContext2D,
    p: RenderedPlayer,
    isLocal: boolean,
    isLeader: boolean
  ): void {
    const label = isLeader ? `${p.name} ★` : p.name;
    ctx.save();
    ctx.font = '600 12px "DM Sans", sans-serif';
    const textW = ctx.measureText(label).width;
    const padX = 7;
    const boxW = textW + padX * 2 + 10;
    const boxH = 20;
    const bx = p.renderX - boxW * 0.5;
    const by = p.renderY - VEHICLE_SPECS[p.vehicleType].radius - 26;

    ctx.fillStyle = isLocal ? 'rgba(20, 26, 17, 0.85)' : 'rgba(20, 24, 18, 0.72)';
    this.roundRect(ctx, bx, by, boxW, boxH, 5);
    ctx.fill();

    // Paint swatch dot
    ctx.fillStyle = p.color;
    ctx.beginPath();
    ctx.arc(bx + 8, by + boxH * 0.5, 3.5, 0, Math.PI * 2);
    ctx.fill();

    ctx.fillStyle = '#f4f1e6';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, bx + 16, by + boxH * 0.5 + 0.5);
    ctx.restore();
  }

  private drawOffscreenIndicators(
    ctx: CanvasRenderingContext2D,
    viewW: number,
    viewH: number,
    players: Map<string, RenderedPlayer>,
    localPlayerId: string | null
  ): void {
    const margin = 38;
    for (const p of players.values()) {
      if (p.id === localPlayerId) continue;
      const sx = (p.renderX - this.camX) * this.camZoom + viewW * 0.5;
      const sy = (p.renderY - this.camY) * this.camZoom + viewH * 0.5;
      if (sx >= 24 && sx <= viewW - 24 && sy >= 24 && sy <= viewH - 24) continue;

      const ang = Math.atan2(sy - viewH * 0.5, sx - viewW * 0.5);
      const ex = clamp(sx, margin, viewW - margin);
      const ey = clamp(sy, margin + 40, viewH - margin);
      const distM = Math.round(Math.hypot(p.renderX - this.camX, p.renderY - this.camY) / 10);

      ctx.save();
      ctx.translate(ex, ey);
      ctx.rotate(ang);
      ctx.fillStyle = p.color;
      ctx.strokeStyle = '#181c14';
      ctx.lineWidth = 2;
      ctx.beginPath();
      ctx.moveTo(10, 0);
      ctx.lineTo(-7, -7);
      ctx.lineTo(-4, 0);
      ctx.lineTo(-7, 7);
      ctx.closePath();
      ctx.fill();
      ctx.stroke();
      ctx.restore();

      ctx.save();
      ctx.font = '600 10px "JetBrains Mono", monospace';
      ctx.fillStyle = 'rgba(20, 24, 18, 0.8)';
      const txt = `${distM}m`;
      const tw = ctx.measureText(txt).width;
      ctx.fillRect(ex - tw * 0.5 - 3, ey + 11, tw + 6, 13);
      ctx.fillStyle = '#f5f2e8';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(txt, ex, ey + 17.5);
      ctx.restore();
    }
  }

  private drawMinimap(
    ctx: CanvasRenderingContext2D,
    viewW: number,
    viewH: number,
    players: Map<string, RenderedPlayer>,
    localPlayerId: string | null
  ): void {
    const mapW = viewW < 700 ? 116 : 168;
    const mapH = Math.round((mapW * WORLD_HEIGHT) / WORLD_WIDTH);
    const x = 14;
    const y = viewH - mapH - 14;
    const scaleX = mapW / WORLD_WIDTH;
    const scaleY = mapH / WORLD_HEIGHT;

    ctx.save();
    ctx.fillStyle = 'rgba(22, 26, 18, 0.82)';
    ctx.strokeStyle = 'rgba(245, 240, 224, 0.2)';
    ctx.lineWidth = 1;
    this.roundRect(ctx, x - 3, y - 3, mapW + 6, mapH + 6, 8);
    ctx.fill();
    ctx.stroke();

    // Draw scaled live field & soil
    ctx.drawImage(this.staticCanvas, x, y, mapW, mapH);
    ctx.drawImage(this.soilCanvas, x, y, mapW, mapH);

    // Camera frame outline
    const frameW = (viewW / this.camZoom) * scaleX;
    const frameH = (viewH / this.camZoom) * scaleY;
    const frameX = x + (this.camX - viewW / (2 * this.camZoom)) * scaleX;
    const frameY = y + (this.camY - viewH / (2 * this.camZoom)) * scaleY;
    ctx.strokeStyle = 'rgba(255, 250, 235, 0.5)';
    ctx.lineWidth = 1;
    ctx.strokeRect(
      clamp(frameX, x, x + mapW),
      clamp(frameY, y, y + mapH),
      Math.min(frameW, mapW),
      Math.min(frameH, mapH)
    );

    // Player blips
    for (const p of players.values()) {
      const px = x + p.renderX * scaleX;
      const py = y + p.renderY * scaleY;
      ctx.fillStyle = p.color;
      ctx.strokeStyle = p.id === localPlayerId ? '#ffffff' : '#181c14';
      ctx.lineWidth = p.id === localPlayerId ? 2 : 1;
      ctx.beginPath();
      ctx.arc(px, py, p.id === localPlayerId ? 4.2 : 3.2, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }

    ctx.restore();
  }

  private roundRect(
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
  ): void {
    const rad = Math.min(r, w * 0.5, h * 0.5);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
  }
}
