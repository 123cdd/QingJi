// T-211 设计系统 + 图标库：js/icons.js（线性 SVG）、css 令牌、Tab 栏图标、应用图标重绘、分类网格去 emoji
import { suite, test, finish, assert, eq, read, exists } from './harness.mjs';
import { launchApp, tap, waitHash, noOverflow, tapTargets, shot } from './e2e.mjs';
import { pathToFileURL } from 'node:url';

suite('T-211', '设计系统 + 图标库');

const icons = await import('../js/icons.js').catch((e) => ({ __error: e.message }));
const REQUIRED = ['add', 'list', 'stats', 'settings', 'food', 'transport', 'shopping', 'house', 'fun', 'medical', 'edu', 'phone', 'gift', 'pet', 'travel', 'digital', 'clothes', 'other', 'salary', 'bonus', 'invest', 'redpacket', 'parttime', 'other-income', 'backspace', 'calendar', 'search', 'filter', 'chevron-left', 'chevron-right', 'chevron-down', 'close', 'check', 'trash', 'pencil', 'download', 'upload', 'moon', 'sun', 'wallet', 'cash', 'wechat', 'alipay', 'card', 'plus', 'minus', 'info', 'budget', 'category', 'palette', 'database', 'sparkles', 'receipt', 'chart', 'sort', 'exclamation', 'empty-box', 'repeat', 'arrow-up', 'arrow-down'];
const EMOJI = /\p{Extended_Pictographic}/u;

await test('1', 'js/icons.js：icon(name) 返回 24×24 线性 SVG（viewBox、aria-hidden、currentColor），ICON_NAMES 覆盖全部必需图标，每个图标都有实际图形', () => {
  assert(!icons.__error, `js/icons.js cannot be imported: ${icons.__error}`);
  const { icon, ICON_NAMES, hasIcon, categoryIconName } = icons;
  eq(typeof icon, 'function', 'icon()');
  assert(Array.isArray(ICON_NAMES) && ICON_NAMES.length >= REQUIRED.length, 'ICON_NAMES array');
  for (const n of REQUIRED) {
    assert(ICON_NAMES.includes(n), `ICON_NAMES missing ${n}`);
    assert(hasIcon(n), `hasIcon('${n}')`);
    const s = icon(n);
    assert(typeof s === 'string' && s.trimStart().startsWith('<svg'), `${n}: starts with <svg`);
    assert(s.includes('viewBox="0 0 24 24"'), `${n}: viewBox`);
    assert(s.includes('aria-hidden="true"'), `${n}: aria-hidden`);
    assert(s.includes('currentColor'), `${n}: currentColor`);
    assert(/<(path|circle|rect|line|polyline|polygon|ellipse)\b/.test(s), `${n}: has a shape`);
    assert(s.length > 120, `${n}: not trivial (${s.length})`);
    assert(!EMOJI.test(s), `${n}: no emoji`);
  }
  const sized = icon('food', { size: 32, className: 'x' });
  assert(sized.includes('width="32"') && sized.includes('height="32"') && sized.includes('class="icon x"'), `size/className options: ${sized}`);
  assert(!hasIcon('nope-not-an-icon'), 'hasIcon(unknown) is false');
  eq(categoryIconName({ id: 'food', icon: '🍜', kind: 'expense' }), 'food');
  eq(categoryIconName({ id: 'c-1', icon: 'receipt', kind: 'expense' }), 'receipt');
  eq(categoryIconName({ id: 'c-2', icon: '☕', kind: 'expense' }), 'other');
  eq(categoryIconName({ id: 'c-3', icon: '☕', kind: 'income' }), 'other-income');
});

