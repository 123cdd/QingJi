// T-252 弹性额度：自动存入、手动使用、上限、月结与首页交互
// 契约 API（js/store.js）：
//   getTipPool() -> { month: 'YYYY-MM' | null, balanceCents }（至少包含这两个字段；month 初始为 null）
//   getTipUse(date) -> number（当日已预留的额度；无则 0；结算后清空）
//   reserveTipUse(date, cents) -> Promise；有快照的未结算日才可预留；cents 为非负整数，0=清除；
//     预留不立即扣余额；上限 = min(池余额, max(0, snapshot.capCents - 当前当月已花 - snapshot.tipCents))
//   settleTipPool(today) -> Promise；结算当月所有 < today 且未结算的快照日（升序）：
//     D=当日支出合计；T=snapshot.tipCents；E=snapshot.extraCents；
//     用量 used=min(预留X, max(0, D-T))；存入 saved=(snapshot.percent>0 ? min(E, max(0, T-D)) : 0)；
//     余额 = max(0, 余额 - used)；再按用户设置 poolCapCents（若有上限）补入 saved，余额不超过上限；
//     结算后补记/修改历史支出不追溯；只有快照日参与；跨月首次 settle 清空旧月并丢弃上月未结算部分；
//     savePool=false 时不自动存入（已有余额与手动使用保留）。
// exportJSON 顶层包含 tipPool；旧备份无 tipPool 时默认 { month: null, balanceCents: 0 }；clearAll 清空。
// UI testid：home-tip-pool（含“弹性额度”和两位小数余额）、home-tip-pool-input（元）、
//   home-tip-pool-save、home-tip-today（含 T+X 两位小数）；首页打开时自动触发 settleTipPool。
import { suite, test, finish, assert, eq, deepEq, rejects } from './harness.mjs';
import { launchApp, setNow, tap, fill, noOverflow, tapTargets, storeTipPool, storeTipUse, storeTipDay } from './e2e.mjs';

suite('T-252', '弹性额度：结算、手动使用、上限与月结');

let storeMod = null;

async function ensureStore() {
  if (storeMod) return storeMod;
  try {
    storeMod = await import('../js/store.js');
  } catch (e) {
    throw new Error(`js/store.js 导入失败：${e.message}`);
  }
  assert(typeof storeMod.createStore === 'function', 'js/store.js 缺少 createStore');
  const sample = storeMod.createStore();
  for (const name of ['getTipPool', 'getTipUse', 'reserveTipUse', 'settleTipPool']) {
    assert(typeof sample[name] === 'function', `js/store.js 缺少 ${name}`);
  }
  return storeMod;
}

const BAD_DATE = /日期/;

function subset(actual, expected, label = '') {
  assert(actual && typeof actual === 'object', `${label}: 需要对象，实际是 ${JSON.stringify(actual)}`);
  for (const key of Object.keys(expected)) {
    assert(Object.prototype.hasOwnProperty.call(actual, key), `${label}: 缺少字段 ${key}`);
    deepEq(actual[key], expected[key], `${label}.${key}`);
  }
}

function snap(date, baseCents, percent, capCents = 109000) {
  const tipCents = Math.floor((baseCents * (100 + percent)) / 100);
  return {
    date,
    budgetCents: 100000,
    goalCents: 0,
    spentCents: 0,
    daysLeft: 31,
    capCents,
    baseCents,
    percent,
    tipCents,
    extraCents: Math.max(0, tipCents - baseCents),
  };
}

async function addExpense(s, date, amountCents) {
  return s.addRecord({
    kind: 'expense',
    amountCents,
    categoryId: 'food',
    date,
    note: 'T-252',
    account: '',
  });
}

async function waitValue(fn, expected, label) {
  const deadline = Date.now() + 8000;
  let last;
  for (;;) {
    last = await fn();
    if (last === expected) return;
    if (Date.now() > deadline) throw new Error(`${label} 超时：期望 ${JSON.stringify(expected)}，实际 ${JSON.stringify(last)}`);
    await new Promise((resolve) => setTimeout(resolve, 100));
  }
}

