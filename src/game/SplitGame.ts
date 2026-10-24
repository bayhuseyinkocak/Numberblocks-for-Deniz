/**
 * Ninja kesme / bölme oyunu (Mod 2).
 * Bir sayıya kesme hareketi yap → ikiye bölünür.
 * 20 → 10+10, 5 → 2+3, 2 → 1+1.
 * 1 olanlar dokununca / kesilince sağdaki toplama şeridine gider.
 * Şeritte 5 birlik → 5, 5+5 → 10 olur (öğretici birleşme).
 * Hepsi toplanınca zafer.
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
  /** done = gönderilen 1 sayısı; total = başlangıç sayısı */
  onProgress?: (done: number, total: number) => void;
}

interface Piece {
  id: number;
  block: GameCharacter;
  grabR: number;
  collected: boolean;
  collecting: boolean;
  homeX: number;
  homeY: number;
}

const MIN_GRAB_R = 52;
const STROKE_CUT_AT = 8;
const RAIL_W = 84;
const COLLECT_W = 150;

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
  /** sağa gönderilen 1 sayısı (birleşmelerden bağımsız) */
  private onesSent = 0;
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

  /** sağ toplama alanı — "Biten" yazısının hemen üstü */
  private collectRect() {
    const w = COLLECT_W;
    const left = this.viewW - w;
    const hudY = this.viewH * 0.72;
    const bottom = hudY - 12;
    const top = this.safeTop + 24;
    return {
      x: left + 4,
      y: top,
      w: w - 8,
      h: Math.max(140, bottom - top),
    };
  }

  /** toplanan rakamın hedef yarıçapı — 1 küçük, 5 ve 10 belirgin büyük */
  private collectTargetR(value: number): number {
    if (value <= 1) return 20;
    if (value <= 4) return 30;
    if (value <= 9) return 52;
    return 68;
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
    this.onesSent = 0;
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

    const crowd = Math.max(0, this.playPieceCount() - 4) * 0.55;
    return Math.max(11, base - crowd);
  }

  private playPieceCount(): number {
    return this.pieces.filter((p) => !p.collected).length;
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

    // 1'e dokun → hemen sağa gitsin
    const hit1 = this.pickLooseOne(local.x, local.y);
    if (hit1) {
      e.stopPropagation();
      this.collectPiece(hit1);
      return;
    }

    this.cutting = true;
    this.lastX = local.x;
    this.lastY = local.y;
    this.startX = local.x;
    this.startY = local.y;
    this.strokeLen = 0;
    this.cutThisStroke.clear();
    this.armedIds.clear();
    this.trailPoints = [{ x: local.x, y: local.y, t: performance.now() }];

    for (const p of this.nearCuttables(local.x, local.y)) {
      this.armedIds.add(p.id);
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
        if (p && !this.cutThisStroke.has(id) && !p.collected && p.block.value > 1) {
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
        if (p && !this.cutThisStroke.has(id) && !p.collected && p.block.value > 1) {
          this.cutThisStroke.add(id);
          this.cutPiece(p, dirX || 1, dirY || 0);
        }
      }
    }

    if (this.strokeLen < STROKE_CUT_AT && this.trailPoints.length > 0) {
      const p = this.trailPoints[0];
      const one = this.pickLooseOne(p.x, p.y);
      if (one) {
        this.collectPiece(one);
      } else {
        const hit = this.pickPiece(p.x, p.y);
        if (hit && hit.block.value > 1) {
          sfx.play("deny");
          hintShake(hit.block);
        }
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

  private pickLooseOne(px: number, py: number): Piece | null {
    let best: Piece | null = null;
    let bestDist = Infinity;
    for (const p of this.pieces) {
      if (p.collected || p.collecting) continue;
      if (p.block.value !== 1) continue;
      const d = Math.hypot(p.block.x - px, p.block.y - py);
      if (d < this.cutReach(p) && d < bestDist) {
        best = p;
        bestDist = d;
      }
    }
    return best;
  }

  private nearCuttables(px: number, py: number): Piece[] {
    const out: Piece[] = [];
    for (const p of this.pieces) {
      if (p.block.value <= 1 || p.collected || p.collecting) continue;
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
      if (this.cutThisStroke.has(p.id) || p.collected || p.collecting) continue;
      const d = distToSegment(p.block.x, p.block.y, x1, y1, x2, y2);
      if (d > this.cutReach(p)) continue;

      this.cutThisStroke.add(p.id);
      if (p.block.value === 1) {
        // kesme hareketi 1 üzerinden geçtiyse de sağa gönder
        this.collectPiece(p);
      } else if (p.block.value > 1) {
        this.cutPiece(p, x2 - x1, y2 - y1);
      }
    }
  }

  private cutPiece(piece: Piece, cutDx: number, cutDy: number): void {
    const value = piece.block.value;
    if (value <= 1) {
      this.collectPiece(piece);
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
    this.checkWin();
  }

  /** 1'i sağ şeride gönder */
  private collectPiece(piece: Piece): void {
    if (piece.collected || piece.collecting || this.won) return;
    piece.collecting = true;
    sfx.play("drop");
    this.burst(piece.block.x, piece.block.y, 8, 0xff6b8a);

    // ufak bir zıplama sonra sağa kay
    const start = performance.now();
    const dur = 280;
    const block = piece.block;
    const tick = () => {
      if (!this.pieces.some((p) => p.id === piece.id)) return;
      const t = Math.min(1, (performance.now() - start) / dur);
      block.scale.set(1 + Math.sin(t * Math.PI) * 0.2);
      if (t < 1) {
        requestAnimationFrame(tick);
        return;
      }
      piece.collecting = false;
      piece.collected = true;
      if (piece.block.value === 1) this.onesSent += 1;
      this.layoutBoard(true);
      this.tryMergeCollected();
      this.emitProgress();
      this.checkWin();
    };
    requestAnimationFrame(tick);
  }

  /**
   * Şeritte birleşmeler:
   * 5 tane 1 → bir 5
   * 5+5 → bir 10
   */
  private tryMergeCollected(): void {
    // 5×1 → 5
    for (;;) {
      const ones = this.pieces.filter((p) => p.collected && p.block.value === 1);
      if (ones.length < 5) break;
      this.mergeCollected(ones.slice(0, 5), 5);
    }
    // 5+5 → 10
    for (;;) {
      const fives = this.pieces.filter((p) => p.collected && p.block.value === 5);
      if (fives.length < 2) break;
      this.mergeCollected(fives.slice(0, 2), 10);
    }
    this.layoutBoard(true);
    this.emitProgress();
    this.checkWin();
  }

  private mergeCollected(group: Piece[], newValue: number): void {
    if (group.length === 0) return;
    const x = group.reduce((s, p) => s + p.block.x, 0) / group.length;
    const y = group.reduce((s, p) => s + p.block.y, 0) / group.length;

    for (const p of group) {
      this.board.removeChild(p.block);
      p.block.destroy({ children: true });
    }
    this.pieces = this.pieces.filter((p) => !group.some((g) => g.id === p.id));

    this.burst(x, y, newValue >= 10 ? 28 : 18, newValue >= 10 ? 0xffe566 : 0x2ecc71);
    sfx.play(newValue >= 10 ? "mergeBig" : "merge");

    const piece = this.addPiece(newValue, x, y, this.viewW);
    piece.collected = true;
    const endScale = this.collectTargetR(newValue) / Math.max(16, piece.grabR);
    piece.block.scale.set(0.35);
    this.animateBirth(piece.block, endScale);
    this.layoutBoard(true);
  }

  private checkWin(): void {
    if (this.won) return;
    // sahne boş + her şey toplandı
    const loose = this.pieces.filter((p) => !p.collected && !p.collecting);
    if (this.pieces.length === 0) return;
    if (loose.length === 0 && this.onesSent >= this.startNumber) {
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

  /**
   * Aktif parçalar orta alana, toplananlar sağ şeride yerleşir.
   * Hücre payı bırakılır — üst üste binmesin.
   */
  private layoutBoard(animated: boolean): void {
    const active = this.pieces.filter((p) => !p.collected && !p.collecting);
    const done = this.pieces.filter((p) => p.collected);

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

    this.layoutCollected(done, animated);

    if (!animated) this.settleOverlap();
    else requestAnimationFrame(() => this.settleOverlap());
  }

  private layoutCollected(list: Piece[], animated: boolean): void {
    if (list.length === 0) return;
    const rect = this.collectRect();
    // büyükten küçüğe — en büyük (10, 5) "Biten"in hemen üstünde
    const sorted = [...list].sort((a, b) => b.block.value - a.block.value || a.id - b.id);

    const cellOf = (p: Piece) => this.collectTargetR(p.block.value) * 1.95;

    // satırlara böl
    const rows: Piece[][] = [];
    let row: Piece[] = [];
    let rowW = 0;
    for (const p of sorted) {
      const cell = cellOf(p);
      if (rowW + cell > rect.w && row.length > 0) {
        rows.push(row);
        row = [];
        rowW = 0;
      }
      row.push(p);
      rowW += cell;
    }
    if (row.length) rows.push(row);

    // alttan üste paketle: en büyük satır "Biten"in hemen üstünde
    let cursorY = rect.y + rect.h;
    for (const r of rows) {
      const rowH = Math.max(...r.map((p) => cellOf(p))) * 0.92;
      const centerY = cursorY - rowH * 0.5;
      const width = r.reduce((s, p) => s + cellOf(p), 0);
      let x = rect.x + Math.max(0, (rect.w - width) / 2);
      for (const p of r) {
        const cell = cellOf(p);
        const targetR = this.collectTargetR(p.block.value);
        const tx = x + cell / 2;
        const ty = centerY;
        // doğal boyutu targetR'e oturt — 5 ve 10 asla 1'den küçük kalmasın
        const scale = targetR / Math.max(16, p.grabR);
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
        x += cell;
      }
      cursorY -= rowH + 4;
      if (cursorY < rect.y + 24) break;
    }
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
    const active = this.pieces.filter((p) => !p.collected && !p.collecting);
    for (let pass = 0; pass < 4; pass++) {
      for (let i = 0; i < active.length; i++) {
        for (let j = i + 1; j < active.length; j++) {
          const a = active[i];
          const b = active[j];
          const dx = a.block.x - b.block.x;
          const dy = a.block.y - b.block.y;
          const d = Math.hypot(dx, dy) || 0.01;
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
  }

  private animateBirth(block: GameCharacter, endScale = 1): void {
    const start = performance.now();
    const dur = 360;
    const baseY = block.y;
    const tick = () => {
      const t = Math.min(1, (performance.now() - start) / dur);
      const s = 0.35 + (endScale - 0.35) * (1 - Math.pow(1 - t, 3)) + Math.sin(t * Math.PI) * 0.16;
      block.scale.set(Math.max(0.2, s));
      block.y = baseY + Math.sin(t * Math.PI) * -16;
      if (t < 1) requestAnimationFrame(tick);
      else {
        block.scale.set(endScale);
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
    this.onProgress?.(this.onesSent, this.startNumber);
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

  get piecePositions(): Array<{
    id: number;
    x: number;
    y: number;
    value: number;
    collected: boolean;
  }> {
    return this.pieces.map((p) => ({
      id: p.id,
      x: p.block.x,
      y: p.block.y,
      value: p.block.value,
      collected: p.collected || p.collecting,
    }));
  }

  reset(width: number, height: number): void {
    this.won = false;
    this.cutting = false;
    this.onesSent = 0;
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
