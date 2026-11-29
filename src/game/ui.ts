/**
 * Oyun içi ortak görsel / matematik yardımcıları.
 */
import { Container, Graphics, Text, TextStyle, Rectangle } from "pixi.js";
import { bodyColor } from "../characters/NumberBlock";

export function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export function randInt(min: number, max: number): number {
  return min + Math.floor(Math.random() * (max - min + 1));
}

export function shuffle<T>(arr: T[]): T[] {
  const a = [...arr];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
}

export function pickDistinct(count: number, pool: number[], exclude: Set<number> = new Set()): number[] {
  const candidates = shuffle(pool.filter((n) => !exclude.has(n)));
  return candidates.slice(0, count);
}

export const FONT = "Trebuchet MS, Arial, sans-serif";

export function makeText(
  text: string,
  size = 20,
  color = 0xffffff,
  opts: { bold?: boolean; stroke?: number; strokeColor?: number; align?: "center" | "left" } = {},
): Text {
  return new Text({
    text,
    style: new TextStyle({
      fontFamily: FONT,
      fontSize: size,
      fontWeight: opts.bold === false ? "normal" : "bold",
      fill: color,
      stroke: {
        color: opts.strokeColor ?? 0x2c3e50,
        width: opts.stroke ?? size >= 28 ? 5 : 3,
      },
      align: opts.align ?? "center",
      wordWrap: true,
      wordWrapWidth: 900,
    }),
  });
}

export function makeLabel(text: string, size = 14, color = 0x2c3e50): Text {
  return new Text({
    text,
    style: new TextStyle({
      fontFamily: FONT,
      fontSize: size,
      fontWeight: "bold",
      fill: color,
    }),
  });
}

/** Dokunulabilir sayı seçeneği / cevap çipi */
export class Chip extends Container {
  readonly value: number;
  private readonly bg: Graphics;
  private readonly labelEl: Text;
  private readonly w: number;
  private readonly h: number;
  private _selected = false;
  private _state: "idle" | "correct" | "wrong" | "dim" = "idle";

  constructor(value: number, width = 72, height = 72) {
    super();
    this.value = value;
    this.w = width;
    this.h = height;
    this.eventMode = "static";
    this.cursor = "pointer";
    this.bg = new Graphics();
    this.addChild(this.bg);
    this.labelEl = makeText(String(value), Math.min(width, height) * 0.42, 0xffffff);
    this.labelEl.anchor.set(0.5);
    this.labelEl.x = width / 2;
    this.labelEl.y = height / 2;
    this.addChild(this.labelEl);
    this.redraw();
  }

  get selected(): boolean {
    return this._selected;
  }

  set selected(v: boolean) {
    this._selected = v;
    this.redraw();
  }

  setState(state: "idle" | "correct" | "wrong" | "dim"): void {
    this._state = state;
    this.redraw();
  }

  getState(): "idle" | "correct" | "wrong" | "dim" {
    return this._state;
  }

  stateIsDone(): boolean {
    return this._state === "correct" || this._state === "wrong";
  }

  private redraw(): void {
    const { w, h } = this;
    const g = this.bg;
    g.clear();
    let fill = bodyColor(this.value);
    let stroke = 0xffffff;
    let strokeW = 3;
    let alpha = 1;

    if (this._state === "correct") {
      fill = 0x2ecc71;
      stroke = 0xffffff;
      strokeW = 5;
    } else if (this._state === "wrong") {
      fill = 0xe74c3c;
      stroke = 0xffcccc;
      strokeW = 4;
    } else if (this._state === "dim") {
      alpha = 0.35;
    } else if (this._selected) {
      stroke = 0xfff200;
      strokeW = 5;
    }

    g.roundRect(0, 0, w, h, 16);
    g.fill({ color: fill, alpha });
    g.stroke({ color: stroke, width: strokeW, alpha });
    // iç parlaklık
    g.roundRect(6, 6, w - 12, h * 0.38, 10);
    g.fill({ color: 0xffffff, alpha: 0.18 });

    this.labelEl.alpha = alpha;
  }
}

/** Yuvarlak köşeli panel */
export function panel(width: number, height: number, fill = 0xffffff, alpha = 0.88, radius = 22): Graphics {
  const g = new Graphics();
  g.roundRect(0, 0, width, height, radius);
  g.fill({ color: fill, alpha });
  return g;
}

/** Basit daire */
export function circleG(r: number, fill: number, alpha = 0.9, stroke = 0xffffff, strokeW = 4): Graphics {
  const g = new Graphics();
  g.circle(0, 0, r);
  g.fill({ color: fill, alpha });
  g.stroke({ color: stroke, width: strokeW });
  return g;
}

export function hitRect(x: number, y: number, w: number, h: number): Rectangle {
  return new Rectangle(x, y, w, h);
}

/** Kısa gecikme (ms) */
export function delay(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Soru jeneratörü: 10 tur, 5 seçenek */
export type QuizQuestion = {
  /** Ekranda gösterilecek ifade, örn. "? + ? = 15" veya "12 + ? = 20" */
  prompt: string;
  /** 5 seçenek */
  options: number[];
  /** Doğru cevap(lar) — bond: 2 adet, missing: 1 adet */
  answers: number[];
};

export function makeBondQuestion(maxSum = 20): QuizQuestion {
  const sum = randInt(6, maxSum);
  const a = randInt(1, sum - 1);
  const b = sum - a;
  const used = new Set<number>([a, b]);
  const extras: number[] = [];
  while (extras.length < 3) {
    const n = randInt(1, maxSum + 2);
    if (used.has(n) || extras.includes(n)) continue;
    extras.push(n);
  }
  const options = shuffle([a, b, ...extras]);
  return { prompt: `? + ? = ${sum}`, options, answers: [a, b] };
}

export function makeMissingQuestion(maxN = 30): QuizQuestion {
  const kind = randInt(0, 2);
  if (kind === 0) {
    // a + ? = c
    const a = randInt(2, Math.floor(maxN * 0.6));
    const b = randInt(1, maxN - a);
    const c = a + b;
    return buildMissing(`${a} + ? = ${c}`, b, maxN);
  }
  if (kind === 1) {
    // ? + b = c
    const b = randInt(2, Math.floor(maxN * 0.6));
    const a = randInt(1, maxN - b);
    const c = a + b;
    return buildMissing(`? + ${b} = ${c}`, a, maxN);
  }
  // c - ? = a
  const a = randInt(1, Math.floor(maxN * 0.5));
  const b = randInt(1, maxN - a);
  const c = a + b;
  return buildMissing(`${c} - ? = ${a}`, b, maxN);
}

function buildMissing(prompt: string, answer: number, maxN: number): QuizQuestion {
  const used = new Set([answer]);
  const extras: number[] = [];
  const lo = Math.max(1, answer - 5);
  const hi = Math.min(maxN, answer + 5);
  while (extras.length < 4) {
    const n = randInt(lo, hi);
    if (used.has(n) || extras.includes(n)) continue;
    extras.push(n);
    used.add(n);
  }
  return { prompt, options: shuffle([answer, ...extras]), answers: [answer] };
}
