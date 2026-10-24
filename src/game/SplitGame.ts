/**
 * Ninja kesme / bölme oyunu (Mod 2).
 * Bir sayıya kesme hareketi yap → ikiye bölünür.
 * 20 → 10+10, 5 → 2+3, 2 → 1+1.
 * 1 olanlar bir süre sonra kaybolur; kalanlar ortaya toplanır.
 * Hepsi 1 olunca zafer.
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
  /** done = biten 1'ler + ekrandaki 1'ler; total = başlangıç sayısı */
  onProgress?: (done: number, total: number) => void;
}

interface Piece {
  id: number;
  block: GameCharacter;
  grabR: number;
  vanishing: boolean;
}

const MIN_GRAB_R = 52;
/** parmak bunun kadar kayarsa “kesme” sayılır */
const STROKE_CUT_AT = 8;

/** n'yi ikiye böler: 20→10+10, 5→2+3 */
export function splitNumber(n: number): [number, number] {
  const a = Math.floor(n / 2);
  return [a, n - a];
}

export class SplitGame extends Container {
  private readonly startNumber: number;
  private readonly onWin?: () => void;
  private readonly onProgress?: (done: number, total: number) => void;

  private bg: Background;
  private board: Container;
  private fxLayer: Container;
  private trail: Graphics;
  private pieces: Piece[] = [];
  private nextId = 1;
  private won = false;
  private onesDone = 0;
  private viewW = 800;
  private viewH = 600;

  private cutting = false;
  private lastX = 0;
  private lastY = 0;
  private startX = 0;
  private startY = 0;
  private strokeLen = 0;
  private trailPoints: Array<{ x: number; y: number; t: number }> = [];
  private cutThisStroke = new Set<number>();
  private armedIds = new Set<number>();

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

  private get safeTop(): number {
    return 168;
  }

  private get safeBottom(): number {
    return this.viewH - 100;
  }

