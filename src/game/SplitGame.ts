/**
 * Ninja kesme / bölme oyunu (Mod 2).
 * Bir sayıya kesme hareketi yap → ikiye bölünür.
 * 20 → 10+10, 5 → 2+3, 2 → 1+1.
 * 1 olanlar sağdaki toplama bölgesine kayar; kalanlar ortada, aralıklı durur.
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
  /** done = toplanan 1'ler + yoldaki 1'ler; total = başlangıç sayısı */
  onProgress?: (done: number, total: number) => void;
}

interface Piece {
  id: number;
  block: GameCharacter;
  grabR: number;
  /** 1 oldu ve sağa toplanıyor / toplandı */
  collected: boolean;
  collecting: boolean;
  homeX: number;
  homeY: number;
}

const MIN_GRAB_R = 52;
const STROKE_CUT_AT = 8;
/** sol oyun rayı için güvenli kenar */
const RAIL_W = 84;
/** sağdaki 1'ler toplama şeridi */
const COLLECT_W = 96;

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

  private get safeLeft(): number {
    return RAIL_W;
  }

  private get safeRight(): number {
    return this.viewW - COLLECT_W * 0.55;
  }

  private get safeTop(): number {
    return 168;
  }

  private get safeBottom(): number {
    return this.viewH - 100;
  }

  /** aktif (1 olmayan) parçaların oyun alanı */
  private playRect() {
    const left = this.safeLeft + 12;
    const right = this.safeRight - 12;
    const top = this.safeTop;
    const bottom = this.safeBottom;
    return {
      x: left,
      y: top,
      w: Math.max(80, right - left),
      h: Math.max(80, bottom - top),
    };
  }

  /** sağdaki 1'ler toplama alanı */
  private collectRect() {
    const w = COLLECT_W;
    const left = this.viewW - w;
    return {
      x: left + 10,
      y: this.safeTop + 28,
      w: w - 20,
      h: Math.max(80, this.safeBottom - this.safeTop - 28),
    };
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
      this.layoutBoard(false);
    }
    this.bindStageEvents();
  }

  private spawnStart(width: number, height: number): void {
    this.pieces = [];
    const x = (this.safeLeft + this.safeRight) / 2;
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

    const crowd = Math.max(0, this.activeCount() - 4) * 0.55;
    return Math.max(11, base - crowd);
  }

  private activeCount(): number {
    return this.pieces.filter((p) => p.block.value > 1).length;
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
      collected: false,
      collecting: false,
      homeX: x,
      homeY: y,
    };
    this.board.addChild(block);
    this.pieces.push(piece);

    if (value === 1) this.scheduleCollect(piece);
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

    for (const p of this.nearPieces(local.x, local.y)) {
      if (p.block.value > 1 && !p.collected) this.armedIds.add(p.id);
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

    if (seg >= 2) {
      this.tryCutSegment(this.lastX, this.lastY, local.x, local.y);
    }

    this.lastX = local.x;
    this.lastY = local.y;
  }

  private onUp(): void {
    this.cutting = false;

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
      if (p.block.value <= 1 || p.collected) continue;
      const d = Math.hypot(p.block.x - px, p.block.y - py);
      if (d <= this.cutReach(p)) out.push(p);
    }
    return out;
  }

  private cutReach(p: Piece): number {
    return Math.max(p.grabR, MIN_GRAB_R) + 48;
  }

  private pickPiece(px: number, py: number): Piece | null {
    let best: Piece | null = null;
    let bestDist = Infinity;
    for (const p of this.pieces) {
      if (p.collected) continue;
      const d = Math.hypot(p.block.x - px, p.block.y - py);
      if (d < this.cutReach(p) && d < bestDist) {
        best = p;
        bestDist = d;
      }
    }
    return best;
  }

  private tryCutSegment(x1: number, y1: number, x2: number, y2: number): void {
    const candidates = [...this.pieces];
    for (const p of candidates) {
      if (this.cutThisStroke.has(p.id)) continue;
      if (p.block.value <= 1 || p.collected) continue;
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

    let angle = Math.atan2(cutDy, cutDx) + Math.PI / 2;
    if (!Number.isFinite(angle)) angle = Math.PI / 2;
    const gap = Math.max(72, piece.grabR * 1.45);
    const rect = this.playRect();
    const ax = clamp(x + Math.cos(angle) * gap, rect.x, rect.x + rect.w);
    const ay = clamp(y + Math.sin(angle) * gap, rect.y, rect.y + rect.h);
    const bx = clamp(x - Math.cos(angle) * gap, rect.x, rect.x + rect.w);
    const by = clamp(y - Math.sin(angle) * gap, rect.y, rect.y + rect.h);

    const pa = this.addPiece(a, ax, ay, this.viewW);
    const pb = this.addPiece(b, bx, by, this.viewW);
    this.cutThisStroke.add(pa.id);
    this.cutThisStroke.add(pb.id);
    pa.block.scale.set(0.35);
    pb.block.scale.set(0.35);
    this.animateBirth(pa.block);
    this.animateBirth(pb.block);

    this.layoutBoard(true);
    this.emitProgress();

    if (this.pieces.length > 0 && this.pieces.every((p) => p.block.value === 1)) {
      this.won = true;
      for (const p of this.pieces) {
        p.collecting = false;
        p.block.celebrate();
      }
      this.confetti(this.viewW, this.viewH);
      sfx.play("win");
      this.onWin?.();
    }
  }

  /** 1 olan parça kısa bir an sonra sağa kayıp toplanır */
  private scheduleCollect(piece: Piece): void {
    if (piece.collecting || piece.collected || this.won) return;
    piece.collecting = true;
    const delay = 420 + Math.random() * 220;
    window.setTimeout(() => {
      if (this.won) return;
      if (!this.pieces.some((p) => p.id === piece.id)) return;
      this.collectPiece(piece);
    }, delay);
  }

  private collectPiece(piece: Piece): void {
    piece.collected = true;
    piece.collecting = false;
    sfx.play("drop");
    this.layoutBoard(true);
    this.emitProgress();
  }

  /**
   * Aktif parçalar orta alana, 1'ler sağ şeride yerleşir.
   * Her parçaya yeterli hücre payı verilir — üst üste binmesin.
   */
  private layoutBoard(animated: boolean): void {
    const active = this.pieces.filter((p) => p.block.value > 1);
    const done = this.pieces.filter((p) => p.block.value === 1 || p.collected);

    // —— aktif parçalar: orta alan, ızgara ——
    const rect = this.playRect();
    const n = active.length;
    if (n > 0) {
      const maxR = Math.max(36, ...active.map((p) => p.grabR));
      const gapX = maxR * 1.55;
      const gapY = maxR * 1.45;
      const cols = Math.max(1, Math.min(n, Math.floor(rect.w / gapX) || 1));
      const rows = Math.ceil(n / cols);
      const cellW = rect.w / cols;
      const cellH = Math.min(rect.h / rows, gapY * 1.15);
      const offsetY = (rect.h - cellH * rows) / 2;

      active.forEach((p, i) => {
        const col = i % cols;
        const row = Math.floor(i / cols);
        const tx = rect.x + cellW * (col + 0.5);
        const ty = rect.y + offsetY + cellH * (row + 0.5);
        this.place(p, tx, ty, animated);
      });
    }

    // —— 1'ler: sağ şerit ——
    this.layoutCollected(done, animated);

    if (!animated) {
      this.settleOverlap();
    } else {
      requestAnimationFrame(() => this.settleOverlap());
    }
  }

  private layoutCollected(list: Piece[], animated: boolean): void {
    if (list.length === 0) return;
    const rect = this.collectRect();
    const n = list.length;
    // net aralıklı ızgara: 2 sütun (çoksa 3)
    const cols = n <= 12 ? 2 : 3;
    const rows = Math.ceil(n / cols);
    const cellW = rect.w / cols;
    const cellH = Math.min(rect.h / Math.max(rows, 1), 46);
    // karakter hücreye sığsın, üst üste binmesin
    const maxGrab = Math.max(28, ...list.map((p) => p.grabR));
    const scale = Math.min(1, (Math.min(cellW, cellH) * 0.78) / maxGrab);

    list.forEach((p, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const tx = rect.x + cellW * (col + 0.5);
      const ty = rect.y + cellH * (row + 0.5);
      const apply = () => {
        p.block.scale.set(scale);
        p.homeX = tx;
        p.homeY = ty;
      };
      if (animated) this.animateTo(p, tx, ty, apply);
      else {
        p.block.x = tx;
        p.block.setBaseY(ty);
        apply();
      }
    });
  }

  private place(piece: Piece, tx: number, ty: number, animated: boolean): void {
    piece.homeX = tx;
    piece.homeY = ty;
    if (animated) this.animateTo(piece, tx, ty);
    else {
      piece.block.x = tx;
      piece.block.setBaseY(ty);
    }
  }

  private animateTo(piece: Piece, tx: number, ty: number, onDone?: () => void): void {
    const sx = piece.block.x;
    const sy = piece.block.y;
    const start = performance.now();
    const dur = 360;
    const tick = () => {
      if (!this.pieces.some((p) => p.id === piece.id)) return;
      const t = Math.min(1, (performance.now() - start) / dur);
      const e = 1 - Math.pow(1 - t, 2);
      piece.block.x = sx + (tx - sx) * e;
      piece.block.setBaseY(sy + (ty - sy) * e);
      if (t < 1) requestAnimationFrame(tick);
      else onDone?.();
    };
    requestAnimationFrame(tick);
  }

  private settleOverlap(): void {
    // sadece aktif parçalar; toplanan 1'ler kendi hücrelerinde kalsın
    const active = this.pieces.filter((p) => p.block.value > 1);
    const width = this.viewW;
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 0; i < active.length; i++) {
        for (let j = i + 1; j < active.length; j++) {
          const a = active[i];
          const b = active[j];
          const dx = a.block.x - b.block.x;
          const dy = a.block.y - b.block.y;
          const d = Math.hypot(dx, dy) || 0.01;
          // net mesafe: kenar kenara en az ~12px boşluk
          const need = (a.grabR + b.grabR) * 0.95 + 10;
          if (d < need) {
            const push = (need - d) * 0.5;
            const ux = dx / d;
            const uy = dy / d;
            const rect = this.playRect();
            a.block.x = clamp(a.block.x + ux * push, rect.x, rect.x + rect.w);
            a.block.setBaseY(clamp(a.block.y + uy * push, rect.y, rect.y + rect.h));
            b.block.x = clamp(b.block.x - ux * push, rect.x, rect.x + rect.w);
            b.block.setBaseY(clamp(b.block.y - uy * push, rect.y, rect.y + rect.h));
          }
        }
      }
    }
    void width;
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
    const done = this.pieces.filter((p) => p.block.value === 1).length;
    this.onProgress?.(done, this.startNumber);
  }

  update(deltaMS: number, width: number, height: number): void {
    this.bg.update(deltaMS, width);
    for (const p of this.pieces) {
      if (p.collecting) continue;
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
