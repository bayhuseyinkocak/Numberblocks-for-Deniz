/**
 * Çarpım Tablosu — N×1=? … N×10=? satırlarını doğru cevaplarla doldur.
 * Cevap çiplerini boş satırlara sürükle.
 */
import { Container, FederatedPointerEvent, Graphics, Rectangle, Text } from "pixi.js";
import { Background } from "../scenes/Background";
import { sfx } from "../audio/Sfx";
import { Chip, makeText, shuffle, clamp } from "./ui";

export interface TimesTableGameOptions {
  base: number;
  onProgress?: (filled: number, total: number) => void;
  onWin?: (base: number) => void;
}

interface Slot {
  row: number;
  answer: number;
  x: number;
  y: number;
  w: number;
  h: number;
  box: Graphics;
  filled: boolean;
}

interface Piece {
  id: number;
  value: number;
  chip: Chip;
  dragging: boolean;
  grabR: number;
  halfW: number;
  halfH: number;
  used: boolean;
}

export class TimesTableGame extends Container {
  private readonly base: number;
  private readonly rows = 10;
  private readonly onProgress?: (filled: number, total: number) => void;
  private readonly onWin?: (base: number) => void;

  private bg: Background;
  private board: Container;
  private fx: Container;
  private slots: Slot[] = [];
  private pieces: Piece[] = [];
  private nextId = 1;
  private dragPiece: Piece | null = null;
  private dragOffX = 0;
  private dragOffY = 0;
  private filled = 0;
  private won = false;
  private viewW = 800;
  private viewH = 600;
  private statusLabel!: Text;

  constructor(opts: TimesTableGameOptions) {
    super();
    this.base = Math.max(2, Math.min(12, Math.round(opts.base)));
    this.onProgress = opts.onProgress;
    this.onWin = opts.onWin;
    this.bg = new Background(0, 0);
    this.board = new Container();
    this.fx = new Container();
    this.board.eventMode = "passive";
    this.fx.eventMode = "none";
    this.addChild(this.bg, this.board, this.fx);
    this.eventMode = "static";
  }

  layout(width: number, height: number): void {
    this.viewW = width;
    this.viewH = height;
    this.removeChild(this.bg);
    this.bg = new Background(width, height);
    this.addChildAt(this.bg, 0);
    this.hitArea = new Rectangle(0, 0, width, height);

    if (this.pieces.length === 0) {
      this.build(width, height);
    }
    this.bind(width, height);
  }

  update(): void {
    /* */
  }

  private build(width: number, height: number): void {
    this.board.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.slots = [];
    this.pieces = [];
    this.filled = 0;

    const leftPad = Math.max(width * 0.12, 88);
    // Kutu ve çip AYNI boyut
    const boxW = Math.min(60, width * 0.11);
    const boxH = Math.min(32, (height * 0.42) / this.rows);
    const rowStep = boxH + 4;
    const startY = height * 0.18;

    this.statusLabel = makeText(`${this.base} çarpım tablosunu doldur`, 18, 0xffffff);
    this.statusLabel.anchor.set(0.5);
    this.statusLabel.x = width * 0.48;
    this.statusLabel.y = height * 0.15;
    this.board.addChild(this.statusLabel);

    // Satırlar: "4 × 3 =" + boş kutu
    const eqW = Math.min(width * 0.28, 140);
    const tableH = this.rows * rowStep + 12;
    const tableBg = new Graphics();
    tableBg.roundRect(0, 0, eqW + boxW + 28, tableH, 16);
    tableBg.fill({ color: 0xffffff, alpha: 0.55 });
    tableBg.x = leftPad - 8;
    tableBg.y = startY - 8;
    this.board.addChild(tableBg);

    for (let r = 0; r < this.rows; r++) {
      const k = r + 1;
      const y = startY + r * rowStep;

      const eq = makeText(`${this.base} × ${k} =`, Math.min(16, boxH * 0.45), 0x2c3e50, {
        stroke: 0,
      });
      eq.anchor.set(1, 0.5);
      eq.x = leftPad + eqW;
      eq.y = y + boxH / 2;
      this.board.addChild(eq);

      const box = new Graphics();
      box.roundRect(0, 0, boxW, boxH, 10);
      box.fill({ color: 0xffffff, alpha: 0.5 });
      box.stroke({ color: 0x2c3e50, width: 2 });
      box.x = leftPad + eqW + 10;
      box.y = y;
      this.board.addChild(box);

      const slot: Slot = {
        row: r,
        answer: this.base * k,
        x: box.x + boxW / 2,
        y: box.y + boxH / 2,
        w: boxW,
        h: boxH,
        box,
        filled: false,
      };
      this.slots.push(slot);
    }

    // Sağda cevap çipleri (5×2) — slot ile birebir aynı boy
    const answers = shuffle(this.slots.map((s) => s.answer));
    const chipW = boxW;
    const chipH = boxH;
    const poolX = width * 0.58;
    const poolY = height * 0.22;
    const gap = 12;

    answers.forEach((val, i) => {
      const col = i % 2;
      const row = Math.floor(i / 2);
      const chip = new Chip(val, chipW, chipH);
      chip.x = poolX + col * (chipW + gap);
      chip.y = poolY + row * (chipH + gap);
      chip.hitArea = new Rectangle(0, 0, chipW, chipH);

      const piece: Piece = {
        id: this.nextId++,
        value: val,
        chip,
        dragging: false,
        grabR: Math.max(chipW, chipH) * 0.5,
        halfW: chipW / 2,
        halfH: chipH / 2,
        used: false,
      };
      this.board.addChild(chip);
      this.pieces.push(piece);
    });

    this.notifyProgress();
  }