  private get safeCenterY(): number {
    return (this.safeTop + this.safeBottom) / 2;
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
      this.gatherToCenter(true);
    }
    this.bindStageEvents();
  }

  private spawnStart(width: number, height: number): void {
    this.pieces = [];
    this.onesDone = 0;
    const x = width / 2;
    const y = height * 0.52;
    this.addPiece(this.startNumber, x, y, width);
    this.emitProgress();
  }

  private pickUnit(width: number, value: number): number {
    let base: number;
    if (value >= 100) base = width < 500 ? 11 : 14;
    else if (value >= 50) base = width < 500 ? 12 : 16;
    else if (value >= 20) base = width < 500 ? 14 : 18;
    else if (value >= 10) base = width < 500 ? 16 : 20;
    else base = width < 500 ? 18 : 24;

    // çok parça varsa biraz küçült — ekran dolmasın
    const crowd = Math.max(0, this.pieces.length - 5) * 0.55;
    return Math.max(11, base - crowd);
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
      grabR: Math.max(grabR, MIN_GRAB_R * 0.7),
      vanishing: false,
    };
    this.board.addChild(block);
    this.pieces.push(piece);

    if (value === 1) this.scheduleVanish(piece);
    return piece;
  }

  private bindStageEvents(): void {
    this.removeAllListeners();
    this.on("pointerdown", (e: FederatedPointerEvent) => this.onDown(e));
    this.on("pointermove", (e: FederatedPointerEvent) => this.onMove(e));
    this.on("pointerup", () => this.onUp());
    this.on("pointerupoutside", () => this.onUp());
    this.on("pointerleave", () => this.onUp());
  }

  private onDown(e: FederatedPointerEvent): void {
    if (this.won) return;
    sfx.unlock();
    const local = e.getLocalPosition(this);
    this.cutting = true;
    this.lastX = local.x;
    this.lastY = local.y;
    this.startX = local.x;
    this.startY = local.y;
    this.strokeLen = 0;
    this.cutThisStroke.clear();
    this.armedIds.clear();
    this.trailPoints = [{ x: local.x, y: local.y, t: performance.now() }];

    // parmağın altındaki parçayı “hazırla” — kaydırınca kesilsin
    for (const p of this.nearPieces(local.x, local.y)) {
      if (p.block.value > 1) this.armedIds.add(p.id);
    }
    e.stopPropagation();
  }

  private onMove(e: FederatedPointerEvent): void {
    if (!this.cutting || this.won) return;
    const local = e.getLocalPosition(this);
    const dx = local.x - this.lastX;
    const dy = local.y - this.lastY;
    const seg = Math.hypot(dx, dy);
    if (seg < 0.5) return;

    this.strokeLen += seg;
    this.trailPoints.push({ x: local.x, y: local.y, t: performance.now() });
    if (this.trailPoints.length > 24) this.trailPoints.shift();
    this.drawTrail();

    // parmağın başladığı yerdeki parça: yeterli kayma varsa kes
    if (this.strokeLen >= STROKE_CUT_AT && this.armedIds.size > 0) {
      const dirX = local.x - this.startX;
      const dirY = local.y - this.startY;
      for (const id of this.armedIds) {
        const p = this.pieces.find((pp) => pp.id === id);
        if (p && !this.cutThisStroke.has(id) && p.block.value > 1) {
          this.cutThisStroke.add(id);
          this.cutPiece(p, dirX || dx, dirY || dy);
        }
      }
      this.armedIds.clear();
    }

    // çizgi üstünden geçen parçalar
    if (seg >= 2) {
      this.tryCutSegment(this.lastX, this.lastY, local.x, local.y);
    }

    this.lastX = local.x;
    this.lastY = local.y;
  }

  private onUp(): void {
    this.cutting = false;

    // hâlâ kesilmemiş “hazır” parçalar varsa ve kaydırma yeterliyse kes
    if (this.strokeLen >= STROKE_CUT_AT && this.armedIds.size > 0) {
      const dirX = this.lastX - this.startX;
      const dirY = this.lastY - this.startY;
      for (const id of this.armedIds) {
        const p = this.pieces.find((pp) => pp.id === id);
        if (p && !this.cutThisStroke.has(id) && p.block.value > 1) {
          this.cutThisStroke.add(id);
          this.cutPiece(p, dirX || 1, dirY || 0);
        }
      }
    }

    // kaydırma çok kısaysa ipucu
    if (this.strokeLen < STROKE_CUT_AT && this.trailPoints.length > 0) {
      const p = this.trailPoints[0];
      const hit = this.pickPiece(p.x, p.y);
      if (hit && hit.block.value > 1) {
        sfx.play("deny");
        hintShake(hit.block);
      }
    }
    this.armedIds.clear();

    const start = performance.now();
    const fade = () => {
      const t = (performance.now() - start) / 200;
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
    this.trail.stroke({ width: 8, color: 0xffffff, alpha: 0.92 });
    this.trail.stroke({ width: 18, color: 0x9fd8ff, alpha: 0.32 });
  }

  private nearPieces(px: number, py: number): Piece[] {
    const out: Piece[] = [];
    for (const p of this.pieces) {
      const d = Math.hypot(p.block.x - px, p.block.y - py);
      if (d <= this.cutReach(p)) out.push(p);
    }
    return out;
  }

  private cutReach(p: Piece): number {
    // çocuk parmağı için cömert isabet alanı
    return Math.max(p.grabR, MIN_GRAB_R) + 48;
  }

  private pickPiece(px: number, py: number): Piece | null {
    let best: Piece | null = null;
    let bestDist = Infinity;
    for (const p of this.pieces) {
      const d = Math.hypot(p.block.x - px, p.block.y - py);
      if (d < this.cutReach(p) && d < bestDist) {
        best = p;
        bestDist = d;
      }
    }
    return best;
  }

  /** Kesme çizgisi parçaya değerse böl */
  private tryCutSegment(x1: number, y1: number, x2: number, y2: number): void {
    const candidates = [...this.pieces];
    for (const p of candidates) {
      if (this.cutThisStroke.has(p.id)) continue;
      const d = distToSegment(p.block.x, p.block.y, x1, y1, x2, y2);
      if (d <= this.cutReach(p)) {
        this.cutThisStroke.add(p.id);
        this.cutPiece(p, x2 - x1, y2 - y1);
      }
    }
  }

  private cutPiece(piece: Piece, cutDx: number, cutDy: number): void {
    const value = piece.block.value;
    if (value <= 1) {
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

    // kesme yönüne dik yerleşim
    let angle = Math.atan2(cutDy, cutDx) + Math.PI / 2;
    if (!Number.isFinite(angle)) angle = Math.PI / 2;
    const gap = Math.max(72, piece.grabR * 1.45);
    const minX = 44;
    const maxX = this.viewW - 44;
    const ax = clamp(x + Math.cos(angle) * gap, minX, maxX);
    const ay = clamp(y + Math.sin(angle) * gap, this.safeTop, this.safeBottom);
    const bx = clamp(x - Math.cos(angle) * gap, minX, maxX);
    const by = clamp(y - Math.sin(angle) * gap, this.safeTop, this.safeBottom);

    const pa = this.addPiece(a, ax, ay, this.viewW);
    const pb = this.addPiece(b, bx, by, this.viewW);
    // aynı hamlede yeni doğanlar tekrar kesilmesin
    this.cutThisStroke.add(pa.id);
    this.cutThisStroke.add(pb.id);
    pa.block.scale.set(0.35);
    pb.block.scale.set(0.35);
    this.animateBirth(pa.block);
    this.animateBirth(pb.block);

    this.settleOverlap();
    this.emitProgress();

    if (this.pieces.length > 0 && this.pieces.every((p) => p.block.value === 1)) {
      this.won = true;
      for (const p of this.pieces) {
        p.vanishing = false;
        p.block.celebrate();
      }
      this.confetti(this.viewW, this.viewH);
      sfx.play("win");
      this.onWin?.();
      return;
    }

    // 1'ler addPiece içinde zaten zamanlanıyor
  }

  /** 1 olan parça kısa bir kutlama sonra kaybolur */
  private scheduleVanish(piece: Piece): void {
    if (piece.vanishing || this.won) return;
    piece.vanishing = true;
    const delay = 520 + Math.random() * 280;
    window.setTimeout(() => {
      if (this.won) return;
      if (!this.pieces.some((p) => p.id === piece.id)) return;
      this.vanishPiece(piece);
    }, delay);
  }

  private vanishPiece(piece: Piece): void {
    const start = performance.now();
    const dur = 360;
    const block = piece.block;
    sfx.play("drop");

    const tick = () => {
      if (!this.pieces.some((p) => p.id === piece.id)) return;
      const t = Math.min(1, (performance.now() - start) / dur);
      block.alpha = 1 - t * t;
      block.scale.set(1 + t * 0.35);
      block.y = block.y - (1 - t) * 1.4;
      if (t < 1) {
        requestAnimationFrame(tick);
        return;
      }
      this.board.removeChild(block);
      block.destroy({ children: true });
      this.pieces = this.pieces.filter((p) => p.id !== piece.id);
      this.onesDone += 1;
      this.emitProgress();
      // yer açıldı → kalanlar ortaya toplansın
      this.gatherToCenter();
    };
    requestAnimationFrame(tick);
  }

  /** Parçaları merkeze doğru yumuşakça çek */
  private gatherToCenter(instant = false): void {
    if (this.pieces.length === 0) return;
    const cx = this.viewW / 2;
    const cy = this.safeCenterY;
    const strength = instant ? 1 : 0.42;

    for (const p of this.pieces) {
      const tx = clamp(p.block.x + (cx - p.block.x) * strength, 44, this.viewW - 44);
      const ty = clamp(p.block.y + (cy - p.block.y) * strength, this.safeTop, this.safeBottom);
      if (instant) {
        p.block.x = tx;
        p.block.setBaseY(ty);
      } else {
        this.animateTo(p, tx, ty);
      }
    }
    if (instant) this.settleOverlap();
    else requestAnimationFrame(() => this.settleOverlap());
  }

  private animateTo(piece: Piece, tx: number, ty: number): void {
    const sx = piece.block.x;
    const sy = piece.block.y;
    const start = performance.now();
    const dur = 340;
    const tick = () => {
      if (!this.pieces.some((p) => p.id === piece.id)) return;
      const t = Math.min(1, (performance.now() - start) / dur);
      const e = 1 - Math.pow(1 - t, 2);
      piece.block.x = sx + (tx - sx) * e;
      piece.block.setBaseY(sy + (ty - sy) * e);
      if (t < 1) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }

  private settleOverlap(): void {
    const width = this.viewW;
    for (let pass = 0; pass < 5; pass++) {
      for (let i = 0; i < this.pieces.length; i++) {
        for (let j = i + 1; j < this.pieces.length; j++) {
          const a = this.pieces[i];
          const b = this.pieces[j];
          const dx = a.block.x - b.block.x;
          const dy = a.block.y - b.block.y;
          const d = Math.hypot(dx, dy) || 0.01;
          const need = (a.grabR + b.grabR) * 0.82;
          if (d < need) {
            const push = (need - d) * 0.52;
            const ux = dx / d;
            const uy = dy / d;
            a.block.x = clamp(a.block.x + ux * push, 40, width - 40);
            a.block.setBaseY(clamp(a.block.y + uy * push, this.safeTop, this.safeBottom));
            b.block.x = clamp(b.block.x - ux * push, 40, width - 40);
            b.block.setBaseY(clamp(b.block.y - uy * push, this.safeTop, this.safeBottom));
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
    const liveOnes = this.pieces.filter((p) => p.block.value === 1).length;
    this.onProgress?.(this.onesDone + liveOnes, this.startNumber);
  }

  update(deltaMS: number, width: number, height: number): void {
    this.bg.update(deltaMS, width);
    for (const p of this.pieces) {
      if (p.vanishing) continue;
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
    this.onesDone = 0;
    this.trail.clear();
    this.trailPoints = [];
    this.armedIds.clear();
    this.cutThisStroke.clear();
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
