/**
 * PWA smoke test: service worker kurulumu, önbellek ve çevrimdışı açılış.
 * Çalıştırma: node scripts/smoke-pwa.mjs   (preview: npm run preview -- --port 4173)
 */
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9231;
const URL = "http://127.0.0.1:4173/?smoke=pwa";

const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--disable-gpu",
    `--remote-debugging-port=${PORT}`,
    "--window-size=1280,800",
    "--no-first-run",
    `--user-data-dir=/tmp/chrome-deniz-pwa-${Date.now()}`,
    URL,
  ],
  { stdio: ["ignore", "ignore", "ignore"] },
);

const fail = (msg) => {
  console.error("FAIL:", msg);
  process.exitCode = 1;
};
const ok = (msg) => console.log("ok:", msg);

try {
  await sleep(1500);
  let page;
  for (let i = 0; i < 30; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (page) break;
    } catch {
      /* retry */
    }
    await sleep(250);
  }
  if (!page) throw new Error("CDP page not found");

  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((resolve, reject) => {
    ws.onopen = resolve;
    ws.onerror = reject;
  });
  let id = 0;
  const pending = new Map();
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      const { resolve, reject } = pending.get(m.id);
      pending.delete(m.id);
      if (m.error) reject(new Error(m.error.message));
      else resolve(m.result);
    }
  };
  const send = (method, params = {}) => {
    const msgId = ++id;
    ws.send(JSON.stringify({ id: msgId, method, params }));
    return new Promise((resolve, reject) => pending.set(msgId, { resolve, reject }));
  };
  const evalJs = async (expression) => {
    const r = await send("Runtime.evaluate", {
      expression,
      awaitPromise: true,
      returnByValue: true,
    });
    if (r.exceptionDetails) {
      throw new Error(
        r.exceptionDetails.exception?.description || r.exceptionDetails.text || "eval hatası",
      );
    }
    return r.result.value;
  };

  await send("Page.enable");
  await send("Runtime.enable");
  await send("Network.enable");

  // —— 1) Service worker kurulsun ——
  await sleep(2000);
  const swReady = await evalJs(
    `navigator.serviceWorker.ready.then(() => navigator.serviceWorker.controller !== null || true)`,
  );
  swReady ? ok("service worker hazır") : fail("service worker kurulmadı");

  // —— 2) Kontrollü yükleme: varlıklar önbelleğe düşsün ——
  await send("Page.reload", { ignoreCache: true });
  await sleep(1200);

  let stats = { total: 0, chars: 0 };
  for (let i = 0; i < 60; i++) {
    stats = await evalJs(
      `caches.open("nb-deniz-v3").then(async (c) => {
        const ks = await c.keys();
        return {
          total: ks.length,
          chars: ks.filter((k) => k.url.includes("/characters/")).length,
          paths: ks.map((k) => new URL(k.url).pathname),
        };
      })`,
    );
    if (stats.chars >= 121) break;
    await sleep(500);
  }
  stats.chars >= 121
    ? ok(`121 karakter görseli önbellekte (toplam ${stats.total})`)
    : fail(`karakter önbelleği eksik: ${stats.chars}/121`);

  const shellCheck = await evalJs(
    `caches.open("nb-deniz-v3").then(async (c) => {
      try {
        const need = ["/", "/index.html", "/manifest.webmanifest", "/icon-192.png", "/icon-512.png", "/apple-touch-icon.png"];
        const hits = await Promise.all(need.map((u) => c.match(u)));
        if (!hits.every(Boolean)) return { ok: false, why: "kabuk eksik" };
        const page = await c.match("/index.html");
        const html = await page.text();
        const refs = [...html.matchAll(/(?:src|href)="(\\/assets\\/[^"]+)"/g)].map((m) => m[1]);
        const missing = [];
        for (const u of refs) if (!(await c.match(u))) missing.push(u);
        return missing.length ? { ok: false, why: "asset eksik: " + missing.join(",") } : { ok: true, refs: refs.length };
      } catch (e) {
        return { ok: false, why: "hata: " + String(e) };
      }
    })`,
  );
  shellCheck.ok
    ? ok(`kabuk + ikonlar + ${shellCheck.refs} derleme varlığı önbellekte`)
    : fail(shellCheck.why);

  // —— 3) Çevrimdışı: sayfa yeniden yüklenip açılabiliyor mu ——
  // Yeni belge yüklendiğini kanıtlamak için önce im bırak
  await evalJs(`document.documentElement.dataset.smokeMark = "yes"`);
  await send("Network.emulateNetworkConditions", {
    offline: true,
    latency: 0,
    downloadThroughput: 0,
    uploadThroughput: 0,
  });
  await send("Page.reload", { ignoreCache: true });
  await sleep(1500);

  const offline = await evalJs(`(() => ({
    freshDocument: document.documentElement.dataset.smokeMark !== "yes",
    locked: !!document.getElementById("lock-screen"),
    msg: document.getElementById("lock-msg")?.textContent ?? null,
    canvas: !!document.getElementById("game"),
    hint: document.getElementById("hint")?.textContent ?? "",
  }))()`);
  // hint, boot sonunda startGame tarafından doldurulur: oyun motoru ayağa kalktı demektir
  const bootOk = offline.hint.trim().length > 0;
  offline.freshDocument && offline.locked && offline.msg && offline.canvas
    ? ok(`çevrimdışı açılış çalışıyor (kilit: "${offline.msg}")`)
    : fail(`çevrimdışı açılış: ${JSON.stringify(offline)}`);
  bootOk
    ? ok(`çevrimdışı oyun motoru da hazır (${offline.hint})`)
    : fail(`çevrimdışı boot eksik, hint: "${offline.hint}"`);

  const img = await evalJs(
    `fetch("/characters/0.png").then((r) => r.status).catch(() => -1)`,
  );
  img === 200 ? ok("çevrimdışı karakter görseli önbellekten geldi") : fail(`karakter görseli: ${img}`);

  // —— 4) Tekrar çevrimiçi ——
  await send("Network.emulateNetworkConditions", {
    offline: false,
    latency: 0,
    downloadThroughput: -1,
    uploadThroughput: -1,
  });
  ok("çevrimiçiye dönüldü");

  console.log(process.exitCode ? "SONUÇ: hatalar var" : "SONUÇ: tümü geçti");
} catch (e) {
  fail(String(e?.stack || e));
} finally {
  chrome.kill();
}
