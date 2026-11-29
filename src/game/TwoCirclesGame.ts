/**
 * İki Daire — iki hedef toplam, dışarıdaki sayıları dairelere sürükle.
 * Her iki daire de tutunca kazanırsın.
 */
import { Container, FederatedPointerEvent, Graphics, Rectangle, Text } from "pixi.js";
import { Background } from "../scenes/Background";
import { sfx } from "../audio/Sfx";
import { createCharacter, type GameCharacter } from "../characters/CharacterFactory";
import { makeText, panel, randInt, shuffle, clamp } from "./ui";

export interface TwoCirclesGameOptions {
  onProgress?: (leftSum: number, rightSum: number, t1: number, t2: number) => void;
  onWin?: (t1: number, t2: number) => void;
}

interface Piece {
  id: number;
  value: number;
  block: GameCharacter;
  dragging: boolean;
  homeX: number;
  homeY: number;
  grabR: number;
  inCircle: 0 | 1 | 2; // 0 = dışarı, 1/2 = daire
}

export class TwoCirclesGame extends Container {
  private readonly onProgress?: (leftSum: number, rightSum: number, t1: number, t2: number) => void;
  private readonly onWin?: (t1: number, t2: number) => void;

  private bg: Background;
  private board: Container;
  private fx: Container;
  private pieces: Piece[] = [];
  private nextId = 1;
  private dragPiece: Piece | null = null;
  private dragOffX = 0;
  private dragOffY = 0;
  private t1 = 0;
  private t2 = 0;
  private leftR = 100;
  private rightR = 100;
  private leftX = 0;
  private rightX = 0;
  private circY = 0;
  private leftLabel!: Text;
  private rightLabel!: Text;
  private statusLabel!: Text;
  private won = false;
  private viewW = 800;
  private viewH = 600;

