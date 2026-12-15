// T-209 PWA：manifest.webmanifest + icons/*.png + sw.js（离线缓存）+ index.html 元信息
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { suite, test, finish, assert, eq, read, exists, ROOT } from './harness.mjs';
import { launchApp, tap, text, expectCount, waitHash, noOverflow } from './e2e.mjs';

suite('T-209', 'PWA：manifest / icons / sw.js');

await test('1', 'manifest.webmanifest：name/short_name/start_url/display=standalone/lang=zh-CN/theme_color/background_color，icons 含 192 与 512 的 PNG 且至少一个 maskable', async () => {
  assert(await exists('manifest.webmanifest'), 'manifest.webmanifest missing');
  const m = JSON.parse(await read('manifest.webmanifest'));
  assert(/轻记|记账/.test(String(m.name)), 'name');
  assert(typeof m.short_name === 'string' && m.short_name.length <= 12, 'short_name');
  assert(typeof m.start_url === 'string' && m.start_url.startsWith('/'), 'start_url must be root-relative');
  eq(m.display, 'standalone');
  eq(m.lang, 'zh-CN');
  assert(/^#[0-9a-f]{6}$/i.test(m.theme_color), `theme_color ${m.theme_color}`);
  assert(/^#[0-9a-f]{6}$/i.test(m.background_color), `background_color ${m.background_color}`);
  const icons = Array.isArray(m.icons) ? m.icons : [];
  const has = (sizes, maskable) => icons.some((i) => i.sizes === sizes && i.type === 'image/png' && (!maskable || /maskable/.test(String(i.purpose || ''))));
  assert(has('192x192'), 'needs a 192x192 PNG icon');
  assert(has('512x512'), 'needs a 512x512 PNG icon');
  assert(has('512x512', true), 'needs a maskable 512x512 PNG icon');
});

await test('2', '图标文件真实存在，PNG 签名与 IHDR 尺寸和 manifest 声明一致', async () => {
  const m = JSON.parse(await read('manifest.webmanifest'));
  for (const icon of m.icons) {
    const rel = String(icon.src).replace(/^\//, '');
    assert(await exists(rel), `icon file missing: ${rel}`);
    const buf = readFileSync(join(ROOT, rel));
    eq(buf.subarray(0, 8).toString('hex'), '89504e470d0a1a0a', `${rel} PNG signature`);
    const w = buf.readUInt32BE(16);
    const h = buf.readUInt32BE(20);
    if (icon.sizes !== 'any') eq(`${w}x${h}`, icon.sizes, `${rel} IHDR size`);
  }
});

await test('3', 'sw.js：缓存名带版本号、PRECACHE 清单里的每个文件都存在、注册 install/activate/fetch 监听', async () => {
  assert(await exists('sw.js'), 'sw.js missing');
  const sw = await read('sw.js');
  assert(/const\s+CACHE\s*=\s*['"`][^'"`]*\d[^'"`]*['"`]/.test(sw), 'cache name must be a const containing a version number, e.g. const CACHE = "qingji-v1"');
  const block = sw.match(/PRECACHE\s*=\s*\[([\s\S]*?)\]/);
  assert(block, 'sw.js must define const PRECACHE = [ ... ]');
  const entries = [...block[1].matchAll(/['"]([^'"]+)['"]/g)].map((x) => x[1]).filter((e) => e !== './' && e !== '/');
  assert(entries.length >= 3, 'PRECACHE must list the app files');
  for (const e of entries) assert(await exists(e.replace(/^\.\//, '')), `PRECACHE entry does not exist: ${e}`);
  for (const ev of ['install', 'activate', 'fetch']) assert(new RegExp(`addEventListener\\(\\s*['"]${ev}['"]`).test(sw), `sw.js must addEventListener('${ev}')`);
  assert(/cache\.addAll\(/.test(sw), 'install must pre-cache with cache.addAll(PRECACHE)');
  assert(/caches\.match\(/.test(sw), 'fetch must answer from caches.match()');
});

await test('4', 'index.html：manifest 链接、theme-color、mobile-web-app-capable、apple-touch-icon；css tabbar 使用 env(safe-area-inset-bottom)', async () => {
  const html = await read('index.html');
  assert(/<link[^>]*rel="manifest"[^>]*href="manifest\.webmanifest"/.test(html), 'manifest link');
  const cap = html.match(/<meta[^>]*name="mobile-web-app-capable"[^>]*>/);
  assert(cap && /content="yes"/.test(cap[0]), 'mobile-web-app-capable');
  assert(/<link[^>]*rel="apple-touch-icon"/.test(html), 'apple-touch-icon');
  const css = await read('css/app.css');
  const bar = css.match(/\.tabbar\s*\{[^}]*\}/);
  assert(bar && /env\(safe-area-inset-bottom\)/.test(bar[0]), '.tabbar must pad with env(safe-area-inset-bottom)');
});

await test('5', 'E2E: Service Worker 注册并接管页面；离线刷新后仍可打开并切换页面；无控制台错误', async () => {
  const app = await launchApp();
  try {
    const { page, context } = app;
    await page.evaluate(() => navigator.serviceWorker.ready.then((r) => r.active?.state));
    await page.reload({ waitUntil: 'load' });
    assert(await page.evaluate(() => !!navigator.serviceWorker.controller), 'service worker must control the page after reload (use clients.claim())');
    await context.setOffline(true);
    try {
      await page.reload({ waitUntil: 'load' });
      await expectCount(page, '[data-testid="tabbar"] [data-testid^="tab-"]', 4);
      await tap(page, 'tab-stats');
      await waitHash(page, '#/stats');
      await text(page, 'stat-expense');
      await noOverflow(page, 'offline ');
    } finally {
      await context.setOffline(false);
    }
    app.noErrors();
  } finally {
    await app.close();
  }
});

await test('6', 'HTTP: manifest 与图标可获取，MIME 正确（application/manifest+json、image/png）', async () => {
  const app = await launchApp();
  try {
    const base = app.url;
    const m = await app.page.request.get(base + '/manifest.webmanifest');
    eq(m.status(), 200);
    assert(/application\/manifest\+json|application\/json/.test(m.headers()['content-type'] || ''), m.headers()['content-type']);
    const man = JSON.parse(await m.text());
    for (const icon of man.icons) {
      const r = await app.page.request.get(base + '/' + String(icon.src).replace(/^\//, ''));
      eq(r.status(), 200);
      assert(/image\/png/.test(r.headers()['content-type'] || ''), `icon ${icon.src} content-type`);
    }
    const sw = await app.page.request.get(base + '/sw.js');
    eq(sw.status(), 200);
    assert(/javascript/.test(sw.headers()['content-type'] || ''), 'sw.js content-type');
  } finally {
    await app.close();
  }
});

finish();
