/**
 * Ninja Böl tam zincir: 8 → 1'lere kadar kes, zaferi doğrula.
 */
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9228;
const URL = "http://127.0.0.1:5173/";

const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--disable-gpu",
    `--remote-debugging-port=${PORT}`,
    "--window-size=1280,800",
    "--no-first-run",
    "--user-data-dir=/tmp/chrome-deniz-split2",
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
  const evalJs = async (expression) => {
    const r = await send("Runtime.evaluate", {
      expression,
      returnByValue: true,
    });
    return r.result.value;
  };

  await send("Page.enable");
  await send("Runtime.enable");
  await sleep(1000);

  await evalJs(`document.querySelector('[data-mode="split"]').click()`);
  await sleep(400);
  await evalJs(`(() => {
    const input = document.getElementById('num-input');
    input.value = '8';
    input.dispatchEvent(new Event('change', { bubbles: true }));
    return true;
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

  const swipeThrough = async (x, y, dx = 140) => {
    const x1 = x - dx / 2;
    const x2 = x + dx / 2;
    await mouse("mouseMoved", x1, y, 0);
    await sleep(30);
    await mouse("mousePressed", x1, y, 1);
    await sleep(30);
    for (let i = 1; i <= 12; i++) {
      await mouse("mouseMoved", x1 + ((x2 - x1) * i) / 12, y, 1);
      await sleep(16);
    }
    await mouse("mouseReleased", x2, y, 0);
    await sleep(450);
  };

  // en büyük parçayı kes; 1'leri dokunarak topla
  for (let step = 0; step < 24; step++) {
    const snap = JSON.parse(
      await evalJs(`(() => {
        const g = window.__splitGame;
        return JSON.stringify({
          count: g.pieceCount,
          values: g.pieceValues,
          positions: g.piecePositions,
          winHidden: document.getElementById('win-overlay').hidden,
          winMsg: document.getElementById('win-msg').textContent,
        });
      })()`),
    );
    console.log(`STEP ${step}`, snap.count, snap.values, "win?", !snap.winHidden);

    if (!snap.winHidden) {
      console.log("WIN_MSG", snap.winMsg);
      console.log("CHAIN_OK");
      ws.close();
      process.exit(0);
    }

    const target =
      snap.positions.find((p) => p.value > 1 && !p.collected) ||
      snap.positions.find((p) => p.value === 1 && !p.collected);
    if (!target) {
      console.log("NO_TARGET", snap);
      break;
    }

    // 1 ise dokun (tap), değilse kes
    if (target.value === 1) {
      await mouse("mouseMoved", target.x, target.y, 0);
      await sleep(30);
      await mouse("mousePressed", target.x, target.y, 1);
      await sleep(40);
      await mouse("mouseReleased", target.x, target.y, 0);
      await sleep(450);
      continue;
    }
    // dikey kesme de dene — yön serbest
    if (step % 2 === 0) {
      // yatay
      await swipeThrough(target.x, target.y, 150);
    } else {
      // dikey
      const y1 = target.y - 75;
      const y2 = target.y + 75;
      await mouse("mouseMoved", target.x, y1, 0);
      await sleep(30);
      await mouse("mousePressed", target.x, y1, 1);
      await sleep(30);
      for (let i = 1; i <= 12; i++) {
        await mouse("mouseMoved", target.x, y1 + ((y2 - y1) * i) / 12, 1);
        await sleep(16);
      }
      await mouse("mouseReleased", target.x, y2, 0);
      await sleep(450);
    }
  }

  const final = JSON.parse(
    await evalJs(`(() => {
      const g = window.__splitGame;
      return JSON.stringify({
        values: g.pieceValues,
        winHidden: document.getElementById('win-overlay').hidden,
        winMsg: document.getElementById('win-msg').textContent,
      });
    })()`),
  );
  console.log("FINAL", final);
  const ok = !final.winHidden;
  console.log(ok ? "CHAIN_OK" : "CHAIN_FAIL");
  ws.close();
  if (!ok) process.exitCode = 1;
} finally {
  chrome.kill();
}
