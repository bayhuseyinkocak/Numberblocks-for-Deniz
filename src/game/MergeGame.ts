/**
 * Sürükle-birleştir oyun motoru (Mod 1).
 * 10 adet N bloğu → zincirleme birleştirme → 10N.
 */
import { Container, Graphics, Rectangle, Text, TextStyle, FederatedPointerEvent } from "pixi.js";
import { createCharacter, type GameCharacter } from "../characters/CharacterFactory";
import { Background } from "../scenes/Background";
import { sfx } from "../audio/Sfx";

export interface MergeGameOptions {
  baseNumber: number;
  count?: number;
  onWin?: (target: number) => void;
  onProgress?: (merged: number, total: number) => void;
}

interface Piece {
  id: number;
  block: GameCharacter;
  dragging: boolean;
  homeX: number;
  homeY: number;
  /** dokunma/hit yarıçapı (px) */
  grabR: number;
}

/** Çocuk parmağı için minimum tutma alanı */
const MIN_GRAB_R = 52;
/** Parmağın blok merkezine en fazla ne kadar uzakta tutabileceği */
const GRAB_SLACK = 28;

export class MergeGame extends Container {
  private readonly baseNumber: number;
  private readonly count: number;
  private readonly target: number;
  private readonly onWin?: (target: number) => void;
  private readonly onProgress?: (merged: number, total: number) => void;

  private bg: Background;
  private board: Container;
  private fxLayer: Container;
  private pieces: Piece[] = [];
  private nextId = 1;
  private dragPiece: Piece | null = null;
  private dragOffsetX = 0;
  private dragOffsetY = 0;
  private hoverPiece: Piece | null = null;
  private won = false;
  private time = 0;
  private viewW = 800;

  constructor(opts: MergeGameOptions) {
    super();
    this.baseNumber = opts.baseNumber;
    this.count = opts.count ?? 10;
    this.target = this.baseNumber * this.count;
    this.onWin = opts.onWin;
    this.onProgress = opts.onProgress;

    this.bg = new Background(0, 0);
    this.board = new Container();
    this.fxLayer = new Container();
    // Pixi v8: çocukların olay alabilmesi için parent pasif/static olmalı
    this.board.eventMode = "passive";
    this.fxLayer.eventMode = "none";
    this.addChild(this.bg, this.board, this.fxLayer);

    this.eventMode = "static";
    this.hitArea = null; // full stage hit via resize
  }

  /** Sahne boyutu değişince yerleşimi tazele */
  layout(width: number, height: number): void {
    this.viewW = width;
    this.removeChild(this.bg);
    this.bg = new Background(width, height);
    this.addChildAt(this.bg, 0);
    this.hitArea = new Rectangle(0, 0, width, height);

    if (this.pieces.length === 0) {
      this.spawnPieces(width, height);
    } else {
      // mevcut parçaları güvenli alana çek
      for (const p of this.pieces) {
        const x = clamp(p.block.x, 40, width - 40);
        const y = clamp(p.block.y, 120, height - 80);
        p.block.setBaseY(y);
        p.block.x = x;
        p.homeX = x;
        p.homeY = y;
      }
    }
    this.bindStageEvents(width, height);
  }

