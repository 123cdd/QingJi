// T-244 可读性：文字 token / 实际渲染对比度、底栏与说明字号（Impeccable 评审 F16/F19/F20）
// 对比度阈值按 WCAG AA：普通文字 4.5:1，大文字（≥24px，或 ≥18.66px 且 ≥700）3:1。
import { suite, test, finish, assert } from './harness.mjs';
import { launchApp, tap, waitHash, seedRecords, rec, shanghaiNow, shiftMonth, pad2, settingsTab, statTab, noOverflow } from './e2e.mjs';

suite('T-244', '可读性：token 与渲染对比度 ≥ AA，底栏/说明字号与点击区');

const now = shanghaiNow();
const last = shiftMonth(now.year, now.month, -1);

function previousDate({ year, month, day }) {
  const d = new Date(Date.UTC(year, month - 1, day));
  d.setUTCDate(d.getUTCDate() - 1);
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

const yesterday = previousDate(now);
const lastMonthDay = `${last.year}-${pad2(last.month)}-05`;
const SEED = [
  rec('c1', 'expense', 1000, 'food', yesterday, '昨日午饭', '现金'),
  rec('c2', 'expense', 1500, 'food', now.date, '今日午饭', '微信'),
  rec('c3', 'income', 500000, 'salary', now.date, '工资', '现金'),
  rec('c4', 'expense', 30000, 'house', now.date, '房租', '银行卡'),
  rec('c5', 'expense', 20000, 'fun', now.date, '电影', '支付宝'),
  rec('c6', 'expense', 1000, 'transport', now.date, '地铁', '微信'),
  rec('c7', 'expense', 20000, 'food', lastMonthDay, '上月聚餐', '微信'),
];

const BASE_VIEWPORT = { width: 390, height: 844 };
const NARROW_VIEWPORT = { width: 360, height: 740 };
const NO_MOTION =
  '*,*::before,*::after{animation-duration:0s!important;animation-delay:0s!important;animation-iteration-count:1!important;transition-duration:0s!important;transition-delay:0s!important}';

async function addNoMotion(page) {
  await page.addStyleTag({ content: NO_MOTION });
}

const TOKEN_NAMES = [
  '--bg', '--surface', '--surface-2', '--text', '--text-2', '--text-3',
  '--primary', '--primary-soft', '--income', '--expense', '--warning', '--transfer', '--danger',
];

function lum([r, g, b]) {
  const f = (v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * f(r) + 0.7152 * f(g) + 0.0722 * f(b);
}

function contrast(a, b) {
  const x = lum(a);
  const y = lum(b);
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05);
}

function composite(fg, bg) {
  const a = (fg[3] ?? 255) / 255;
  return [0, 1, 2].map((i) => fg[i] * a + bg[i] * (1 - a));
}

function tint(color, pct, bg) {
  const a = pct / 100;
  return [0, 1, 2].map((i) => color[i] * a + bg[i] * (1 - a));
}

function fmt(rgba) {
  return `rgba(${Math.round(rgba[0])},${Math.round(rgba[1])},${Math.round(rgba[2])},${Math.round(((rgba[3] ?? 255) / 255) * 100)}%)`;
}

async function readTokens(page) {
  const data = await page.evaluate((names) => {
    const root = getComputedStyle(document.documentElement);
    const values = {};
    for (const name of names) values[name] = root.getPropertyValue(name).trim();
    const probe = document.createElement('span');
    probe.style.cssText = 'position:fixed;left:-10px;top:-10px';
    document.body.appendChild(probe);
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const resolve = (value) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#000000';
      ctx.fillStyle = value;
      ctx.fillRect(0, 0, 1, 1);
      return Array.from(ctx.getImageData(0, 0, 1, 1).data);
    };
    const colors = {};
    for (const name of names) {
      probe.style.color = values[name] ? `var(${name})` : '#000000';
      colors[name] = resolve(getComputedStyle(probe).color);
    }
    probe.remove();
    return { values, colors };
  }, TOKEN_NAMES);
  for (const name of TOKEN_NAMES) assert(data.values[name], `缺少 CSS 变量 ${name}`);
  return data.colors;
}

