// tests/e2e.mjs — lead-owned E2E helper: real Chromium (system Chrome/Edge) with Android mobile emulation.
// No browser download: playwright-core drives an already-installed Chromium-based browser.
import { chromium, devices } from 'playwright-core';
import { accessSync, mkdirSync } from 'node:fs';
import path from 'node:path';
import { startServer } from '../server.mjs';
import { assert, ROOT } from './harness.mjs';

export const SHOTS = path.join(ROOT, 'runs', 'screenshots');

const BROWSERS = [
  process.env.QINGJI_BROWSER,
  'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
  'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
  'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
  '/usr/bin/google-chrome',
  '/usr/bin/chromium',
].filter(Boolean);

function findBrowser() {
  for (const p of BROWSERS) {
    try {
      accessSync(p);
      return p;
    } catch {
      /* try next */
    }
  }
  throw new Error('No Chromium-based browser found. Install Chrome/Edge or set QINGJI_BROWSER=<path to chrome.exe>');
}

const { defaultBrowserType, ...PIXEL5 } = devices['Pixel 5']; // 393 wide, DPR 2.75, touch, Android UA

export async function shot(page, name) {
  mkdirSync(SHOTS, { recursive: true });
  const file = path.join(SHOTS, name + '.png');
  await page.screenshot({ path: file, fullPage: false });
  return file;
}

/**
 * Launch the app in a mobile-emulated browser. Returns { page, context, browser, url, port, errors, noErrors, close }.
 * options: viewport {width,height} (default Pixel 5), colorScheme 'light'|'dark', initScript(fn) run before page scripts,
 *          now(ISO string, optional) pins the app's Date to a controllable test clock (localStorage key __qingji_test_now__).
 */
export async function launchApp({ viewport, colorScheme = 'light', initScript, url = '/', now } = {}) {
  const srv = await startServer({ port: 0 });
  const browser = await chromium.launch({ executablePath: findBrowser(), headless: true });
  const context = await browser.newContext({
    ...PIXEL5,
    ...(viewport ? { viewport } : {}),
    colorScheme,
    locale: 'zh-CN',
    timezoneId: 'Asia/Shanghai',
    acceptDownloads: true,
  });
  if (now) {
    await context.addInitScript((defaultNow) => {
      const RealDate = Date;
      const KEY = '__qingji_test_now__';
      const readNow = () => {
        let stored = null;
        try {
          stored = window.localStorage.getItem(KEY);
        } catch {
          /* about:blank / storage unavailable */
        }
        return new RealDate(stored || defaultNow);
      };
      function FakeDate(...args) {
        if (!new.target) return new RealDate(readNow()).toString();
        if (args.length === 0) return new RealDate(readNow().getTime());
        return new RealDate(...args);
      }
      FakeDate.prototype = RealDate.prototype;
      FakeDate.now = () => readNow().getTime();
      FakeDate.parse = RealDate.parse;
      FakeDate.UTC = RealDate.UTC;
      window.Date = FakeDate;
    }, new Date(now).toISOString());
  }
  if (initScript) await context.addInitScript(initScript);
  const page = await context.newPage();
  page.setDefaultTimeout(20000);
  page.setDefaultNavigationTimeout(20000);
  // watchdog: a hung test must never block the serial loop (run-all kills at 240s; this closes the browser first)
  const watchdog = setTimeout(() => {
    console.error('\n!! e2e 用例超过 200s 未结束，强制结束');
    browser.close().finally(() => process.exit(124));
  }, 200000);
  watchdog.unref();
  const errors = [];
  page.on('pageerror', (e) => errors.push('pageerror: ' + (e.stack || e.message)));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push('console.error: ' + m.text());
  });
  await page.goto(srv.url + url, { waitUntil: 'load' });
  return {
    ...srv,
    browser,
    context,
    page,
    errors,
    noErrors: (label = '') => assert(errors.length === 0, `${label}page errors:\n${errors.join('\n')}`),
    close: async () => {
      clearTimeout(watchdog);
      await browser.close();
      await srv.close();
    },
  };
}

// Advance/rewind the optional fake clock installed by launchApp({ now }) and reload the app.
// Callers must have launched with a `now` option; tests without it keep the real clock.
export async function setNow(page, iso) {
  await page.evaluate((v) => window.localStorage.setItem('__qingji_test_now__', v), new Date(iso).toISOString());
  await page.reload({ waitUntil: 'load' });
}

export async function noOverflow(page, label = '') {
  const r = await page.evaluate(() => ({ sw: document.documentElement.scrollWidth, iw: window.innerWidth, tag: location.hash }));
  assert(r.sw <= r.iw, `${label}${r.tag}: horizontal overflow scrollWidth=${r.sw} > innerWidth=${r.iw}`);
}

