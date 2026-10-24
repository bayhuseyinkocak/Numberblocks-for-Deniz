/**
 * Ninja kesme / bölme oyunu (Mod 2).
 * Bir sayıya kesme hareketi yap → ikiye bölünür.
 * 20 → 10+10, 5 → 2+3, 2 → 1+1. Hepsi 1 olunca zafer.
 */
import {
  Container,
  Graphics,
  Rectangle,
  FederatedPointerEvent,
} from "pixi.js";
import { createCharacter, type GameCharacter } from "../characters/CharacterFactory";
import { Background } from "../scenes/Background";
import { sfx } from "../audio/Sfx";

export interface SplitGameOptions {
  startNumber: number;
  onWin?: () => void;
  onProgress?: (ones: number, total: number) => void;
}

interface Piece {
  id: number;
  block: GameCharacter;
  grabbing: boolean;
  grabR: number;
}

const MIN_SEGMENT = 8;
const MIN_GRAB_R = 48;

/** n'yi ikiye böler: 20→10+10, 5→2+3 */
export function splitNumber(n: number): [number, number] {
  const a = Math.floor(n / 2);
  return [a, n - a];
}

export class SplitGame extends Container {
  private readonly startNumber: number;
  private readonly onWin?: () => void;
  private readonly onProgress?: (ones: number, total: number) => void;

  private bg: Background;
  private board: Container;
  private fxLayer: Container;
  private trail: Graphics;
  private pieces: Piece[] = [];
  private nextId = 1;
  private won = false;
  private time = 0;
  private viewW = 800;
  private viewH = 600;

  private cutting = false;
  private lastX = 0;
  private lastY = 0;
  private strokeLen = 0;
  private trailPoints: Array<{ x: number; y: number; t: number }> = [];
  private cutThisStroke = new Set<number>();

  constructor(opts: SplitGameOptions) {
    super();
    this.startNumber = Math.max(2, Math.floor(opts.startNumber));
    this.onWin = opts.onWin;
    this.onProgress = opts.onProgress;

    this.bg = new Background(0, 0);
    this.board = new Container();
    this.fxLayer = new Container();
    this.trail = new Graphics();
    this.board.eventMode = "passive";
    this.fxLayer.eventMode = "none";
    this.trail.eventMode = "none";
    this.addChild(this.bg, this.board, this.fxLayer, this.trail);

    this.eventMode = "static";
    this.hitArea = null;
  }

  layout(width: number, height: number): void {
    this.viewW = width;
    this.viewH = height;
    this.removeChild(this.bg);
    this.bg = new Background(width, height);
    this.addChildAt(this.bg, 0);
    this.hitArea = new Rectangle(0, 0, width, height);

    if (this.pieces.length === 0) {
      this.spawnStart(width, height);
    } else {
      for (const p of this.pieces) {
        const x = clamp(p.block.x, 48, width - 48);
        const y = clamp(p.block.y, 120, height - 100);
        p.block.setBaseY(y);
        p.block.x = x;
      }
    }
    this.bindStageEvents(width, height);
  }

  private spawnStart(width: number, height: number): void {
    this.pieces = [];
    const x = width / 2;
    const y = height * 0.52;
    this.addPiece(this.startNumber, x, y, width);
    this.emitProgress();
  }

  private pickUnit(width: number, value: number): number {
    if (value >= 100) return width < 500 ? 12 : 16;
    if (value >= 50) return width < 500 ? 13 : 18;
    if (value >= 20) return width < 500 ? 15 : 20;
    if (value >= 10) return width < 500 ? 17 : 22;
    return width < 500 ? 20 : 26;
  }

  private addPiece(value: number, x: number, y: number, width: number): Piece {
    const unit = this.pickUnit(width, value);
    const block = createCharacter(value, {
      unit,
      mood: value === 1 ? "excited" : "happy",
      idle: true,
    });
    block.eventMode = "none";
    block.cursor = "default";
    const bounds = block.getBounds();
    block.pivot.set(bounds.width / 2, bounds.height / 2);
    block.x = x;
    block.setBaseY(y);
    const grabR =
      "grabRadius" in block && block.grabRadius > 0
        ? block.grabRadius
        : Math.max(bounds.width, bounds.height) * 0.5;
    block.hitArea = new Rectangle(-grabR, -grabR, grabR * 2, grabR * 2);

    const piece: Piece = {
      id: this.nextId++,
      block,
      grabbing: false,
      grabR: Math.max(grabR, MIN_GRAB_R * 0.55),
    };
    this.board.addChild(block);
    this.pieces.push(piece);
    return piece;
  }