function tokenContrastFailures(theme, t) {
  const failures = [];
  const check = (fgName, bg, bgLabel) => {
    const fg = composite(t[fgName], bg);
    const r = contrast(fg, bg);
    if (r < 4.5 - 0.005) failures.push(`[${theme} token] ${fgName} 对 ${bgLabel}: ${r.toFixed(2)}:1（需 ≥4.5）`);
  };
  for (const bgName of ['--surface', '--bg', '--surface-2']) {
    for (const fgName of ['--text', '--text-2', '--text-3', '--income', '--expense']) check(fgName, t[bgName], bgName);
  }
  for (const bgName of ['--surface', '--bg']) {
    for (const fgName of ['--primary', '--transfer']) check(fgName, t[bgName], bgName);
  }
  check('--danger', t['--surface'], '--surface');
  for (const bgName of ['--surface', '--surface-2']) {
    const soft = composite(t['--primary-soft'], t[bgName]);
    check('--primary', soft, `--primary-soft/${bgName}`);
  }
  const warningTint = tint(t['--warning'], 14, t['--surface']);
  check('--warning', warningTint, '--warning 14% / --surface');
  check('--text-2', warningTint, '--warning 14% / --surface');
  const incomeTint = tint(t['--income'], 12, t['--surface']);
  check('--income', incomeTint, '--income 12% / --surface');
  check('--text-2', incomeTint, '--income 12% / --surface');
  return failures;
}

async function measureScopes(page, label, scopes) {
  const items = await page.evaluate((scopes) => {
    const cv = document.createElement('canvas').getContext('2d');
    const resolve = (str) => {
      cv.clearRect(0, 0, 1, 1);
      cv.fillStyle = '#000000';
      cv.fillStyle = str;
      cv.fillRect(0, 0, 1, 1);
      return Array.from(cv.getImageData(0, 0, 1, 1).data);
    };
    const out = [];
    for (const scope of scopes) {
      for (const root of document.querySelectorAll(scope)) {
        const cs = getComputedStyle(root);
        if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
        const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
        let node;
        while ((node = walker.nextNode())) {
          if (!node.textContent.trim()) continue;
          const parent = node.parentElement;
          if (!parent) continue;
          const ps = getComputedStyle(parent);
          if (ps.display === 'none' || ps.visibility === 'hidden') continue;
          let opacity = 1;
          for (let cur = parent; cur && cur !== document.documentElement; cur = cur.parentElement) {
            opacity *= Number(getComputedStyle(cur).opacity || 1);
          }
          if (opacity === 0) continue;
          const color = resolve(ps.color);
          if (color[3] === 0) continue;
          const rects = [];
          const range = document.createRange();
          range.selectNodeContents(node);
          const pr = parent.getBoundingClientRect();
          for (const r of range.getClientRects()) {
            const x1 = Math.max(r.left, pr.left, 0);
            const x2 = Math.min(r.right, pr.right, innerWidth);
            const y1 = Math.max(r.top, pr.top, 0);
            const y2 = Math.min(r.bottom, pr.bottom, innerHeight);
            if (x2 - x1 < 2 || y2 - y1 < 2) continue;
            rects.push({ x: x1, y: y1, w: x2 - x1, h: y2 - y1 });
          }
          if (!rects.length) continue;
          const points = [];
          for (const r of rects) {
            for (const fx of [0.25, 0.5, 0.75]) {
              points.push({
                x: Math.max(0, Math.min(innerWidth - 1, r.x + r.w * fx)),
                y: Math.max(0, Math.min(innerHeight - 1, r.y + r.h * 0.5)),
              });
            }
          }
          out.push({
            scope,
            text: node.textContent.trim().replace(/\s+/g, ' ').slice(0, 48),
            cls: String(parent.className || ''),
            tag: parent.tagName.toLowerCase(),
            color: [color[0], color[1], color[2], color[3] * opacity],
            fontSize: parseFloat(ps.fontSize),
            fontWeight: Number(ps.fontWeight) || 400,
            points,
          });
        }
      }
    }
    return out;
  }, scopes);

  if (!items.length) {
    return { count: 0, failures: [`[${label}] 作用域 ${scopes.join(', ')} 内没有可见的待测文字`] };
  }

  const hideStyle = await page.addStyleTag({
    content:
      scopes.map((s) => `${s}, ${s} *`).join(', ') +
      ' { color: transparent !important; -webkit-text-fill-color: transparent !important; text-shadow: none !important; }',
  });
  let png;
  try {
    await page.waitForTimeout(30);
    png = await page.screenshot({ type: 'png', scale: 'css', animations: 'disabled' });
  } finally {
    await hideStyle.evaluate((el) => el.remove());
  }
  const grouped = await page.evaluate(async ({ b64, groups }) => {
    const img = new Image();
    img.src = 'data:image/png;base64,' + b64;
    await img.decode();
    const canvas = document.createElement('canvas');
    canvas.width = img.width;
    canvas.height = img.height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    return groups.map((points) =>
      points.map((p) => Array.from(ctx.getImageData(Math.round(p.x), Math.round(p.y), 1, 1).data)),
    );
  }, { b64: png.toString('base64'), groups: items.map((item) => item.points) });

  const failures = [];
  for (const [i, item] of items.entries()) {
    let worst = Infinity;
    let worstBg = null;
    for (const sample of grouped[i]) {
      const bg = sample.slice(0, 3);
      const fg = composite(item.color, bg);
      const r = contrast(fg, bg);
      if (r < worst) {
        worst = r;
        worstBg = bg;
      }
    }
    const isLarge = item.fontSize >= 24 || (item.fontSize >= 18.66 && item.fontWeight >= 700);
    const need = isLarge ? 3 : 4.5;
    if (worst < need - 0.005) {
      failures.push(
        `[${label}] "${item.text}" <${item.tag}.${item.cls.slice(0, 60)}> ${worst.toFixed(2)}:1（需 ≥${need}）` +
          ` fg=${fmt(item.color)} bg=rgb(${worstBg.map((n) => Math.round(n)).join(',')}) ${item.fontSize}px/${item.fontWeight}`,
      );
    }
  }
  return { count: items.length, failures };
}

