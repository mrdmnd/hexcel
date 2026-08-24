#!/usr/bin/env node

import { spawn } from "node:child_process";
import { mkdir, readFile, rename, rm } from "node:fs/promises";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";
import { chromium } from "playwright";

const SCRIPT_DIR = path.dirname(fileURLToPath(import.meta.url));
const ROOT = path.resolve(SCRIPT_DIR, "..");
const DEMO_DIR = path.join(ROOT, "demo");
const BUILD_DIR = path.join(DEMO_DIR, "build");
const TIMELINE_PATH = path.join(DEMO_DIR, "timeline.resolved.json");
const OUTPUT_PATH = path.join(BUILD_DIR, "HEXcel-demo-silent.webm");
const APP_URL = process.env.HEXCEL_URL ?? "http://127.0.0.1:8080";
const VIDEO_SIZE = { width: 1440, height: 900 };

const sleep = (milliseconds) => new Promise((resolve) => setTimeout(resolve, milliseconds));

async function isServerReady() {
  try {
    const response = await fetch(APP_URL);
    return response.ok;
  } catch {
    return false;
  }
}

async function ensureServer() {
  if (await isServerReady()) return null;

  console.log("Starting the HEXcel server...");
  const server = spawn("cargo", ["run"], {
    cwd: ROOT,
    detached: true,
    stdio: "ignore",
  });
  server.unref();

  for (let attempt = 0; attempt < 80; attempt += 1) {
    await sleep(250);
    if (await isServerReady()) return server;
  }
  process.kill(-server.pid, "SIGTERM");
  throw new Error(`HEXcel did not become available at ${APP_URL}`);
}

function stopServer(server) {
  if (!server) return;
  try {
    process.kill(-server.pid, "SIGTERM");
  } catch {
    // It may already have exited.
  }
}

