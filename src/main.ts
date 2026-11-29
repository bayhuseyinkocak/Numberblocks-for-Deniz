/**
 * Deniz Numberblocks — Faz 3
 * 8 oyun: Birleştir, Ninja Böl, Sayı Bağı, Eksik Sayı,
 * Çarpım Arena, Piramit, İki Daire, Çarpım Tablosu.
 */
import "./style.css";
import { Application, Text, Container } from "pixi.js";
import { bodyColor } from "./characters/NumberBlock";
import { MergeGame, createHudText } from "./game/MergeGame";
import { SplitGame } from "./game/SplitGame";
import { QuizGame } from "./game/QuizGame";
import { TimesArenaGame } from "./game/TimesArenaGame";
import { PyramidGame } from "./game/PyramidGame";
import { TwoCirclesGame } from "./game/TwoCirclesGame";
import { TimesTableGame } from "./game/TimesTableGame";
import { sfx } from "./audio/Sfx";
import { preloadCharacters, hasImage } from "./characters/CharacterFactory";
import { initLock } from "./lock";

type GameMode =
  | "merge"
  | "split"
  | "bond"
  | "missing"
  | "times"
  | "pyramid"
  | "circles"
  | "timesTable";

type ActiveGame = {
  layout(width: number, height: number): void;
  update(deltaMS: number, width: number, height: number): void;
  destroy(options?: { children?: boolean }): void;
} & Container;

const canvas = document.getElementById("game") as HTMLCanvasElement;
const pickerEl = document.getElementById("picker") as HTMLDivElement;
const hintEl = document.getElementById("hint") as HTMLDivElement;
const subtitleEl = document.getElementById("subtitle") as HTMLParagraphElement;
const topBarEl = document.getElementById("top-bar") as HTMLElement;
const numInput = document.getElementById("num-input") as HTMLInputElement;
const numPickerWrap = document.querySelector(".num-picker") as HTMLElement | null;

const MIN_N = 1;
const MAX_N = 120;
const SPLIT_MIN = 2;
const SPLIT_MAX = 60;
const TIMES_MIN = 2;
const TIMES_MAX = 12;
const QUICK = [1, 2, 5, 7, 10, 11, 12, 15, 20, 22, 50, 100];
const TIMES_QUICK = [2, 3, 4, 5, 6, 7, 8, 9, 10];

/** Mod başına UI / metin ayarları */
const MODE_META: Record<
  GameMode,
  {
    subtitle: string;
    hint: string;
    usesPicker: boolean;
    pickerLabel: string;
    min: number;
    max: number;
    quick: number[];
    defaultN: number;
  }
> = {
  merge: {
    subtitle: "Sürükle ve birleştir",
    hint: "",
    usesPicker: true,
    pickerLabel: "Sayı",
    min: MIN_N,
    max: MAX_N,
    quick: QUICK,
    defaultN: 11,
  },
  split: {
    subtitle: "Parmağınla kes, ikiye böl",
    hint: "Kes → bölünür. 1'lere dokun → sağda 5 ve 10 olsun!",
    usesPicker: true,
    pickerLabel: "Sayı",
    min: SPLIT_MIN,
    max: SPLIT_MAX,
    quick: QUICK.filter((n) => n >= SPLIT_MIN && n <= SPLIT_MAX),
    defaultN: 20,
  },
  bond: {
    subtitle: "Doğru iki sayıyı seç",
    hint: "? + ? = toplam · 5 seçenekten ikisini işaretle",
    usesPicker: false,
    pickerLabel: "Sayı",
    min: 1,
    max: 120,
    quick: QUICK,
    defaultN: 15,
  },
  missing: {
    subtitle: "Eksik sayıyı bul",
    hint: "12 + ? = 20 · doğru rakamı seç",
    usesPicker: false,
    pickerLabel: "Sayı",
    min: 1,
    max: 120,
    quick: QUICK,
    defaultN: 20,
  },
  times: {
    subtitle: "Katları yakala",
    hint: "Sadece N'nin katlarına dokun",
    usesPicker: true,
    pickerLabel: "Kök",
    min: TIMES_MIN,
    max: TIMES_MAX,
    quick: TIMES_QUICK,
    defaultN: 3,
  },
  pyramid: {
    subtitle: "Altta sayılar, üstte toplamlar",
    hint: "Üstteki kutu = alttaki ikisinin toplamı",
    usesPicker: false,
    pickerLabel: "Sayı",
    min: 1,
    max: 120,
    quick: QUICK,
    defaultN: 4,
  },
  circles: {
    subtitle: "Sayıları dairelere sürükle",
    hint: "İki dairenin toplamı hedefe ulaşsın",
    usesPicker: false,
    pickerLabel: "Sayı",
    min: 1,
    max: 120,
    quick: QUICK,
    defaultN: 18,
  },
  timesTable: {
    subtitle: "Çarpım tablosunu doldur",
    hint: "Cevapları doğru satıra sürükle",
    usesPicker: true,
    pickerLabel: "Kök",
    min: TIMES_MIN,
    max: TIMES_MAX,
    quick: TIMES_QUICK,
    defaultN: 4,
  },
};