  private bindStageEvents(width: number, height: number): void {
    this.removeAllListeners();
    this.on("pointerdown", (e: FederatedPointerEvent) => this.onDown(e));
    this.on("pointermove", (e: FederatedPointerEvent) => this.onMove(e));
    this.on("pointerup", () => this.onUp());
    this.on("pointerupoutside", () => this.onUp());
    this.on("pointerleave", () => this.onUp());
    void width;
    void height;
  }

  private onDown(e: FederatedPointerEvent): void {
    if (this.won) return;
    sfx.unlock();
    const local = e.getLocalPosition(this);
    this.cutting = true;
    this.lastX = local.x;
    this.lastY = local.y;
    this.strokeLen = 0;
    this.cutThisStroke.clear();
    this.trailPoints = [{ x: local.x, y: local.y, t: performance.now() }];
    e.stopPropagation();
  }

  private onMove(e: FederatedPointerEvent): void {
    if (!this.cutting || this.won) return;
    const local = e.getLocalPosition(this);
    const dx = local.x - this.lastX;
    const dy = local.y - this.lastY;
    const seg = Math.hypot(dx, dy);
    if (seg < 1) return;

    this.strokeLen += seg;
    this.trailPoints.push({ x: local.x, y: local.y, t: performance.now() });
    if (this.trailPoints.length > 24) this.trailPoints.shift();
    this.drawTrail();

    if (seg >= MIN_SEGMENT) {
      this.tryCutSegment(this.lastX, this.lastY, local.x, local.y);
    }

    this.lastX = local.x;
    this.lastY = local.y;
  }

  private onUp(): void {
    this.cutting = false;
    // kısa vuruşta ipucu: 1 olmayan parçaya dokunduysa salla
    if (this.strokeLen < 18 && this.trailPoints.length > 0) {
      const p = this.trailPoints[0];
      const hit = this.pickPiece(p.x, p.y);
      if (hit && hit.block.value > 1) {
        this.nudge(hit);
        hintShake(hit.block);
      }
    }
    const start = performance.now();
    const fade = () => {
      const t = (performance.now() - start) / 220;
      if (t >= 1) {
        this.trail.clear();
        this.trailPoints = [];
        return;
      }
      this.trail.alpha = 1 - t;
      requestAnimationFrame(fade);
    };
    requestAnimationFrame(fade);
  }

  private drawTrail(): void {
    const pts = this.trailPoints;
    if (pts.length < 2) return;
    this.trail.alpha = 1;
    this.trail.clear();
    this.trail.moveTo(pts[0].x, pts[0].y);
    for (let i = 1; i < pts.length; i++) {
      this.trail.lineTo(pts[i].x, pts[i].y);
    }
    this.trail.stroke({ width: 7, color: 0xffffff, alpha: 0.9 });
    this.trail.stroke({ width: 14, color: 0x9fd8ff, alpha: 0.35 });
  }

  private pickPiece(px: number, py: number): Piece | null {
    let best: Piece | null = null;
    let bestDist = Infinity;
    for (const p of this.pieces) {
      const d = Math.hypot(p.block.x - px, p.block.y - py);
      const reach = Math.max(p.grabR, MIN_GRAB_R) + 20;
      if (d < reach && d < bestDist) {
        best = p;
        bestDist = d;
      }
    }
    return best;
  }

  /** Kesme çizgisi parçaya değerse böl */
  private tryCutSegment(x1: number, y1: number, x2: number, y2: number): void {
    // snapshot: bu stroke'da yeni doğan parçalar kesilmesin
    const candidates = [...this.pieces];
    for (const p of candidates) {
      if (this.cutThisStroke.has(p.id)) continue;
      const reach = Math.max(p.grabR, MIN_GRAB_R) * 0.92;
      const d = distToSegment(p.block.x, p.block.y, x1, y1, x2, y2);
      if (d <= reach) {
        this.cutThisStroke.add(p.id);
        this.cutPiece(p, x2 - x1, y2 - y1);
      }
    }
  }

