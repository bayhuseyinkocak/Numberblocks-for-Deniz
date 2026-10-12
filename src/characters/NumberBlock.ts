/**
 * Prosedürel Numberblocks tarzı karakter fabrikası.
 * Resmi asset kullanmaz; N birim kare + yüz üretir.
 */
import { Container, Graphics, Text, TextStyle } from "pixi.js";

export type FaceMood = "happy" | "excited" | "proud";

export interface NumberBlockOptions {
  /** Birim kare kenarı (px) */
  unit?: number;
  mood?: FaceMood;
  /** Hafif sallanma */
  idle?: boolean;
}

/** Sayıya göre gövde rengi (Numberblocks ruhuna yakın palet) */
export function bodyColor(n: number): number {
  const palette: Record<number, number> = {
    1: 0xe74c3c,
    2: 0xf39c12,
    3: 0xf1c40f,
    4: 0x2ecc71,
    5: 0x3498db,
    6: 0x9b59b6,
    7: 0xe91e63,
    8: 0x1abc9c,
    9: 0x95a5a6,
    10: 0xecf0f1,
    11: 0x16a085,
    12: 0x8e44ad,
    13: 0x6c3483,
    14: 0xd35400,
    15: 0xc0392b,
    16: 0x2980b9,
    17: 0x27ae60,
    18: 0xe67e22,
    19: 0x7f8c8d,
    20: 0xd4ac0d,
    22: 0xe67e22,
    33: 0xc0392b,
    44: 0x2980b9,
    55: 0x8e44ad,
    66: 0x16a085,
    77: 0xd35400,
    88: 0x27ae60,
    99: 0x7f8c8d,
    110: 0xe74c3c,
  };
  if (palette[n] !== undefined) return palette[n];
  // Diğer sayılar için sabit ama ayırt edici renk
  const hue = (n * 47) % 360;
  return hslToHex(hue, 0.55, 0.48);
}

function hslToHex(h: number, s: number, l: number): number {
  const a = s * Math.min(l, 1 - l);
  const f = (k: number) => {
    const t = (k + h / 30) % 12;
    return l - a * Math.max(-1, Math.min(t - 3, Math.min(9 - t, 1)));
  };
  const to255 = (x: number) => Math.round(x * 255);
  return (to255(f(0)) << 16) | (to255(f(8)) << 8) | to255(f(4));
}

function shade(color: number, amount: number): number {
  // amount: -1..1 (negatif koyulaştırır)
  let r = (color >> 16) & 0xff;
  let g = (color >> 8) & 0xff;
  let b = color & 0xff;
  const t = amount < 0 ? 0 : 255;
  const p = Math.abs(amount);
  r = Math.round((t - r) * p + r);
  g = Math.round((t - g) * p + g);
  b = Math.round((t - b) * p + b);
  return (r << 16) | (g << 8) | b;
}

/**
 * N bloğu kompakt bir düzende yerleştirir.
 * Büyük sayılarda daha geniş/sağlam yerleşim (ekrana sığsın).
 */
export function layoutBlocks(n: number): Array<{ col: number; row: number }> {
  if (n <= 0) return [];
  if (n === 1) return [{ col: 0, row: 0 }];

  let w = Math.ceil(Math.sqrt(n));
  // 11 gibi sayılarda daha karakterimsi (dikey) duruş
  if (n >= 10 && n <= 30) {
    w = Math.min(w, 3);
  }
  // Büyük sayılar: daha geniş, daha alçak
  if (n > 50) {
    w = Math.min(Math.ceil(Math.sqrt(n) * 1.35), Math.ceil(n / 6));
    w = Math.max(w, Math.ceil(Math.sqrt(n)));
  }

  const cells: Array<{ col: number; row: number }> = [];
  for (let i = 0; i < n; i++) {
    cells.push({ col: i % w, row: Math.floor(i / w) });
  }
  return cells;
}