  private spawnPieces(width: number, height: number): void {
    this.pieces = [];
    const cols = width < 500 ? 2 : width < 800 ? 5 : 5;
    const rows = Math.ceil(this.count / cols);
    // sol oyun rayı (72px + pay) altında kalmasın
    const marginX = Math.max(width * 0.08, 88);
    // üstte başlık, altta kontrol şeridi
    const marginTop = height * 0.16;
    const marginBottom = height * 0.28;
    const cellW = (width - marginX * 2) / cols;
    const cellH = (height - marginTop - marginBottom) / rows;

    for (let i = 0; i < this.count; i++) {
      const col = i % cols;
      const row = Math.floor(i / cols);
      // hafif düzensizlik — çocuk dostu, düzenli ama cansız değil
      const jitterX = ((i * 37) % 23) - 11;
      const jitterY = ((i * 53) % 21) - 10;
      const x = marginX + cellW * col + cellW / 2 + jitterX;
      const y = marginTop + cellH * row + cellH / 2 + jitterY;

      const unit = this.pickUnit(width);
      const block = createCharacter(this.baseNumber, {
        unit,
        mood: "happy",
        idle: true,
      });
      // Event'ler MergeGame üzerinden yönetiliyor; blok sadece görsel
      block.eventMode = "none";
      block.cursor = "default";
      const bounds = block.getBounds();
      block.pivot.set(bounds.width / 2, bounds.height / 2);
      block.x = x;
      block.setBaseY(y);
      // Görsel hit alanı geniş (bilgi amaçlı); asıl seçim pickPiece
      const grabR = "grabRadius" in block && block.grabRadius > 0
        ? block.grabRadius
        : Math.max(bounds.width, bounds.height) * 0.5;
      block.hitArea = new Rectangle(-grabR, -grabR, grabR * 2, grabR * 2);

      const piece: Piece = {
        id: this.nextId++,
        block,
        dragging: false,
        homeX: x,
        homeY: y,
        grabR,
      };

      this.board.addChild(block);
      this.pieces.push(piece);
    }

    this.sortBoard();
    this.emitProgress();
  }

  /** Küçük bloklar üstte kalsın — yanlış tutma azalır */
  private sortBoard(): void {
    const sorted = [...this.pieces].sort((a, b) => b.grabR - a.grabR);
    for (const p of sorted) {
      if (this.dragPiece?.id === p.id) continue;
      this.board.addChild(p.block);
    }
    if (this.dragPiece) this.board.addChild(this.dragPiece.block);
  }

  private pickUnit(width: number): number {
    if (this.baseNumber >= 100) return width < 500 ? 12 : 16;
    if (this.baseNumber >= 50) return width < 500 ? 14 : 18;
    if (this.baseNumber >= 20) return width < 500 ? 16 : 22;
    return width < 500 ? 18 : 26;
  }

  private bindStageEvents(width: number, height: number): void {
    this.removeAllListeners();
    // Tek noktadan manuel hit-test: küçük/üstteki blok öncelikli
    this.on("pointerdown", (e: FederatedPointerEvent) => this.onDown(e));
    this.on("pointermove", (e: FederatedPointerEvent) => this.onMove(e, width, height));
    this.on("pointerup", () => this.onUp(width, height));
    this.on("pointerupoutside", () => this.onUp(width, height));
    this.on("pointerleave", () => this.onUp(width, height));
  }

  /**
   * Parmak konumuna en iyi uyan parçayı seç.
   * - Merkeze yakınlık esas
   * - Mesafeler yakınsa küçük blok kazanır (yanlışlıkla dev blok sürüklenmesin)
   * - Geniş hit alanı: kolay tutulsun
   */
  private pickPiece(px: number, py: number): Piece | null {
    type Cand = { piece: Piece; dist: number; score: number };
    const cands: Cand[] = [];

    for (const p of this.pieces) {
      const dx = p.block.x - px;
      const dy = p.block.y - py;
      const dist = Math.hypot(dx, dy);
      const grabR = Math.max(p.grabR, MIN_GRAB_R) + GRAB_SLACK;
      if (dist > grabR) continue;

      // Küçük bloğa kaynak payı: aynı mesafede küçük kazansın
      // score düşük = daha iyi
      const sizePenalty = Math.min(28, p.grabR * 0.22);
      const score = dist + sizePenalty;
      cands.push({ piece: p, dist, score });
    }

    if (cands.length === 0) return null;
    cands.sort((a, b) => a.score - b.score);
    return cands[0].piece;
  }

  private onDown(e: FederatedPointerEvent): void {
    if (this.won) return;
    sfx.unlock();
    const local = e.getLocalPosition(this);
    const piece = this.pickPiece(local.x, local.y);
    if (!piece) return;

    e.stopPropagation();
    this.dragPiece = piece;
    piece.dragging = true;
    piece.block.cursor = "grabbing";
    piece.block.scale.set(1.08);
    piece.block.rotation = 0;
    // öne al (yine de sortZ en küçükten büyüğe; drag geçici zirvede)
    this.board.addChild(piece.block);
    this.dragOffsetX = piece.block.x - local.x;
    this.dragOffsetY = piece.block.y - local.y;
    this.clearHover();
    sfx.play("grab");
  }

