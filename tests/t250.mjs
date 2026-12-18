// T-250 设置页视觉重做：品牌图标可见、页签色彩过渡、外观预览、卡片说明与紧凑图标
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, tap, waitHash, settingsTab, pickOption, noOverflow } from './e2e.mjs';

suite('T-250', '设置页视觉重做');

const app = await launchApp();
try {
  const { page, noErrors } = app;
  await tap(page, 'tab-settings');
  await waitHash(page, '#/settings');

  const TABS = ['ledger', 'prefs', 'data', 'about'];
  const GROUPS = {
    ledger: ['ledger'],
    prefs: ['prefs', 'security'],
    data: ['data'],
    about: ['about'],
  };

  await test('1', '信息架构：4 个页签下 5 个组都可达；偏好页同时挂载 prefs+security，aria-controls 指向可见组，切页签不改 hash', async () => {
    eq(await page.locator('[data-testid="settings-tab"]').count(), 4, '4 tabs');
    for (const t of TABS) {
      await settingsTab(page, t);
      const info = await page.evaluate(() => {
        const root = document.querySelector('[data-testid="settings-view"]');
        const groups = [...document.querySelectorAll('[data-testid="group"]')]
          .filter((g) => g.getBoundingClientRect().height > 0)
          .map((g) => ({ name: g.dataset.name, id: g.id || '' }));
        const tab = document.querySelector(`[data-testid="settings-tab"][data-tab="${document.querySelector('[data-testid="settings-tab"][aria-selected="true"]')?.dataset.tab}"]`);
        const controls = (tab?.getAttribute('aria-controls') || '').split(/\s+/).filter(Boolean);
        return { rootTab: root?.dataset.tab || '', groups, controls };
      });
      eq(info.groups.map((g) => g.name).join(','), GROUPS[t].join(','), `${t}: visible groups`);
      eq(info.rootTab, t, `${t}: settings root data-tab`);
      for (const g of info.groups) {
        assert(g.id, `${g.name}: group id`);
        assert(info.controls.includes(g.id), `${t}: aria-controls should include ${g.id}, got ${info.controls.join(' ')}`);
      }
      eq(await page.evaluate(() => location.hash), '#/settings', 'hash should stay on settings');
    }
  });

  await test('2', '关于页品牌只出现一次；.settings-logo 是浅色 tile + 可见深色标记（不靠白字/空白）', async () => {
    await settingsTab(page, 'about');
    eq(await page.locator('.about-brand').count(), 0, 'no duplicate about-brand card');
    eq(await page.locator('.settings-brand-name').count(), 1, 'only one brand name');
    assert((await page.locator('.settings-brand-name').first().innerText()).includes('轻记'), 'hero brand name');
    const logo = page.locator('.settings-logo').first();
    await logo.waitFor({ state: 'visible' });
    assert((await logo.locator('svg').count()) >= 1, 'logo should render an svg mark');
    const box = await logo.boundingBox();
    assert(box && box.width >= 32 && box.height >= 32, `logo tile too small: ${box?.width}x${box?.height}`);
    const png = await logo.screenshot({ type: 'png' });
    const stats = await page.evaluate(async (b64) => {
      const img = new Image();
      img.src = 'data:image/png;base64,' + b64;
      await img.decode();
      const canvas = document.createElement('canvas');
      canvas.width = img.width;
      canvas.height = img.height;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(img, 0, 0);
      const data = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      const lin = (v) => {
        const s = v / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      };
      const lums = [];
      let dark = 0;
      const x0 = Math.floor(canvas.width * 0.18);
      const x1 = Math.ceil(canvas.width * 0.82);
      const y0 = Math.floor(canvas.height * 0.18);
      const y1 = Math.ceil(canvas.height * 0.82);
      for (let y = 0; y < canvas.height; y += 1) {
        for (let x = 0; x < canvas.width; x += 1) {
          const i = (y * canvas.width + x) * 4;
          if (data[i + 3] < 128) continue;
          const lum = 0.2126 * lin(data[i]) + 0.7152 * lin(data[i + 1]) + 0.0722 * lin(data[i + 2]);
          lums.push(lum);
          if (x >= x0 && x < x1 && y >= y0 && y < y1 && lum < 0.32) dark += 1;
        }
      }
      lums.sort((a, b) => a - b);
      return { width: canvas.width, height: canvas.height, median: lums[Math.floor(lums.length / 2)] ?? 1, dark };
    }, png.toString('base64'));
    assert(stats.median > 0.55, `logo tile should be light: median luminance ${stats.median.toFixed(3)}`);
    assert(stats.dark >= 20, `logo glyph should be visibly dark on the tile: ${stats.dark} dark px`);
  });

  await test('3', '偏好页新增外观预览（≥2 行示例），切换浅/深主题后预览计算样式真实变化', async () => {
    await settingsTab(page, 'prefs');
    const preview = page.locator('[data-testid="settings-preview"]').first();
    await preview.waitFor({ state: 'visible' });
    const rows = preview.locator('[data-testid="preview-row"]');
    assert((await rows.count()) >= 2, 'preview should have at least two sample rows');
    const previewText = (await preview.innerText()).replace(/\s+/g, ' ');
    assert(/[0-9]/.test(previewText), `preview should include sample amounts: ${previewText}`);
    const snapshot = () =>
      preview.evaluate((el) => {
        const cs = getComputedStyle(el);
        const row = el.querySelector('[data-testid="preview-row"]');
        const rcs = row ? getComputedStyle(row) : null;
        return {
          bg: cs.backgroundColor,
          img: cs.backgroundImage,
          color: cs.color,
          border: cs.borderTopColor,
          rowBg: rcs?.backgroundColor || '',
          rowColor: rcs?.color || '',
        };
      });
    await pickOption(page, 'theme-select', 'light');
    await page.waitForTimeout(300);
    const light = await snapshot();
    await pickOption(page, 'theme-select', 'dark');
    await page.waitForTimeout(300);
    const dark = await snapshot();
    assert(JSON.stringify(light) !== JSON.stringify(dark), 'preview styles should follow the theme immediately');
    await pickOption(page, 'theme-select', 'auto');
    await page.waitForTimeout(200);
  });

  await test('4', '每个页签有柔和色彩过渡 wash：4 个页签背景各不相同、高度 ≥240px、不拦截点击', async () => {
    const backgrounds = [];
    for (const t of TABS) {
      await settingsTab(page, t);
      const info = await page.evaluate(() => {
        const root = document.querySelector('[data-testid="settings-view"]');
        const wash = document.querySelector('[data-testid="settings-wash"]');
        if (!wash) return null;
        const cs = getComputedStyle(wash);
        return {
          rootTab: root?.dataset.tab || '',
          paint: `${cs.backgroundImage}|${cs.backgroundColor}`,
          height: wash.getBoundingClientRect().height,
          pointerEvents: cs.pointerEvents,
          ariaHidden: wash.getAttribute('aria-hidden'),
        };
      });
      assert(info, `${t}: settings-wash exists`);
      eq(info.rootTab, t, `${t}: root data-tab`);
      eq(info.ariaHidden, 'true', `${t}: wash is decorative`);
      eq(info.pointerEvents, 'none', `${t}: wash does not intercept clicks`);
      assert(info.height >= 240, `${t}: wash should extend into content, got ${info.height}px`);
      assert(/\S/.test(info.paint) && !/^none\|rgba\(0, 0, 0, 0\)$/.test(info.paint), `${t}: wash should paint`);
      backgrounds.push(info.paint);
    }
    eq(new Set(backgrounds).size, 4, `four tabs should have distinct washes:\n${backgrounds.join('\n')}`);
  });

  await test('5', '卡片有说明、图标收紧：5 个组各有 ≥8 字说明，.settings-row-icon 为 24–34px', async () => {
    const descNames = [];
    let iconCount = 0;
    for (const t of TABS) {
      await settingsTab(page, t);
      const groups = await page.locator('[data-testid="group"]').evaluateAll((els) =>
        els
          .filter((g) => g.getBoundingClientRect().height > 0)
          .map((g) => {
            const d = g.querySelector('.settings-group-desc');
            const icons = [...g.querySelectorAll('.settings-row-icon')]
              .filter((el) => el.getBoundingClientRect().width > 0)
              .map((el) => {
                const r = el.getBoundingClientRect();
                return { w: r.width, h: r.height };
              });
            return { name: g.dataset.name, desc: d ? (d.innerText || d.textContent || '').trim() : '', icons };
          }),
      );
      for (const g of groups) {
        assert(g.desc.length >= 8, `${g.name}: group needs a descriptive line, got "${g.desc}"`);
        descNames.push(g.name);
        for (const s of g.icons) {
          assert(
            s.w >= 24 && s.w <= 34 && s.h >= 24 && s.h <= 34,
            `${g.name}: row icon should be compact 24–34px, got ${s.w.toFixed(1)}x${s.h.toFixed(1)}`,
          );
          iconCount += 1;
        }
      }
    }
    eq([...descNames].sort().join(','), ['ledger', 'prefs', 'security', 'data', 'about'].sort().join(','), 'every group needs a description');
    assert(iconCount >= 9, `expected ≥9 settings row icons, got ${iconCount}`);
  });

  await test('6', '360px 窄屏 4 个页签无横向溢出；全程无 JS 错误', async () => {
    await page.setViewportSize({ width: 360, height: 740 });
    for (const t of TABS) {
      await settingsTab(page, t);
      await noOverflow(page, `T-250 narrow ${t}`);
    }
    noErrors('T-250 settings rework');
  });
} finally {
  await app.close();
}
finish();
