/**
 * Quiz oyunları — Sayı Bağı (? + ? = 15) ve Eksik Sayı (12 + ? = 20).
 * 10 tur, 5 seçenek. Üstte 10 tik kutusu; bitişte Numberblocks karakteri kutlar.
 */
import { Container, FederatedPointerEvent, Graphics, Rectangle, Text } from "pixi.js";
import { Background } from "../scenes/Background";
import { sfx } from "../audio/Sfx";
import { createCharacter } from "../characters/CharacterFactory";
import { Chip, makeBondQuestion, makeMissingQuestion, makeText, panel, type QuizQuestion } from "./ui";

export type QuizKind = "bond" | "missing";

export interface QuizGameOptions {
  kind: QuizKind;
  rounds?: number;
  onProgress?: (correct: number, round: number, total: number) => void;
  onWin?: (correct: number, total: number) => void;
}

export class QuizGame extends Container {
  private readonly kind: QuizKind;
  private readonly totalRounds: number;
  private readonly onProgress?: (correct: number, round: number, total: number) => void;
  private readonly onWin?: (correct: number, total: number) => void;

  private bg: Background;
  private board: Container;
  private promptText!: Text;
  private progressText!: Text;
  private feedbackText!: Text;
  private chips: Chip[] = [];
  private selected: number[] = [];
  /** her tur için: true=doğru, false=yanlış, null=boş */
  private results: (boolean | null)[] = [];
  private tickBoxes: Graphics[] = [];
  private round = 0;
  private correct = 0;
  private locked = false;
  private viewW = 800;
  private viewH = 600;
  private question: QuizQuestion | null = null;

  constructor(opts: QuizGameOptions) {
    super();
    this.kind = opts.kind;
    this.totalRounds = opts.rounds ?? 10;
    this.onProgress = opts.onProgress;
    this.onWin = opts.onWin;
    this.results = Array.from({ length: this.totalRounds }, () => null);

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
    this.renderRound(width, height);
  }

  update(_deltaMS: number, _width: number, _height: number): void {
    /* statik quiz */
  }

  private nextQuestion(): QuizQuestion {
    return this.kind === "bond" ? makeBondQuestion(18) : makeMissingQuestion(28);
  }

  /** Üstte 10 tik kutusu: boş / ✓ yeşil / ✗ kırmızı */
  private drawTickRow(width: number, y: number): void {
    // eski kutuları kaldır (üst üste binmesin)
    for (const g of this.tickBoxes) {
      if (g.parent) g.parent.removeChild(g);
      g.destroy();
    }
    this.tickBoxes = [];
    const n = this.totalRounds;
    const box = Math.min(34, (width * 0.82) / n - 6);
    const gap = 8;
    const rowW = n * box + (n - 1) * gap;
    const x0 = (width - rowW) / 2;

    for (let i = 0; i < n; i++) {
      const g = new Graphics();
      const x = x0 + i * (box + gap);
      g.roundRect(0, 0, box, box, 8);
      const st = this.results[i];
      if (st === true) {
        g.fill({ color: 0x2ecc71, alpha: 0.95 });
        g.stroke({ color: 0xffffff, width: 2 });
        g.moveTo(box * 0.22, box * 0.52);
        g.lineTo(box * 0.42, box * 0.72);
        g.lineTo(box * 0.78, box * 0.28);
        g.stroke({ color: 0xffffff, width: 3, cap: "round" });
      } else if (st === false) {
        g.fill({ color: 0xe74c3c, alpha: 0.95 });
        g.stroke({ color: 0xffffff, width: 2 });
        g.moveTo(box * 0.28, box * 0.28);
        g.lineTo(box * 0.72, box * 0.72);
        g.moveTo(box * 0.72, box * 0.28);
        g.lineTo(box * 0.28, box * 0.72);
        g.stroke({ color: 0xffffff, width: 3, cap: "round" });
      } else {
        g.fill({ color: 0xffffff, alpha: 0.35 });
        g.stroke({ color: 0xffffff, width: 2, alpha: 0.7 });
      }
      g.x = x;
      g.y = y;
      this.board.addChild(g);
      this.tickBoxes.push(g);
    }
  }

  private renderRound(width: number, height: number): void {
    this.tickBoxes = [];
    this.board.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.chips = [];
    this.selected = [];
    this.locked = false;

    if (this.round >= this.totalRounds) {
      this.finish();
      return;
    }

    this.question = this.nextQuestion();
    const need = this.kind === "bond" ? 2 : 1;
    const q = this.question;

    // Tik kutuları — HTML hint'in altında
    this.drawTickRow(width, height * 0.175);

    // Başlık paneli
    const panelW = Math.min(width * 0.88, 520);
    const panelH = 100;
    const px = (width - panelW) / 2;
    const py = height * 0.2;
    const p = panel(panelW, panelH, 0xffffff, 0.92);
    p.x = px;
    p.y = py;
    this.board.addChild(p);

    this.promptText = makeText(q.prompt, Math.min(46, width * 0.085), 0x2c3e50, {
      stroke: 0xffffff,
      strokeColor: 0xffffff,
    });
    this.promptText.anchor.set(0.5);
    this.promptText.x = width / 2;
    this.promptText.y = py + panelH / 2;
    this.board.addChild(this.promptText);

    this.progressText = makeText(`Soru ${this.round + 1} / ${this.totalRounds}`, 18, 0xffffff);
    this.progressText.anchor.set(0.5);
    this.progressText.x = width / 2;
    this.progressText.y = py + panelH + 14;
    this.board.addChild(this.progressText);

    this.feedbackText = makeText(need === 2 ? "Doğru iki sayıyı seç!" : "Doğru sayıyı seç!", 20, 0xffffff);
    this.feedbackText.anchor.set(0.5);
    this.feedbackText.x = width / 2;
    this.feedbackText.y = height * 0.42;
    this.board.addChild(this.feedbackText);

    // 5 seçenek
    const chipSize = Math.min(84, (width - 80) / 5.2);
    const gap = Math.min(14, width * 0.02);
    const rowW = q.options.length * chipSize + (q.options.length - 1) * gap;
    const startX = (width - rowW) / 2;
    const chipY = height * 0.5;

    q.options.forEach((val, i) => {
      const chip = new Chip(val, chipSize, chipSize);
      chip.x = startX + i * (chipSize + gap);
      chip.y = chipY;
      chip.on("pointertap", (e: FederatedPointerEvent) => {
        e.stopPropagation();
        this.onChipTap(chip, need);
      });
      this.board.addChild(chip);
      this.chips.push(chip);
    });

    const score = makeText(`Doğru: ${this.correct}`, 16, 0xffffff);
    score.anchor.set(0.5);
    score.x = width / 2;
    score.y = chipY + chipSize + 28;
    this.board.addChild(score);

    this.emitProgress();
  }

