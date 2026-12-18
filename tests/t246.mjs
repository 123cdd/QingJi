// T-246 设置页减法：紧凑页头、大 Hero 只留关于页；关于页帮助入口与故事型帮助；平台准确文案与真实存储占用；
// 预算空值不再静默清除，改为显式清除并确认（Impeccable F15/F13/F14/F11）
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, tap, text, fill, noOverflow, tapTargets, seedRecords, rec, shanghaiNow, waitHash, settingsTab, storeBudget } from './e2e.mjs';

const now = shanghaiNow();
const SEED = [rec('t246-1', 'expense', 1250, 'food', now.date, '午饭', '微信')];
const TABS = [
  ['ledger', '账本'],
  ['prefs', '偏好'],
  ['security', '安全'],
  ['data', '数据'],
  ['about', '关于'],
];

const fakeNativeBridge = () => {
  const KEY = 'native-fake.v1';
  const read = () => JSON.parse(localStorage.getItem(KEY) || '{}');
  const delay = (v) => new Promise((r) => setTimeout(() => r(v), 25));
  window.__QINGJI_NATIVE_BRIDGE__ = {
    keys: async () => delay(Object.keys(read())),
    get: async (k) => delay(read()[k] ?? null),
    set: async (k, v) => { const m = read(); m[k] = v; localStorage.setItem(KEY, JSON.stringify(m)); await delay(); },
    remove: async (k) => { const m = read(); delete m[k]; localStorage.setItem(KEY, JSON.stringify(m)); await delay(); },
  };
  window.Capacitor = { isNativePlatform: () => true, getPlatform: () => 'android' };
};

async function openSettings(page) {
  await tap(page, 'tab-settings');
  await waitHash(page, '#/settings');
}

async function addRecordViaUi(page, keys, note) {
  await tap(page, 'tab-add');
  await waitHash(page, '#/add');
  const key = (k) => page.locator(`[data-testid="keypad"] [data-key="${k}"]`).first().tap();
  for (const k of keys) await key(k);
  await page.locator('[data-testid="note"]').fill(note);
  await tap(page, 'save');
  await page.locator('[data-testid="toast"]').last().waitFor({ state: 'visible', timeout: 5000 });
  await page.waitForTimeout(100);
}

async function lastToast(page) {
  const loc = page.locator('[data-testid="toast"]').last();
  await loc.waitFor({ state: 'visible', timeout: 5000 });
  return (await loc.innerText()).replace(/\s+/g, ' ').trim();
}

async function assertStorageShowsSize(page, label) {
  const value = await text(page, 'about-storage');
  const match = value.match(/([\d.]+)\s*(B|KB|MB|字节)/);
  assert(match && Number(match[1]) > 0, `${label}: 存储占用应为非零真实大小，当前「${value}」`);
}

suite('T-246', '设置页减法与帮助/平台口径/预算清除');