const ALL_MODES = Object.keys(MODE_META) as GameMode[];

let mode: GameMode = "merge";
let selected = 11;

const app = new Application();
let game: ActiveGame | null = null;
let hudProgress: Text;
let hudTarget: Text;

async function boot() {
  await app.init({
    canvas,
    background: 0x7ec8ff,
    resizeTo: window,
    antialias: true,
    resolution: Math.min(window.devicePixelRatio || 1, 2),
    autoDensity: true,
  });

  const loaded = await preloadCharacters(MAX_N);
  const nImg = loaded.size;
  hintEl.textContent = nImg
    ? `${nImg} karakter orijinal görselle oynuyor`
    : "Karakter atölyesi hazır";

  hudTarget = createHudText("", 16);
  hudProgress = createHudText("", 16);
  hudTarget.anchor.set(0, 0.5);
  hudProgress.anchor.set(1, 0.5);

  app.stage.eventMode = "static";
  app.stage.hitArea = app.screen;

  startGame(selected);

  app.ticker.add(() => {
    if (game) game.update(app.ticker.deltaMS, app.screen.width, app.screen.height);
    const w = app.screen.width;
    const barTop = Math.max(0, window.innerHeight * 0.72);
    // sol oyun rayının (yaklaşık 72px) sağında kalsın
    hudTarget.x = 88;
    hudTarget.y = barTop;
    hudProgress.x = w - 16;
    hudProgress.y = barTop;
  });

  window.addEventListener("resize", () => {
    game?.layout(app.screen.width, app.screen.height);
  });
}

function clampN(n: number): number {
  const meta = MODE_META[mode];
  return Math.max(meta.min, Math.min(meta.max, Math.round(n)));
}

function applyModeUi(): void {
  const meta = MODE_META[mode];
  subtitleEl.textContent = meta.subtitle;
  if (meta.usesPicker) {
    numPickerWrap?.removeAttribute("hidden");
    if (numPickerWrap) numPickerWrap.style.display = "";
    numInput.min = String(meta.min);
    numInput.max = String(meta.max);
    const label = document.querySelector(".num-label");
    if (label) label.textContent = meta.pickerLabel;
    numInput.value = String(selected);
    buildPicker();
  } else {
    if (numPickerWrap) numPickerWrap.style.display = "none";
    pickerEl.innerHTML = "";
  }
}

function setMode(next: GameMode) {
  if (mode === next) return;
  mode = next;
  document.querySelectorAll<HTMLButtonElement>(".rail-btn").forEach((btn) => {
    btn.classList.toggle("active", btn.dataset.mode === mode);
  });

  const meta = MODE_META[mode];
  if (!meta.usesPicker) {
    selected = meta.defaultN;
  } else {
    selected = clampN(meta.defaultN === selected ? selected : meta.defaultN);
    // önceki seçim aralık dışındaysa varsayılana dön
    if (selected < meta.min || selected > meta.max) selected = meta.defaultN;
    // times / timesTable için makul varsayılan
    if (mode === "times" || mode === "timesTable") {
      if (selected < TIMES_MIN || selected > TIMES_MAX) selected = meta.defaultN;
    }
  }

  sfx.unlock();
  sfx.play("ui");
  applyModeUi();
  startGame(selected);
}

