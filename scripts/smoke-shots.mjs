/**
 * Faz 3 görsel smoke: birkaç modun ekran görüntüsünü al.
 */
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";
import { writeFileSync, mkdirSync } from "node:fs";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9232;
const URL = "http://127.0.0.1:5173/";
const OUT = "/tmp/deniz-shots";
mkdirSync(OUT, { recursive: true });

const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--disable-gpu",
    `--remote-debugging-port=${PORT}`,
    "--window-size=1280,800",
    "--no-first-run",
    "--user-data-dir=/tmp/chrome-deniz-f3s",
    URL,
  ],
  { stdio: ["ignore", "ignore", "ignore"] },
);

const modes = ["bond", "missing", "times", "pyramid", "circles", "timesTable"];

try {
  await sleep(1500);
  let page;
  for (let i = 0; i < 30; i++) {
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json/list`)).json();
      page = list.find((t) => t.type === "page" && t.webSocketDebuggerUrl);
      if (page) break;
    } catch {}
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

  await send("Page.enable");
  await send("Runtime.enable");
  await sleep(1800);

  for (const mode of modes) {
    await send("Runtime.evaluate", {
      expression: `document.querySelector('.rail-btn[data-mode="${mode}"]')?.click()`,
    });
    await sleep(900);
    const shot = await send("Page.captureScreenshot", { format: "png" });
    const buf = Buffer.from(shot.data, "base64");
    const path = `${OUT}/${mode}.png`;
    writeFileSync(path, buf);
    console.log("saved", path, buf.length);
  }

  ws.close();
  console.log("SHOTS OK");
} catch (e) {
  console.error("SHOT FAIL", e);
  process.exitCode = 1;
} finally {
  chrome.kill("SIGTERM");
}