async function placeholderContrastFailure(page, theme) {
  const data = await page.evaluate(() => {
    const input = document.querySelector('[data-testid="search"]');
    if (!input) return { error: '找不到列表搜索输入框' };
    const pseudo = getComputedStyle(input, '::placeholder');
    if (!pseudo || !pseudo.color) return { error: '无法读取 ::placeholder 的计算样式' };
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    const resolve = (value) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = '#000000';
      ctx.fillStyle = value;
      ctx.fillRect(0, 0, 1, 1);
      return Array.from(ctx.getImageData(0, 0, 1, 1).data);
    };
    let bg = null;
    for (let el = input; el; el = el.parentElement) {
      const c = resolve(getComputedStyle(el).backgroundColor);
      if (c[3] > 0) {
        bg = c;
        break;
      }
    }
    return { color: resolve(pseudo.color), opacity: Number(pseudo.opacity || 1), bg };
  });
  if (data.error) return `[${theme}] 搜索占位符：${data.error}`;
  if (!data.bg) return `[${theme}] 搜索占位符：找不到实色背景`;
  if (data.bg[3] < 255) return `[${theme}] 搜索占位符：背景不是不透明色，无法稳定测量`;
  const bg = data.bg.slice(0, 3);
  const fg = composite([data.color[0], data.color[1], data.color[2], data.color[3] * data.opacity], bg);
  const r = contrast(fg, bg);
  if (r < 4.5 - 0.005) {
    return `[${theme}] 搜索占位符对比度 ${r.toFixed(2)}:1（需 ≥4.5） fg=${fmt(data.color)} opacity=${data.opacity} bg=rgb(${bg.map((n) => Math.round(n)).join(',')})`;
  }
  return null;
}

async function scrollTop(page) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.waitForTimeout(120);
}

async function goTab(page, tab, hash) {
  await tap(page, `tab-${tab}`);
  await waitHash(page, hash);
  await scrollTop(page);
  await page.waitForTimeout(180);
}

async function fontIssues(page, selector, minPx, label) {
  const issues = await page.evaluate(
    ({ selector, minPx, label }) => {
      const roots = [...document.querySelectorAll(selector)];
      if (!roots.length) return [`[${label}] 找不到 ${selector}`];
      const out = [];
      const directText = (el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent.trim());
      for (const root of roots) {
        for (const el of [root, ...root.querySelectorAll('*')]) {
          if (el !== root && !directText(el)) continue;
          const cs = getComputedStyle(el);
          if (cs.display === 'none' || cs.visibility === 'hidden' || Number(cs.opacity) === 0) continue;
          const size = parseFloat(cs.fontSize);
          if (size + 0.01 < minPx) {
            out.push(
              `[${label}] <${el.tagName.toLowerCase()}.${String(el.className || '').slice(0, 50)}> "${(el.textContent || '').trim().replace(/\s+/g, ' ').slice(0, 24)}" 字号 ${size}px（需 ≥ ${minPx}px）`,
            );
          }
        }
      }
      return out;
    },
    { selector, minPx, label },
  );
  return issues;
}