function startGame(n: number) {
  const meta = MODE_META[mode];
  selected = meta.usesPicker ? clampN(n) : meta.defaultN;
  if (meta.usesPicker) {
    numInput.value = String(selected);
    highlightChip(selected);
  }

  if (game) {
    app.stage.removeChild(game);
    game.destroy({ children: true });
    game = null;
  }

  switch (mode) {
    case "merge": {
      const merge = new MergeGame({
        baseNumber: selected,
        count: 10,
        onProgress: (merged) => updateHud(10 - merged),
        onWin: (target) => showWin(`Harika! ${target} oldu!`, "Hepsini tek sayıda birleştirdin."),
      });
      game = merge;
      updateHud(10);
      hintEl.textContent = hasImage(selected)
        ? `10 tane ${selected}’i birleştir → ${selected * 10}`
        : `10 tane ${selected}’i birleştir → ${selected * 10} · prosedürel karakter`;
      break;
    }
    case "split": {
      const split = new SplitGame({
        startNumber: selected,
        onProgress: (ones, total) => updateSplitHud(ones, total),
        onWin: () => showWin("Harika! Hepsini topladın!", "1'leri böldün, sağda 5 ve 10 yaptın."),
      });
      game = split;
      updateSplitHud(0, selected);
      hintEl.textContent = MODE_META.split.hint;
      break;
    }
    case "bond": {
      const quiz = new QuizGame({
        kind: "bond",
        rounds: 10,
        onProgress: (correct, round, total) =>
          updateQuizHud(correct, round, total),
        onWin: (correct, total) =>
          showWin(
            `${total} sorudan ${correct} tanesini doğru bildin!`,
            correct === total ? "Mükemmel! Numberblocks seninle gurur duyuyor." : "Tekrar dene, daha da iyi olacaksın.",
          ),
      });
      game = quiz;
      updateQuizHud(0, 1, 10);
      hintEl.textContent = MODE_META.bond.hint;
      break;
    }
    case "missing": {
      const quiz = new QuizGame({
        kind: "missing",
        rounds: 10,
        onProgress: (correct, round, total) => updateQuizHud(correct, round, total),
        onWin: (correct, total) =>
          showWin(
            `${total} sorudan ${correct} tanesini doğru bildin!`,
            correct === total ? "Süpersin! Eksik sayıyı hep buldun." : "Biraz daha pratik yapalım.",
          ),
      });
      game = quiz;
      updateQuizHud(0, 1, 10);
      hintEl.textContent = MODE_META.missing.hint;
      break;
    }
    case "times": {
      const arena = new TimesArenaGame({
        base: selected,
        onProgress: (found, total) => {
          hudTarget.text = `Hedef: ${selected}’in katları`;
          hudProgress.text = `Bulunan: ${found} / ${total}`;
        },
        onWin: (base) =>
          showWin(`Bravo! ${base}’in tüm katları`, `${base}×1 … ${base}×10 hepsi bulundu.`),
      });
      game = arena;
      hudTarget.text = `Hedef: ${selected}’in katları`;
      hudProgress.text = `Bulunan: 0 / 10`;
      hintEl.textContent = MODE_META.times.hint;
      break;
    }
    case "pyramid": {
      const pyr = new PyramidGame({
        baseCount: 4,
        onProgress: (filled, total) => {
          hudTarget.text = `Hedef: piramidi doldur`;
          hudProgress.text = `Dolu: ${filled} / ${total}`;
        },
        onWin: () => showWin("Piramit tamamlandı!", "Tüm toplamlar doğru."),
      });
      game = pyr;
      hudTarget.text = `Hedef: piramidi doldur`;
      hudProgress.text = `Dolu: 0`;
      hintEl.textContent = MODE_META.pyramid.hint;
      break;
    }
    case "circles": {
      const circ = new TwoCirclesGame({
        onProgress: (l, r, t1, t2) => {
          hudTarget.text = `Hedef: ${t1} ve ${t2}`;
          hudProgress.text = `Şu an: ${l} · ${r}`;
        },
        onWin: (t1, t2) => showWin(`Harika! ${t1} ve ${t2}`, "İki daire de tam tuttu."),
      });
      game = circ;
      hudTarget.text = `Hedef: iki daire`;
      hudProgress.text = `Sürükle…`;
      hintEl.textContent = MODE_META.circles.hint;
      break;
    }
    case "timesTable": {
      const tt = new TimesTableGame({
        base: selected,
        onProgress: (filled, total) => {
          hudTarget.text = `Hedef: ${selected} çarpım tablosu`;
          hudProgress.text = `Dolu: ${filled} / ${total}`;
        },
        onWin: (base) => showWin(`Bravo! ${base} çarpım tablosu`, "Tüm satırlar doğru."),
      });
      game = tt;
      hudTarget.text = `Hedef: ${selected} çarpım tablosu`;
      hudProgress.text = `Dolu: 0 / 10`;
      hintEl.textContent = MODE_META.timesTable.hint;
      break;
    }
  }

  if (!game) return;
  app.stage.addChild(game);
  game.layout(app.screen.width, app.screen.height);
  app.stage.addChild(hudTarget, hudProgress);
  hideWin();
}

function updateHud(left = 10) {
  const target = selected * 10;
  hudTarget.text = `Hedef: ${target}`;
  hudProgress.text = `Kalan blok: ${left}`;
}

function updateSplitHud(done = 0, total = 1) {
  hudTarget.text = `Hedef: hepsi 1 olsun`;
  hudProgress.text = `Biten: ${done} / ${total}`;
}

