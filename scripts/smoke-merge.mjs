/**
 * Faz 1 smoke test: gerçek parça konumlarıyla sürükle-birleştir.
 */
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { writeFileSync } from "node:fs";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9226;
const URL = "http://127.0.0.1:5173/";

const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--disable-gpu",
    `--remote-debugging-port=${PORT}`,
    "--window-size=1280,800",
    "--no-first-run",
    "--user-data-dir=/tmp/chrome-deniz-test4",
    URL,
  ],
  { stdio: ["ignore", "ignore", "ignore"] },
);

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
      const { resolve } = pending.get(m.id);
      pending.delete(m.id);
      resolve(m.result);
    }
  };

  const send = (method, params = {}) => {
    const msgId = ++id;
    return new Promise((resolve) => {
      pending.set(msgId, { resolve });
      ws.send(JSON.stringify({ id: msgId, method, params }));
    });
  };

  await send("Page.enable");
  await send("Runtime.enable");
  await sleep(1000);

  const state = await send("Runtime.evaluate", {
    expression: `(() => {
      const g = window.__mergeGame;
      if (!g) return JSON.stringify({ ok: false, reason: 'no __mergeGame' });
      return JSON.stringify({ ok: true, count: g.pieceCount, positions: g.piecePositions });
    })()`,
    returnByValue: true,
  });
  const before = JSON.parse(state.result.value);
  console.log("BEFORE", before);

  if (!before.ok) throw new Error(before.reason);

  const mouse = (type, x, y, buttons) =>
    send("Input.dispatchMouseEvent", {
      type,
      x,
      y,
      button: "left",
      clickCount: 1,
      buttons,
    });

  const a = before.positions[0];
  const b = before.positions[1];
  // Pixi local == CSS px (autoDensity)
  const p1 = { x: a.x, y: a.y };
  const p2 = { x: b.x, y: b.y };
  console.log("DRAG", p1, "→", p2);

  await mouse("mouseMoved", p1.x, p1.y, 0);
  await sleep(50);
  await mouse("mousePressed", p1.x, p1.y, 1);
  await sleep(50);
  for (let i = 1; i <= 15; i++) {
    const x = p1.x + ((p2.x - p1.x) * i) / 15;
    const y = p1.y + ((p2.y - p1.y) * i) / 15;
    await mouse("mouseMoved", x, y, 1);
    await sleep(20);
  }
  await mouse("mouseReleased", p2.x, p2.y, 0);
  await sleep(900);

  const afterEval = await send("Runtime.evaluate", {
    expression: `(() => {
      const g = window.__mergeGame;
      return JSON.stringify({ count: g.pieceCount, positions: g.piecePositions, winHidden: document.getElementById('win-overlay').hidden });
    })()`,
    returnByValue: true,
  });
  const after = JSON.parse(afterEval.result.value);
  console.log("AFTER", after);

  const shot = await send("Page.captureScreenshot", { format: "png" });
  writeFileSync("/tmp/deniz-merge-ok.png", Buffer.from(shot.data, "base64"));
  console.log("SHOT /tmp/deniz-merge-ok.png");
  console.log(after.count === before.count - 1 ? "MERGE_OK" : "MERGE_FAIL");

  ws.close();
} finally {
  chrome.kill();
}