async function tabIssues(page) {
  return page.evaluate(() => {
    const bar = document.querySelector('[data-testid="tabbar"]');
    const tabs = [...document.querySelectorAll('.tab')];
    const issues = [];
    if (!bar) return ['[tab] 找不到 tabbar'];
    if (tabs.length !== 5) issues.push(`[tab] 期望 5 个 .tab，实际 ${tabs.length}`);
    const br = bar.getBoundingClientRect();
    for (const tab of tabs) {
      const label = tab.querySelector('.tab-label');
      if (!label) {
        issues.push(`[tab] ${tab.dataset.testid || '?'} 缺少 .tab-label`);
        continue;
      }
      const r = tab.getBoundingClientRect();
      const lr = label.getBoundingClientRect();
      const fontSize = parseFloat(getComputedStyle(label).fontSize);
      if (fontSize + 0.01 < 12) issues.push(`[tab] ${tab.dataset.testid} 标签字号 ${fontSize}px（需 ≥12px）`);
      if (r.width + 0.01 < 44 || r.height + 0.01 < 44) {
        issues.push(`[tab] ${tab.dataset.testid} 点击区 ${r.width.toFixed(1)}x${r.height.toFixed(1)}（需 ≥44x44）`);
      }
      if (lr.left < r.left - 0.5 || lr.right > r.right + 0.5 || lr.top < r.top - 0.5 || lr.bottom > r.bottom + 0.5) {
        issues.push(`[tab] ${tab.dataset.testid} 标签被 tab 裁切`);
      }
      if (lr.top < br.top - 0.5 || lr.bottom > br.bottom + 0.5) {
        issues.push(`[tab] ${tab.dataset.testid} 标签越出 tabbar`);
      }
    }
    return issues;
  });
}

async function renderedFailures(page, theme, widthTag) {
  const failures = [];
  let checked = 0;
  const take = async (label, scopes) => {
    try {
      const r = await measureScopes(page, `${label}@${widthTag}`, scopes);
      checked += r.count;
      failures.push(...r.failures);
    } catch (err) {
      failures.push(`[${label}@${widthTag}] 测量无法完成：${err.message}`);
    }
  };

  await goTab(page, 'home', '#/');
  await take('home', ['.home-header', '.home-hero', '.home-today', '.tab-label']);

  await goTab(page, 'add', '#/add');
  await take('add-expense', ['.add-hero']);
  await tap(page, 'kind-income');
  await page.waitForTimeout(180);
  await take('add-income', ['.add-hero']);
  await tap(page, 'kind-transfer');
  await page.waitForTimeout(180);
  await take('add-transfer', ['.add-hero']);

  await goTab(page, 'list', '#/list');
  await take('list', ['.list-hero']);
  try {
    const ph = await placeholderContrastFailure(page, `${theme}@${widthTag}`);
    if (ph) failures.push(ph);
  } catch (err) {
    failures.push(`[${theme}@${widthTag}] 搜索占位符测量无法完成：${err.message}`);
  }

  await goTab(page, 'stats', '#/stats');
  await take('stats-category', ['.stats-hero']);
  await statTab(page, 'report');
  for (const tid of ['report-avg', 'report-max', 'report-mom', 'report-rate']) {
    const tile = page.locator(`[data-testid="${tid}"]`);
    await tile.scrollIntoViewIfNeeded();
    await page.waitForTimeout(100);
    await take(`stats-${tid}`, [`[data-testid="${tid}"]`]);
  }
  await page.locator('.report-projected').scrollIntoViewIfNeeded();
  await page.waitForTimeout(120);
  await take('stats-projected', ['.report-projected']);
  await statTab(page, 'trend');
  await page.locator('.daily-days').scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await take('stats-trend', ['.daily-days']);

  await goTab(page, 'settings', '#/settings');
  await take('settings-head', ['.settings-head']);
  await take('settings-tabs', ['.settings-tabs']);
  await settingsTab(page, 'about');
  await page.evaluate(() => window.scrollTo(0, 0));
  await page.locator('.settings-hero').scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await take('settings-about-hero', ['.settings-hero']);
  await tap(page, 'help-open');
  const helpSheet = page.locator('[data-testid="help-sheet"]');
  await helpSheet.waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForTimeout(150);
  await take('settings-help', ['[data-testid="help-sheet"]']);
  await tap(page, 'help-close');
  await helpSheet.waitFor({ state: 'detached', timeout: 5000 });

  await settingsTab(page, 'ledger');
  await page.evaluate(() => window.scrollTo(0, 0));
  await take('settings-ledger-groups', ['.settings-group-title', '.settings-group-desc']);
  await tap(page, 'cat-open');
  await page.locator('.cat-filter-count').first().waitFor({ state: 'visible', timeout: 5000 });
  await page.locator('.cat-filter-count').first().scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await take('settings-cat', ['.cat-filter-count']);

  await settingsTab(page, 'prefs');
  const preview = page.locator('[data-testid="settings-preview"]');
  await preview.waitFor({ state: 'visible', timeout: 5000 });
  await preview.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await take('settings-preview', ['[data-testid="settings-preview"]']);
  const muted = page.locator('.settings-row.is-muted .settings-row-sub').first();
  await muted.waitFor({ state: 'attached', timeout: 5000 });
  await muted.scrollIntoViewIfNeeded();
  await page.waitForTimeout(150);
  await take('settings-muted', ['.settings-row.is-muted .settings-row-sub']);

  return { checked, failures };
}

