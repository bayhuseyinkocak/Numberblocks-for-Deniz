/**
 * Kilit ekranı smoke test: kurulum (desen + PIN) ve açılış akışı.
 * Çalıştırma: node scripts/smoke-lock.mjs   (preview: npm run preview -- --port 4173)
 */
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { writeFileSync } from "node:fs";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9227;
const URL = "http://127.0.0.1:4173/?smoke=lock";
const SHOTS = "/tmp/nb-lock-shots";

const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--disable-gpu",
    `--remote-debugging-port=${PORT}`,
    "--window-size=1280,800",
    "--no-first-run",
    `--user-data-dir=/tmp/chrome-deniz-lock-${Date.now()}`,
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
  await sleep(1200);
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
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.text);
    return r.result.value;
  };

  await send("Page.enable");
  await send("Runtime.enable");

  const mouse = async (type, x, y) => {
    await send("Input.dispatchMouseEvent", {
      type,
      x,
      y,
      button: "left",
      buttons: type === "mouseReleased" ? 0 : 1,
      clickCount: 1,
    });
    await sleep(40);
  };
  const clickAt = async (x, y) => {
    await mouse("mousePressed", x, y);
    await mouse("mouseReleased", x, y);
    await sleep(80);
  };
  const dragPath = async (pts) => {
    await mouse("mousePressed", pts[0].x, pts[0].y);
    for (const p of pts.slice(1)) {
      const steps = 4;
      const prev = pts[pts.indexOf(p) - 1] ?? pts[0];
      for (let s = 1; s <= steps; s++) {
        await send("Input.dispatchMouseEvent", {
          type: "mouseMoved",
          x: prev.x + ((p.x - prev.x) * s) / steps,
          y: prev.y + ((p.y - prev.y) * s) / steps,
          button: "left",
          buttons: 1,
        });
        await sleep(25);
      }
    }
    await mouse("mouseReleased", pts[pts.length - 1].x, pts[pts.length - 1].y);
    await sleep(120);
  };
  const shot = async (name) => {
    const r = await send("Page.captureScreenshot", { format: "png" });
    writeFileSync(`${SHOTS}/${name}.png`, Buffer.from(r.data, "base64"));
  };
  const state = () =>
    evalJs(`(() => {
      const q = (s) => document.querySelector(s);
      return {
        msg: q("#lock-msg")?.textContent,
        err: q("#lock-msg")?.classList.contains("error"),
        locked: !q("#lock-screen")?.hidden,
        patternVisible: !q("#lock-pattern")?.hidden,
        pinVisible: !q("#lock-pin")?.hidden,
        tabsVisible: !q("#lock-tabs")?.hidden,
        pinFilled: [...q("#pin-dots").children].filter((c) => c.classList.contains("on")).length,
        record: localStorage.getItem("nb-deniz-lock-v1"),
      };
    })()`);
  const dotCenters = () =>
    evalJs(`(() => [...document.querySelectorAll("#lock-pattern .lock-dot")].map((el) => {
      const r = el.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    }))()`);
  const pinKey = async (label) => {
    const pt = await evalJs(`(() => {
      const btns = [...document.querySelectorAll("#pin-pad .pin-key")];
      const b = btns.find((el) => el.textContent.trim() === ${JSON.stringify(label)});
      if (!b) return null;
      const r = b.getBoundingClientRect();
      return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
    })()`);
    if (!pt) throw new Error(`PIN key ${label} yok`);
    await clickAt(pt.x, pt.y);
  };

  const mkdir = await import("node:fs/promises").then((fs) => fs.mkdir(SHOTS, { recursive: true }));
  void mkdir;

  // —— 1) İlk açılış: kurulum ——
  let s = await state();
  s.msg === "Parmağınla bir desen çiz (en az 4 nokta)" && s.patternVisible && !s.tabsVisible
    ? ok("kurulum ekranı (desen)")
    : fail(`kurulum ekranı beklenmiyordu: ${JSON.stringify(s)}`);

  const dots = await dotCenters();
  const L = [dots[0], dots[1], dots[2], dots[5]];
  await dragPath(L);
  s = await state();
  s.msg === "Şimdi aynısını tekrar çiz" ? ok("desen 1. çizim") : fail(`desen onayı: ${s.msg}`);
  await shot("1-pattern-first");

  await dragPath(L);
  s = await state();
  s.msg === "4 haneli PIN kodunu gir" && s.pinVisible
    ? ok("desen tekrarı eşleşti → PIN kurulumu")
    : fail(`desen tekrarı: ${JSON.stringify(s)}`);
  await shot("2-pin-setup");

  for (const k of ["1", "2", "3", "4"]) await pinKey(k);
  s = await state();
  s.msg === "PIN'i tekrar gir" ? ok("PIN 1. giriş") : fail(`PIN onayı: ${s.msg}`);

  for (const k of ["1", "2", "3", "4"]) await pinKey(k);
  s = await state();
  !s.locked && s.record ? ok("kurulum tamam → oyun açıldı") : fail(`kurulum sonu: ${JSON.stringify(s)}`);
  await shot("3-unlocked");

  // —— 2) Yeniden yükleme: kilit açma ——
  await send("Page.reload", { ignoreCache: true });
  await sleep(1500);
  s = await state();
  s.locked && s.tabsVisible && s.msg === "Desenini çiz" && s.patternVisible
    ? ok("kilit ekranı (son yöntem: desen)")
    : fail(`kilit ekranı: ${JSON.stringify(s)}`);
  await shot("4-lock-pattern");

  // yanlış desen
  const W = [dots[2], dots[5], dots[8], dots[7]];
  await dragPath(W);
  s = await state();
  s.err && s.locked ? ok("yanlış desen reddedildi") : fail(`yanlış desen: ${JSON.stringify(s)}`);
  await shot("5-wrong-pattern");

  // PIN sekmesi: yanlış PIN
  await evalJs(`[...document.querySelectorAll(".lock-tab")].find((t) => t.dataset.method === "pin").click()`);
  await sleep(100);
  for (const k of ["9", "9", "9", "9"]) await pinKey(k);
  s = await state();
  s.err && s.locked && s.msg === "PIN tutmadı, tekrar dene"
    ? ok("yanlış PIN reddedildi")
    : fail(`yanlış PIN: ${JSON.stringify(s)}`);

  // doğru PIN
  for (const k of ["1", "2", "3", "4"]) await pinKey(k);
  s = await state();
  !s.locked ? ok("PIN ile açıldı") : fail(`doğru PIN: ${JSON.stringify(s)}`);
  await shot("6-unlocked-pin");

  // —— 3) doğru desenle de açılabiliyor mu ——
  await send("Page.reload", { ignoreCache: true });
  await sleep(1500);
  await evalJs(`[...document.querySelectorAll(".lock-tab")].find((t) => t.dataset.method === "pattern").click()`);
  await sleep(100);
  await dragPath(L);
  s = await state();
  !s.locked ? ok("doğru desen ile açıldı") : fail(`doğru desen: ${JSON.stringify(s)}`);

  console.log(process.exitCode ? "SONUÇ: hatalar var" : "SONUÇ: tümü geçti");
} catch (e) {
  fail(String(e?.stack || e));
} finally {
  wsClose();
  chrome.kill();
}

function wsClose() {
  /* kapanışta krom kapanınca ws düşer */
}