  private onChipTap(chip: Chip, need: number): void {
    if (this.locked || !this.question) return;
    sfx.unlock();
    if (chip.selected) {
      chip.selected = false;
      this.selected = this.chips.filter((c) => c.selected).map((c) => c.value);
      sfx.play("ui");
      return;
    }

    if (this.selected.length >= need) {
      for (const c of this.chips) c.selected = false;
      this.selected = [];
    }

    chip.selected = true;
    sfx.play("grab");
    this.selected = this.chips.filter((c) => c.selected).map((c) => c.value);

    if (this.selected.length < need) return;
    this.checkAnswer();
  }

  private checkAnswer(): void {
    if (!this.question) return;
    this.locked = true;
    const answers = [...this.question.answers].sort((a, b) => a - b);
    const picked = [...this.selected].sort((a, b) => a - b);
    const ok = picked.every((v, i) => v === answers[i]) && picked.length === answers.length;

    if (ok) {
      this.correct += 1;
      this.results[this.round] = true;
      sfx.play("merge");
      this.feedbackText.text = "Harika! Doğru ✓";
      this.feedbackText.style.fill = 0x2ecc71;
      for (const c of this.chips) {
        if (c.selected) c.setState("correct");
      }
    } else {
      this.results[this.round] = false;
      sfx.play("deny");
      this.feedbackText.text = `Doğrusu: ${answers.join(" ve ")}`;
      this.feedbackText.style.fill = 0xffe566;
      for (const c of this.chips) {
        if (c.selected) c.setState("wrong");
        else if (answers.includes(c.value)) c.setState("correct");
        else c.setState("dim");
      }
    }

    // tik kutusunu anında güncelle
    this.drawTickRow(this.viewW, this.viewH * 0.175);

    this.emitProgress();
    window.setTimeout(() => {
      this.round += 1;
      this.renderRound(this.viewW, this.viewH);
    }, ok ? 700 : 1400);
  }

  private emitProgress(): void {
    this.onProgress?.(this.correct, Math.min(this.round + 1, this.totalRounds), this.totalRounds);
  }

  private finish(): void {
    this.tickBoxes = [];
    this.board.removeChildren().forEach((c) => c.destroy({ children: true }));
    const w = this.viewW;
    const h = this.viewH;

    // Tik satırı — sonuç özeti
    this.drawTickRow(w, h * 0.175);

    const title = makeText(`${this.totalRounds} sorudan ${this.correct} tanesini doğru bildin!`, 32, 0xffffff);
    title.anchor.set(0.5);
    title.x = w / 2;
    title.y = h * 0.26;
    this.board.addChild(title);

    // Numberblocks karakteri = doğru sayısı
    const charValue = Math.max(1, Math.min(120, this.correct));
    const unit = Math.min(28, w * 0.035);
    const hero = createCharacter(charValue, { unit, mood: "excited", idle: true });
    const bounds = hero.getBounds();
    hero.pivot.set(bounds.width / 2, bounds.height / 2);
    hero.x = w / 2;
    hero.setBaseY(h * 0.48);
    hero.eventMode = "none";
    this.board.addChild(hero);
    hero.celebrate();

    const msg =
      this.correct === this.totalRounds
        ? "Mükemmel! Hepsi doğru!"
        : this.correct >= this.totalRounds * 0.7
          ? "Çok iyi! Biraz daha pratik."
          : "İyi deneme! Tekrar oyna.";
    const sub = makeText(msg, 22, 0xffffff);
    sub.anchor.set(0.5);
    sub.x = w / 2;
    sub.y = h * 0.68;
    this.board.addChild(sub);

    for (let i = 0; i < 18; i++) {
      const g = new Graphics();
      g.circle(0, 0, 6 + Math.random() * 8);
      g.fill({ color: [0x2ecc71, 0xf1c40f, 0xe74c3c, 0x3498db, 0x9b59b6][i % 5] });
      g.x = w * (0.15 + Math.random() * 0.7);
      g.y = h * (0.15 + Math.random() * 0.55);
      this.board.addChild(g);
    }

    sfx.play("win");
    this.onWin?.(this.correct, this.totalRounds);
    this.emitProgress();
  }
}