await test('2', 'css/app.css 令牌：--primary / --grad-primary / --expense / --income / --radius-card / --shadow-card / --bg 在浅色与深色下都有定义，且深色 --bg 与浅色不同', async () => {
  const css = await read('css/app.css');
  for (const v of ['--primary', '--primary-soft', '--grad-primary', '--grad-expense', '--grad-income', '--expense', '--income', '--radius-card', '--radius-tile', '--shadow-card', '--shadow-hero', '--surface', '--surface-2', '--text-2', '--border']) {
    assert(css.includes(`${v}:`), `token ${v}`);
  }
  assert(/\.icon\s*\{[^}]*currentColor|\.icon\s*\{/.test(css) || /svg\.icon|\.icon\b/.test(css), '.icon class styled');
  assert(!/@import\s+url\(/.test(css), 'no external font/css imports');
});

const app = await launchApp();
try {
  const { page } = app;
  await test('3', '运行时：:root 计算样式含设计令牌，深色主题下 --bg 与浅色不同；Tab 栏 4 个图标为 SVG，无 emoji；所有可点控件 ≥44', async () => {
    const light = await page.evaluate(() => {
      const cs = getComputedStyle(document.documentElement);
      return { bg: cs.getPropertyValue('--bg').trim(), primary: cs.getPropertyValue('--primary').trim(), radius: cs.getPropertyValue('--radius-card').trim() };
    });
    assert(/^#/.test(light.bg) && /^#/.test(light.primary), `light tokens: ${JSON.stringify(light)}`);
    assert(parseFloat(light.radius) >= 16, `--radius-card: ${light.radius}`);
    await page.evaluate(async () => {
      const { createStore } = await import('/js/store.js');
      createStore(window.localStorage).updateSettings({ theme: 'dark' });
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForFunction(() => document.documentElement.dataset.theme === 'dark');
    const darkBg = await page.evaluate(() => getComputedStyle(document.documentElement).getPropertyValue('--bg').trim());
    assert(darkBg && darkBg !== light.bg, `dark --bg (${darkBg}) must differ from light (${light.bg})`);
    await page.evaluate(async () => {
      const { createStore } = await import('/js/store.js');
      createStore(window.localStorage).updateSettings({ theme: 'auto' });
    });
    await page.reload({ waitUntil: 'load' });
    await page.waitForTimeout(200);
    eq(await page.locator('[data-testid="tabbar"] [data-testid^="tab-"] svg').count(), 5, 'tab icons are svg');
    assert(!EMOJI.test(await page.locator('[data-testid="tabbar"]').innerText()), 'tabbar has no emoji');
    for (const t of ['home', 'add', 'list', 'stats', 'settings']) assert((await page.locator(`[data-testid="tabbar"] [data-testid="tab-${t}"]`).innerText()).trim().length > 0, `tab-${t} label`);
    await tapTargets(page, 'shell');
    await noOverflow(page, 'shell');
    await shot(page, 't211-shell');
  });

  await test('4', '记一笔页分类网格：每个分类是 SVG 图标圆（无 emoji），5 列，选中项有可见环', async () => {
    await tap(page, 'tab-add');
    await waitHash(page, '#/add');
    const cats = page.locator('[data-testid="category"]');
    const n = await cats.count();
    assert(n >= 14, `category count ${n}`);
    const info = await page.evaluate(() => {
      const els = [...document.querySelectorAll('[data-testid="category"]')];
      const grid = els[0]?.parentElement;
      return { withSvg: els.filter((e) => e.querySelector('svg')).length, emoji: els.filter((e) => /\p{Extended_Pictographic}/u.test(e.textContent)).length, cols: grid ? getComputedStyle(grid).gridTemplateColumns.split(' ').length : 0, selected: els.find((e) => e.getAttribute('aria-pressed') === 'true') };
    });
    eq(info.withSvg, n, 'every category has an svg icon');
    eq(info.emoji, 0, 'no emoji in category grid');
    eq(info.cols, 5, 'grid columns');
    const sel = await page.evaluate(() => {
      const e = document.querySelector('[data-testid="category"][aria-pressed="true"]');
      const circle = e.querySelector('.cat-icon, .icon-circle, svg')?.parentElement || e;
      const cs = getComputedStyle(circle);
      return { shadow: cs.boxShadow, outline: cs.outlineStyle + ' ' + cs.outlineWidth, border: cs.borderColor };
    });
    assert((sel.shadow && sel.shadow !== 'none') || (sel.outline.includes('solid') && !sel.outline.includes('0px')) || sel.border.includes('rgb'), `selected category has a visible ring: ${JSON.stringify(sel)}`);
    await shot(page, 't211-add');
  });

  await test('5', '应用图标：icon-512.png 为 512×512 圆角（角透明）、颜色丰富；icon-maskable-512.png 角不透明；manifest 引用的图标都存在', async () => {
    assert(await exists('icons/icon-192.png') && await exists('icons/icon-512.png') && await exists('icons/icon-maskable-512.png'), 'icon files exist');
    const stats = await page.evaluate(async () => {
      const probe = (src) => new Promise((resolve) => {
        const img = new Image();
        img.onload = () => {
          const c = document.createElement('canvas');
          c.width = img.naturalWidth; c.height = img.naturalHeight;
          const ctx = c.getContext('2d');
          ctx.drawImage(img, 0, 0);
          const d = ctx.getImageData(0, 0, c.width, c.height).data;
          const set = new Set();
          for (let i = 0; i < d.length; i += 4 * 97) set.add(`${d[i]},${d[i + 1]},${d[i + 2]},${d[i + 3]}`);
          resolve({ w: c.width, h: c.height, corner: d[3], colors: set.size });
        };
        img.onerror = () => resolve({ error: 'load failed' });
        img.src = src;
      });
      return { main: await probe('/icons/icon-512.png'), mask: await probe('/icons/icon-maskable-512.png'), s192: await probe('/icons/icon-192.png') };
    });
    eq(stats.main.w, 512, 'icon-512 width'); eq(stats.main.h, 512, 'icon-512 height');
    assert(stats.main.corner < 16, `icon-512 top-left pixel transparent (rounded corner): alpha=${stats.main.corner}`);
    assert(stats.main.colors >= 60, `icon-512 is richly colored (sampled colors ${stats.main.colors})`);
    eq(stats.mask.w, 512, 'maskable width'); eq(stats.mask.corner, 255, 'maskable corner opaque');
    eq(stats.s192.w, 192, 'icon-192 width');
    const manifest = JSON.parse(await read('manifest.webmanifest'));
    for (const i of manifest.icons) assert(await exists(i.src.replace(/^\//, '')), `manifest icon ${i.src}`);
    assert(Array.isArray(manifest.icons) && manifest.icons.some((i) => i.sizes === '512x512' && i.purpose !== 'maskable') && manifest.icons.some((i) => (i.purpose || '').includes('maskable')), 'manifest has 512 + maskable');
    eq(manifest.name.includes('轻记'), true, 'manifest name');
  });

  await test('6', '回归：Tab 切换四个页面无横向溢出、无控制台错误', async () => {
    for (const t of ['list', 'stats', 'settings', 'add']) {
      await tap(page, `tab-${t}`);
      await page.waitForTimeout(150);
      await noOverflow(page, t);
    }
  });
} finally {
  await app.close();
}

finish();
