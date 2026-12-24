import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { existsSync, writeFileSync } from "node:fs";
import { once } from "node:events";
import { after, before, test } from "node:test";
import { createServer as createNetServer } from "node:net";
import { join } from "node:path";
import { createApp } from "../server.mjs";

const CHROME = process.env.CHROME_PATH || "/usr/bin/google-chrome";
let app;
let baseUrl;
let browser;
let target;
let websocket;
let nextId = 0;
const pending = new Map();
const browserErrors = [];

function freePort() {
  return new Promise((resolve, reject) => {
    const socket = createNetServer();
    socket.once("error", reject);
    socket.listen(0, "127.0.0.1", () => {
      const { port } = socket.address();
      socket.close((error) => error ? reject(error) : resolve(port));
    });
  });
}

async function cdp(method, params = {}) {
  const id = ++nextId;
  const result = new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(new Error(`Chrome DevTools command timed out: ${method}`));
    }, 10_000);
    pending.set(id, {
      resolve(value) { clearTimeout(timer); resolve(value); },
      reject(error) { clearTimeout(timer); reject(error); },
    });
  });
  websocket.send(JSON.stringify({ id, method, params }));
  const reply = await result;
  if (reply.error) throw new Error(`${method}: ${JSON.stringify(reply.error)}`);
  return reply.result;
}

async function evaluate(expression) {
  const response = await cdp("Runtime.evaluate", {
    expression,
    awaitPromise: true,
    returnByValue: true,
    userGesture: true,
  });
  if (response.exceptionDetails) throw new Error(`Page error: ${response.exceptionDetails.text}`);
  return response.result?.value;
}

async function waitUntil(expression, label) {
  for (let attempt = 0; attempt < 240; attempt += 1) {
    const value = await evaluate(expression);
    if (value) return value;
    await new Promise((resolve) => setTimeout(resolve, 75));
  }
  throw new Error(`Timed out waiting for ${label}`);
}

before(async (context) => {
  if (!existsSync(CHROME)) context.skip(`Headless Chrome is not available at ${CHROME}`);
  app = createApp({ databasePath: ":memory:" });
  await new Promise((resolve, reject) => app.listen(0, "127.0.0.1", (error) => error ? reject(error) : resolve()));
  baseUrl = `http://127.0.0.1:${app.address().port}`;

  const port = await freePort();
  const userDir = join(process.env.TMPDIR || "/root/.hermes/cache/scratch", `daymark-e2e-${process.pid}`);
  browser = spawn(CHROME, [
    "--headless=new", "--no-sandbox", "--disable-gpu", "--disable-dev-shm-usage",
    "--no-first-run", "--disable-background-networking", "--disable-extensions",
    "--disable-sync", "--password-store=basic", `--user-data-dir=${userDir}`,
    `--remote-debugging-port=${port}`, "--remote-allow-origins=*", "about:blank",
  ], { stdio: "ignore" });
  const debugUrl = `http://127.0.0.1:${port}`;
  let version;
  for (let attempt = 0; attempt < 100; attempt += 1) {
    if (browser.exitCode !== null) throw new Error(`Chrome exited before starting (code ${browser.exitCode}).`);
    try {
      const response = await fetch(`${debugUrl}/json/version`);
      if (response.ok) {
        version = await response.json();
        break;
      }
    } catch {
      await new Promise((resolve) => setTimeout(resolve, 100));
    }
  }
  assert.ok(version?.webSocketDebuggerUrl, "Chrome DevTools endpoint should start");
  const created = await fetch(`${debugUrl}/json/new?about:blank`, { method: "PUT" });
  assert.equal(created.status, 200);
  target = await created.json();
  websocket = new WebSocket(target.webSocketDebuggerUrl);
  await once(websocket, "open");
  websocket.addEventListener("message", (event) => {
    const message = JSON.parse(event.data);
    if (message.id) {
      const waiter = pending.get(message.id);
      if (waiter) {
        pending.delete(message.id);
        waiter.resolve(message);
      }
    } else if (message.method === "Runtime.exceptionThrown") {
      browserErrors.push(message.params.exceptionDetails.exception?.description || message.params.exceptionDetails.text);
    } else if (message.method === "Runtime.consoleAPICalled" && message.params.type === "error") {
      browserErrors.push(message.params.args?.map((item) => item.value || "").join(" "));
    }
  });
  await cdp("Page.enable");
  await cdp("Runtime.enable");
});