  private onMove(e: FederatedPointerEvent, width: number, height: number): void {
    const piece = this.dragPiece;
    if (!piece) return;
    const local = e.getLocalPosition(this);
    piece.block.x = clamp(local.x + this.dragOffsetX, 30, width - 30);
    piece.block.setBaseY(clamp(local.y + this.dragOffsetY, 80, height - 40));
    // idle sallanması drag'te kapalı
    piece.block.rotation = 0;

    const target = this.findMergeTarget(piece);
    if (target !== this.hoverPiece) {
      this.clearHover();
      if (target) {
        this.hoverPiece = target;
        target.block.scale.set(1.12);
        target.block.alpha = 0.92;
      }
    }
  }

  private onUp(width: number, height: number): void {
    const piece = this.dragPiece;
    if (!piece) return;
    piece.dragging = false;
    piece.block.scale.set(1);
    this.dragPiece = null;

    const target = this.findMergeTarget(piece);
    this.clearHover();

    if (target) {
      this.merge(piece, target);
      return;
    }

    // Serbest yerleştirme: bırakılan yerde kalsın (güvenli alanda)
    const x = clamp(piece.block.x, 36, width - 36);
    const y = clamp(piece.block.y, 100, height - 48);
    piece.block.x = x;
    piece.block.setBaseY(y);
    piece.homeX = x;
    piece.homeY = y;
    this.sortBoard();
    this.settleOverlap(piece, width, height);
    sfx.play("drop");
  }

  /** Üst üste binmeleri nazikçe dağıt (aynı değerler yine birleşmez, sadece ayrılır) */
  private settleOverlap(moved: Piece, width: number, height: number): void {
    const minDist = (moved.grabR + 28) * 0.85;
    for (let pass = 0; pass < 3; pass++) {
      for (const p of this.pieces) {
        if (p.id === moved.id) continue;
        const dx = moved.block.x - p.block.x;
        const dy = moved.block.y - p.block.y;
        const d = Math.hypot(dx, dy) || 0.01;
        const need = Math.max(minDist, (moved.grabR + p.grabR) * 0.55);
        if (d < need) {
          const push = (need - d) * 0.55;
          const ux = dx / d;
          const uy = dy / d;
          const mx = clamp(moved.block.x + ux * push, 36, width - 36);
          const my = clamp(moved.block.y + uy * push, 100, height - 48);
          moved.block.x = mx;
          moved.block.setBaseY(my);
          moved.homeX = mx;
          moved.homeY = my;

          const px = clamp(p.block.x - ux * push, 36, width - 36);
          const py = clamp(p.block.y - uy * push, 100, height - 48);
          p.block.x = px;
          p.block.setBaseY(py);
          p.homeX = px;
          p.homeY = py;
        }
      }
    }
  }

  private findMergeTarget(dragged: Piece): Piece | null {
    let best: Piece | null = null;
    let bestDist = Infinity;
    const dx = dragged.block.x;
    const dy = dragged.block.y;

    for (const p of this.pieces) {
      if (p.id === dragged.id) continue;
      const d = Math.hypot(p.block.x - dx, p.block.y - dy);
      // Birleştirme eşiği: iki bloğun yarıçapı kadar
      const threshold = Math.max(64, dragged.grabR * 0.85 + p.grabR * 0.85);
      if (d < threshold && d < bestDist) {
        best = p;
        bestDist = d;
      }
    }
    return best;
  }

  private clearHover(): void {
    if (this.hoverPiece) {
      this.hoverPiece.block.scale.set(1);
      this.hoverPiece.block.alpha = 1;
      this.hoverPiece = null;
    }
  }