// 1) 设置页布局与帮助（本地浏览器）
{
  const app = await launchApp();
  try {
    const { page } = app;
    await seedRecords(page, SEED);
    await openSettings(page);

    await test('1', '设置页：5 个页签均有含当前页签名的紧凑页头；大 Hero 只在关于页；非关于页任务首屏靠上、偏好两行完整可见', async () => {
      for (const [name, label] of TABS) {
        await settingsTab(page, name);
        await page.evaluate(() => window.scrollTo(0, 0));
        await page.waitForTimeout(100);
        const info = await page.evaluate(() => {
          const visible = (el) => {
            if (!el) return false;
            const r = el.getBoundingClientRect();
            const cs = getComputedStyle(el);
            return r.width > 0 && r.height > 0 && cs.visibility !== 'hidden' && cs.display !== 'none' && Number(cs.opacity) > 0;
          };
          const head = document.querySelector('[data-testid="settings-head"]');
          const hero = document.querySelector('[data-testid="profile"]');
          const group = document.querySelector('[data-testid="group"]');
          const active = document.querySelector('[data-testid="settings-tab"][aria-selected="true"]');
          return {
            headVisible: visible(head),
            headText: head ? (head.innerText || '').replace(/\s+/g, ' ').trim() : '',
            heroVisible: visible(hero),
            groupTop: group ? group.getBoundingClientRect().top : null,
            active: active ? active.getAttribute('data-tab') : '',
          };
        });
        eq(info.active, name, `${name}: active tab`);
        assert(info.headVisible, `${name}: 应有可见的紧凑页头 settings-head`);
        assert(info.headText.includes(label), `${name}: 页头应包含当前页签名「${label}」，当前「${info.headText}」`);
        eq(info.heroVisible, name === 'about', `${name}: 大 Hero 只应在关于页显示`);
        if (name !== 'about') {
          assert(info.groupTop !== null && info.groupTop <= 260, `${name}: 任务区应首屏靠上（group top=${info.groupTop}）`);
        }
        if (name === 'prefs') {
          const rows = await page.evaluate(() => {
            const vh = window.innerHeight;
            const check = (tid) => {
              const el = document.querySelector(`[data-testid="${tid}"]`);
              const row = el ? el.closest('[data-testid="row"]') : null;
              if (!row) return false;
              const r = row.getBoundingClientRect();
              return r.top >= 0 && r.bottom <= vh;
            };
            return { theme: check('theme-select'), currency: check('currency-select') };
          });
          assert(rows.theme, '偏好页：主题行应完整在首屏内');
          assert(rows.currency, '偏好页：货币行应完整在首屏内');
        }
      }
    });

    await test('2', '帮助与说明：关于页入口打开 dialog，覆盖账户/笔数/导入/PIN，可关闭且可点控件 ≥44px', async () => {
      await settingsTab(page, 'about');
      await tap(page, 'help-open');
      const sheet = page.locator('[data-testid="help-sheet"]');
      await sheet.waitFor({ state: 'visible', timeout: 5000 });
      eq(await sheet.getAttribute('role'), 'dialog', 'help role');
      eq(await sheet.getAttribute('aria-modal'), 'true', 'help aria-modal');
      const content = (await sheet.innerText()).replace(/\s+/g, ' ');
      assert(/账户/.test(content) && /余额/.test(content), `帮助应说明账户与余额口径：${content.slice(0, 120)}`);
      assert(/转账/.test(content) && /笔/.test(content) && /支出/.test(content), `帮助应说明笔数与转账口径：${content.slice(0, 120)}`);
      assert(/导入/.test(content) && /(合并|替换|覆盖)/.test(content), `帮助应说明导入合并/替换：${content.slice(0, 120)}`);
      assert(/(PIN|应用锁|安全锁)/.test(content) && /(无法找回|忘记|清除)/.test(content), `帮助应说明 PIN 无法找回与清除：${content.slice(0, 120)}`);
      await tapTargets(page, 't246 help ');
      await tap(page, 'help-close');
      await sheet.waitFor({ state: 'detached', timeout: 5000 });
      app.noErrors('t246 help ');
    });
  } finally {
    await app.close();
  }
}