async function waitText(page, testid, needle, label) {
  try {
    await page.waitForFunction(([id, textNeeded]) => {
      const el = document.querySelector(`[data-testid="${id}"]`);
      return !!el && (el.textContent || '').includes(textNeeded);
    }, [testid, needle], { timeout: 8000 });
  } catch {
    const actual = await page.locator(`[data-testid="${testid}"]`).first().innerText().catch(() => '（未找到元素）');
    throw new Error(`${label}：等待 ${testid} 包含「${needle}」超时，实际「${actual}」`);
  }
}

await test('1', '弹性额度基线：默认零、结算月份初始化、只结算历史快照日、跨月清零且上月最后一天不结转', async () => {
  const { createStore } = await ensureStore();
  const base = createStore();
  subset(base.getTipPool(), { month: null, balanceCents: 0 }, '默认提示池');
  await rejects(() => base.settleTipPool('2026-02-30'), BAD_DATE, '非法结算日期');
  await base.settleTipPool('2026-01-02');
  subset(base.getTipPool(), { month: '2026-01', balanceCents: 0 }, '结算后初始化月份');

  const a = createStore();
  await a.setTipDay('2026-01-01', snap('2026-01-01', 10000, 15));
  await addExpense(a, '2026-01-01', 10000);
  await a.settleTipPool('2026-01-02');
  eq(a.getTipPool().balanceCents, 1500, '1 月 1 日多出的 15.00 入池');
  await a.setTipDay('2026-01-02', snap('2026-01-02', 10000, 20));
  await addExpense(a, '2026-01-02', 10000);
  await a.settleTipPool('2026-01-02');
  eq(a.getTipPool().balanceCents, 1500, '当天快照当天不结算');
  await a.settleTipPool('2026-01-03');
  eq(a.getTipPool().balanceCents, 3500, '次日结算 1 月 2 日的 20.00');

  const b = createStore();
  await addExpense(b, '2026-01-01', 10000);
  await b.settleTipPool('2026-01-02');
  eq(b.getTipPool().balanceCents, 0, '没有快照的日期不参与结算');

  const c = createStore();
  await c.setTipDay('2026-01-30', snap('2026-01-30', 10000, 20));
  await addExpense(c, '2026-01-30', 10000);
  await c.setTipDay('2026-01-31', snap('2026-01-31', 10000, 20));
  await addExpense(c, '2026-01-31', 10000);
  await c.settleTipPool('2026-01-31');
  eq(c.getTipPool().balanceCents, 2000, '1 月 30 日先结算 20.00');
  await c.settleTipPool('2026-02-01');
  subset(c.getTipPool(), { month: '2026-02', balanceCents: 0 }, '2 月 1 日清零且不带走 1 月 31 日');
});

