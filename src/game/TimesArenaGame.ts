/**
 * Çarpım Arena — N'nin katlarını seç (ör. 3: 3,6,9…30).
 * 10 kat bulununca zafer.
 */
import { Container, FederatedPointerEvent, Graphics, Rectangle, Text } from "pixi.js";
import { Background } from "../scenes/Background";
import { sfx } from "../audio/Sfx";
import { Chip, makeText, randInt, shuffle } from "./ui";

export interface TimesArenaGameOptions {
  base: number;
  onProgress?: (found: number, total: number) => void;
  onWin?: (base: number) => void;
}

export class TimesArenaGame extends Container {
  private readonly base: number;
  private readonly total = 10;
  private readonly onProgress?: (found: number, total: number) => void;
  private readonly onWin?: (base: number) => void;

  private bg: Background;
  private board: Container;
  private chips: Chip[] = [];
  private found = new Set<number>();
  private locked = false;
  private viewW = 800;
  private viewH = 600;
  private promptText!: Text;
  private scoreText!: Text;
  private stripText!: Text;

  constructor(opts: TimesArenaGameOptions) {
    super();
    this.base = Math.max(2, Math.min(12, Math.round(opts.base)));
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
    this.renderBoard(width, height);
  }

  update(): void {
    /* statik */
  }

  private renderBoard(width: number, height: number): void {
    this.board.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.chips = [];
    this.found.clear();
    this.locked = false;

    const b = this.base;
    const multiples: number[] = [];
    for (let k = 1; k <= this.total; k++) multiples.push(b * k);

    // kat olmayan distraktörler
    const distractors = new Set<number>();
    const maxVal = b * this.total;
    while (distractors.size < 8) {
      const n = randInt(2, maxVal + b);
      if (n % b === 0) continue;
      distractors.add(n);
    }
    const values = shuffle([...multiples, ...distractors]);

    this.promptText = makeText(`${b}'in katlarını seç!`, 28, 0xffffff);
    this.promptText.anchor.set(0.5);
    this.promptText.x = width / 2;
    this.promptText.y = height * 0.14;
    this.board.addChild(this.promptText);

    // Bulunan katlar şeridi: 3 – 6 – 9 – 12 …
    const stripH = 44;
    const stripW = Math.min(width * 0.9, 720);
    const stripX = (width - stripW) / 2;
    const stripY = height * 0.19;
    const stripBg = new Graphics();
    stripBg.roundRect(0, 0, stripW, stripH, 12);
    stripBg.fill({ color: 0xffffff, alpha: 0.4 });
    stripBg.x = stripX;
    stripBg.y = stripY;
    this.board.addChild(stripBg);

    this.stripText = makeText(`${b} – ? – ? – ? – ? – ? – ? – ? – ? – ?`, 18, 0x2c3e50, {
      stroke: 0,
    });
    this.stripText.anchor.set(0.5);
    this.stripText.x = width / 2;
    this.stripText.y = stripY + stripH / 2;
    this.board.addChild(this.stripText);
    this.updateStrip();

    this.scoreText = makeText(`Bulunan: 0 / ${this.total}`, 16, 0xffffff);
    this.scoreText.anchor.set(0.5);
    this.scoreText.x = width / 2;
    this.scoreText.y = stripY + stripH + 12;
    this.board.addChild(this.scoreText);

    // ızgara
    const cols = width < 520 ? 3 : 5;
    const rows = Math.ceil(values.length / cols);
    const chipW = Math.min(96, (width * 0.82) / cols);
    const chipH = Math.min(68, (height * 0.38) / rows);
    const gapX = 12;
    const gapY = 12;
    const gridW = cols * chipW + (cols - 1) * gapX;
    const startX = (width - gridW) / 2;
    const startY = stripY + stripH + 36;

    values.forEach((val, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const chip = new Chip(val, chipW, chipH);
      chip.x = startX + col * (chipW + gapX);
      chip.y = startY + row * (chipH + gapY);
      chip.on("pointertap", (e: FederatedPointerEvent) => {
        e.stopPropagation();
        this.onChip(chip);
      });
      this.board.addChild(chip);
      this.chips.push(chip);
    });

    this.notifyProgress();
  }

  private onChip(chip: Chip): void {
    if (this.locked || chip.selected) return;
    sfx.unlock();
    const val = chip.value;
    const isMultiple = val % this.base === 0;

    if (isMultiple && !this.found.has(val)) {
      this.found.add(val);
      chip.selected = true;
      chip.setState("correct");
      sfx.play("merge");
      this.scoreText.text = `Bulunan: ${this.found.size} / ${this.total}`;
      this.promptText.text = `Süper! ${val} = ${this.base}×${val / this.base}`;
      this.updateStrip();
      this.notifyProgress();
      if (this.found.size >= this.total) this.finish();
    } else if (isMultiple) {
      // zaten bulundu
      sfx.play("ui");
    } else {
      chip.setState("wrong");
      sfx.play("deny");
      this.promptText.text = `${val} kat değil! Tekrar dene`;
      window.setTimeout(() => {
        if (!chip.selected) chip.setState("idle");
      }, 500);
    }
  }

  /** Üstteki şeridi tazele: 3 – 6 – 9 … (bulunanlar sırada) */
  private updateStrip(): void {
    const parts: string[] = [];
    for (let k = 1; k <= this.total; k++) {
      const v = this.base * k;
      parts.push(this.found.has(v) ? String(v) : "?");
    }
    this.stripText.text = parts.join("  ·  ");
    this.stripText.style.fill = 0x2c3e50;
    this.stripText.style.fontSize = this.viewW < 500 ? 14 : 18;
    this.stripText.anchor.set(0.5);
  }

  private notifyProgress(): void {
    this.onProgress?.(this.found.size, this.total);
  }

  private finish(): void {
    this.locked = true;
    sfx.play("win");
    this.promptText.text = `Bravo! ${this.base}'in tüm katlarını buldun!`;
    const title = makeText("Kazandın!", 40, 0xffffff);
    title.anchor.set(0.5);
    title.x = this.viewW / 2;
    title.y = this.viewH * 0.22;
    this.board.addChild(title);
    for (let i = 0; i < 16; i++) {
      const g = new Graphics();
      g.circle(0, 0, 5 + Math.random() * 7);
      g.fill({ color: [0x2ecc71, 0xf1c40f, 0xe74c3c, 0x3498db][i % 4] });
      g.x = this.viewW * (0.2 + Math.random() * 0.6);
      g.y = this.viewH * (0.25 + Math.random() * 0.4);
      this.board.addChild(g);
    }
    this.onWin?.(this.base);
    this.notifyProgress();
  }
}
