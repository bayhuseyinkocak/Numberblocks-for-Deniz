/**
 * Toplama birleşmesi: 10 → 1'ler → 5+5 → 10 kontrolü.
 */
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9244;
const URL = "http://127.0.0.1:5173/";

const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--disable-gpu",
    `--remote-debugging-port=${PORT}`,
    "--window-size=1280,800",
    "--no-first-run",
    "--user-data-dir=/tmp/chrome-deniz-m10b",
    URL,
  ],
  { stdio: ["ignore", "ignore", "ignore"] },
);

try {
  await sleep(1500);
  let page;
  for (let i = 0; i < 25; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (page) break;
    } catch {
      /* retry */
    }
    await sleep(200);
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
      pending.get(m.id).resolve(m.result);
      pending.delete(m.id);
    }
  };
  const send = (method, params = {}) => {
    const msgId = ++id;
    return new Promise((resolve) => {
      pending.set(msgId, { resolve });
      ws.send(JSON.stringify({ id: msgId, method, params }));
    });
  };
  const evalJs = async (expression) =>
    (await send("Runtime.evaluate", { expression, returnByValue: true })).result.value;

  await send("Page.enable");
  await send("Runtime.enable");
  await sleep(1000);
  await evalJs(`document.querySelector('[data-mode="split"]').click()`);
  await sleep(300);
  await evalJs(`(() => {
    const i = document.getElementById('num-input');
    i.value = '10';
    i.dispatchEvent(new Event('change', { bubbles: true }));
    return 1;
  })()`);
  await sleep(500);

  const mouse = (type, x, y, buttons) =>
    send("Input.dispatchMouseEvent", {
      type,
      x,
      y,
      button: "left",
      clickCount: 1,
      buttons,
    });

  const swipe = async (x, y) => {
    await mouse("mouseMoved", x - 50, y, 0);
    await sleep(25);
    await mouse("mousePressed", x - 50, y, 1);
    await sleep(25);
    for (let i = 1; i <= 8; i++) await mouse("mouseMoved", x - 50 + (100 * i) / 8, y, 1);
    await mouse("mouseReleased", x + 50, y, 0);
    await sleep(420);
  };
  const tap = async (x, y) => {
    await mouse("mouseMoved", x, y, 0);
    await sleep(30);
    await mouse("mousePressed", x, y, 1);
    await sleep(40);
    await mouse("mouseReleased", x, y, 0);
    await sleep(580);
  };

  for (let s = 0; s < 12; s++) {
    const snap = JSON.parse(await evalJs("JSON.stringify(window.__splitGame.piecePositions)"));
    const t = snap.find((p) => p.value > 1);
    if (!t) break;
    await swipe(t.x, t.y);
    console.log("cut ->", await evalJs("JSON.stringify(window.__splitGame.pieceValues)"));
  }
  for (let s = 0; s < 12; s++) {
    const snap = JSON.parse(await evalJs("JSON.stringify(window.__splitGame.piecePositions)"));
    const t = snap.find((p) => p.value === 1 && !p.collected);
    if (!t) break;
    await tap(t.x, t.y);
    console.log("tap ->", await evalJs("JSON.stringify(window.__splitGame.pieceValues)"));
  }
  await sleep(700);
  const fin = JSON.parse(
    await evalJs(`JSON.stringify({
      v: window.__splitGame.pieceValues,
      pos: window.__splitGame.piecePositions,
      win: !document.getElementById('win-overlay').hidden,
    })`),
  );
  console.log("FINAL", fin.v, "win", fin.win);
  console.log(
    "pos",
    fin.pos.map((p) => `${p.value}@${p.x.toFixed(0)}`).join(" "),
  );

  const has10 = fin.v.includes(10);
  const ok = has10;
  console.log(has10 ? "MERGED_TO_10" : "NOT_10", fin.v);
  console.log(ok ? "COLLECT_MERGE_OK" : "COLLECT_MERGE_FAIL");
  ws.close();
  if (!ok) process.exitCode = 1;
} finally {
  chrome.kill();
}