await test('2', '弹性额度结算：只存上浮未花部分、下浮日与上浮日用量、未用退回、savePool 开关', async () => {
  const { createStore } = await ensureStore();

  const a = createStore();
  await a.setTipDay('2026-01-01', snap('2026-01-01', 10000, 20));
  await addExpense(a, '2026-01-01', 11000);
  await a.settleTipPool('2026-01-02');
  eq(a.getTipPool().balanceCents, 1000, 'D=11000 时只存 T−D=10.00');

  const b = createStore();
  await b.setTipDay('2026-01-01', snap('2026-01-01', 10000, 20));
  await b.settleTipPool('2026-01-02');
  eq(b.getTipPool().balanceCents, 2000, 'D=0 时也只存 E=20.00，日基准不进入额度');

  const c = createStore();
  await c.setTipDay('2026-01-01', snap('2026-01-01', 10000, 0));
  await c.settleTipPool('2026-01-02');
  eq(c.getTipPool().balanceCents, 0, '持平日没有可存的上浮');

  const d = createStore();
  await d.setTipSettings({ savePool: false });
  await d.setTipDay('2026-01-01', snap('2026-01-01', 10000, 20));
  await d.settleTipPool('2026-01-02');
  eq(d.getTipPool().balanceCents, 0, 'savePool=false 时不自动存入');

  const f = createStore();
  await f.setTipDay('2026-01-01', snap('2026-01-01', 10000, 20));
  await addExpense(f, '2026-01-01', 10000);
  await f.settleTipPool('2026-01-02');
  eq(f.getTipPool().balanceCents, 2000, '起始余额 20.00');

  await f.setTipDay('2026-01-02', snap('2026-01-02', 10000, -12));
  await addExpense(f, '2026-01-02', 9500);
  await f.reserveTipUse('2026-01-02', 1200);
  eq(f.getTipPool().balanceCents, 2000, '预留不立即扣余额');
  eq(f.getTipUse('2026-01-02'), 1200, '预留金额可读回');
  await f.settleTipPool('2026-01-03');
  eq(f.getTipPool().balanceCents, 1300, '下浮日实际超出 T 的 7.00 从额度扣');
  eq(f.getTipUse('2026-01-02'), 0, '结算后清空当日预留');

  await f.setTipDay('2026-01-03', snap('2026-01-03', 10000, 20));
  await addExpense(f, '2026-01-03', 10800);
  await f.reserveTipUse('2026-01-03', 800);
  await f.settleTipPool('2026-01-04');
  eq(f.getTipPool().balanceCents, 2500, '预留但未超 T：只存 T−D=12.00，用量为 0');

  await f.setTipDay('2026-01-04', snap('2026-01-04', 10000, 20));
  await addExpense(f, '2026-01-04', 12500);
  await f.reserveTipUse('2026-01-04', 500);
  await f.settleTipPool('2026-01-05');
  eq(f.getTipPool().balanceCents, 2000, '超过 T 的 5.00 从额度扣，当天不再存上浮');

  await f.setTipDay('2026-01-05', snap('2026-01-05', 10000, -12));
  await addExpense(f, '2026-01-05', 8800);
  await f.reserveTipUse('2026-01-05', 1200);
  await f.settleTipPool('2026-01-06');
  eq(f.getTipPool().balanceCents, 2000, '未超 T 的预留全部退回');
  eq(f.getTipUse('2026-01-05'), 0, '未发生用量也清空当日预留');
});

await test('3', '弹性额度预留校验：需快照、金额整数、余额与月上限约束、可覆盖与清零', async () => {
  const { createStore } = await ensureStore();
  const s = createStore();
  await s.setTipDay('2026-01-01', snap('2026-01-01', 10000, 15));
  await addExpense(s, '2026-01-01', 10000);
  await s.settleTipPool('2026-01-02');
  await s.setTipDay('2026-01-02', snap('2026-01-02', 10000, 0));
  eq(s.getTipPool().balanceCents, 1500, '初始余额 15.00');
  eq(s.getTipUse('2026-01-02'), 0, '默认未预留');

  await rejects(() => s.reserveTipUse('2026-02-30', 100), BAD_DATE, '非法日期');
  await rejects(() => s.reserveTipUse('2026-01-03', 100), /提示|快照|揭晓|首页/, '无快照不能预留');
  await rejects(() => s.reserveTipUse('2026-01-01', 100), /结算/, '已结算日不能再预留');
  for (const bad of [-1, 1.5, '500', NaN, null]) {
    await rejects(() => s.reserveTipUse('2026-01-02', bad), /金额|整数/, `非法预留金额 ${String(bad)}`);
  }
  await s.reserveTipUse('2026-01-02', 500);
  eq(s.getTipUse('2026-01-02'), 500, '预留 5.00');
  eq(s.getTipPool().balanceCents, 1500, '预留不扣余额');
  await s.reserveTipUse('2026-01-02', 200);
  eq(s.getTipUse('2026-01-02'), 200, '同一天可覆盖预留');
  await s.reserveTipUse('2026-01-02', 0);
  eq(s.getTipUse('2026-01-02'), 0, '0 清除预留');
  await rejects(() => s.reserveTipUse('2026-01-02', 1501), /额度|余额|上限/, '超出池余额');
  eq(s.getTipUse('2026-01-02'), 0, '失败不写入');
  await s.reserveTipUse('2026-01-02', 1500);
  eq(s.getTipUse('2026-01-02'), 1500, '可预留到池余额上限');
  await s.reserveTipUse('2026-01-02', 0);

  const m = createStore();
  await m.setTipDay('2026-01-01', snap('2026-01-01', 10000, 15));
  await m.settleTipPool('2026-01-02');
  eq(m.getTipPool().balanceCents, 1500, '第二天已有额度 15.00');
  await addExpense(m, '2026-01-02', 80000);
  await m.setTipDay('2026-01-02', snap('2026-01-02', 28000, 0));
  await rejects(() => m.reserveTipUse('2026-01-02', 1001), /额度|余额|上限/, '月上限只剩 10.00，预留 10.01 被拒');
  await m.reserveTipUse('2026-01-02', 1000);
  eq(m.getTipUse('2026-01-02'), 1000, '月上限内可预留 10.00');
});

