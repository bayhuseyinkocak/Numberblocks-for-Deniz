/**
 * Piramit — alt satırda sayılar, üst satırlarda komşu iki sayının toplamı.
 * Çipleri boşluklara sürükle-bırak ile yerleştir (çip = kutu boyutu).
 */
import { Container, FederatedPointerEvent, Graphics, Rectangle } from "pixi.js";
import { Background } from "../scenes/Background";
import { sfx } from "../audio/Sfx";
import { Chip, makeText, randInt, shuffle, clamp } from "./ui";

export interface PyramidGameOptions {
  /** Alt satırdaki sayı adedi (3–5) */
  baseCount?: number;
  onProgress?: (filled: number, total: number) => void;
  onWin?: () => void;
}

type Cell = {
  row: number;
  col: number;
  value: number;
  x: number;
  y: number;
  filled: boolean;
  box: Graphics;
};

type DragChip = {
  chip: Chip;
  value: number;
  homeX: number;
  homeY: number;
  used: boolean;
};

export class PyramidGame extends Container {
  private readonly baseCount: number;
  private readonly onProgress?: (filled: number, total: number) => void;
  private readonly onWin?: () => void;

  private bg: Background;
  private board: Container;
  private cells: Cell[] = [];
  private chips: DragChip[] = [];
  private drag: DragChip | null = null;
  private dragOffX = 0;
  private dragOffY = 0;
  private emptyCells: Cell[] = [];
  private filled = 0;
  private totalEmpty = 0;
  private viewW = 800;
  private viewH = 600;
  private cellSize = 64;

  constructor(opts: PyramidGameOptions) {
    super();
    this.baseCount = Math.max(3, Math.min(5, opts.baseCount ?? 4));
    this.onProgress = opts.onProgress;
    this.onWin = opts.onWin;
    this.bg = new Background(0, 0);
    this.board = new Container();
    this.board.eventMode = "passive";
    this.addChild(this.bg, this.board);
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
    this.build(width, height);
    this.bind(width, height);
  }

  update(): void {
    /* */
  }

  private build(width: number, height: number): void {
    this.board.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.cells = [];
    this.emptyCells = [];
    this.chips = [];
    this.drag = null;
    this.filled = 0;

    const base: number[] = [];
    for (let i = 0; i < this.baseCount; i++) {
      base.push(randInt(2, 15));
    }

    const rows: number[][] = [];
    rows[this.baseCount - 1] = base;
    for (let r = this.baseCount - 2; r >= 0; r--) {
      const below = rows[r + 1];
      const cur: number[] = [];
      for (let c = 0; c <= r; c++) {
        cur.push(below[c] + below[c + 1]);
      }
      rows[r] = cur;
    }

    // Kutu boyu — çip ile birebir aynı
    const cellSize = Math.min(58, (width * 0.72) / this.baseCount);
    this.cellSize = cellSize;
    const gap = 8;
    const pyramidH = this.baseCount * (cellSize + gap);
    const startY = height * 0.24;
    const centerX = width / 2;

    const emptyValues: number[] = [];
    for (let r = 0; r < this.baseCount - 1; r++) {
      for (let c = 0; c <= r; c++) {
        emptyValues.push(rows[r][c]);
      }
    }
    this.totalEmpty = emptyValues.length;

    // Hücreler
    for (let r = 0; r < this.baseCount; r++) {
      const count = r + 1;
      const rowW = count * cellSize + (count - 1) * gap;
      const x0 = centerX - rowW / 2;
      const y = startY + r * (cellSize + gap);
      for (let c = 0; c < count; c++) {
        const value = rows[r][c];
        const isBase = r === this.baseCount - 1;
        const x = x0 + c * (cellSize + gap);
        const box = new Graphics();
        box.roundRect(0, 0, cellSize, cellSize, 12);
        if (isBase) {
          box.fill({ color: 0x3498db, alpha: 0.92 });
          box.stroke({ color: 0xffffff, width: 3 });
          // taban sayısı
          const label = makeText(String(value), cellSize * 0.4, 0xffffff);
          label.anchor.set(0.5);
          label.x = x + cellSize / 2;
          label.y = y + cellSize / 2;
          this.board.addChild(box, label);
        } else {
          box.fill({ color: 0xffffff, alpha: 0.45 });
          box.stroke({ color: 0x2c3e50, width: 3, alpha: 0.7 });
          this.board.addChild(box);
        }
        box.x = x;
        box.y = y;

        const cell: Cell = {
          row: r,
          col: c,
          value,
          x: x + cellSize / 2,
          y: y + cellSize / 2,
          filled: isBase,
          box,
        };
        this.cells.push(cell);
        if (!isBase) this.emptyCells.push(cell);
      }
    }

    // Çipler: doğru değerler + distraktörler (aynı boyda)
    const wrongs: number[] = [];
    const used = new Set(emptyValues);
    const maxVal = Math.max(...emptyValues);
    while (wrongs.length < 3) {
      const n = randInt(Math.max(3, Math.min(...emptyValues) - 3), maxVal + 4);
      if (used.has(n) || wrongs.includes(n)) continue;
      wrongs.push(n);
      used.add(n);
    }
    const optionVals = shuffle([...emptyValues, ...wrongs]);
    const cols = Math.min(optionVals.length, width < 520 ? 5 : 7);
    const poolGap = 10;
    const poolW = cols * cellSize + (cols - 1) * poolGap;
    const poolX = (width - poolW) / 2;
    const poolY = startY + pyramidH + 24;

    optionVals.forEach((val, i) => {
      const chip = new Chip(val, cellSize, cellSize);
      chip.x = poolX + (i % cols) * (cellSize + poolGap);
      chip.y = poolY + Math.floor(i / cols) * (cellSize + poolGap);
      this.board.addChild(chip);
      this.chips.push({
        chip,
        value: val,
        homeX: chip.x,
        homeY: chip.y,
        used: false,
      });
    });

    const title = makeText("Çipleri kutulara sürükle — üstteki = alttaki ikisinin toplamı", 16, 0xffffff);
    title.anchor.set(0.5);
    title.x = width / 2;
    title.y = height * 0.16;
    this.board.addChild(title);

    this.notifyProgress();
  }

