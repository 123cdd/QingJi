// T-205 记一笔页：js/keypad.js（纯状态机）+ js/views/add.js（自定义键盘、分类网格、备注/账户/日期、保存）
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, tap, text, fill, noOverflow, tapTargets, shot, expectCount, storeList, shanghaiNow, waitHash, pickDate } from './e2e.mjs';

const tryImport = async (p) => {
  try {
    return await import(p);
  } catch (e) {
    return { __error: e.message };
  }
};
const kp = await tryImport('../js/keypad.js');

suite('T-205', '记一笔页 + 金额键盘');

await test('1', 'js/keypad.js: createAmountInput() 纯状态机（最多两位小数、9 位整数、前导 0、退格、clear、cents）', () => {
  assert(!kp.__error, `js/keypad.js cannot be imported: ${kp.__error}`);
  const k = kp.createAmountInput();
  eq(k.value, '0');
  for (const key of ['1', '2', '.', '5', '5', '9', '.']) k.press(key);
  eq(k.value, '12.55', 'max two decimals, second dot ignored');
  k.press('back');
  eq(k.value, '12.5');
  const k0 = kp.createAmountInput();
  k0.press('0');
  eq(k0.value, '0');
  k0.press('5');
  eq(k0.value, '5', 'leading zero is replaced');
  k0.press('.');
  eq(k0.value, '5.');
  k0.press('back');
  k0.press('back');
  k0.press('back');
  eq(k0.value, '0', 'empty becomes 0');
  const k9 = kp.createAmountInput();
  for (let i = 0; i < 12; i++) k9.press('9');
  eq(k9.value, '999999999', 'max 9 integer digits');
  k9.clear();
  eq(k9.value, '0');
  k9.press('x');
  eq(k9.value, '0', 'unknown keys ignored');
  const kc = kp.createAmountInput();
  eq(kc.cents(), 0);
  kc.press('1');
  kc.press('.');
  kc.press('5');
  eq(kc.cents(), 150);
});

const app = await launchApp();
try {
  const { page } = app;
  // T-229 起启动落在首页，本卡用例假设处于记一笔页：先进入 #/add
  await tap(page, 'tab-add');
  await waitHash(page, '#/add');
  const key = (k) => page.locator(`[data-testid="keypad"] [data-key="${k}"]`).first().tap();

  await test('2', '金额键盘：12 个按键（0-9、.、back）可点，金额显示随输入变化（初始为 0）', async () => {
    await expectCount(page, '[data-testid="keypad"] [data-key]', 12);
    for (const k of ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '.', 'back']) assert((await page.locator(`[data-testid="keypad"] [data-key="${k}"]`).count()) === 1, `key ${k}`);
    eq(await text(page, 'amount'), '0');
    for (const k of ['1', '2', '.', '5', '5', '9', '.', '5', '0']) await key(k);
    eq(await text(page, 'amount'), '12.55');
    await key('back');
    eq(await text(page, 'amount'), '12.5');
    await page.reload({ waitUntil: 'load' });
    eq(await text(page, 'amount'), '0');
  });

  await test('3', '分类网格：支出 14 个 / 收入 6 个，默认选中第一个分类，选中态 aria-pressed=true，切换收支类型后网格切换', async () => {
    await expectCount(page, '[data-testid="category"]', 14);
    const pressed = (id) => page.locator(`[data-testid="category"][data-id="${id}"]`).first().getAttribute('aria-pressed');
    eq(await pressed('food'), 'true', 'first expense category selected by default');
    await page.locator('[data-testid="category"][data-id="transport"]').first().tap();
    eq(await pressed('transport'), 'true');
    eq(await pressed('food'), 'false');
    await tap(page, 'kind-income');
    await expectCount(page, '[data-testid="category"]', 6);
    eq((await page.locator('[data-testid="category"][data-id="salary"]').count()), 1);
    eq((await page.locator('[data-testid="category"][data-id="food"]').count()), 0);
    eq(await page.locator('[data-testid="kind-income"]').getAttribute('aria-pressed'), 'true');
    await tap(page, 'kind-expense');
    await expectCount(page, '[data-testid="category"]', 14);
    eq(await pressed('food'), 'true', 'switching kind resets selection to the first category');
  });

  await test('4', '备注输入框、四个账户 chip（点选 aria-pressed=true）、自定义日期选择器默认今天（Asia/Shanghai）', async () => {
    await fill(page, 'note', '午饭');
    eq(await page.locator('[data-testid="note"]').inputValue(), '午饭');
    await expectCount(page, '[data-testid="account"]', 4);
    await page.locator('[data-testid="account"][data-id="微信"]').first().tap();
    eq(await page.locator('[data-testid="account"][data-id="微信"]').getAttribute('aria-pressed'), 'true');
    const date = page.locator('[data-testid="date"]');
    eq(await date.getAttribute('data-value'), shanghaiNow().date);
    assert((await date.innerText()).includes('今天'), 'date shows 今天');
    await date.tap();
    await page.locator('[data-testid="date-picker"]').waitFor({ state: 'visible', timeout: 5000 });
    eq(await page.locator('[data-testid="date-picker"]').getAttribute('data-month'), shanghaiNow().monthKey);
    await tap(page, 'date-cancel');
    await page.locator('[data-testid="date-picker"]').waitFor({ state: 'detached', timeout: 5000 });
    eq(await date.getAttribute('data-value'), shanghaiNow().date, 'cancel keeps date');
  });

  await test('5', '保存：金额>0 时写入 store（金额/分类/日期/备注/账户）并提示“已记”，键盘复位；金额为 0 时提示“金额”且不写入', async () => {
    await page.reload({ waitUntil: 'load' });
    for (const k of ['1', '2', '.', '5', '0']) await key(k);
    await fill(page, 'note', '午饭');
    await page.locator('[data-testid="account"][data-id="微信"]').first().tap();
    await pickDate(page, 'date', '2026-12-01');
    const lastToast = () => page.locator('[data-testid="toast"]').last().innerText();
    await tap(page, 'save');
    assert((await lastToast()).includes('已记'), 'toast after save');
    const list = await storeList(page);
    eq(list.length, 1);
    eq(list[0].kind, 'expense');
    eq(list[0].amountCents, 1250);
    eq(list[0].categoryId, 'food');
    eq(list[0].date, '2026-12-01');
    eq(list[0].note, '午饭');
    eq(list[0].account, '微信');
    await page.waitForFunction(() => document.querySelector('[data-testid="amount"]')?.textContent.trim() === '0', null, { timeout: 5000 }).catch(() => {});
    eq(await text(page, 'amount'), '0', 'keypad resets after save');
    await tap(page, 'save');
    assert((await lastToast()).includes('金额'), 'toast for zero amount');
    eq((await storeList(page)).length, 1, 'zero amount must not be saved');
  });

  await test('6', '安卓适配：记一笔页无横向溢出、所有可点控件 ≥44px、无控制台错误；截图', async () => {
    await noOverflow(page, 'add ');
    await tapTargets(page, 'add ');
    app.noErrors('add ');
    await shot(page, 't204-add');
  });
} finally {
  await app.close();
}

finish();
