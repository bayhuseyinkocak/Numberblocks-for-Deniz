/**
 * Faz 3 smoke: 8 oyun modunu raydan aç, konsol hatası ve DOM kontrolü.
 */
import { spawn } from "node:child_process";
import { setTimeout as sleep } from "node:timers/promises";

const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const PORT = 9231;
const URL = "http://127.0.0.1:5173/";

const chrome = spawn(
  CHROME,
  [
    "--headless=new",
    "--disable-gpu",
    `--remote-debugging-port=${PORT}`,
    "--window-size=1280,800",
    "--no-first-run",
    "--user-data-dir=/tmp/chrome-deniz-f3",
    URL,
  ],
  { stdio: ["ignore", "ignore", "ignore"] },
);

const modes = ["merge", "split", "bond", "missing", "times", "pyramid", "circles", "timesTable"];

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
  const consoleErrors = [];
  ws.onmessage = (ev) => {
    const m = JSON.parse(ev.data);
    if (m.id && pending.has(m.id)) {
      pending.get(m.id).resolve(m.result);
      pending.delete(m.id);
    }
    if (m.method === "Runtime.exceptionThrown") {
      consoleErrors.push(m.params.exceptionDetails?.text || "exception");
    }
    if (m.method === "Runtime.consoleAPICalled" && m.params.type === "error") {
      consoleErrors.push(JSON.stringify(m.params.args?.map((a) => a.value ?? a.description)));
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
  await sleep(1500);

  const results = [];
  for (const mode of modes) {
    const r = await send("Runtime.evaluate", {
      expression: `(() => {
        const btn = document.querySelector('.rail-btn[data-mode="${mode}"]');
        if (!btn) return JSON.stringify({ mode: "${mode}", ok: false, reason: "no button" });
        btn.click();
        return JSON.stringify({ mode: "${mode}", ok: true, active: btn.classList.contains("active") });
      })()`,
      returnByValue: true,
    });
    await sleep(600);
    const r2 = await send("Runtime.evaluate", {
      expression: `(() => {
        const canvas = document.getElementById("game");
        const active = document.querySelector(".rail-btn.active")?.dataset.mode;
        const hint = document.getElementById("hint")?.textContent || "";
        const subtitle = document.getElementById("subtitle")?.textContent || "";
        return JSON.stringify({
          mode: "${mode}",
          active,
          canvasW: canvas?.width || 0,
          canvasH: canvas?.height || 0,
          hint: hint.slice(0, 80),
          subtitle: subtitle.slice(0, 40),
          winHidden: document.getElementById("win-overlay")?.hidden !== false,
        });
      })()`,
      returnByValue: true,
    });
    results.push({ click: JSON.parse(r.result.value), state: JSON.parse(r2.result.value) });
    console.log(mode, JSON.parse(r.result.value), JSON.parse(r2.result.value));
  }

  // Bond quiz: ilk iki çipe tıkla
  await send("Runtime.evaluate", {
    expression: `(() => {
      document.querySelector('.rail-btn[data-mode="bond"]').click();
    })()`,
  });
  await sleep(500);
  const quizClick = await send("Runtime.evaluate", {
    expression: `(() => {
      // canvas üzerinde Pixi olayları — DOM'dan tetiklenemiyor; en azından oyunun ayakta olduğunu kontrol et
      const c = document.getElementById("game");
      return JSON.stringify({ w: c.width, h: c.height, active: document.querySelector('.rail-btn.active')?.dataset.mode });
    })()`,
    returnByValue: true,
  });
  console.log("quiz-check", quizClick.result.value);
  console.log("consoleErrors", consoleErrors);

  const failed = results.filter((r) => !r.click.ok || r.click.active !== true);
  if (failed.length) {
    console.error("FAILED", failed);
    process.exitCode = 1;
  } else if (consoleErrors.length) {
    console.error("CONSOLE ERRORS", consoleErrors);
    process.exitCode = 1;
  } else {
    console.log("ALL MODES OK");
  }

  ws.close();
} catch (e) {
  console.error("SMOKE FAIL", e);
  process.exitCode = 1;
} finally {
  chrome.kill("SIGTERM");
}