async function installDemoOverlay(page) {
  await page.addStyleTag({
    content: `
      .demo-scene-card {
        position: fixed;
        z-index: 10000;
        left: 24px;
        bottom: 58px;
        min-width: 320px;
        max-width: 520px;
        padding: 15px 18px 14px;
        color: #f6f2e5;
        background: rgba(25, 27, 22, .93);
        border: 1px solid rgba(255, 255, 255, .12);
        border-left: 4px solid #ffbf1f;
        border-radius: 8px;
        box-shadow: 0 16px 45px rgba(0, 0, 0, .3);
        font-family: Inter, ui-sans-serif, system-ui, sans-serif;
        pointer-events: none;
        opacity: 0;
        transform: translateY(12px);
        transition: opacity 260ms ease, transform 260ms ease;
      }
      .demo-scene-card.visible {
        opacity: 1;
        transform: translateY(0);
      }
      .demo-scene-card b,
      .demo-scene-card span {
        display: block;
      }
      .demo-scene-card b {
        color: #ffcc43;
        font-size: 10px;
        letter-spacing: .16em;
      }
      .demo-scene-card span {
        margin-top: 5px;
        color: #b8baaf;
        font-size: 12px;
      }
      .demo-key-hud {
        position: fixed;
        z-index: 10001;
        left: 50%;
        top: 52%;
        display: grid;
        width: 76px;
        height: 76px;
        place-items: center;
        color: #201b0f;
        background: #ffbf1f;
        clip-path: polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%);
        font: 900 30px/1 Inter, ui-sans-serif, system-ui, sans-serif;
        opacity: 0;
        pointer-events: none;
        transform: translate(-50%, -50%) scale(.7);
        transition: opacity 140ms ease, transform 180ms cubic-bezier(.2, .9, .3, 1.2);
      }
      .demo-key-hud.visible {
        opacity: .95;
        transform: translate(-50%, -50%) scale(1);
      }
      .demo-spotlight {
        filter: drop-shadow(0 0 12px rgba(255, 183, 3, .9)) !important;
      }
      .demo-finale {
        position: fixed;
        z-index: 20000;
        inset: 0;
        display: grid;
        place-content: center;
        color: #f8f3e4;
        background:
          radial-gradient(circle at 50% 50%, rgba(255, 191, 31, .12), transparent 34%),
          rgba(16, 18, 14, .91);
        font-family: Inter, ui-sans-serif, system-ui, sans-serif;
        opacity: 0;
        pointer-events: none;
        text-align: center;
        transition: opacity 650ms ease;
      }
      .demo-finale.visible { opacity: 1; }
      .demo-finale .mark {
        display: grid;
        width: 92px;
        height: 82px;
        margin: 0 auto 17px;
        place-items: center;
        color: #171914;
        background: #ffbf1f;
        clip-path: polygon(25% 0, 75% 0, 100% 50%, 75% 100%, 25% 100%, 0 50%);
        font-size: 42px;
        font-weight: 900;
      }
      .demo-finale h1 {
        margin: 0;
        font-size: 64px;
        letter-spacing: -.065em;
      }
      .demo-finale h1 span { color: #ffbf1f; }
      .demo-finale p {
        margin: 9px 0 22px;
        color: #aaaC9f;
        font-family: Georgia, serif;
        font-size: 18px;
        font-style: italic;
      }
      .demo-finale code {
        padding: 7px 11px;
        color: #d7d8cf;
        background: rgba(255, 255, 255, .06);
        border: 1px solid rgba(255, 255, 255, .1);
        border-radius: 5px;
        font: 12px/1.2 "SFMono-Regular", Consolas, monospace;
      }
    `,
  });
  await page.evaluate(() => {
    const sceneCard = document.createElement("div");
    sceneCard.className = "demo-scene-card";
    sceneCard.innerHTML = "<b></b><span></span>";
    sceneCard.id = "demo-scene-card";
    const keyHud = document.createElement("div");
    keyHud.className = "demo-key-hud";
    keyHud.id = "demo-key-hud";
    const finale = document.createElement("div");
    finale.className = "demo-finale";
    finale.id = "demo-finale";
    finale.innerHTML = `
      <div class="mark">H</div>
      <h1>HEX<span>cel</span></h1>
      <p>Be there or be rectangular.</p>
      <code>127.0.0.1:8080 · not affiliated with Hex Technologies</code>
    `;
    document.body.append(sceneCard, keyHud, finale);
  });
}

async function showSceneCard(page, scene, visibleFor = 2200) {
  await page.evaluate(
    ({ title, kicker, duration }) => {
      const card = document.querySelector("#demo-scene-card");
      card.querySelector("b").textContent = title;
      card.querySelector("span").textContent = kicker;
      card.classList.add("visible");
      window.setTimeout(() => card.classList.remove("visible"), duration);
    },
    { title: scene.title, kicker: scene.kicker, duration: visibleFor },
  );
}

async function flashKey(page, key) {
  await page.evaluate((label) => {
    const hud = document.querySelector("#demo-key-hud");
    hud.textContent = label.toUpperCase();
    hud.classList.add("visible");
    window.setTimeout(() => hud.classList.remove("visible"), 380);
  }, key);
}

async function spotlight(page, selector, duration = 1300) {
  await page.evaluate(
    ({ targetSelector, milliseconds }) => {
      const target = document.querySelector(targetSelector);
      if (!target) return;
      target.classList.add("demo-spotlight");
      window.setTimeout(() => target.classList.remove("demo-spotlight"), milliseconds);
    },
    { targetSelector: selector, milliseconds: duration },
  );
}

async function clickCell(page, q, r) {
  await page.locator(`[data-cell-key="${q},${r}"]`).click();
}

async function moveTo(page, selector, options = {}) {
  const box = await page.locator(selector).boundingBox();
  if (!box) return;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, {
    steps: options.steps ?? 18,
  });
}