async function runTheme(theme, idBase) {
  const app = await launchApp({ colorScheme: theme });
  try {
    await app.page.setViewportSize(BASE_VIEWPORT);
    await seedRecords(app.page, SEED);
    await addNoMotion(app.page);

    await test(String(idBase), `${theme === 'light' ? '浅色' : '深色'}主题 token 对比度 ≥ AA（正文/弱化/语义色/渐变混合底）`, async () => {
      const tokens = await readTokens(app.page);
      const bgLum = lum(tokens['--bg'].slice(0, 3));
      assert(theme === 'light' ? bgLum > 0.5 : bgLum < 0.05, `${theme} 主题未生效，--bg 亮度=${bgLum.toFixed(3)}`);
      for (const name of ['--bg', '--surface', '--surface-2']) {
        assert(tokens[name][3] === 255, `${theme} ${name} 必须是不透明色，当前 alpha=${tokens[name][3]}`);
      }
      const fails = tokenContrastFailures(theme, tokens);
      assert(fails.length === 0, `${fails.length} 组 token 对比度未达到 AA：\n${fails.join('\n')}`);
    });

    await test(String(idBase + 1), `${theme === 'light' ? '浅色' : '深色'}主题实际渲染文字对比度（390/360px：页头/设置页签/hero/概览/底栏/分类筛选/外观预览/弱化行/占位符）`, async () => {
      const wide = await renderedFailures(app.page, theme, '390');
      await app.page.setViewportSize(NARROW_VIEWPORT);
      await app.page.reload({ waitUntil: 'load' });
      await app.page.waitForTimeout(250);
      await addNoMotion(app.page);
      const narrow = await renderedFailures(app.page, theme, '360');
      const checked = wide.checked + narrow.checked;
      const failures = [...wide.failures, ...narrow.failures];
      assert(checked > 0, '没有测量到任何文字节点');
      assert(
        failures.length === 0,
        `${theme} 主题在 390/360px 共测 ${checked} 个文字节点，${failures.length} 处对比度未达到 AA：\n${failures.slice(0, 80).join('\n')}${failures.length > 80 ? `\n… 其余 ${failures.length - 80} 处` : ''}`,
      );
      app.noErrors(`t244 ${theme} `);
    });

    if (theme === 'light') {
      await test(String(idBase + 2), '字号与点击区：底栏标签 ≥12px、3 处说明 ≥12px、底栏 5 项点击区 ≥44px、无横向溢出', async () => {
        const issues = [];
        await goTab(app.page, 'list', '#/list');
        await noOverflow(app.page, 'T-244 light list ');
        await goTab(app.page, 'stats', '#/stats');
        await statTab(app.page, 'report');
        issues.push(...(await fontIssues(app.page, '.report-note', 12, 'report-note')));
        issues.push(...(await fontIssues(app.page, '.report-proj-foot', 12, 'report-proj-foot')));
        await statTab(app.page, 'trend');
        await app.page.locator('.daily-days').first().waitFor({ state: 'attached', timeout: 5000 });
        issues.push(...(await fontIssues(app.page, '.daily-days', 12, 'daily-days')));
        await goTab(app.page, 'home', '#/');
        await noOverflow(app.page, 'T-244 light home ');
        issues.push(...(await fontIssues(app.page, '.tab-label', 12, 'tab-label')));
        issues.push(...(await tabIssues(app.page)));
        assert(issues.length === 0, `字号/点击区/溢出问题：\n${issues.join('\n')}`);
        app.noErrors('t244 light ');
      });
    } else {
      await test(String(idBase + 2), '深色主题字号/点击区/无溢出/无控制台错误复测', async () => {
        const issues = [];
        await goTab(app.page, 'home', '#/');
        await noOverflow(app.page, 'T-244 dark home ');
        issues.push(...(await fontIssues(app.page, '.tab-label', 12, 'dark tab-label')));
        issues.push(...(await tabIssues(app.page)));
        assert(issues.length === 0, `深色字号/点击区问题：\n${issues.join('\n')}`);
        app.noErrors('t244 dark ');
      });
    }
  } finally {
    await app.close();
  }
}

await runTheme('light', 1);
await runTheme('dark', 4);
finish();