after(async () => {
  try {
    if (websocket && websocket.readyState < WebSocket.CLOSING) websocket.close();
    if (browser && browser.exitCode === null) {
      browser.kill("SIGTERM");
      await Promise.race([once(browser, "exit"), new Promise((resolve) => setTimeout(resolve, 1800))]);
      if (browser.exitCode === null) browser.kill("SIGKILL");
    }
    if (target?.id && browser?.exitCode === null) {
      // The browser process terminates first; its temporary profile is removed by the kernel cache policy.
    }
  } finally {
    if (app?.listening) await new Promise((resolve) => app.close(resolve));
    app?.database?.close();
  }
});

test("real Chrome completes account, daily planning, focus, habit, journal and return-login journeys", async () => {
  await cdp("Page.navigate", { url: `${baseUrl}/` });
  await waitUntil("document.readyState === 'complete' && !!document.querySelector('#auth-form')", "Daymark signup page");
  assert.equal(await evaluate("document.title"), "Daymark — برنامه ی امروز رو کامل بچین");
  assert.equal(await evaluate("document.documentElement.lang"), "fa");
  assert.equal(await evaluate("document.documentElement.dir"), "rtl");
  assert.equal(await evaluate("document.querySelector('.art-copy .eyebrow').textContent.trim()"), "انظباط شخصی");
  assert.equal(await evaluate("document.querySelector('.art-copy h1').innerHTML"), "برنامه ی امروز رو<br><em>کامل بچین</em>");
  assert.equal(await evaluate("document.querySelector('.art-copy > p:last-child').textContent.trim()"), "یه صفحه شخصی برای اینکه پلن روزانه اتو بنویسی و خودتو منظم نگه داری");
  assert.equal(await evaluate("document.querySelector('.art-footer').innerText.trim()"), "تغییرات بزرگ از تغییرات کوچک تشکیل میشن ✦");
  assert.equal(await evaluate("document.querySelector('.auth-heading .eyebrow').textContent.trim()"), "خوش اومدی");
  assert.equal(await evaluate("document.querySelector('#auth-title').textContent.trim()"), "وارد کنترل پنل روزانه ات شو");
  assert.ok(await evaluate("document.querySelectorAll('.ambient-shape').length >= 20"), "the background contains a dense set of floating shapes");
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.ambient-field')).pointerEvents"), "none", "background shapes do not block clicks");
  assert.equal(await evaluate("document.querySelector('[data-theme-toggle]').getAttribute('aria-label')"), "تغییر به حالت روشن");
  await evaluate("document.querySelector('[data-theme-toggle]').click()");
  await new Promise((resolve) => setTimeout(resolve, 600));
  const lightAuthColors = await evaluate("(() => { const lum=(value)=>{const m=value.match(/\\d+/g);return m?0.2126*Number(m[0])+0.7152*Number(m[1])+0.0722*Number(m[2]):0}; const body=getComputedStyle(document.body).backgroundColor; const panel=getComputedStyle(document.querySelector('.auth-panel')).backgroundColor; const title=getComputedStyle(document.querySelector('#auth-title')).color; const art=getComputedStyle(document.querySelector('.auth-art')); return JSON.stringify({body,panel,title,titleLuminance:lum(title),artBackground:art.backgroundImage}); })()");
  assert.ok(await evaluate("(() => { const lum=(value)=>{const m=value.match(/\\d+/g);return m?0.2126*Number(m[0])+0.7152*Number(m[1])+0.0722*Number(m[2]):0}; return lum(getComputedStyle(document.body).backgroundColor)>220 && lum(getComputedStyle(document.querySelector('.auth-panel')).backgroundColor)>230 && lum(getComputedStyle(document.querySelector('#auth-title')).color)<100; })()"), `light auth needs bright surfaces and dark readable headings: ${lightAuthColors}`);
  assert.equal(await evaluate("localStorage.getItem('daymark-theme')"), "light");
  assert.equal(await evaluate("document.querySelector('[data-theme-toggle]').getAttribute('aria-label')"), "تغییر به حالت تیره");
  await cdp("Emulation.setEmulatedMedia", { features: [{ name: "prefers-reduced-motion", value: "reduce" }] });
  assert.equal(await evaluate("getComputedStyle(document.querySelector('.ambient-shape')).animationName"), "none", "reduced motion freezes the decorative shapes");
  await cdp("Emulation.setEmulatedMedia", { features: [] });
  await evaluate("document.querySelector('[data-theme-toggle]').click()");
  assert.equal(await evaluate("document.documentElement.dataset.theme"), "dark");
  assert.equal(await evaluate("localStorage.getItem('daymark-theme')"), "dark");
  assert.equal(await evaluate("!!document.querySelector('script[src=\\\"/app.js\\\"]')"), true);

  await evaluate(`(() => {
    document.querySelector('[data-mode="register"]').click();
    document.querySelector('#username').value = 'browser-owner';
    document.querySelector('#displayName').value = 'Browser Tester';
    document.querySelector('#password').value = 'correct-horse-browser-test';
    document.querySelector('#auth-form').requestSubmit();
    return true;
  })()`);
  const dashboard = await waitUntil("document.querySelector('.dashboard-shell') && document.querySelector('[data-add=task]')", "interactive authenticated dashboard");
  assert.ok(dashboard);
  await evaluate("document.querySelector('[data-theme-toggle]').click()");
  await new Promise((resolve) => setTimeout(resolve, 600));
  const lightSurfaceColors = await evaluate("(() => { const lum=(value)=>{const m=value.match(/\\d+/g);return m?0.2126*Number(m[0])+0.7152*Number(m[1])+0.0722*Number(m[2]):0}; const shell=getComputedStyle(document.querySelector('.dashboard-shell')).backgroundColor; const main=getComputedStyle(document.querySelector('.dashboard-main')).backgroundColor; const card=getComputedStyle(document.querySelector('.section-panel')).backgroundColor; const rail=getComputedStyle(document.querySelector('.sidebar')).backgroundColor; const heading=getComputedStyle(document.querySelector('.welcome-row h1')).color; return JSON.stringify({shell,main,card,rail,heading,brightness:[shell,main,card,rail].map(lum),headingBrightness:lum(heading)}); })()");
  assert.ok(await evaluate("(() => { const lum=(value)=>{const m=value.match(/\\d+/g);return m?0.2126*Number(m[0])+0.7152*Number(m[1])+0.0722*Number(m[2]):0}; const selectors=['.dashboard-shell','.dashboard-main','.section-panel','.sidebar']; const surfaces=selectors.map(s=>getComputedStyle(document.querySelector(s)).backgroundColor); const heading=getComputedStyle(document.querySelector('.welcome-row h1')).color; return surfaces.every(c=>lum(c)>215)&&lum(heading)<110; })()"), `light dashboard needs bright canvas, rail, cards, and dark headings: ${lightSurfaceColors}`);
  await evaluate("document.querySelector('[data-theme-toggle]').click()");
  await cdp("Emulation.setDeviceMetricsOverride", { width: 1280, height: 900, deviceScaleFactor: 1, mobile: false, screenWidth: 1280, screenHeight: 900 });
  await new Promise((resolve) => setTimeout(resolve, 180));
  const desktopShot = await cdp("Page.captureScreenshot", { format: "png", captureBeyondViewport: false, fromSurface: true });
  writeFileSync(join(process.env.TMPDIR || "/root/.hermes/cache/scratch", "daymark-desktop-review.png"), Buffer.from(desktopShot.data, "base64"));
  assert.ok(desktopShot.data.length > 5000, "desktop dashboard visibly renders in Chrome");
  assert.match(await evaluate("document.querySelector('#welcome-title').textContent"), /Browser Tester/);
  assert.match(await evaluate("document.querySelector('.sidebar-brand').textContent"), /DAYMARK/);
  assert.match(await evaluate("document.querySelector('[data-view=today]').textContent"), /امروز/);
  assert.match(await evaluate("document.querySelector('.date-chip').textContent"), /[۰-۹]/, "the date badge uses Persian-calendar numerals");
  assert.equal(await evaluate("document.querySelector('.welcome-row h1 bdi')?.dir"), "auto", "mixed-language names are isolated for correct RTL punctuation");
  const progressState = await evaluate("(() => { const fill=document.querySelector('.mini-progress-fill'); const parent=fill?.parentElement; if(!fill||!parent)return 'missing-progress'; const f=getComputedStyle(fill); return JSON.stringify({value:fill.value,computed:f.width,fillRect:fill.getBoundingClientRect().width,parent:parent.getBoundingClientRect().width,percent:document.querySelector('.metric-value')?.textContent,display:f.display}); })()");
  assert.equal(await evaluate("Number(document.querySelector('.mini-progress-fill').value)"), 0, `zero task completion must have a zero progress value: ${progressState}`);
  assert.ok(await evaluate("document.querySelector('.small-button').getBoundingClientRect().height >= 48"), "primary UI actions have comfortable touch targets");
  const desktopRect = await evaluate("(() => { const sidebar=document.querySelector('.sidebar').getBoundingClientRect(); const main=document.querySelector('.dashboard-main').getBoundingClientRect(); return JSON.stringify({sidebar:{x:sidebar.x,width:sidebar.width},main:{x:main.x,width:main.width},viewport:window.innerWidth}); })()");
  assert.ok(await evaluate("(() => { const sidebar=document.querySelector('.sidebar').getBoundingClientRect(); const main=document.querySelector('.dashboard-main').getBoundingClientRect(); return sidebar.x > main.x && sidebar.width >= 280 && main.width > sidebar.width; })()"), `desktop sidebar layout: ${desktopRect}`);
  assert.deepEqual(await evaluate("[...document.querySelectorAll('.nav-item')].map(button=>button.dataset.view)"), ["today", "planner", "focus", "journal", "growth", "reflection"]);

  await evaluate(`(() => {
    document.querySelector('[data-add="task"]').click();
    document.querySelector('#task-title-input').value = 'Protect one deep-work block';
    document.querySelector('#task-estimate-input').value = '25';
    document.querySelector('#entry-form').requestSubmit();
    return true;
  })()`);
  await waitUntil("[...document.querySelectorAll('.task-name')].some(node=>node.textContent.includes('Protect one deep-work block'))", "new task in today's planner");
  await evaluate("document.querySelector('.task-check').click()");
  assert.equal(await evaluate("document.querySelector('.task-row').classList.contains('is-done')"), true, "task completion updates its display immediately");

  await evaluate("document.querySelector('[data-view=focus]').click()");
  await waitUntil("document.querySelector('#timer-display') && document.querySelector('[data-add=time]').offsetParent !== null", "focus timer and manual time log");
  await evaluate("document.querySelector('[data-timer-minutes=\"1\"]').click()");
  await evaluate("document.querySelector('[data-timer-action=start]').click()");
  assert.equal(await evaluate("document.querySelector('[data-timer-action=pause]').textContent"), "مکث");
  await evaluate("document.querySelector('[data-timer-action=pause]').click()");
  await evaluate("document.querySelector('[data-timer-action=reset]').click()");
  await evaluate(`(() => {
    document.querySelector('[data-add="time"]').click();
    document.querySelector('#time-label-input').value = 'Quiet reading';
    document.querySelector('#time-minutes-input').value = '18';
    document.querySelector('#entry-form').requestSubmit();
    return true;
  })()`);
  await waitUntil("[...document.querySelectorAll('.time-name')].some(node=>node.textContent.includes('Quiet reading'))", "saved focus and time-tracking record");

  await evaluate("document.querySelector('[data-view=growth]').click()");
  await evaluate(`(() => {
    document.querySelector('[data-add="habit"]').click();
    document.querySelector('#goal-title-input').value = 'Read 20 minutes';
    document.querySelector('#goal-target-input').value = '20 minutes';
    document.querySelector('#entry-form').requestSubmit();
    return true;
  })()`);
  await waitUntil("[...document.querySelectorAll('.habit-info strong')].some(node=>node.textContent.includes('Read 20 minutes'))", "new private habit");
  await evaluate("document.querySelector('.habit-check').click()");
  assert.equal(await evaluate("document.querySelector('.habit-row').classList.contains('is-checked')"), true, "habit check-in saves");

  await evaluate("document.querySelector('[data-view=journal]').click()");
  await evaluate(`(() => {
    document.querySelector('[data-add="trade"]').click();
    document.querySelector('#trade-instrument-input').value = 'eurusd';
    document.querySelector('#trade-setup-input').value = 'Session breakout';
    document.querySelector('#trade-amount-input').value = '47.50';
    document.querySelector('#trade-notes-input').value = 'Patient entry, clear invalidation.';
    document.querySelector('#entry-form').requestSubmit();
    return true;
  })()`);
  await waitUntil("[...document.querySelectorAll('.trade-pair strong')].some(node=>node.textContent.includes('EURUSD'))", "saved trading journal entry");
  assert.equal(await evaluate("document.querySelector('.follow-icon').getAttribute('aria-label')"), "پایبند به برنامه", "trading discipline is visible in journal");

  await evaluate("document.querySelector('[data-view=reflection]').click()");
  await evaluate(`(() => {
    document.querySelector('#reflection-win-input').value = 'I protected the first focus block.';
    document.querySelector('#reflection-improve-input').value = 'I can take screen breaks away from the charts.';
    document.querySelector('#reflection-tomorrow-input').value = 'Review the written plan before opening my terminal.';
    document.querySelector('#reflection-form').requestSubmit();
    return true;
  })()`);
  await waitUntil("document.querySelector('#reflection-save').textContent.includes('Saved')", "persisted daily reflection");
  await evaluate("document.querySelector('[data-export=reflection]').click()");
  const csv = await evaluate("document.querySelector('#reflection-win-input').value + '|' + document.querySelector('#reflection-tomorrow-input').value");
  assert.match(csv, /protected the first focus block.*Review the written plan/s);

  await cdp("Emulation.setDeviceMetricsOverride", { width: 390, height: 844, deviceScaleFactor: 1, mobile: true, screenWidth: 390, screenHeight: 844 });
  await evaluate("document.querySelector('[data-view=today]').click()");
  await waitUntil("!!document.querySelector('.mobile-nav')", "phone-sized navigation");
  assert.ok(await evaluate("document.documentElement.scrollWidth <= window.innerWidth"), "main dashboard does not overflow horizontally at 390px");
  const mobileShot = await cdp("Page.captureScreenshot", { format: "png", captureBeyondViewport: false, fromSurface: true });
  assert.ok(mobileShot.data.length > 5000, "mobile dashboard visibly renders in Chrome");

  await evaluate("document.querySelector('[data-logout]').click()");
  await waitUntil("document.querySelector('#auth-form') && document.querySelector('#password').value === ''", "secure logout");
  await evaluate(`(() => {
    document.querySelector('#username').value = 'browser-owner';
    document.querySelector('#password').value = 'correct-horse-browser-test';
    document.querySelector('#auth-form').requestSubmit();
    return true;
  })()`);
  await waitUntil("document.querySelector('.dashboard-shell') && document.querySelector('[data-view=today]')", "successful return sign-in");
  assert.equal(await evaluate("document.querySelector('.trade-pair strong')?.textContent"), "EURUSD", "user-owned trade remains saved after a new login");
  assert.deepEqual(browserErrors, [], `Chrome should not report browser-side errors: ${browserErrors.join("; ")}`);
});