await test('4', '弹性额度上限：结算余额不超过上限、调低上限不清零、余额下降后恢复存入', async () => {
  const { createStore } = await ensureStore();
  const s = createStore();
  await s.setTipSettings({ poolCapCents: 1000 });
  await s.setTipDay('2026-01-01', snap('2026-01-01', 10000, 20));
  await addExpense(s, '2026-01-01', 10000);
  await s.settleTipPool('2026-01-02');
  eq(s.getTipPool().balanceCents, 1000, '上浮 20.00 但上限 10.00');
  await s.setTipDay('2026-01-02', snap('2026-01-02', 10000, 20));
  await addExpense(s, '2026-01-02', 10000);
  await s.settleTipPool('2026-01-03');
  eq(s.getTipPool().balanceCents, 1000, '达到上限后不再增加');
  await s.setTipSettings({ poolCapCents: 500 });
  eq(s.getTipPool().balanceCents, 1000, '调低上限不删除已有余额');
  await s.setTipDay('2026-01-03', snap('2026-01-03', 10000, 20));
  await addExpense(s, '2026-01-03', 10000);
  await s.settleTipPool('2026-01-04');
  eq(s.getTipPool().balanceCents, 1000, '余额高于新上限时暂停存入');
  await s.setTipDay('2026-01-04', snap('2026-01-04', 10000, 0));
  await addExpense(s, '2026-01-04', 10700);
  await s.reserveTipUse('2026-01-04', 700);
  await s.settleTipPool('2026-01-05');
  eq(s.getTipPool().balanceCents, 300, '使用 7.00 后余额 3.00');
  await s.setTipDay('2026-01-05', snap('2026-01-05', 10000, 20));
  await addExpense(s, '2026-01-05', 10000);
  await s.settleTipPool('2026-01-06');
  eq(s.getTipPool().balanceCents, 500, '余额低于上限后只补到 5.00');
});

await test('5', '弹性额度冻结与月结：已结算补记/修改不追溯、2 月 1 日清零并清空上月预留', async () => {
  const { createStore } = await ensureStore();
  const s = createStore();
  await s.setTipDay('2026-01-01', snap('2026-01-01', 10000, 20));
  const record = await addExpense(s, '2026-01-01', 11000);
  await s.settleTipPool('2026-01-02');
  eq(s.getTipPool().balanceCents, 1000, '按 D=11000 结算 10.00');
  await s.updateRecord(record.id, { amountCents: 10000 });
  await s.settleTipPool('2026-01-02');
  eq(s.getTipPool().balanceCents, 1000, '修改已结算日支出不重新结算、不上调');
  await addExpense(s, '2026-01-01', 3000);
  await s.settleTipPool('2026-01-03');
  eq(s.getTipPool().balanceCents, 1000, '补记已结算日支出不追溯、不下调');

  const m = createStore();
  await m.setTipDay('2026-01-30', snap('2026-01-30', 10000, 20));
  await addExpense(m, '2026-01-30', 10000);
  await m.setTipDay('2026-01-31', snap('2026-01-31', 10000, 20));
  await addExpense(m, '2026-01-31', 10000);
  await m.settleTipPool('2026-01-31');
  eq(m.getTipPool().balanceCents, 2000, '1 月 30 日入池 20.00');
  await m.reserveTipUse('2026-01-31', 500);
  eq(m.getTipUse('2026-01-31'), 500, '1 月 31 日已预留 5.00');
  await m.settleTipPool('2026-02-01');
  subset(m.getTipPool(), { month: '2026-02', balanceCents: 0 }, '2 月 1 日清零，上月最后一天未结算部分不结转');
  eq(m.getTipUse('2026-01-31'), 0, '跨月清空旧月预留');
});