// Every visible tappable control must be at least `min` x `min` CSS px (Android guideline 48dp, WCAG minimum 44).
export async function tapTargets(page, label = '', min = 44) {
  const bad = await page.evaluate((m) => {
    const sel = 'button, [role="button"], a, select, input:not([type="file"]), textarea, [data-key]';
    const out = [];
    for (const el of document.querySelectorAll(sel)) {
      const rects = el.getClientRects();
      if (!rects.length) continue;
      const cs = getComputedStyle(el);
      if (cs.visibility === 'hidden' || cs.display === 'none' || cs.pointerEvents === 'none' || cs.opacity === '0') continue;
      const r = el.getBoundingClientRect();
      if (r.width < m || r.height < m) {
        out.push(`${el.tagName.toLowerCase()}${el.dataset.testid ? `[${el.dataset.testid}]` : ''}"${(el.textContent || el.value || '').trim().slice(0, 12)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
      }
    }
    return out;
  }, min);
  assert(bad.length === 0, `${label}tap targets smaller than ${min}px: ${bad.join(' | ')}`);
}

export async function expectCount(page, selector, n, label = '') {
  const ok = await page
    .waitForFunction(([s, k]) => document.querySelectorAll(s).length === k, [selector, n], { timeout: 5000 })
    .then(() => true, () => false);
  if (!ok) throw new Error(`${label}expected ${n} x ${selector}, got ${await page.locator(selector).count()}`);
}

export async function waitHash(page, hash) {
  const ok = await page.waitForFunction((h) => location.hash === h, hash, { timeout: 5000 }).then(() => true, () => false);
  if (!ok) throw new Error(`expected hash ${hash}, got ${await page.evaluate(() => location.hash)}`);
}

export async function tap(page, testid) {
  const loc = page.locator(`[data-testid="${testid}"]`).first();
  await loc.tap();
  return loc;
}

export async function text(page, testid) {
  const loc = page.locator(`[data-testid="${testid}"]`).first();
  await loc.waitFor({ state: 'visible', timeout: 5000 });
  return (await loc.innerText()).replace(/\s+/g, ' ').trim();
}

export async function fill(page, testid, value) {
  const loc = page.locator(`[data-testid="${testid}"]`).first();
  await loc.fill(value);
  return loc;
}

// T-233: switch the settings page tab (ledger / prefs / data / about) and wait for its group.
// The prefs tab renders both the prefs and security groups; settingsTab('prefs') waits for the prefs group.
export async function settingsTab(page, name) {
  const tab = page.locator(`[data-testid="settings-tab"][data-tab="${name}"]`).first();
  await tab.waitFor({ state: 'visible', timeout: 5000 });
  await tab.tap();
  await page.locator(`[data-testid="group"][data-name="${name}"]`).first().waitFor({ state: 'visible', timeout: 5000 });
  assert((await tab.getAttribute('aria-selected')) === 'true', `settings tab ${name} should be aria-selected=true`);
  await page.waitForTimeout(220); // let tab highlight color transition settle before screenshots / visual checks
}

// T-236: switch the stats page tab (category / trend / asset / report) and wait for its panel.
export async function statTab(page, name) {
  const tab = page.locator(`[data-testid="stats-tab"][data-tab="${name}"]`).first();
  await tab.waitFor({ state: 'visible', timeout: 5000 });
  await tab.tap();
  await page.locator(`[data-testid="stats-panel"][data-panel="${name}"]`).first().waitFor({ state: 'visible', timeout: 5000 });
  assert((await tab.getAttribute('aria-selected')) === 'true', `stats tab ${name} should be aria-selected=true`);
  await page.waitForTimeout(220); // let tab highlight color transition settle before screenshots / visual checks
}

// T-234: custom option picker — tap the trigger button (data-testid) and choose an option in the picker sheet.
export async function pickOption(page, trigger, value) {
  await page.locator(`[data-testid="${trigger}"]`).first().tap();
  const sheet = page.locator('[data-testid="picker-sheet"]');
  await sheet.first().waitFor({ state: 'visible', timeout: 5000 });
  await sheet.locator(`[data-testid="picker-option"][data-value="${value}"]`).first().tap();
  await sheet.first().waitFor({ state: 'detached', timeout: 5000 });
}

// T-235: custom date picker — tap trigger, navigate to the target month (YYYY-MM-DD), tap the day cell.
export async function pickDate(page, trigger, iso) {
  const target = iso.slice(0, 7);
  await page.locator(`[data-testid="${trigger}"]`).first().tap();
  const sheet = page.locator('[data-testid="date-picker"]');
  await sheet.first().waitFor({ state: 'visible', timeout: 5000 });
  for (let i = 0; i < 240; i += 1) {
    const cur = await sheet.first().getAttribute('data-month');
    if (cur === target) break;
    await sheet.locator(`[data-testid="date-${cur < target ? 'next' : 'prev'}-month"]`).first().tap();
    await page.waitForFunction(
      ([prev]) => {
        const s = document.querySelector('[data-testid="date-picker"]');
        return !s || s.getAttribute('data-month') !== prev;
      },
      [cur],
      { timeout: 5000 },
    );
  }
  const cur = await sheet.first().getAttribute('data-month');
  assert(cur === target, `date picker should reach ${target}, got ${cur}`);
  await sheet.locator(`[data-testid="date-day"][data-date="${iso}"]`).first().tap();
  await sheet.first().waitFor({ state: 'detached', timeout: 5000 });
}

// T-235: custom time picker — tap trigger, choose hour + minute, confirm.
export async function pickTime(page, trigger, hhmm) {
  const [hour, minute] = hhmm.split(':').map(Number);
  await page.locator(`[data-testid="${trigger}"]`).first().tap();
  const sheet = page.locator('[data-testid="time-picker"]');
  await sheet.first().waitFor({ state: 'visible', timeout: 5000 });
  await sheet.locator(`[data-testid="time-hour"][data-value="${hour}"]`).first().tap();
  await sheet.locator(`[data-testid="time-minute"][data-value="${minute}"]`).first().tap();
  await sheet.locator('[data-testid="time-ok"]').first().tap();
  await sheet.first().waitFor({ state: 'detached', timeout: 5000 });
}

// ---- store helpers: talk to the app's public store API inside the page ----
export const storeList = (page) => page.evaluate(async () => { const { createStore } = await import('/js/store.js'); return createStore(localStorage).listRecords(); });
export const storeCategories = (page) => page.evaluate(async () => { const { createStore } = await import('/js/store.js'); return createStore(localStorage).getCategories(); });
export const storeBudget = (page, month) => page.evaluate(async (m) => { const { createStore } = await import('/js/store.js'); return createStore(localStorage).getBudget(m); }, month);
export const storeSettings = (page) => page.evaluate(async () => { const { createStore } = await import('/js/store.js'); return createStore(localStorage).getSettings(); });
export const storeGoal = (page, month) => page.evaluate(async (m) => { const { createStore } = await import('/js/store.js'); return createStore(localStorage).getMonthGoal(m); }, month);
export const storeTipSettings = (page) => page.evaluate(async () => { const { createStore } = await import('/js/store.js'); return createStore(localStorage).getTipSettings(); });
export const storeTipDay = (page, date) => page.evaluate(async (d) => { const { createStore } = await import('/js/store.js'); return createStore(localStorage).getTipDay(d); }, date);
// T-252: 弹性额度余额与当日手动预留额度
export const storeTipPool = (page) => page.evaluate(async () => { const { createStore } = await import('/js/store.js'); return createStore(localStorage).getTipPool(); });
export const storeTipUse = (page, date) => page.evaluate(async (d) => { const { createStore } = await import('/js/store.js'); return createStore(localStorage).getTipUse(d); }, date);

export async function seedRecords(page, records) {
  await page.evaluate(async (recs) => {
    const { createStore } = await import('/js/store.js');
    const s = createStore(window.localStorage);
    for (const r of recs) s.addRecord(r);
  }, records);
  await page.reload({ waitUntil: 'load' });
}

// "today" in Asia/Shanghai, independent of the host machine timezone -> { year, month, day, date:'YYYY-MM-DD', monthKey:'YYYY-MM' }
export function shanghaiNow() {
  const parts = new Intl.DateTimeFormat('en-CA', { timeZone: 'Asia/Shanghai', year: 'numeric', month: '2-digit', day: '2-digit' }).format(new Date());
  const [y, m, d] = parts.split('-').map(Number);
  return { year: y, month: m, day: d, date: parts, monthKey: `${y}-${String(m).padStart(2, '0')}` };
}

export function shiftMonth(year, month, delta) {
  const idx = year * 12 + (month - 1) + delta;
  return { year: Math.floor(idx / 12), month: (idx % 12) + 1 };
}

export const pad2 = (n) => String(n).padStart(2, '0');

export const rec = (id, kind, amountCents, categoryId, date, note = '', account = '') => ({
  id,
  kind,
  amountCents,
  categoryId,
  date,
  note,
  account,
  // 种子记录的 createdAt 固定在「该日期前一天 00:00Z」：listRecords 按日期降序再按 createdAt 降序，
  // 同一天内新保存的记录必须排在种子前面；原先固定 T08:00Z 导致北京时间 16:00 前跑测试时种子反而排前（2026-12-17 实测）
  createdAt: new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) - 86400000).toISOString(),
  updatedAt: new Date(Date.UTC(+date.slice(0, 4), +date.slice(5, 7) - 1, +date.slice(8, 10)) - 86400000).toISOString(),
});