async function dragFromTo(page, sourceSelector, destinationSelector, duration = 2600) {
  const source = await page.locator(sourceSelector).boundingBox();
  const destination = await page.locator(destinationSelector).boundingBox();
  if (!source || !destination) throw new Error("Could not locate drag endpoints");
  const from = { x: source.x + source.width / 2, y: source.y + source.height / 2 };
  const to = {
    x: destination.x + destination.width / 2,
    y: destination.y + destination.height / 2,
  };
  const steps = Math.max(20, Math.round(duration / 38));
  await page.mouse.move(from.x, from.y);
  await page.mouse.down();
  for (let step = 1; step <= steps; step += 1) {
    const progress = step / steps;
    const eased = 1 - (1 - progress) ** 2;
    await page.mouse.move(
      from.x + (to.x - from.x) * eased,
      from.y + (to.y - from.y) * eased,
    );
    await sleep(duration / steps);
  }
  await page.mouse.up();
}

async function dragCanvas(page, from, to, duration = 2200) {
  const canvas = await page.locator("#globe-canvas").boundingBox();
  if (!canvas) throw new Error("Globe canvas is not visible");
  const start = {
    x: canvas.x + canvas.width * from.x,
    y: canvas.y + canvas.height * from.y,
  };
  const end = {
    x: canvas.x + canvas.width * to.x,
    y: canvas.y + canvas.height * to.y,
  };
  const steps = 55;
  await page.mouse.move(start.x, start.y);
  await page.mouse.down();
  for (let step = 1; step <= steps; step += 1) {
    const progress = step / steps;
    await page.mouse.move(
      start.x + (end.x - start.x) * progress,
      start.y + (end.y - start.y) * progress,
    );
    await sleep(duration / steps);
  }
  await page.mouse.up();
}

