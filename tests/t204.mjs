// T-204 应用外壳：index.html + css/app.css + js/app.js（hash 路由）+ js/ui.js + 视图占位
import { suite, test, finish, assert, eq, read, exists, cssBlock, pxValue } from './harness.mjs';
import { launchApp, tap, noOverflow, tapTargets, shot, expectCount, waitHash } from './e2e.mjs';

suite('T-204', '应用外壳：index.html / css/app.css / js/app.js / js/ui.js');

await test('1', 'index.html: lang=zh-CN、viewport 含 viewport-fit=cover、theme-color、标题含“轻记/记账”、#view 容器、四个底部 Tab、引入 css/app.css 与 js/app.js', async () => {
  assert(await exists('index.html'), 'index.html missing');
  const html = await read('index.html');
  assert(/<html[^>]*\blang="zh-CN"/.test(html), 'html lang');
  const vp = html.match(/<meta[^>]*name="viewport"[^>]*>/);
  assert(vp, 'viewport meta missing');
  assert(/width=device-width/.test(vp[0]) && /initial-scale=1(\D|$)/.test(vp[0]) && /viewport-fit=cover/.test(vp[0]), vp[0]);
  assert(/<meta[^>]*name="theme-color"/.test(html), 'theme-color meta');
  const title = html.match(/<title>([^<]*)<\/title>/);
  assert(title && /轻记|记账/.test(title[1]), 'title');
  assert(/id="view"/.test(html), '#view container');
  assert(/data-testid="tabbar"/.test(html), 'tabbar');
  for (const [t, h] of [['add', '#/add'], ['list', '#/list'], ['stats', '#/stats'], ['settings', '#/settings']]) {
    assert(html.includes(`data-testid="tab-${t}"`), `tab-${t}`);
    assert(html.includes(`href="${h}"`), `tab href ${h}`);
  }
  assert(/<link[^>]*href="css\/app\.css"/.test(html), 'css link');
  assert(/<script[^>]*type="module"[^>]*src="js\/app\.js"/.test(html), 'module script');
});

await test('2', 'css/app.css: 主题变量、深色模式、安全区 env()、100dvh、touch-action、Tab ≥44px、表单控件字号 ≥16px', async () => {
  const css = await read('css/app.css');
  for (const v of ['--bg', '--surface', '--text', '--muted', '--primary', '--border', '--radius']) assert(css.includes(`${v}:`), `css variable ${v}`);
  assert(/prefers-color-scheme\s*:\s*dark|\[data-theme=.dark.\]/.test(css), 'dark mode support');
  assert(/env\(safe-area-inset-bottom\)/.test(css), 'safe-area-inset-bottom');
  assert(/100dvh/.test(css) && /100vh/.test(css), '100dvh with 100vh fallback');
  assert(/touch-action\s*:\s*manipulation/.test(css), 'touch-action: manipulation');
  assert(/-webkit-tap-highlight-color\s*:\s*transparent/.test(css), 'tap highlight');
  const tab = cssBlock(css, '.tab');
  assert((pxValue(tab.body, 'min-height') ?? 0) >= 44, `.tab needs min-height >= 44px, got: ${tab.body.trim()}`);
  const input = cssBlock(css, 'input');
  assert(/font-size:\s*(16px|1rem)\b/.test(input.body), `input rule needs font-size 16px/1rem, got: ${input.body.trim()}`);
});

await test('3', 'js/app.js: hash 路由（location.hash + hashchange）并挂载四个视图；js/ui.js 导出 h/toast/confirmDialog 且顶层不访问 document', async () => {
  const app = await read('js/app.js');
  assert(/location\.hash/.test(app), 'location.hash');
  assert(/hashchange/.test(app), 'hashchange listener');
  for (const v of ['add', 'list', 'stats', 'settings']) assert(app.includes(`./views/${v}.js`), `import ./views/${v}.js`);
  const ui = await import('../js/ui.js');
  eq(typeof ui.h, 'function', 'ui.h');
  eq(typeof ui.toast, 'function', 'ui.toast');
  eq(typeof ui.confirmDialog, 'function', 'ui.confirmDialog');
  for (const v of ['add', 'list', 'stats', 'settings']) {
    const m = await import(`../js/views/${v}.js`);
    eq(typeof m.mount, 'function', `views/${v}.js must export mount(container, ctx)`);
  }
});

await test('4', 'server.mjs: 首页/CSS/JS 200 且 MIME 正确，未知路径 404，目录穿越被拒绝', async () => {
  const { startServer } = await import('../server.mjs');
  const s = await startServer({ port: 0 });
  try {
    const get = async (p) => {
      const r = await fetch(s.url + p);
      return { status: r.status, type: r.headers.get('content-type') || '', body: await r.text() };
    };
    const home = await get('/');
    eq(home.status, 200);
    assert(/text\/html/.test(home.type), home.type);
    assert(home.body.includes('data-testid="tabbar"'));
    const css = await get('/css/app.css');
    eq(css.status, 200);
    assert(/text\/css/.test(css.type), css.type);
    const js = await get('/js/app.js');
    eq(js.status, 200);
    assert(/javascript/.test(js.type), js.type);
    eq((await get('/nope.js')).status, 404);
    assert([403, 404].includes((await get('/..%2f..%2fpackage.json')).status), 'path traversal must be rejected');
  } finally {
    await s.close();
  }
});

await test('5', 'E2E(安卓模拟): 应用启动无报错，五个 Tab 可点且 ≥44px，无横向溢出，返回键按历史回退路由', async () => {
  const app = await launchApp();
  try {
    await expectCount(app.page, '[data-testid="tabbar"] [data-testid^="tab-"]', 5);
    assert((await app.page.locator('[data-testid="tab-home"]').count()) === 1, 'tab-home exists');
    app.noErrors('boot ');
    await noOverflow(app.page, 'boot ');
    await tapTargets(app.page, 'boot ');
    await tap(app.page, 'tab-list');
    await waitHash(app.page, '#/list');
    await tap(app.page, 'tab-stats');
    await waitHash(app.page, '#/stats');
    await app.page.goBack();
    await waitHash(app.page, '#/list');
    await tap(app.page, 'tab-add');
    await waitHash(app.page, '#/add');
    app.noErrors();
    await shot(app.page, 't204-shell');
  } finally {
    await app.close();
  }
});

await test('6', 'E2E: 页面脚本可通过 /js/store.js 使用 createStore(localStorage)，默认 20 个分类；视图占位模块在四个路由下均能挂载', async () => {
  const app = await launchApp();
  try {
    const info = await app.page.evaluate(async () => {
      const { createStore } = await import('/js/store.js');
      const s = createStore(window.localStorage);
      return { list: typeof s.listRecords, cats: s.getCategories().length };
    });
    eq(info.list, 'function');
    eq(info.cats, 20);
    for (const h of ['#/add', '#/list', '#/stats', '#/settings', '#/unknown']) {
      await app.page.evaluate((x) => {
        location.hash = x;
      }, h);
      await app.page.waitForTimeout(150);
      await noOverflow(app.page, `${h} `);
    }
    await waitHash(app.page, '#/unknown');
    await app.page.evaluate(() => {
      location.hash = '#/settings';
    });
    await waitHash(app.page, '#/settings');
    app.noErrors();
  } finally {
    await app.close();
  }
});

finish();