  constructor(opts: TwoCirclesGameOptions) {
    super();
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
      this.generate(width, height);
      this.spawnPieces(width, height);
    } else {
      this.placeCircles(width, height);
      for (const p of this.pieces) {
        if (p.inCircle === 0) {
          p.block.x = clamp(p.block.x, 40, width - 40);
          p.block.setBaseY(clamp(p.block.y, height * 0.55, height - 60));
        }
      }
    }
    this.bind(width, height);
  }

  update(): void {
    /* */
  }

  private generate(width: number, height: number): void {
    // hedefler
    this.t1 = randInt(12, 22);
    this.t2 = randInt(16, 30);
    void width;
    void height;
  }

  private placeCircles(width: number, height: number): void {
    this.leftR = Math.min(width * 0.22, height * 0.2, 140);
    this.rightR = this.leftR;
    this.leftX = width * 0.28;
    this.rightX = width * 0.72;
    this.circY = height * 0.36;
  }

  private spawnPieces(width: number, height: number): void {
    this.placeCircles(width, height);
    this.board.removeChildren().forEach((c) => c.destroy({ children: true }));
    this.pieces = [];

    // Sol küme: t1, sağ küme: t2
    const leftParts = partition(this.t1, randInt(3, 4));
    const rightParts = partition(this.t2, randInt(3, 4));
    const values = shuffle([...leftParts, ...rightParts]);

    // Daireler
    this.drawCircle(this.leftX, this.circY, this.leftR, 0x3498db);
    this.drawCircle(this.rightX, this.circY, this.rightR, 0x9b59b6);

    // Hedef yazısı dairenin ÜSTÜNDE — blokların altında kalmasın
    this.leftLabel = makeText(`Hedef ${this.t1}`, 28, 0xffffff);
    this.leftLabel.anchor.set(0.5);
    this.leftLabel.x = this.leftX;
    this.leftLabel.y = this.circY - this.leftR - 18;
    this.board.addChild(this.leftLabel);

    this.rightLabel = makeText(`Hedef ${this.t2}`, 28, 0xffffff);
    this.rightLabel.anchor.set(0.5);
    this.rightLabel.x = this.rightX;
    this.rightLabel.y = this.circY - this.rightR - 18;
    this.board.addChild(this.rightLabel);

    this.statusLabel = makeText("Sayıları dairelere sürükle", 18, 0xffffff);
    this.statusLabel.anchor.set(0.5);
    this.statusLabel.x = width / 2;
    this.statusLabel.y = height * 0.16;
    this.board.addChild(this.statusLabel);

    // Parçalar — alt şeritte
    const unit = width < 500 ? 14 : 18;
    const n = values.length;
    const cols = Math.min(n, width < 500 ? 4 : 6);
    const marginX = Math.max(width * 0.1, 40);
    const cellW = (width - marginX * 2) / cols;
    const cellH = 48;
    const startY = height * 0.58;

    values.forEach((val, i) => {
      const col = i % cols;
      const row = Math.floor(i / cols);
      const x = marginX + cellW * col + cellW / 2;
      const y = startY + row * (cellH + 16) + cellH / 2;

      const block = createCharacter(val, { unit, mood: "happy", idle: true });
      block.eventMode = "none";
      const bounds = block.getBounds();
      block.pivot.set(bounds.width / 2, bounds.height / 2);
      block.x = x;
      block.setBaseY(y);
      const grabR = Math.max(bounds.width, bounds.height) * 0.5;
      block.hitArea = new Rectangle(-grabR, -grabR, grabR * 2, grabR * 2);

      const piece: Piece = {
        id: this.nextId++,
        value: val,
        block,
        dragging: false,
        homeX: x,
        homeY: y,
        grabR,
        inCircle: 0,
      };
      this.board.addChild(block);
      this.pieces.push(piece);
    });

    this.notifyProgress();
  }

  private drawCircle(x: number, y: number, r: number, color: number): void {
    const g = new Graphics();
    g.circle(x, y, r);
    g.fill({ color, alpha: 0.35 });
    g.stroke({ color: 0xffffff, width: 5, alpha: 0.9 });
    this.board.addChild(g);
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
      const d = Math.hypot(p.block.x - px, p.block.y - py);
      const r = Math.max(p.grabR, 40) + 28;
      if (d > r) continue;
      const score = d + Math.min(20, p.grabR * 0.2);
      if (score < bestScore) {
        bestScore = score;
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
    piece.block.scale.set(1.1);
    this.board.addChild(piece.block);
    this.dragOffX = piece.block.x - local.x;
    this.dragOffY = piece.block.y - local.y;
    sfx.play("grab");
  }

  private onMove(e: FederatedPointerEvent, width: number, height: number): void {
    const piece = this.dragPiece;
    if (!piece) return;
    const local = e.getLocalPosition(this);
    piece.block.x = clamp(local.x + this.dragOffX, 24, width - 24);
    piece.block.setBaseY(clamp(local.y + this.dragOffY, 60, height - 30));
    piece.block.rotation = 0;
  }

  private onUp(_width: number, height: number): void {
    const piece = this.dragPiece;
    if (!piece) return;
    piece.dragging = false;
    piece.block.scale.set(1);
    this.dragPiece = null;

    // daireye düştü mü?
    const dL = Math.hypot(piece.block.x - this.leftX, piece.block.y - this.circY);
    const dR = Math.hypot(piece.block.x - this.rightX, piece.block.y - this.circY);

    if (dL < this.leftR * 0.92) {
      piece.inCircle = 1;
      // daire içinde hafif yerleştir
      const ang = Math.random() * Math.PI * 2;
      const rr = this.leftR * 0.35 * Math.random();
      piece.block.x = this.leftX + Math.cos(ang) * rr;
      piece.block.setBaseY(this.circY + Math.sin(ang) * rr);
    } else if (dR < this.rightR * 0.92) {
      piece.inCircle = 2;
      const ang = Math.random() * Math.PI * 2;
      const rr = this.rightR * 0.35 * Math.random();
      piece.block.x = this.rightX + Math.cos(ang) * rr;
      piece.block.setBaseY(this.circY + Math.sin(ang) * rr);
    } else {
      piece.inCircle = 0;
      // alt alana geri
      const y = clamp(piece.block.y, height * 0.55, height - 50);
      piece.block.setBaseY(y);
      piece.homeX = piece.block.x;
      piece.homeY = y;
    }

    sfx.play("drop");
    this.checkWin();
  }

  private checkWin(): void {
    let leftSum = 0;
    let rightSum = 0;
    for (const p of this.pieces) {
      if (p.inCircle === 1) leftSum += p.value;
      else if (p.inCircle === 2) rightSum += p.value;
    }
    this.leftLabel.text = `${leftSum} / ${this.t1}`;
    this.rightLabel.text = `${rightSum} / ${this.t2}`;
    this.leftLabel.style.fontSize = 28;
    this.rightLabel.style.fontSize = 28;
    this.notifyProgress(leftSum, rightSum);

    const allIn = this.pieces.every((p) => p.inCircle !== 0);
    if (allIn && leftSum === this.t1 && rightSum === this.t2) {
      this.won = true;
      this.statusLabel.text = "Mükemmel! İkisi de tuttu!";
      sfx.play("win");
      for (const p of this.pieces) p.block.celebrate();
      for (let i = 0; i < 16; i++) {
        const g = new Graphics();
        g.circle(0, 0, 5 + Math.random() * 8);
        g.fill({ color: [0x2ecc71, 0xf1c40f, 0xe74c3c, 0x3498db][i % 4] });
        g.x = this.viewW * (0.15 + Math.random() * 0.7);
        g.y = this.viewH * (0.15 + Math.random() * 0.5);
        this.fx.addChild(g);
      }
      this.onWin?.(this.t1, this.t2);
    } else if (allIn) {
      this.statusLabel.text = `Henüz değil: ${leftSum} / ${rightSum}`;
      sfx.play("deny");
    } else {
      this.statusLabel.text = "Sayıları dairelere sürükle";
    }
  }

  private notifyProgress(leftSum?: number, rightSum?: number): void {
    let l = leftSum ?? 0;
    let r = rightSum ?? 0;
    if (leftSum === undefined) {
      for (const p of this.pieces) {
        if (p.inCircle === 1) l += p.value;
        else if (p.inCircle === 2) r += p.value;
      }
    }
    this.onProgress?.(l, r, this.t1, this.t2);
  }
}

/** n'i k adet pozitif parçaya böl */
function partition(n: number, k: number): number[] {
  const parts: number[] = [];
  let left = n;
  for (let i = 0; i < k - 1; i++) {
    const max = left - (k - 1 - i);
    const v = randInt(1, Math.max(1, Math.floor(max)));
    parts.push(v);
    left -= v;
  }
  parts.push(Math.max(1, left));
  // toplamı garanti et
  const sum = parts.reduce((a, b) => a + b, 0);
  if (sum !== n) parts[parts.length - 1] += n - sum;
  return parts;
}

// panel importunu kullanmak için (gerekirse)
void panel;