await test('6', '弹性额度备份：导出含 tipPool、旧备份默认零、导入恢复、clearAll 清空', async () => {
  const { createStore } = await ensureStore();
  const s = createStore();
  await s.setTipDay('2026-01-01', snap('2026-01-01', 10000, 20));
  await addExpense(s, '2026-01-01', 10000);
  await s.settleTipPool('2026-01-02');
  eq(s.getTipPool().balanceCents, 2000, '准备导出余额 20.00');
  const exported = s.exportJSON();
  const parsed = JSON.parse(exported);
  subset(parsed.tipPool, { month: '2026-01', balanceCents: 2000 }, '导出包含 tipPool');

  const restored = createStore();
  await restored.importJSON(exported, 'replace');
  subset(restored.getTipPool(), { month: '2026-01', balanceCents: 2000 }, '导入恢复额度');

  const old = JSON.parse(exported);
  delete old.tipPool;
  const fresh = createStore();
  await fresh.importJSON(JSON.stringify(old), 'replace');
  subset(fresh.getTipPool(), { month: null, balanceCents: 0 }, '无 tipPool 的旧备份默认零');

  await restored.clearAll();
  subset(restored.getTipPool(), { month: null, balanceCents: 0 }, 'clearAll 清空额度');
});

await test('7', '首页弹性额度：昨日自动存入、手动预留与次日结算、补记不追溯', async () => {
  const day2 = '2026-01-02T09:00:00+08:00';
  const day3 = '2026-01-03T09:00:00+08:00';
  const app = await launchApp({ now: day2 });
  const p = app.page;
  try {
    await p.evaluate(async () => {
      const { createStore } = await import('/js/store.js');
      const s = createStore(localStorage);
      await s.setBudget('2026-01', 100000);
      await s.setTipSettings({ weather: false, notify: false });
      await s.setTipDay('2026-01-01', {
        date: '2026-01-01', budgetCents: 100000, goalCents: 0, spentCents: 0, daysLeft: 31,
        capCents: 109000, baseCents: 10000, percent: 15, tipCents: 11500, extraCents: 1500,
      });
      await s.addRecord({ kind: 'expense', amountCents: 10000, categoryId: 'food', date: '2026-01-01', note: 'T-252', account: '' });
    });
    await p.reload({ waitUntil: 'load' });
    await waitText(p, 'home-tip-pool', '15.00', '昨日自动存入');
    subset(await storeTipPool(p), { month: '2026-01', balanceCents: 1500 }, '首页打开即结算');

    await waitValue(async () => ((await storeTipDay(p, '2026-01-02')) ? 1 : 0), 1, '今日快照生成');
    const today = await storeTipDay(p, '2026-01-02');
    await fill(p, 'home-tip-pool-input', '5');
    await tap(p, 'home-tip-pool-save');
    await waitValue(() => storeTipUse(p, '2026-01-02'), 500, '今日预留 5.00');
    eq((await storeTipPool(p)).balanceCents, 1500, '预留不扣余额');
    await waitText(p, 'home-tip-today', ((today.tipCents + 500) / 100).toFixed(2), '今日可花含预留');

    await p.evaluate(async (extraCents) => {
      const { createStore } = await import('/js/store.js');
      await createStore(localStorage).addRecord({
        kind: 'expense', amountCents: extraCents, categoryId: 'food', date: '2026-01-02', note: 'T-252 实际', account: '',
      });
    }, today.tipCents + 300);

    await setNow(p, day3);
    await waitText(p, 'home-tip-pool', '12.00', '次日结算后的余额');
    subset(await storeTipPool(p), { month: '2026-01', balanceCents: 1200 }, '次日按实际超出 T 的 3.00 扣额度');

    await p.evaluate(async () => {
      const { createStore } = await import('/js/store.js');
      await createStore(localStorage).addRecord({
        kind: 'expense', amountCents: 5000, categoryId: 'food', date: '2026-01-02', note: 'T-252 补记', account: '',
      });
    });
    await p.reload({ waitUntil: 'load' });
    await waitText(p, 'home-tip-pool', '12.00', '补记后余额不变');
    eq((await storeTipPool(p)).balanceCents, 1200, '已结算日后补记不改变额度');
    await tapTargets(p, 'T-252 首页');
    await noOverflow(p, 'T-252 首页');
    app.noErrors('T-252 首页');
  } finally {
    await app.close();
  }
});

finish();