  private merge(a: Piece, b: Piece): void {
    const value = a.block.value + b.block.value;
    const x = b.block.x;
    const y = b.block.y;
    const isBig = value >= this.target;

    // parçacık patlaması
    this.burst(x, y, b.block.value, isBig ? 32 : 18);
    sfx.play(isBig ? "mergeBig" : "merge");

    // eski blokları kaldır
    this.board.removeChild(a.block, b.block);
    a.block.destroy({ children: true });
    b.block.destroy({ children: true });
    this.pieces = this.pieces.filter((p) => p.id !== a.id && p.id !== b.id);

    // yeni blok
    const unit = this.pickUnit(this.viewW);
    const block = createCharacter(value, {
      unit: value >= this.target ? unit * 1.15 : unit,
      mood: value >= this.target ? "excited" : "proud",
      idle: true,
    });
    block.eventMode = "none";
    block.cursor = "default";
    const bounds = block.getBounds();
    block.pivot.set(bounds.width / 2, bounds.height / 2);
    block.x = x;
    block.setBaseY(y);
    block.scale.set(0.35);
    const grabR = "grabRadius" in block && block.grabRadius > 0
      ? block.grabRadius
      : Math.max(bounds.width, bounds.height) * 0.5;
    block.hitArea = new Rectangle(-grabR, -grabR, grabR * 2, grabR * 2);

    const piece: Piece = {
      id: this.nextId++,
      block,
      dragging: false,
      homeX: x,
      homeY: y,
      grabR,
    };
    this.board.addChild(block);
    this.pieces.push(piece);
    this.sortBoard();

    // doğuş animasyonu
    this.animateBirth(block);

    this.emitProgress();

    if (this.pieces.length === 1) {
      this.won = true;
      piece.block.celebrate();
      this.burst(x, y, value, 36);
      this.confetti(this.viewW, this.viewW * 0.65);
      sfx.play("win");
      this.onWin?.(piece.block.value >= this.target ? this.target : piece.block.value);
    }
  }

  private animateBirth(block: GameCharacter): void {
    const start = performance.now();
    const dur = 380;
    const baseY = block.y;
    const tick = () => {
      const t = Math.min(1, (performance.now() - start) / dur);
      // ease-out back — hafif zıplama
      const s = 0.35 + 0.8 * (1 - Math.pow(1 - t, 3)) + Math.sin(t * Math.PI) * 0.16;
      block.scale.set(s);
      block.y = baseY + Math.sin(t * Math.PI) * -18;
      if (t < 1) requestAnimationFrame(tick);
      else {
        block.scale.set(1);
        block.y = baseY;
      }
    };
    requestAnimationFrame(tick);
  }

  /** Kazanma konfetisi — yukarıdan yağar */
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

  private burst(x: number, y: number, value: number, count = 16): void {
    const colors = [0xffe566, 0xff6b8a, 0x6bcbff, 0xc792ea, 0xffffff];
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
    void value;
  }

  private emitProgress(): void {
    const merged = this.count - this.pieces.length;
    this.onProgress?.(merged, this.count);
  }

  update(deltaMS: number, width: number, height: number): void {
    this.time += deltaMS / 1000;
    this.bg.update(deltaMS, width);
    for (const p of this.pieces) {
      if (!p.dragging) p.block.tick(deltaMS);
    }
    void height;
  }

  /** Test/debug: parça sayısı */
  get pieceCount(): number {
    return this.pieces.length;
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
    for (const p of this.pieces) {
      this.board.removeChild(p.block);
      p.block.destroy({ children: true });
    }
    this.pieces = [];
    this.fxLayer.removeChildren().forEach((c) => c.destroy());
    this.spawnPieces(width, height);
  }
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

/** Oyun üstü sayım / hedef metni */
export function createHudText(text: string, size = 18): Text {
  return new Text({
    text,
    style: new TextStyle({
      fontFamily: "Trebuchet MS, Arial, sans-serif",
      fontSize: size,
      fontWeight: "bold",
      fill: 0xffffff,
      stroke: { color: 0x2c3e50, width: 4 },
    }),
  });
}