// 2) 预算：空值不清空，显式清除需确认
{
  const app = await launchApp();
  try {
    const { page } = app;
    await seedRecords(page, SEED);
    await page.evaluate(async (m) => {
      const { createStore } = await import('/js/store.js');
      createStore(window.localStorage).setBudget(m, 20000);
    }, now.monthKey);
    await page.reload({ waitUntil: 'load' });
    await openSettings(page);

    await test('3', '预算空值保存：提示错误且预算仍为 200.00；显式清除需确认，取消保留、确认后为未设置且按钮不可再用', async () => {
      assert((await text(page, 'budget-summary')).includes('200.00'), '预算摘要应显示 200.00');
      const clear = page.locator('[data-testid="budget-clear"]').first();
      await clear.waitFor({ state: 'visible', timeout: 5000 });
      assert(!(await clear.isDisabled()), '有预算时“清除预算”应可用');

      await fill(page, 'budget-input', '');
      await tap(page, 'budget-save');
      const toast = await lastToast(page);
      assert(/预算/.test(toast) && /(不能为空|请输入)/.test(toast), `空值保存应提示预算校验错误：${toast}`);
      eq(await storeBudget(page, now.monthKey), 20000, '空值保存不得清除预算');
      assert((await text(page, 'budget-summary')).includes('200.00'), '空值保存后预算摘要仍应为 200.00');

      await clear.tap();
      const dialog = page.locator('[data-testid="confirm-dialog"]');
      await dialog.waitFor({ state: 'visible', timeout: 5000 });
      const dialogText = (await dialog.innerText()).replace(/\s+/g, ' ');
      assert(/预算/.test(dialogText) && /(清除|删除)/.test(dialogText), `清除确认文案应说明后果：${dialogText}`);
      await tap(page, 'confirm-cancel');
      await dialog.waitFor({ state: 'detached', timeout: 5000 });
      eq(await storeBudget(page, now.monthKey), 20000, '取消清除应保留预算');

      await clear.tap();
      await dialog.waitFor({ state: 'visible', timeout: 5000 });
      await tap(page, 'confirm-ok');
      await dialog.waitFor({ state: 'detached', timeout: 5000 });
      await page.waitForTimeout(300);
      eq(await storeBudget(page, now.monthKey), 0, '确认清除后预算为 0');
      assert((await text(page, 'budget-summary')).includes('未设置'), '清除后预算摘要应显示未设置');
      const clearState = await page.locator('[data-testid="budget-clear"]').evaluateAll((els) => els.map((el) => ({
        visible: !!el.getClientRects().length,
        disabled: !!el.disabled,
      })));
      assert(clearState.length === 0 || clearState.every((s) => !s.visible || s.disabled), '无预算时清除预算按钮应隐藏或禁用');
      app.noErrors('t246 budget ');
    });
  } finally {
    await app.close();
  }
}

// 3) 原生壳：关于页文案不再说 PWA/浏览器，存储占用必须读取真实数据
{
  const app = await launchApp({ initScript: fakeNativeBridge });
  try {
    const { page } = app;
    await addRecordViaUi(page, ['8'], '原生');
    await page.evaluate(() => window.__qingjiStorage.flush());
    await openSettings(page);
    await settingsTab(page, 'about');

    await test('4', '原生壳关于页：文案不含 PWA/浏览器并说明本机；存储占用非零（伪造原生桥中已有 1 笔记录）', async () => {
      const info = await page.evaluate(() => {
        const rowText = (tid) => {
          const el = document.querySelector(`[data-testid="${tid}"]`);
          const row = el ? el.closest('[data-testid="row"]') : null;
          return row ? (row.innerText || '').replace(/\s+/g, ' ').trim() : '';
        };
        return {
          kind: window.__QINGJI_STORAGE_KIND__,
          version: rowText('about-version'),
          storage: rowText('about-storage'),
        };
      });
      eq(info.kind, 'native', 'native storage kind');
      assert(!/PWA|浏览器/.test(info.version), `原生版本行不应写 PWA/浏览器：${info.version}`);
      assert(!/PWA|浏览器/.test(info.storage), `原生存储行不应写 PWA/浏览器：${info.storage}`);
      assert(/(本机|设备|应用)/.test(info.storage), `原生存储行应说明本机/设备/应用：${info.storage}`);
      await assertStorageShowsSize(page, '原生');
      app.noErrors('t246 native ');
    });
  } finally {
    await app.close();
  }
}

// 4) 异步存储后端：占用读取同样不能依赖 localStorage
{
  const app = await launchApp({ url: '/?storage=async' });
  try {
    const { page } = app;
    await addRecordViaUi(page, ['9'], '异步');
    await page.evaluate(() => window.__qingjiStorage.flush());
    await openSettings(page);
    await settingsTab(page, 'about');

    await test('5', '异步存储后端：关于页存储占用也应非零', async () => {
      eq(await page.evaluate(() => window.__QINGJI_STORAGE_KIND__), 'async', 'async storage kind');
      await assertStorageShowsSize(page, '异步');
      app.noErrors('t246 async ');
    });
  } finally {
    await app.close();
  }
}

finish();
