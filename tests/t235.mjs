// T-235 自定义日期/时间选择器：替换 <input type="date"> / <input type="time"> 的系统弹窗
import { suite, test, finish, assert, eq, ROOT } from './harness.mjs';
import { readFile } from 'node:fs/promises';
import path from 'node:path';
import { launchApp, tap, fill, noOverflow, tapTargets, shot, seedRecords, rec, shanghaiNow, shiftMonth, pad2, waitHash, settingsTab, pickDate, pickTime, storeSettings, storeList } from './e2e.mjs';

const now = shanghaiNow();
const prevM = shiftMonth(now.year, now.month, -1);
const prevKey = `${prevM.year}-${pad2(prevM.month)}`;
const SEED = [rec('a1', 'expense', 300, 'transport', now.date, '地铁', '现金')];

const storeRules = (page) => page.evaluate(async () => {
  const { createStore } = await import('/js/store.js');
  return createStore(localStorage).listRules();
});

suite('T-235', '自定义日期/时间选择器');

const app = await launchApp();
try {
  const { page, context, url, noErrors } = app;
  await seedRecords(page, SEED);
  const noNativeDateTime = async (label) => {
    eq(await page.locator('input[type="date"], input[type="time"]').count(), 0, `${label}: no native date/time input`);
  };

  await test('1', '源码与运行时都看不到原生 date/time 输入：记一笔/明细编辑/周期规则/记账提醒；触发控件是自定义按钮', async () => {
    for (const f of ['js/ui.js', 'js/views/add.js', 'js/views/list.js', 'js/views/settings.js']) {
      const src = await readFile(path.join(ROOT, f), 'utf8');
      assert(!/type:\s*['"]date['"]/.test(src), `${f}: no h('input',{type:'date'})`);
      assert(!/type:\s*['"]time['"]/.test(src), `${f}: no h('input',{type:'time'})`);
      assert(!/<input[^>]+type=["'](date|time)["']/.test(src), `${f}: no raw date/time input`);
    }
    await tap(page, 'tab-add');
    await waitHash(page, '#/add');
    await noNativeDateTime('add');
    eq(await page.locator('[data-testid="date"]').evaluate((el) => el.tagName), 'BUTTON', 'date trigger is a button');

    await tap(page, 'tab-list');
    await waitHash(page, '#/list');
    const row = page.locator('[data-testid="record-row"]').first();
    await row.waitFor();
    await row.tap();
    await page.locator('[data-testid="edit-dialog"]').waitFor();
    await noNativeDateTime('list-edit');
    eq(await page.locator('[data-testid="edit-date"]').evaluate((el) => el.tagName), 'BUTTON', 'edit-date is a button');
    await tap(page, 'edit-cancel');
    await page.locator('[data-testid="edit-dialog"]').waitFor({ state: 'detached' });

    await tap(page, 'tab-settings');
    await waitHash(page, '#/settings');
    await settingsTab(page, 'security');
    await noNativeDateTime('settings-security');
    eq(await page.locator('[data-testid="reminder-time"]').evaluate((el) => el.tagName), 'BUTTON', 'reminder-time is a button');
    await settingsTab(page, 'ledger');
    await tap(page, 'rules-open');
    await page.locator('[data-testid="rules-sheet"]').waitFor();
    await tap(page, 'rule-add');
    await page.locator('[data-testid="rule-dialog"]').waitFor();
    await noNativeDateTime('rule-dialog');
    eq(await page.locator('[data-testid="rule-until"]').evaluate((el) => el.tagName), 'BUTTON', 'rule-until is a button');
    await tap(page, 'rule-cancel');
    await page.locator('[data-testid="rule-dialog"]').waitFor({ state: 'detached' });
    await tap(page, 'rules-close');
    await page.locator('[data-testid="rules-sheet"]').waitFor({ state: 'detached' });
  });

  await test('2', '记一笔日期选择器：默认今天；打开后 data-month 为当月、今天格 aria-current=date；可翻上月/回本月；点选某日后触发按钮显示该日，可保存', async () => {
    await tap(page, 'tab-add');
    await waitHash(page, '#/add');
    const trigger = page.locator('[data-testid="date"]');
    eq(await trigger.getAttribute('data-value'), now.date, 'default date today');
    assert((await trigger.innerText()).includes('今天'), 'shows 今天');
    await trigger.tap();
    const picker = page.locator('[data-testid="date-picker"]');
    await picker.waitFor({ state: 'visible' });
    eq(await picker.getAttribute('data-month'), now.monthKey, 'starts at current month');
    assert((await picker.innerText()).includes(`${now.year}年${now.month}月`), 'header shows year/month');
    eq(await picker.locator(`[data-testid="date-day"][data-date="${now.date}"]`).getAttribute('aria-current'), 'date', 'today marked');
    await tap(page, 'date-prev-month');
    await page.waitForFunction((key) => {
      const p = document.querySelector('[data-testid="date-picker"]');
      return p && p.getAttribute('data-month') === key;
    }, prevKey, { timeout: 5000 });
    eq(await picker.getAttribute('data-month'), prevKey, 'prev month');
    await tap(page, 'date-next-month');
    await page.waitForFunction((key) => {
      const p = document.querySelector('[data-testid="date-picker"]');
      return p && p.getAttribute('data-month') === key;
    }, now.monthKey, { timeout: 5000 });
    await tapTargets(page, 'date picker');
    await noOverflow(page, 'date picker');
    const day = now.day === 1 ? 2 : 1;
    const iso = `${now.monthKey}-${pad2(day)}`;
    await picker.locator(`[data-testid="date-day"][data-date="${iso}"]`).tap();
    await picker.waitFor({ state: 'detached' });
    eq(await trigger.getAttribute('data-value'), iso, 'date value updated');
    const label = await trigger.innerText();
    assert(label.includes(`${now.month}月${day}日`), `date label shows 月日, got ${label}`);
    assert(!label.includes('今天'), 'no longer 今天');

    for (const k of ['1', '2']) {
      await page.locator(`[data-testid="keypad"] [data-key="${k}"]`).tap();
    }
    await tap(page, 'save');
    const list = await storeList(page);
    const saved = list.find((r) => r.amountCents === 1200);
    assert(saved, 'record saved');
    eq(saved.date, iso, 'saved date');
  });

  await test('3', '明细编辑日期与周期规则截止日期：触发值取记录/规则日期；选择器可跨月导航；选后保存写入 store；rule-until 可清空', async () => {
    await tap(page, 'tab-list');
    await waitHash(page, '#/list');
    const row = page.locator('[data-testid="record-row"]').first();
    await row.waitFor();
    await row.tap();
    await page.locator('[data-testid="edit-dialog"]').waitFor();
    const editDate = page.locator('[data-testid="edit-date"]');
    eq(await editDate.getAttribute('data-value'), now.date, 'edit date initial');
    await editDate.tap();
    const picker = page.locator('[data-testid="date-picker"]');
    await picker.waitFor({ state: 'visible' });
    eq(await picker.getAttribute('data-month'), now.monthKey, 'edit picker opens at record month');
    const target = `${now.monthKey}-${pad2(now.day === 2 ? 3 : 2)}`;
    await picker.locator(`[data-testid="date-day"][data-date="${target}"]`).tap();
    await picker.waitFor({ state: 'detached' });
    eq(await editDate.getAttribute('data-value'), target, 'edit date changed');
    await tap(page, 'edit-save');
    await page.locator('[data-testid="edit-dialog"]').waitFor({ state: 'detached' });
    const after = await storeList(page);
    assert(after.some((r) => r.id === 'a1' && r.date === target), 'record date persisted');

    await tap(page, 'tab-settings');
    await waitHash(page, '#/settings');
    await settingsTab(page, 'ledger');
    await tap(page, 'rules-open');
    await page.locator('[data-testid="rules-sheet"]').waitFor();
    await tap(page, 'rule-add');
    await page.locator('[data-testid="rule-dialog"]').waitFor();
    const until = page.locator('[data-testid="rule-until"]');
    eq(await until.getAttribute('data-value'), '', 'rule-until empty initially');
    await until.tap();
    await picker.waitFor({ state: 'visible' });
    await tap(page, 'date-cancel');
    await picker.waitFor({ state: 'detached' });
    eq(await until.getAttribute('data-value'), '', 'cancel keeps empty');
    await until.tap();
    await picker.waitFor({ state: 'visible' });
    const nm = shiftMonth(now.year, now.month, 1);
    const nextKey = `${nm.year}-${pad2(nm.month)}`;
    const nextIso = `${nextKey}-15`;
    await tap(page, 'date-next-month');
    await page.waitForFunction((key) => {
      const p = document.querySelector('[data-testid="date-picker"]');
      return p && p.getAttribute('data-month') === key;
    }, nextKey, { timeout: 5000 });
    await picker.locator(`[data-testid="date-day"][data-date="${nextIso}"]`).tap();
    await picker.waitFor({ state: 'detached' });
    eq(await until.getAttribute('data-value'), nextIso, 'rule-until picked next month');
    await until.tap();
    await picker.waitFor({ state: 'visible' });
    await tap(page, 'date-clear');
    await picker.waitFor({ state: 'detached' });
    eq(await until.getAttribute('data-value'), '', 'rule-until cleared');
    await pickDate(page, 'rule-until', nextIso);
    eq(await until.getAttribute('data-value'), nextIso, 'rule-until picked again');

    await fill(page, 'rule-amount', '100');
    await fill(page, 'rule-note', '房租');
    await tap(page, 'rule-save');
    await page.locator('[data-testid="rule-dialog"]').waitFor({ state: 'detached' });
    const rules = await storeRules(page);
    assert(rules.length >= 1, 'rule saved');
    const r = rules[rules.length - 1];
    eq(r.until, nextIso, 'rule until persisted');
    eq(r.amountCents, 10000, 'rule amount');
    await tap(page, 'rules-close');
    await page.locator('[data-testid="rules-sheet"]').waitFor({ state: 'detached' });
  });

  await test('4', '记账提醒时间选择器：默认 HH:MM；面板含 24 小时与 60 分钟；取消不改值；选 21:30 确认后写入 store；开关关闭时按钮 disabled', async () => {
    await context.grantPermissions(['notifications'], { origin: new URL(url).origin });
    await settingsTab(page, 'security');
    const toggle = page.locator('[data-testid="reminder-toggle"]');
    if (await toggle.isChecked()) await toggle.uncheck();
    await page.waitForTimeout(200);
    const timeBtn = page.locator('[data-testid="reminder-time"]');
    assert(await timeBtn.isDisabled(), 'time button disabled while reminder off');
    await toggle.check();
    await page.waitForTimeout(200);
    assert(!(await timeBtn.isDisabled()), 'time button enabled after toggle');
    const initial = await timeBtn.getAttribute('data-value');
    assert(/^\d{2}:\d{2}$/.test(initial || ''), `initial HH:MM, got ${initial}`);
    assert((await timeBtn.innerText()).includes(initial), 'label shows time');
    await timeBtn.tap();
    const picker = page.locator('[data-testid="time-picker"]');
    await picker.waitFor({ state: 'visible' });
    eq(await picker.locator('[data-testid="time-hour"]').count(), 24, '24 hours');
    eq(await picker.locator('[data-testid="time-minute"]').count(), 60, '60 minutes');
    await picker.locator('[data-testid="time-hour"][data-value="7"]').tap();
    await picker.locator('[data-testid="time-minute"][data-value="5"]').tap();
    await tapTargets(page, 'time picker');
    await noOverflow(page, 'time picker');
    await tap(page, 'time-cancel');
    await picker.waitFor({ state: 'detached' });
    eq(await timeBtn.getAttribute('data-value'), initial, 'cancel keeps time');
    await pickTime(page, 'reminder-time', '21:30');
    eq(await timeBtn.getAttribute('data-value'), '21:30', 'time updated');
    assert((await timeBtn.innerText()).includes('21:30'), 'label updated');
    await page.waitForTimeout(300);
    const st = await storeSettings(page);
    eq(st.reminder?.time, '21:30', 'reminder time stored');
    eq(st.reminder?.enabled, true, 'reminder enabled stored');
    await toggle.uncheck();
    await page.waitForTimeout(200);
    assert(await timeBtn.isDisabled(), 'disabled again after toggle off');
  });

  await test('5', '日期/时间面板视觉：无横向溢出、可点控件 ≥44px、截图；无控制台错误', async () => {
    await tap(page, 'tab-add');
    await waitHash(page, '#/add');
    await tap(page, 'date');
    await page.locator('[data-testid="date-picker"]').waitFor({ state: 'visible' });
    await noOverflow(page, 'date picker visual');
    await tapTargets(page, 'date picker visual');
    await shot(page, 't235-date-picker');
    await tap(page, 'date-cancel');
    await page.locator('[data-testid="date-picker"]').waitFor({ state: 'detached' });
    await tap(page, 'tab-settings');
    await waitHash(page, '#/settings');
    await settingsTab(page, 'security');
    const toggle = page.locator('[data-testid="reminder-toggle"]');
    await toggle.check();
    await page.waitForTimeout(200);
    await tap(page, 'reminder-time');
    await page.locator('[data-testid="time-picker"]').waitFor({ state: 'visible' });
    await noOverflow(page, 'time picker visual');
    await tapTargets(page, 'time picker visual');
    await shot(page, 't235-time-picker');
    await tap(page, 'time-cancel');
    await page.locator('[data-testid="time-picker"]').waitFor({ state: 'detached' });
    await toggle.uncheck();
    noErrors('custom date/time picker');
  });
} finally {
  await app.close();
}
finish();
