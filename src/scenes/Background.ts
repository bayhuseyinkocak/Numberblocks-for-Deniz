/**
 * Numberland tarzı ferah arka plan: gökyüzü, tepeler, bulutlar.
 */
import { Container, Graphics } from "pixi.js";

export class Background extends Container {
  private clouds: Array<{ g: Graphics; speed: number; baseY: number }> = [];

  constructor(width: number, height: number) {
    super();
    this.drawSky(width, height);
    this.drawSun(width, height);
    this.drawHills(width, height);
    this.drawClouds(width, height);
    this.drawFlowers(width, height);
  }

  private drawSky(w: number, h: number): void {
    const sky = new Graphics();
    // Dikey bantlarla yumuşak gradyan
    const bands = 24;
    for (let i = 0; i < bands; i++) {
      const t = i / (bands - 1);
      const y0 = (h * 0.72 * i) / bands;
      const y1 = (h * 0.72 * (i + 1)) / bands;
      const c = lerpColor(0x5eb3ff, 0xb8e0ff, t);
      sky.rect(0, y0, w, y1 - y0 + 1);
      sky.fill(c);
    }
    this.addChild(sky);
  }

  private drawSun(w: number, h: number): void {
    const sun = new Graphics();
    const x = w * 0.82;
    const y = h * 0.16;
    sun.circle(x, y, h * 0.08);
    sun.fill({ color: 0xffe566, alpha: 0.95 });
    sun.circle(x, y, h * 0.055);
    sun.fill(0xfff2a8);
    // ışınlar
    for (let i = 0; i < 10; i++) {
      const a = (i / 10) * Math.PI * 2;
      const r1 = h * 0.095;
      const r2 = h * 0.13;
      sun.moveTo(x + Math.cos(a) * r1, y + Math.sin(a) * r1);
      sun.lineTo(x + Math.cos(a) * r2, y + Math.sin(a) * r2);
      sun.stroke({ width: 6, color: 0xffe566, alpha: 0.55, cap: "round" });
    }
    this.addChild(sun);
  }

  private drawHills(w: number, h: number): void {
    const back = new Graphics();
    back.moveTo(0, h);
    back.lineTo(0, h * 0.62);
    back.bezierCurveTo(w * 0.2, h * 0.52, w * 0.35, h * 0.7, w * 0.55, h * 0.58);
    back.bezierCurveTo(w * 0.75, h * 0.48, w * 0.9, h * 0.62, w, h * 0.55);
    back.lineTo(w, h);
    back.closePath();
    back.fill(0x7dce6a);
    this.addChild(back);

    const front = new Graphics();
    front.moveTo(0, h);
    front.lineTo(0, h * 0.72);
    front.bezierCurveTo(w * 0.25, h * 0.64, w * 0.45, h * 0.82, w * 0.7, h * 0.7);
    front.bezierCurveTo(w * 0.85, h * 0.64, w * 0.95, h * 0.78, w, h * 0.74);
    front.lineTo(w, h);
    front.closePath();
    front.fill(0x57b84e);
    this.addChild(front);

    const ground = new Graphics();
    ground.rect(0, h * 0.88, w, h * 0.12);
    ground.fill(0x4aa842);
    this.addChild(ground);
  }

  private drawClouds(w: number, h: number): void {
    const positions = [
      { x: w * 0.12, y: h * 0.14, s: 1 },
      { x: w * 0.38, y: h * 0.1, s: 0.8 },
      { x: w * 0.62, y: h * 0.2, s: 1.1 },
      { x: w * 0.88, y: h * 0.12, s: 0.7 },
    ];
    for (const p of positions) {
      const g = new Graphics();
      const s = p.s * (h * 0.045);
      g.ellipse(0, 0, s * 1.6, s * 0.9);
      g.fill(0xffffff, 0.92);
      g.ellipse(-s * 0.9, s * 0.15, s * 1.0, s * 0.7);
      g.fill(0xffffff, 0.92);
      g.ellipse(s * 0.95, s * 0.12, s * 1.1, s * 0.72);
      g.fill(0xffffff, 0.92);
      g.ellipse(0, -s * 0.35, s * 1.15, s * 0.75);
      g.fill(0xffffff, 0.95);
      g.x = p.x;
      g.y = p.y;
      this.addChild(g);
      this.clouds.push({ g, speed: 8 + p.s * 10, baseY: p.y });
    }
  }

  private drawFlowers(w: number, h: number): void {
    const colors = [0xff6b8a, 0xffd166, 0xc792ea, 0x6bcBff];
    for (let i = 0; i < 14; i++) {
      const x = ((i * 97) % w) + 20;
      const y = h * (0.9 + ((i * 13) % 8) * 0.01);
      const g = new Graphics();
      const r = 5 + (i % 3) * 2;
      const petal = colors[i % colors.length];
      for (let p = 0; p < 5; p++) {
        const a = (p / 5) * Math.PI * 2;
        g.ellipse(x + Math.cos(a) * r, y + Math.sin(a) * r, r * 0.7, r * 0.55);
        g.fill(petal);
      }
      g.circle(x, y, r * 0.55);
      g.fill(0xffe08a);
      this.addChild(g);
    }
  }

  update(deltaMS: number, width: number): void {
    for (const c of this.clouds) {
      c.g.x += (c.speed * deltaMS) / 1000;
      if (c.g.x > width + 80) c.g.x = -80;
    }
  }
}

function lerpColor(a: number, b: number, t: number): number {
  const ar = (a >> 16) & 0xff;
  const ag = (a >> 8) & 0xff;
  const ab = a & 0xff;
  const br = (b >> 16) & 0xff;
  const bg = (b >> 8) & 0xff;
  const bb = b & 0xff;
  const r = Math.round(ar + (br - ar) * t);
  const g = Math.round(ag + (bg - ag) * t);
  const bl = Math.round(ab + (bb - ab) * t);
  return (r << 16) | (g << 8) | bl;
}
