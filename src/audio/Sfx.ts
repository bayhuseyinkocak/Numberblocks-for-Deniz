/**
 * Oyun sesleri — Web Audio ile üretilir, dosya bağımlılığı yok.
 * Mobilde ilk dokunuşta AudioContext açılır.
 */
export type SfxName =
  | "grab"
  | "drop"
  | "merge"
  | "mergeBig"
  | "slice"
  | "deny"
  | "win"
  | "ui";

class Sfx {
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private _muted = false;

  get muted(): boolean {
    return this._muted;
  }

  set muted(v: boolean) {
    this._muted = v;
    if (this.master) this.master.gain.value = v ? 0 : 0.55;
  }

  /** İlk kullanıcı etkileşiminde çağır */
  unlock(): void {
    if (!this.ctx) {
      const Ctor =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext })
          .webkitAudioContext;
      if (!Ctor) return;
      this.ctx = new Ctor();
      this.master = this.ctx.createGain();
      this.master.gain.value = this._muted ? 0 : 0.55;
      this.master.connect(this.ctx.destination);
    }
    if (this.ctx.state === "suspended") void this.ctx.resume();
  }

  play(name: SfxName): void {
    if (this._muted) return;
    this.unlock();
    const ctx = this.ctx;
    if (!ctx || !this.master) return;

    switch (name) {
      case "grab":
        this.blip(420, 0.06, "triangle", 0.2);
        break;
      case "drop":
        this.blip(280, 0.07, "sine", 0.15);
        break;
      case "merge":
        this.pop();
        break;
      case "mergeBig":
        this.pop(true);
        break;
      case "slice":
        this.blip(920, 0.14, "sawtooth", 0.11, 180);
        this.blip(1400, 0.08, "triangle", 0.08, 400);
        break;
      case "deny":
        this.blip(170, 0.12, "square", 0.1, 110);
        break;
      case "win":
        this.fanfare();
        break;
      case "ui":
        this.blip(520, 0.05, "square", 0.12);
        break;
    }
  }

  private blip(
    freq: number,
    dur: number,
    type: OscillatorType,
    gain: number,
    slideTo?: number,
  ): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    const osc = ctx.createOscillator();
    const g = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(40, slideTo), t + dur);
    g.gain.setValueAtTime(gain, t);
    g.gain.exponentialRampToValueAtTime(0.001, t + dur);
    osc.connect(g);
    g.connect(this.master!);
    osc.start(t);
    osc.stop(t + dur + 0.02);
  }

  private pop(big = false): void {
    const ctx = this.ctx!;
    const t = ctx.currentTime;
    // tık
    this.blip(big ? 220 : 320, 0.05, "square", 0.18, big ? 120 : 180);
    // parlak üst
    this.blip(big ? 660 : 520, 0.12, "triangle", 0.16, big ? 990 : 780);
    // hafif gürültü patlaması
    const noiseDur = big ? 0.12 : 0.07;
    const buffer = ctx.createBuffer(1, ctx.sampleRate * noiseDur, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    for (let i = 0; i < data.length; i++) {
      data[i] = (Math.random() * 2 - 1) * (1 - i / data.length);
    }
    const src = ctx.createBufferSource();
    src.buffer = buffer;
    const ng = ctx.createGain();
    ng.gain.value = big ? 0.12 : 0.08;
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = big ? 1200 : 900;
    src.connect(filter);
    filter.connect(ng);
    ng.connect(this.master!);
    src.start(t);
  }

  private fanfare(): void {
    const notes = [523.25, 659.25, 783.99, 1046.5]; // C E G C
    notes.forEach((f, i) => {
      const t0 = this.ctx!.currentTime + i * 0.12;
      window.setTimeout(() => {
        this.blip(f, 0.22, "triangle", 0.2);
        this.blip(f / 2, 0.18, "sine", 0.1);
      }, i * 120);
      void t0;
    });
    window.setTimeout(() => this.blip(1046.5, 0.35, "triangle", 0.18, 1568), 480);
    window.setTimeout(() => this.pop(true), 200);
  }
}

export const sfx = new Sfx();