async function main() {
  const timeline = JSON.parse(await readFile(TIMELINE_PATH, "utf8"));
  if (!timeline.length) throw new Error("The resolved timeline is empty");
  await rm(BUILD_DIR, { recursive: true, force: true });
  await mkdir(BUILD_DIR, { recursive: true });

  const server = await ensureServer();
  const browser = await chromium.launch({ headless: true });
  let context;
  try {
    context = await browser.newContext({
      viewport: VIDEO_SIZE,
      recordVideo: { dir: BUILD_DIR, size: VIDEO_SIZE },
      colorScheme: "light",
      reducedMotion: "no-preference",
    });
    const page = await context.newPage();
    const video = page.video();
    const recordingStarted = Date.now();
    const browserErrors = [];
    page.on("pageerror", (error) => browserErrors.push(error.message));

    await page.goto(APP_URL, { waitUntil: "networkidle" });
    await installDemoOverlay(page);

    const waitUntil = async (seconds) => {
      const remaining = recordingStarted + seconds * 1000 - Date.now();
      if (remaining > 0) await sleep(remaining);
    };
    const at = (scene, fraction) => waitUntil(scene.start + scene.duration * fraction);

    const actions = {
      async welcome(scene) {
        await moveTo(page, ".brand-lockup");
        await at(scene, 0.2);
        await moveTo(page, "#hex-grid", { steps: 28 });
        await at(scene, 0.42);
        await page.locator("#zoom-in").click();
        await at(scene, 0.58);
        await page.locator("#zoom-readout").click();
        await at(scene, 0.72);
        await moveTo(page, "#inspector");
        await at(scene, 0.84);
        const dismiss = page.locator("#dismiss-onboarding");
        if (await dismiss.isVisible()) await dismiss.click();
      },

      async addressing(scene) {
        await clickCell(page, 0, 0);
        await spotlight(page, '[data-cell-key="0,0"]');
        await at(scene, 0.3);
        await clickCell(page, 2, -2);
        await at(scene, 0.58);
        await clickCell(page, 3, -2);
        await spotlight(page, "#address-box", 1900);
        await at(scene, 0.76);
        await moveTo(page, "#inspector-address");
      },

      async navigation(scene) {
        const demonstrations = [
          ["w", 0.17],
          ["e", 0.29],
          ["a", 0.41],
          ["s", 0.53],
          ["d", 0.65],
          ["z", 0.77],
          ["x", 0.89],
        ];
        for (const [key, fraction] of demonstrations) {
          await at(scene, Math.max(0, fraction - 0.045));
          await clickCell(page, 0, 0);
          await flashKey(page, key);
          await page.keyboard.press(key);
          await at(scene, fraction);
        }
      },

      async formulas(scene) {
        await clickCell(page, 2, 0);
        await at(scene, 0.12);
        await page.locator("#fx-button").click();
        await at(scene, 0.3);
        await page.locator(".dialog-close").click();
        await at(scene, 0.38);
        const formula = "=ROUND(AVG(W, NW, SW) + POLLEN(8), 1)";
        const input = page.locator("#formula-input");
        await input.click();
        await input.fill("");
        await input.pressSequentially(formula, { delay: 24 });
        await at(scene, 0.67);
        await page.locator("#formula-submit").click();
        await spotlight(page, "#neighbor-list", 1900);
        await at(scene, 0.8);
        await page.locator("#swarm-menu").click();
      },

      async autofill(scene) {
        await clickCell(page, 2, 0);
        await at(scene, 0.18);
        await spotlight(page, ".fill-handle", 1500);
        await at(scene, 0.28);
        await dragFromTo(page, ".fill-handle", '[data-cell-key="6,0"]', Math.min(3300, scene.duration * 300));
        await at(scene, 0.72);
        await spotlight(page, ".status-metrics", 1600);
      },

      async wrapping(scene) {
        await clickCell(page, 7, 0);
        await at(scene, 0.15);
        const input = page.locator("#formula-input");
        await input.click();
        await input.fill("=E");
        await page.locator("#formula-submit").click();
        await at(scene, 0.42);
        await spotlight(page, ".neighbor-item:first-child", 1900);
        await moveTo(page, ".neighbor-item:first-child");
        await at(scene, 0.68);
        await page.locator(".switch").click();
        await at(scene, 0.8);
        await page.locator(".switch").click();
      },

      async orbit(scene) {
        const input = page.locator("#formula-input");
        await input.click();
        await input.fill("=SELF + 1");
        await page.locator("#formula-submit").click();
        await at(scene, 0.35);
        await spotlight(page, ".hex-cell.selected", 2200);
        await spotlight(page, "#formula-state", 2200);
        await at(scene, 0.76);
        await page.locator("#undo-button").click();
      },

      async planet(scene) {
        await page.locator('[data-mode="globe"]').click();
        await at(scene, 0.26);
        await spotlight(page, ".topology-card", 2300);
        await at(scene, 0.42);
        await dragCanvas(page, { x: 0.64, y: 0.55 }, { x: 0.42, y: 0.42 }, 2600);
        await at(scene, 0.74);
        await dragCanvas(page, { x: 0.43, y: 0.58 }, { x: 0.58, y: 0.62 }, 1800);
      },

      async outro(scene) {
        await at(scene, 0.22);
        await page.evaluate(() => document.querySelector("#demo-finale").classList.add("visible"));
      },
    };

    for (const scene of timeline) {
      await waitUntil(scene.start);
      console.log(`${scene.index}. ${scene.title}`);
      await showSceneCard(page, scene);
      await actions[scene.id](scene);
      await waitUntil(scene.slot_end);
    }

    await sleep(250);
    if (browserErrors.length) throw new Error(`Browser errors: ${browserErrors.join(" | ")}`);
    await context.close();
    context = null;
    const recordedPath = await video.path();
    await rename(recordedPath, OUTPUT_PATH);
    console.log(`Silent recording ready: ${OUTPUT_PATH}`);
  } finally {
    if (context) await context.close();
    await browser.close();
    stopServer(server);
  }
}

main().catch((error) => {
  console.error(error);
  process.exitCode = 1;
});
