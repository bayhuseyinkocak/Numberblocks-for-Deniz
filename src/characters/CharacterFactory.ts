/**
 * Hibrit karakter: orijinal Numberblocks görseli varsa onu,
 * yoksa prosedürel NumberBlock kullanır.
 */
import { Assets, Container, Sprite, Texture } from "pixi.js";
import { NumberBlock, type NumberBlockOptions, type FaceMood } from "./NumberBlock";

export interface GameCharacter extends Container {
  readonly value: number;
  tick(deltaMS: number): void;
  setBaseY(y: number): void;
  setLabelVisible(visible: boolean): void;
  celebrate(): void;
  /** tutma yarıçapı (merkeze göre, px) */
  readonly grabRadius: number;
}

const missing = new Set<number>();
const textures = new Map<number, Texture>();
const available = new Set<number>();

/** Manifest yok; bilinen yüklü set döner */
export function loadedNumbers(): number[] {
  return [...available].sort((a, b) => a - b);
}

export function hasImage(n: number): boolean {
  return available.has(n);
}

/**
 * public/characters/{n}.png dosyalarını yükler.
 * Dosya yoksa / 404 ise prosedürel fallback kullanılır.
 * Sınırlı eşzamanlılık: 121 isteğin aynı anda patlaması
 * (hepsi başarısız olabilir) yerine 8'li gruplar halinde.
 */
export async function preloadCharacters(rangeMax = 120): Promise<Set<number>> {
  let next = 0;
  const worker = async () => {
    while (next <= rangeMax) {
      const n = next++;
      try {
        const tex = await Assets.load<Texture>(`/characters/${n}.png`);
        textures.set(n, tex);
        available.add(n);
        missing.delete(n);
      } catch {
        missing.add(n);
      }
    }
  };
  await Promise.all(Array.from({ length: 8 }, worker));
  return available;
}

/** Görsel karakter — resmi Numberblocks sprite */
export class ImageCharacter extends Container implements GameCharacter {
  readonly value: number;
  private readonly sprite: Sprite;
  private readonly idle: boolean;
  private time = 0;
  private baseY = 0;
  private readonly homeScale: number;
  private readonly _grabRadius: number;

  constructor(
    value: number,
    texture: Texture,
    opts: { unit: number; idle?: boolean; mood?: FaceMood },
  ) {
    super();
    this.value = value;
    this.idle = opts.idle ?? true;
    this.sprite = new Sprite(texture);
    this.sprite.anchor.set(0.5);
    this.addChild(this.sprite);

    const u = opts.unit;
    const targetH =
      value >= 100 ? u * 9 : value >= 20 ? u * 7 : value >= 10 ? u * 6.2 : u * 5.2;
    const scale = targetH / Math.max(1, texture.height);
    this.homeScale = scale;
    this.sprite.scale.set(scale);

    this._grabRadius = Math.max(this.sprite.width, this.sprite.height) * 0.5;
    this.eventMode = "none";
    void opts.mood;
  }

  get grabRadius(): number {
    return this._grabRadius;
  }

  setBaseY(y: number): void {
    this.baseY = y;
    this.y = y;
  }

  setLabelVisible(_visible: boolean): void {
    void _visible;
  }

  celebrate(): void {
    const start = performance.now();
    const dur = 700;
    const tick = () => {
      const t = Math.min(1, (performance.now() - start) / dur);
      const bounce = 1 + Math.sin(t * Math.PI * 3) * 0.12 * (1 - t);
      this.sprite.scale.set(this.homeScale * bounce);
      this.rotation = Math.sin(t * Math.PI * 4) * 0.08;
      if (t < 1) requestAnimationFrame(tick);
      else {
        this.sprite.scale.set(this.homeScale);
        this.rotation = 0;
      }
    };
    requestAnimationFrame(tick);
  }

  tick(deltaMS: number): void {
    if (!this.idle) return;
    this.time += deltaMS / 1000;
    this.rotation = 0;
    this.y = this.baseY + Math.sin(this.time * 2.1) * 3.5;
    const s = this.homeScale * (1 + Math.sin(this.time * 2.1) * 0.008);
    this.sprite.scale.set(s);
  }
}

/** Oyun içi karakter üretir: varsa PNG, yoksa prosedürel blok */
export function createCharacter(
  value: number,
  opts: NumberBlockOptions & { unit: number },
): GameCharacter {
  const tex = textures.get(value);
  if (tex && available.has(value)) {
    return new ImageCharacter(value, tex, {
      unit: opts.unit,
      idle: opts.idle,
      mood: opts.mood,
    });
  }
  const block = new NumberBlock(value, opts);
  // Prosedürel karakterde rakam her zaman görünür
  block.setLabelVisible(true);
  return adaptProcedural(block);
}

function adaptProcedural(block: NumberBlock): GameCharacter {
  const bounds = block.getBounds();
  const r = Math.max(bounds.width, bounds.height) * 0.5;
  Object.defineProperty(block, "grabRadius", {
    get: () => r,
  });
  return block as unknown as GameCharacter & NumberBlock;
}

export { NumberBlock };