/** Ekrana sığacak birim kare boyu */
export function fitUnit(n: number, maxSide = 240): number {
  const cells = layoutBlocks(n);
  const cols = Math.max(...cells.map((c) => c.col)) + 1;
  const rows = Math.max(...cells.map((c) => c.row)) + 1;
  return Math.max(8, Math.floor(maxSide / Math.max(cols, rows)));
}

export class NumberBlock extends Container {
  readonly value: number;
  private readonly unit: number;
  private mood: FaceMood;
  private readonly body: Graphics;
  private readonly faceLayer: Container;
  private readonly valueLabel: Text;
  private time = 0;
  private readonly idle: boolean;
  private baseY = 0;

  constructor(value: number, opts: NumberBlockOptions = {}) {
    super();
    this.value = value;
    // Ekrana sığacak şekilde otomatik ölçek
    const requested = opts.unit ?? 28;
    this.unit = Math.min(requested, fitUnit(value, 240));
    this.mood = opts.mood ?? "happy";
    this.idle = opts.idle ?? true;

    this.body = new Graphics();
    this.faceLayer = new Container();
    this.valueLabel = new Text({
      text: String(value),
      style: new TextStyle({
        fontFamily: "Trebuchet MS, Arial Rounded MT Bold, Arial, sans-serif",
        fontSize: Math.max(18, Math.min(42, this.unit * 1.35)),
        fontWeight: "bold",
        fill: 0x2c3e50,
        stroke: { color: 0xffffff, width: 4 },
      }),
    });
    this.valueLabel.anchor.set(0.5);

    this.addChild(this.body, this.faceLayer, this.valueLabel);
    this.drawBody();
    this.drawFace();
    this.positionLabel();
    this.eventMode = "none";
  }

  private drawBody(): void {
    const u = this.unit;
    const color = bodyColor(this.value);
    const cells = layoutBlocks(this.value);
    const maxCol = Math.max(...cells.map((c) => c.col));
    const maxRow = Math.max(...cells.map((c) => c.row));
    const pad = 2;

    this.body.clear();

    // Gövde blokları
    for (const { col, row } of cells) {
      const x = col * u;
      const y = (maxRow - row) * u; // alttan üste
      const base = color;
      const edge = shade(base, -0.22);
      const top = shade(base, 0.12);

      // gölge/kenar
      this.body.roundRect(x, y, u, u, u * 0.12);
      this.body.fill(edge);
      // ana yüz
      this.body.roundRect(x + pad * 0.4, y + pad * 0.4, u - pad * 0.8, u - pad * 0.8, u * 0.1);
      this.body.fill(base);
      // üst ışık
      this.body.roundRect(x + pad * 0.8, y + pad * 0.8, u - pad * 1.6, (u - pad * 1.6) * 0.35, u * 0.08);
      this.body.fill(top);
    }

    // Hafif dış kontur
    const w = (maxCol + 1) * u;
    const h = (maxRow + 1) * u;
    this.body.roundRect(0, 0, w, h, u * 0.15);
    this.body.stroke({ width: 2, color: shade(color, -0.35), alpha: 0.35 });
  }