  private bind(width: number, height: number): void {
    this.removeAllListeners();
    this.on("pointerdown", (e: FederatedPointerEvent) => this.onDown(e));
    this.on("pointermove", (e: FederatedPointerEvent) => this.onMove(e, width, height));
    this.on("pointerup", () => this.onUp(width, height));
    this.on("pointerupoutside", () => this.onUp(width, height));
  }

  private pick(px: number, py: number): Piece | null {
    let best: Piece | null = null;
    let bestScore = Infinity;
    for (const p of this.pieces) {
      if (p.used) continue;
      const cx = p.chip.x + p.halfW;
      const cy = p.chip.y + p.halfH;
      const d = Math.hypot(cx - px, cy - py);
      const r = Math.max(p.halfW, p.halfH) + 36;
      if (d > r) continue;
      if (d < bestScore) {
        bestScore = d;
        best = p;
      }
    }
    return best;
  }

  private onDown(e: FederatedPointerEvent): void {
    if (this.won) return;
    sfx.unlock();
    const local = e.getLocalPosition(this);
    const piece = this.pick(local.x, local.y);
    if (!piece) return;
    e.stopPropagation();
    this.dragPiece = piece;
    piece.dragging = true;
    piece.chip.scale.set(1.08);
    this.board.addChild(piece.chip);
    this.dragOffX = piece.chip.x - local.x;
    this.dragOffY = piece.chip.y - local.y;
    sfx.play("grab");
  }

  private onMove(e: FederatedPointerEvent, width: number, height: number): void {
    const piece = this.dragPiece;
    if (!piece) return;
    const local = e.getLocalPosition(this);
    piece.chip.x = clamp(local.x + this.dragOffX, 20, width - 80);
    piece.chip.y = clamp(local.y + this.dragOffY, 40, height - 50);
  }

  private onUp(width: number, height: number): void {
    const piece = this.dragPiece;
    if (!piece) return;
    piece.dragging = false;
    piece.chip.scale.set(1);
    this.dragPiece = null;

    const cx = piece.chip.x + piece.halfW;
    const cy = piece.chip.y + piece.halfH;

    let best: Slot | null = null;
    let bestD = Infinity;
    for (const s of this.slots) {
      if (s.filled) continue;
      const d = Math.hypot(cx - s.x, cy - s.y);
      if (d < Math.max(s.w, 52) && d < bestD) {
        bestD = d;
        best = s;
      }
    }

    if (best && best.answer === piece.value) {
      best.filled = true;
      piece.used = true;
      piece.chip.x = best.x - piece.halfW;
      piece.chip.y = best.y - piece.halfH;
      piece.chip.selected = true;
      piece.chip.setState("correct");
      best.box.clear();
      best.box.roundRect(0, 0, best.w, best.h, 10);
      best.box.fill({ color: 0x2ecc71, alpha: 0.85 });
      best.box.stroke({ color: 0xffffff, width: 2 });
      this.filled += 1;
      sfx.play("merge");
      this.statusLabel.text = `Doğru! ${this.base} × ${best.row + 1} = ${best.answer}`;
      this.notifyProgress();
      if (this.filled >= this.rows) this.finish();
    } else if (best) {
      sfx.play("deny");
      this.statusLabel.text = "Bu cevap oraya ait değil";
      // geri kaydır
      piece.chip.x = clamp(piece.chip.x, 20, width - 80);
      piece.chip.y = clamp(piece.chip.y, 80, height - 50);
    } else {
      sfx.play("drop");
      piece.chip.x = clamp(piece.chip.x, 20, width - 80);
      piece.chip.y = clamp(piece.chip.y, 80, height - 50);
    }
  }

  private notifyProgress(): void {
    this.onProgress?.(this.filled, this.rows);
  }

  private finish(): void {
    this.won = true;
    sfx.play("win");
    this.statusLabel.text = `Bravo! ${this.base} çarpım tablosu tamam!`;
    const title = makeText("Kazandın!", 36, 0xffffff);
    title.anchor.set(0.5);
    title.x = this.viewW / 2;
    title.y = this.viewH * 0.1;
    this.board.addChild(title);
    for (let i = 0; i < 14; i++) {
      const g = new Graphics();
      g.circle(0, 0, 5 + Math.random() * 7);
      g.fill({ color: [0x2ecc71, 0xf1c40f, 0xe74c3c, 0x3498db][i % 4] });
      g.x = this.viewW * (0.15 + Math.random() * 0.7);
      g.y = this.viewH * (0.1 + Math.random() * 0.5);
      this.fx.addChild(g);
    }
    this.onWin?.(this.base);
    this.notifyProgress();
  }
}
