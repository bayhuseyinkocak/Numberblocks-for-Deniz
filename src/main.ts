/**
 * Deniz Numberblocks — Faz 1+
 * Serbest sayı seç → 10 blok → sürükle-birleştir → N×10
 */
import "./style.css";
import { Application, Text } from "pixi.js";
import { bodyColor } from "./characters/NumberBlock";
import { MergeGame, createHudText } from "./game/MergeGame";
import { sfx } from "./audio/Sfx";
import { preloadCharacters, hasImage } from "./characters/CharacterFactory";

const canvas = document.getElementById("game") as HTMLCanvasElement;
const pickerEl = document.getElementById("picker") as HTMLDivElement;
const hintEl = document.getElementById("hint") as HTMLDivElement;
const topBarEl = document.getElementById("top-bar") as HTMLElement;
const numInput = document.getElementById("num-input") as HTMLInputElement;

const MIN_N = 1;
const MAX_N = 120;
/** Hızlı erişim çipleri */
const QUICK = [1, 2, 5, 7, 10, 11, 12, 15, 20, 22, 50, 100];

let selected = 11;

const app = new Application();
let game: MergeGame;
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
    // alt kontrol çubuğunun üstünde kalsın
    const barTop = Math.max(0, window.innerHeight * 0.72);
    hudTarget.x = 16;
    hudTarget.y = barTop;
    hudProgress.x = w - 16;
    hudProgress.y = barTop;
  });

  window.addEventListener("resize", () => {
    game.layout(app.screen.width, app.screen.height);
  });
}

function clampN(n: number): number {
  return Math.max(MIN_N, Math.min(MAX_N, Math.round(n)));
}

function startGame(n: number) {
  selected = clampN(n);
  numInput.value = String(selected);
  highlightChip(selected);

  if (game) {
    app.stage.removeChild(game);
    game.destroy({ children: true });
  }

  game = new MergeGame({
    baseNumber: selected,
    count: 10,
    onProgress: (merged) => {
      updateHud(10 - merged);
    },
    onWin: (target) => showWin(target),
  });
  app.stage.addChild(game);
  game.layout(app.screen.width, app.screen.height);
  (window as unknown as { __mergeGame?: MergeGame }).__mergeGame = game;

  app.stage.addChild(hudTarget, hudProgress);
  hideWin();
  updateHud(10);
  hintEl.textContent = hasImage(selected)
    ? `10 tane ${selected}’i birleştir → ${selected * 10}`
    : `10 tane ${selected}’i birleştir → ${selected * 10} · prosedürel karakter`;
}

function updateHud(left = 10) {
  const target = selected * 10;
  hudTarget.text = `Hedef: ${target}`;
  hudProgress.text = `Kalan blok: ${left}`;
}

function showWin(target: number) {
  const overlay = document.getElementById("win-overlay");
  if (!overlay) return;
  overlay.hidden = false;
  const msg = document.getElementById("win-msg");
  if (msg) msg.textContent = `Harika! ${target} oldu!`;
  hintEl.textContent = `Tebrikler! Hepsi birleşti → ${target}`;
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
  pickerEl.innerHTML = "";
  for (const n of QUICK) {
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
    startGame(selected + 1 > MAX_N ? MIN_N : selected + 1);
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
setupNumControls();
setupWinUi();
setupReset();
setupMute();
void topBarEl;
void boot();

// PWA: çevrimdışı için service worker
if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("/sw.js").catch(() => {
      /* yok say */
    });
  });
}
