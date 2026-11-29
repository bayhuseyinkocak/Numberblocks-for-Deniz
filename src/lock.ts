/**
 * Kilit ekranı — desen çizme + 4 haneli PIN.
 * İlk açılışta kurulum (desen, sonra PIN); sonraki açılışlarda çocuk
 * ister desenle ister PIN ile açar. Bu kilit yerel ve semboliktir;
 * asıl erişim koruması Cloudflare Access'tedir.
 */

export type LockMethod = "pattern" | "pin";

type Phase =
  | "setup-pattern"
  | "setup-pattern-confirm"
  | "setup-pin"
  | "setup-pin-confirm"
  | "unlock";

type LockRecord = {
  patternHash: string;
  pinHash: string;
  lastMethod: LockMethod;
};

const STORAGE_KEY = "nb-deniz-lock-v1";
const MIN_PATTERN = 4;
const PIN_LEN = 4;

function loadRecord(): LockRecord | null {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<LockRecord>;
    if (!parsed.patternHash || !parsed.pinHash) return null;
    return {
      patternHash: parsed.patternHash,
      pinHash: parsed.pinHash,
      lastMethod: parsed.lastMethod === "pin" ? "pin" : "pattern",
    };
  } catch {
    return null;
  }
}

function saveRecord(rec: LockRecord) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(rec));
  } catch {
    /* özel mod vb. — yoksay */
  }
}

function fnv1a(text: string): string {
  let h = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    h ^= text.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16);
}

async function hashSecret(text: string): Promise<string> {
  const salted = `nb-deniz:${text}`;
  if (globalThis.crypto?.subtle) {
    const data = new TextEncoder().encode(salted);
    const digest = await crypto.subtle.digest("SHA-256", data);
    return [...new Uint8Array(digest)]
      .map((b) => b.toString(16).padStart(2, "0"))
      .join("");
  }
  // HTTP LAN bağlamında crypto.subtle yoktur
  return `fnv:${fnv1a(salted)}`;
}