  private cutPiece(piece: Piece, cutDx: number, cutDy: number): void {
    const value = piece.block.value;
    if (value <= 1) {
      // 1 bölünemez
      sfx.play("deny");
      hintShake(piece.block);
      this.burst(piece.block.x, piece.block.y, 6, 0xff6b8a);
      return;
    }

    const [a, b] = splitNumber(value);
    const x = piece.block.x;
    const y = piece.block.y;

    this.burst(x, y, 18, value >= 10 ? 0xffe566 : 0x9fd8ff);
    sfx.play("slice");

    this.board.removeChild(piece.block);
    piece.block.destroy({ children: true });
    this.pieces = this.pieces.filter((p) => p.id !== piece.id);

    // kesme yönüne dik yerleşim — karakterler uzun olabilir, yeterli ara ver
    const angle = Math.atan2(cutDy, cutDx) + Math.PI / 2;
    const gap = Math.max(78, piece.grabR * 1.55);
    const ax = clamp(x + Math.cos(angle) * gap, 48, this.viewW - 48);
    const ay = clamp(y + Math.sin(angle) * gap, 170, this.viewH - 110);
    const bx = clamp(x - Math.cos(angle) * gap, 48, this.viewW - 48);
    const by = clamp(y - Math.sin(angle) * gap, 170, this.viewH - 110);

    const pa = this.addPiece(a, ax, ay, this.viewW);
    const pb = this.addPiece(b, bx, by, this.viewW);
    // aynı hamlede yeni doğan parçalar tekrar kesilmesin
    this.cutThisStroke.add(pa.id);
    this.cutThisStroke.add(pb.id);
    pa.block.scale.set(0.35);
    pb.block.scale.set(0.35);
    this.animateBirth(pa.block);
    this.animateBirth(pb.block);

    this.settleOverlap(this.viewW, this.viewH);
    this.emitProgress();

    if (this.pieces.every((p) => p.block.value === 1)) {
      this.won = true;
      for (const p of this.pieces) p.block.celebrate();
      this.confetti(this.viewW, this.viewH);
      sfx.play("win");
      this.onWin?.();
    }
  }

  private nudge(piece: Piece): void {
    void piece;
    sfx.play("deny");
  }

