// lead 探针：复现 t221.2 —— 打印保存后的记录，排查日期相关排序问题
import { launchApp, tap, seedRecords, rec, shanghaiNow, waitHash } from '../tests/e2e.mjs';

const now = shanghaiNow();
console.log('shanghaiNow', JSON.stringify(now));
const app = await launchApp();
const { page } = app;
await seedRecords(page, [rec('a1', 'expense', 300, 'transport', now.date, '地铁', '现金')]);
const storeEval = (page, fn) => page.evaluate(async (src) => { const { createStore } = await import('/js/store.js'); const s = createStore(window.localStorage); return new Function('s', `return (${src})(s)`)(s); }, fn.toString());
await tap(page, 'tab-add');
await waitHash(page, '#/add');
console.log('add page date input:', await page.locator('[data-testid="date"]').inputValue().catch((e) => 'n/a ' + e.message));
const key = (k) => page.locator(`[data-testid="keypad"] [data-key="${k}"]`).first().tap();
for (const k of ['2', '5']) await key(k);
await tap(page, 'save');
await page.waitForTimeout(300);
const list = await storeEval(page, (s) => s.listRecords());
console.log(JSON.stringify(list.map((r) => ({ id: r.id, date: r.date, createdAt: r.createdAt, amount: r.amountCents, kind: r.kind })), null, 1));
console.log('browser now:', await page.evaluate(() => new Date().toString()));
console.log('errors', app.errors);
await app.close();