export function initLock(onUnlocked?: () => void): void {
  const screen = document.getElementById("lock-screen") as HTMLDivElement;
  const msgEl = document.getElementById("lock-msg") as HTMLParagraphElement;
  const tabsEl = document.getElementById("lock-tabs") as HTMLDivElement;
  const patternEl = document.getElementById("lock-pattern") as HTMLDivElement;
  const patternSvg = patternEl.querySelector("svg") as SVGSVGElement;
  const pinEl = document.getElementById("lock-pin") as HTMLDivElement;
  const pinDots = document.getElementById("pin-dots") as HTMLDivElement;
  const pinPad = document.getElementById("pin-pad") as HTMLDivElement;
  const card = screen.querySelector(".lock-card") as HTMLDivElement;
  const uiEl = document.getElementById("ui") as HTMLDivElement;

  let record = loadRecord();
  let phase: Phase = record ? "unlock" : "setup-pattern";
  let method: LockMethod = record?.lastMethod ?? "pattern";
  let patternFirst: number[] | null = null;
  let patternHashPending = "";
  let pinFirst = "";
  let pinBuf = "";
  let patternBuf: number[] = [];
  let drawing = false;
  let tip = { x: 50, y: 50 };

  // —— 3×3 nokta ızgarası ——
  const dots: HTMLDivElement[] = [];
  for (let i = 0; i < 9; i++) {
    const dot = document.createElement("div");
    dot.className = "lock-dot";
    dot.style.left = `${((i % 3) + 0.5) * (100 / 3)}%`;
    dot.style.top = `${(Math.floor(i / 3) + 0.5) * (100 / 3)}%`;
    patternEl.appendChild(dot);
    dots.push(dot);
  }

  const dotCenter = (i: number) => ({
    x: ((i % 3) + 0.5) * (100 / 3),
    y: (Math.floor(i / 3) + 0.5) * (100 / 3),
  });

  function drawLines() {
    const pts = patternBuf.map(dotCenter);
    const parts: string[] = [];
    for (let i = 1; i < pts.length; i++) {
      parts.push(
        `<line x1="${pts[i - 1].x}" y1="${pts[i - 1].y}" x2="${pts[i].x}" y2="${pts[i].y}"/>`,
      );
    }
    if (drawing && pts.length > 0) {
      const last = pts[pts.length - 1];
      parts.push(`<line x1="${last.x}" y1="${last.y}" x2="${tip.x}" y2="${tip.y}"/>`);
    }
    patternSvg.innerHTML = parts.join("");
  }

  function syncDots() {
    dots.forEach((d, i) => d.classList.toggle("on", patternBuf.includes(i)));
    drawLines();
  }

  function clearPattern() {
    patternBuf = [];
    drawing = false;
    syncDots();
  }

  function padPoint(e: PointerEvent) {
    const r = patternEl.getBoundingClientRect();
    return {
      x: ((e.clientX - r.left) / r.width) * 100,
      y: ((e.clientY - r.top) / r.height) * 100,
    };
  }

  function hitDot(p: { x: number; y: number }): number | null {
    const HIT = 13;
    for (let i = 0; i < 9; i++) {
      if (patternBuf.includes(i)) continue;
      const c = dotCenter(i);
      const dx = p.x - c.x;
      const dy = p.y - c.y;
      if (dx * dx + dy * dy <= HIT * HIT) return i;
    }
    return null;
  }

  async function finishPattern() {
    if (!drawing) return;
    drawing = false;
    drawLines();
    const seq = patternBuf.join("");
    if (patternBuf.length < MIN_PATTERN) {
      clearPattern();
      setMessage(`En az ${MIN_PATTERN} nokta seç`, true);
      return;
    }
    if (phase === "setup-pattern") {
      patternFirst = [...patternBuf];
      setPhase("setup-pattern-confirm");
    } else if (phase === "setup-pattern-confirm") {
      if (patternFirst && seq === patternFirst.join("")) {
        patternHashPending = await hashSecret(`pattern:${seq}`);
        patternFirst = null;
        setPhase("setup-pin");
      } else {
        patternFirst = null;
        clearPattern();
        setPhase("setup-pattern");
        setMessage("Desenler aynı olmadı, baştan çiz", true);
        shake();
      }
    } else {
      const ok = record ? (await hashSecret(`pattern:${seq}`)) === record.patternHash : false;
      if (ok) {
        record = { ...record!, lastMethod: "pattern" };
        saveRecord(record);
        finish();
      } else {
        clearPattern();
        setMessage("Desen tutmadı, tekrar dene", true);
        shake();
      }
    }
    if (phase === "setup-pattern-confirm" || phase === "unlock") syncDots();
    clearPattern();
  }

  patternEl.addEventListener("pointerdown", (e) => {
    e.preventDefault();
    patternEl.setPointerCapture(e.pointerId);
    drawing = true;
    patternBuf = [];
    tip = padPoint(e);
    const hit = hitDot(tip);
    if (hit !== null) patternBuf.push(hit);
    syncDots();
  });
  patternEl.addEventListener("pointermove", (e) => {
    if (!drawing) return;
    tip = padPoint(e);
    const hit = hitDot(tip);
    if (hit !== null) patternBuf.push(hit);
    drawLines();
    dots.forEach((d, i) => d.classList.toggle("on", patternBuf.includes(i)));
  });
  const endPointer = () => void finishPattern();
  patternEl.addEventListener("pointerup", endPointer);
  patternEl.addEventListener("pointercancel", endPointer);

  // —— PIN tuş takımı ——
  const padKeys = ["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "⌫"];
  for (const key of padKeys) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "pin-key" + (key === "C" || key === "⌫" ? " fn" : "");
    btn.textContent = key;
    if (key === "C") btn.setAttribute("aria-label", "Temizle");
    if (key === "⌫") btn.setAttribute("aria-label", "Son rakamı sil");
    btn.addEventListener("click", () => {
      if (key === "C") pinBuf = "";
      else if (key === "⌫") pinBuf = pinBuf.slice(0, -1);
      else if (pinBuf.length < PIN_LEN) pinBuf += key;
      syncPin();
      if (pinBuf.length === PIN_LEN) void submitPin();
    });
    pinPad.appendChild(btn);
  }

  function syncPin() {
    [...pinDots.children].forEach((el, i) => el.classList.toggle("on", i < pinBuf.length));
  }

  async function submitPin() {
    const entered = pinBuf;
    pinBuf = "";
    syncPin();
    if (phase === "setup-pin") {
      pinFirst = entered;
      setPhase("setup-pin-confirm");
      return;
    }
    if (phase === "setup-pin-confirm") {
      if (entered === pinFirst) {
        const pinHash = await hashSecret(`pin:${entered}`);
        saveRecord({
          patternHash: patternHashPending,
          pinHash,
          lastMethod: method,
        });
        record = loadRecord();
        pinFirst = "";
        finish();
      } else {
        pinFirst = "";
        setPhase("setup-pin");
        setMessage("PIN'ler aynı olmadı, baştan gir", true);
        shake();
      }
      return;
    }
    const ok = record ? (await hashSecret(`pin:${entered}`)) === record.pinHash : false;
    if (ok) {
      record = { ...record!, lastMethod: "pin" };
      saveRecord(record);
      finish();
    } else {
      setMessage("PIN tutmadı, tekrar dene", true);
      shake();
    }
  }

  document.addEventListener("keydown", (e) => {
    if (screen.hidden || phase === "setup-pattern" || phase === "setup-pattern-confirm") return;
    if (phase === "unlock" && method !== "pin") return;
    if (/^[0-9]$/.test(e.key) && pinBuf.length < PIN_LEN) {
      pinBuf += e.key;
      syncPin();
      if (pinBuf.length === PIN_LEN) void submitPin();
    } else if (e.key === "Backspace") {
      pinBuf = pinBuf.slice(0, -1);
      syncPin();
    }
  });

  // —— Sekmeler ——
  tabsEl.querySelectorAll<HTMLButtonElement>(".lock-tab").forEach((tab) => {
    tab.addEventListener("click", () => {
      const next = tab.dataset.method as LockMethod;
      if (next !== "pattern" && next !== "pin") return;
      method = next;
      pinBuf = "";
      syncPin();
      clearPattern();
      render();
    });
  });

  function setMessage(text: string, error = false) {
    msgEl.textContent = text;
    msgEl.classList.toggle("error", error);
  }

  function shake() {
    card.classList.remove("shake");
    void card.offsetWidth;
    card.classList.add("shake");
  }

  function render() {
    const setup = phase !== "unlock";
    tabsEl.hidden = setup;
    const showPattern =
      setup ? phase === "setup-pattern" || phase === "setup-pattern-confirm" : method === "pattern";
    patternEl.hidden = !showPattern;
    pinEl.hidden = showPattern;
    tabsEl.querySelectorAll<HTMLButtonElement>(".lock-tab").forEach((tab) => {
      tab.classList.toggle("active", tab.dataset.method === method);
      tab.setAttribute("aria-selected", String(tab.dataset.method === method));
    });
    if (phase === "setup-pattern") setMessage("Parmağınla bir desen çiz (en az 4 nokta)");
    else if (phase === "setup-pattern-confirm") setMessage("Şimdi aynısını tekrar çiz");
    else if (phase === "setup-pin") setMessage("4 haneli PIN kodunu gir");
    else if (phase === "setup-pin-confirm") setMessage("PIN'i tekrar gir");
    else setMessage(method === "pattern" ? "Desenini çiz" : "PIN kodunu gir");
  }

  function setPhase(next: Phase) {
    phase = next;
    pinBuf = "";
    syncPin();
    clearPattern();
    render();
  }

  function finish() {
    screen.hidden = true;
    uiEl.removeAttribute("inert");
    onUnlocked?.();
  }

  uiEl.setAttribute("inert", "");
  render();
}