  private bind(width: number, height: number): void {
    this.removeAllListeners();
    this.on("pointerdown", (e: FederatedPointerEvent) => this.onDown(e));
    this.on("pointermove", (e: FederatedPointerEvent) => this.onMove(e, width, height));
    this.on("pointerup", () => this.onUp());
    this.on("pointerupoutside", () => this.onUp());
  }

  private pick(px: number, py: number): DragChip | null {
    let best: DragChip | null = null;
    let bestD = Infinity;
    const half = this.cellSize / 2;
    for (const c of this.chips) {
      if (c.used) continue;
      const d = Math.hypot(c.chip.x + half - px, c.chip.y + half - py);
      if (d > half + 32) continue;
      if (d < bestD) {
        bestD = d;
        best = c;
      }
    }
    return best;
  }

  private onDown(e: FederatedPointerEvent): void {
    sfx.unlock();
    const local = e.getLocalPosition(this);
    const item = this.pick(local.x, local.y);
    if (!item) return;
    e.stopPropagation();
    this.drag = item;
    item.chip.scale.set(1.1);
    this.board.addChild(item.chip);
    this.dragOffX = item.chip.x - local.x;
    this.dragOffY = item.chip.y - local.y;
    sfx.play("grab");
  }

  private onMove(e: FederatedPointerEvent, width: number, height: number): void {
    const item = this.drag;
    if (!item) return;
    const local = e.getLocalPosition(this);
    item.chip.x = clamp(local.x + this.dragOffX, 8, width - this.cellSize - 8);
    item.chip.y = clamp(local.y + this.dragOffY, 40, height - this.cellSize - 20);
  }

  private onUp(): void {
    const item = this.drag;
    if (!item) return;
    this.drag = null;
    item.chip.scale.set(1);

    const half = this.cellSize / 2;
    const cx = item.chip.x + half;
    const cy = item.chip.y + half;

    // en yakın boş hücre
    let best: Cell | null = null;
    let bestD = Infinity;
    for (const cell of this.emptyCells) {
      if (cell.filled) continue;
      const d = Math.hypot(cx - cell.x, cy - cell.y);
      if (d < this.cellSize * 1.1 && d < bestD) {
        bestD = d;
        best = cell;
      }
    }

    if (best && best.value === item.value) {
      // tam otur
      best.filled = true;
      item.used = true;
      item.chip.x = best.x - half;
      item.chip.y = best.y - half;
      item.chip.setState("correct");
      item.chip.selected = true;

      best.box.clear();
      best.box.roundRect(0, 0, this.cellSize, this.cellSize, 12);
      best.box.fill({ color: 0x2ecc71, alpha: 0.55 });
      best.box.stroke({ color: 0xffffff, width: 3 });

      this.filled += 1;
      sfx.play("merge");
      this.notifyProgress();
      if (this.filled >= this.totalEmpty) this.finish();
    } else if (best) {
      sfx.play("deny");
      item.chip.x = item.homeX;
      item.chip.y = item.homeY;
    } else {
      sfx.play("drop");
      item.homeX = item.chip.x;
      item.homeY = item.chip.y;
    }
  }

  private notifyProgress(): void {
    this.onProgress?.(this.filled, this.totalEmpty);
  }

  private finish(): void {
    sfx.play("win");
    const title = makeText("Piramit tamamlandı!", 36, 0xffffff);
    title.anchor.set(0.5);
    title.x = this.viewW / 2;
    title.y = this.viewH * 0.12;
    this.board.addChild(title);
    for (let i = 0; i < 14; i++) {
      const g = new Graphics();
      g.circle(0, 0, 5 + Math.random() * 8);
      g.fill({ color: [0x2ecc71, 0xf1c40f, 0xe74c3c, 0x3498db][i % 4] });
      g.x = this.viewW * (0.15 + Math.random() * 0.7);
      g.y = this.viewH * (0.15 + Math.random() * 0.55);
      this.board.addChild(g);
    }
    this.onWin?.();
    this.notifyProgress();
  }
}