function updateQuizHud(correct = 0, round = 1, total = 10) {
  hudTarget.text = `Doğru: ${correct}`;
  hudProgress.text = `Soru: ${Math.min(round, total)} / ${total}`;
}

function showWin(msg: string, desc: string) {
  const overlay = document.getElementById("win-overlay");
  if (!overlay) return;
  overlay.hidden = false;
  const msgEl = document.getElementById("win-msg");
  const descEl = document.getElementById("win-desc");
  if (msgEl) msgEl.textContent = msg;
  if (descEl) descEl.textContent = desc;
  hintEl.textContent = msg;
}

function hideWin() {
  const overlay = document.getElementById("win-overlay");
  if (overlay) overlay.hidden = true;
}

function highlightChip(n: number) {
  pickerEl.querySelectorAll(".chip").forEach((el) => {
    el.classList.toggle("active", Number((el as HTMLElement).textContent) === n);
  });
}

function buildPicker() {
  const meta = MODE_META[mode];
  pickerEl.innerHTML = "";
  for (const n of meta.quick) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "chip";
    btn.textContent = String(n);
    btn.style.setProperty("--c", `#${bodyColor(n).toString(16).padStart(6, "0")}`);
    btn.addEventListener("click", () => {
      sfx.unlock();
      sfx.play("ui");
      startGame(n);
    });
    pickerEl.appendChild(btn);
  }
  highlightChip(selected);
}

function setupModeButtons() {
  document.querySelectorAll<HTMLButtonElement>(".rail-btn").forEach((btn) => {
    btn.addEventListener("click", () => {
      const next = btn.dataset.mode as GameMode | undefined;
      if (next && ALL_MODES.includes(next)) setMode(next);
    });
  });
}

function setupNumControls() {
  const minus = document.getElementById("btn-minus") as HTMLButtonElement;
  const plus = document.getElementById("btn-plus") as HTMLButtonElement;
  const play = document.getElementById("btn-play") as HTMLButtonElement;

  const commit = () => {
    const raw = Number(numInput.value);
    const n = clampN(Number.isFinite(raw) ? raw : selected);
    startGame(n);
    sfx.unlock();
    sfx.play("ui");
  };

  minus.addEventListener("click", () => {
    startGame(selected - 1);
    sfx.unlock();
    sfx.play("ui");
  });
  plus.addEventListener("click", () => {
    startGame(selected + 1);
    sfx.unlock();
    sfx.play("ui");
  });
  play.addEventListener("click", commit);
  numInput.addEventListener("change", commit);
  numInput.addEventListener("keydown", (e) => {
    if (e.key === "Enter") {
      e.preventDefault();
      commit();
    }
  });
}

function setupWinUi() {
  const overlay = document.getElementById("win-overlay") as HTMLDivElement;
  const again = document.getElementById("btn-again") as HTMLButtonElement;
  const next = document.getElementById("btn-next") as HTMLButtonElement;
  again.addEventListener("click", () => {
    sfx.play("ui");
    hideWin();
    startGame(selected);
  });
  next.addEventListener("click", () => {
    sfx.play("ui");
    hideWin();
    const meta = MODE_META[mode];
    if (!meta.usesPicker) {
      startGame(selected);
      return;
    }
    startGame(selected + 1 > meta.max ? meta.min : selected + 1);
  });
  overlay.addEventListener("click", (e) => {
    if (e.target === overlay) hideWin();
  });
}

function setupReset() {
  const btn = document.getElementById("btn-reset") as HTMLButtonElement;
  btn.addEventListener("click", () => {
    sfx.unlock();
    sfx.play("ui");
    hideWin();
    startGame(selected);
  });
}

function setupMute() {
  const btn = document.getElementById("btn-mute") as HTMLButtonElement;
  const sync = () => {
    btn.textContent = sfx.muted ? "Ses kapalı" : "Ses";
    btn.setAttribute("aria-pressed", String(sfx.muted));
    btn.classList.toggle("muted", sfx.muted);
  };
  btn.addEventListener("click", () => {
    sfx.unlock();
    sfx.muted = !sfx.muted;
    if (!sfx.muted) sfx.play("ui");
    sync();
  });
  sync();
}

buildPicker();
setupModeButtons();
setupNumControls();
setupWinUi();
setupReset();
setupMute();
void topBarEl;
void boot();

// Kilit ekranı: desen veya PIN ile açılış
initLock(() => {
  sfx.unlock();
  sfx.play("ui");
});

// PWA: çevrimdışı için service worker
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js", { updateViaCache: "none" }).catch(() => {
      /* yok say */
    });
  });
}