  private drawFace(): void {
    const u = this.unit;
    const cells = layoutBlocks(this.value);
    const maxCol = Math.max(...cells.map((c) => c.col));
    const maxRow = Math.max(...cells.map((c) => c.row));
    const w = (maxCol + 1) * u;
    const h = (maxRow + 1) * u;

    // Yüz: üst blok(lar)ın merkezinde (Numberblocks duruşu)
    const cx = w / 2;
    const cy = Math.max(u * 0.55, h * 0.22);

    const eyeGap = u * 0.42;
    const eyeR = u * 0.32;
    const pupilR = eyeR * 0.52;

    for (const side of [-1, 1]) {
      const ex = cx + side * eyeGap;
      const ey = cy;

      const white = new Graphics();
      white.ellipse(ex, ey, eyeR * 1.08, eyeR * 1.25);
      white.fill(0xffffff);
      white.stroke({ width: 2.5, color: 0x222222, alpha: 0.28 });

      const pupil = new Graphics();
      pupil.circle(ex + side * eyeR * 0.1, ey + eyeR * 0.1, pupilR);
      pupil.fill(0x1a1a1a);

      const shine = new Graphics();
      shine.circle(ex + side * eyeR * 0.22 - eyeR * 0.18, ey - pupilR * 0.4, pupilR * 0.38);
      shine.fill(0xffffff, 0.92);

      const brow = new Graphics();
      const browY = ey - eyeR * 1.55;
      const lift = this.mood === "excited" ? -3 : 1;
      brow.moveTo(ex - eyeR * 0.75, browY + lift + eyeR * 0.15);
      brow.quadraticCurveTo(ex, browY - eyeR * 0.2 + lift, ex + eyeR * 0.75, browY + lift + eyeR * 0.1);
      brow.stroke({ width: 3.5, color: 0x2b2b2b, alpha: 0.8, cap: "round" });

      this.faceLayer.addChild(white, pupil, shine, brow);
    }

    const mouth = new Graphics();
    const my = cy + u * 0.62;
    if (this.mood === "excited") {
      mouth.ellipse(cx, my, u * 0.34, u * 0.24);
      mouth.fill(0x3a2018);
      mouth.ellipse(cx, my - u * 0.05, u * 0.24, u * 0.11);
      mouth.fill(0xe26a6a);
    } else if (this.mood === "proud") {
      mouth.moveTo(cx - u * 0.34, my - u * 0.02);
      mouth.quadraticCurveTo(cx, my + u * 0.3, cx + u * 0.34, my - u * 0.02);
      mouth.stroke({ width: 4.5, color: 0x2b2b2b, cap: "round" });
    } else {
      mouth.moveTo(cx - u * 0.3, my - u * 0.02);
      mouth.quadraticCurveTo(cx, my + u * 0.24, cx + u * 0.3, my - u * 0.02);
      mouth.stroke({ width: 4.5, color: 0x2b2b2b, cap: "round" });
    }
    this.faceLayer.addChild(mouth);
  }

  private positionLabel(): void {
    const cells = layoutBlocks(this.value);
    const maxCol = Math.max(...cells.map((c) => c.col));
    const w = (maxCol + 1) * this.unit;
    const maxRow = Math.max(...cells.map((c) => c.row));
    const h = (maxRow + 1) * this.unit;

    // Sayı yüzün altında, gövde ortasında — net okunur
    const fontSize = this.valueLabel.style.fontSize as number;
    const bw = Math.max(this.unit * 2.2, String(this.value).length * fontSize * 0.62 + 18);
    const bh = fontSize * 1.45;
    const bx = w / 2;
    const by = h * (this.value >= 20 ? 0.55 : 0.62);

    const badge = new Graphics();
    badge.roundRect(bx - bw / 2, by - bh / 2, bw, bh, bh / 2);
    badge.fill({ color: 0xffffff, alpha: 0.92 });
    badge.stroke({ width: 3, color: 0x1a1a1a, alpha: 0.35 });

    this.valueLabel.anchor.set(0.5);
    this.valueLabel.x = bx;
    this.valueLabel.y = by;
    // rozet metnin arkasında
    const idx = this.children.indexOf(this.valueLabel);
    this.addChildAt(badge, Math.max(0, idx));
    // metin en üstte kalsın
    this.addChild(this.valueLabel);
  }

  /** Kutlama zıplaması (Faz 0 basit) */
  celebrate(): void {
    this.mood = "excited";
    this.faceLayer.removeChildren();
    this.drawFace();
  }

  setBaseY(y: number): void {
    this.baseY = y;
    this.y = y;
  }

  setLabelVisible(visible: boolean): void {
    this.valueLabel.visible = visible;
  }

  tick(deltaMS: number): void {
    if (!this.idle) return;
    this.time += deltaMS / 1000;
    // Dönüş yok — tutmayı zorlaştırıyordu
    this.rotation = 0;
    this.scale.set(1 + Math.sin(this.time * 2.1) * 0.008);
    this.y = this.baseY + Math.sin(this.time * 2.1) * this.unit * 0.03;
  }
}