  private settleOverlap(width: number, height: number): void {
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 0; i < this.pieces.length; i++) {
        for (let j = i + 1; j < this.pieces.length; j++) {
          const a = this.pieces[i];
          const b = this.pieces[j];
          const dx = a.block.x - b.block.x;
          const dy = a.block.y - b.block.y;
          const d = Math.hypot(dx, dy) || 0.01;
          const need = (a.grabR + b.grabR) * 0.9;
          if (d < need) {
            const push = (need - d) * 0.5;
            const ux = dx / d;
            const uy = dy / d;
            a.block.x = clamp(a.block.x + ux * push, 36, width - 36);
            a.block.setBaseY(clamp(a.block.y + uy * push, 170, height - 90));
            b.block.x = clamp(b.block.x - ux * push, 36, width - 36);
            b.block.setBaseY(clamp(b.block.y - uy * push, 170, height - 90));
          }
        }
      }
    }
  }

  private animateBirth(block: GameCharacter): void {
    const start = performance.now();
    const dur = 360;
    const baseY = block.y;
    const tick = () => {
      const t = Math.min(1, (performance.now() - start) / dur);
      const s = 0.35 + 0.8 * (1 - Math.pow(1 - t, 3)) + Math.sin(t * Math.PI) * 0.16;
      block.scale.set(s);
      block.y = baseY + Math.sin(t * Math.PI) * -16;
      if (t < 1) requestAnimationFrame(tick);
      else {
        block.scale.set(1);
        block.y = baseY;
      }
    };
    requestAnimationFrame(tick);
  }

  private confetti(width: number, height: number): void {
    const colors = [0xff6b8a, 0xffe566, 0x6bcbff, 0xc792ea, 0x2ecc71, 0xffffff, 0xff9f43];
    for (let i = 0; i < 48; i++) {
      const g = new Graphics();
      const w = 6 + (i % 5) * 3;
      const h = 10 + (i % 4) * 4;
      g.roundRect(-w / 2, -h / 2, w, h, 2);
      g.fill(colors[i % colors.length]);
      g.x = Math.random() * width;
      g.y = -20 - Math.random() * height * 0.5;
      g.rotation = Math.random() * Math.PI;
      this.fxLayer.addChild(g);

      const vy = 2.2 + Math.random() * 2.8;
      const drift = (Math.random() - 0.5) * 1.6;
      const spin = (Math.random() - 0.5) * 0.12;
      const start = performance.now();
      const life = 2200 + Math.random() * 1200;

      const step = () => {
        const t = (performance.now() - start) / life;
        if (t >= 1 || g.y > height + 40) {
          this.fxLayer.removeChild(g);
          g.destroy();
          return;
        }
        g.y += vy;
        g.x += Math.sin((start + performance.now()) / 300 + i) * 0.8 + drift;
        g.rotation += spin;
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
  }

  private burst(x: number, y: number, count = 16, color = 0xffe566): void {
    const colors = [color, 0xffffff, 0x6bcbff, 0xff6b8a];
    for (let i = 0; i < count; i++) {
      const g = new Graphics();
      const r = 3 + (i % 4);
      g.circle(0, 0, r);
      g.fill(colors[i % colors.length]);
      g.x = x;
      g.y = y;
      this.fxLayer.addChild(g);

      const angle = (i / count) * Math.PI * 2 + Math.random() * 0.4;
      const speed = 2.2 + Math.random() * 3.2;
      const vx = Math.cos(angle) * speed;
      const vy = Math.sin(angle) * speed - 1.2;
      const start = performance.now();
      const life = 550 + Math.random() * 250;

      const step = () => {
        const t = (performance.now() - start) / life;
        if (t >= 1) {
          this.fxLayer.removeChild(g);
          g.destroy();
          return;
        }
        g.x += vx;
        g.y += vy + t * 2.2;
        g.alpha = 1 - t;
        g.scale.set(1 - t * 0.5);
        requestAnimationFrame(step);
      };
      requestAnimationFrame(step);
    }
  }

  private emitProgress(): void {
    const ones = this.pieces.filter((p) => p.block.value === 1).length;
    this.onProgress?.(ones, this.pieces.length);
  }

  update(deltaMS: number, width: number, height: number): void {
    this.time += deltaMS / 1000;
    this.bg.update(deltaMS, width);
    for (const p of this.pieces) {
      p.block.tick(deltaMS);
    }
    void height;
  }

  get pieceCount(): number {
    return this.pieces.length;
  }

  get pieceValues(): number[] {
    return this.pieces.map((p) => p.block.value);
  }

  /** Test/debug: parçaların dünya konumları */
  get piecePositions(): Array<{ id: number; x: number; y: number; value: number }> {
    return this.pieces.map((p) => ({
      id: p.id,
      x: p.block.x,
      y: p.block.y,
      value: p.block.value,
    }));
  }

  reset(width: number, height: number): void {
    this.won = false;
    this.cutting = false;
    this.trail.clear();
    this.trailPoints = [];
    for (const p of this.pieces) {
      this.board.removeChild(p.block);
      p.block.destroy({ children: true });
    }
    this.pieces = [];
    this.fxLayer.removeChildren().forEach((c) => c.destroy());
    this.spawnStart(width, height);
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function distToSegment(
  px: number,
  py: number,
  x1: number,
  y1: number,
  x2: number,
  y2: number,
): number {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  if (len2 === 0) return Math.hypot(px - x1, py - y1);
  let t = ((px - x1) * dx + (py - y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  return Math.hypot(px - (x1 + t * dx), py - (y1 + t * dy));
}

/** Küçük sallama — kesilemeyen / ipucu */
function hintShake(block: GameCharacter): void {
  const start = performance.now();
  const baseX = block.x;
  const tick = () => {
    const t = (performance.now() - start) / 280;
    if (t >= 1) {
      block.x = baseX;
      return;
    }
    block.x = baseX + Math.sin(t * Math.PI * 5) * 8 * (1 - t);
    requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}
