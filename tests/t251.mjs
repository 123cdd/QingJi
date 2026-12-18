// T-251 每日预算提示：日期种子、今日锁定、月储蓄目标、弹性额度字段
// 契约 API（js/tips.js）：
//   tipPercentForDate(date): FNV-1a 32 位：h=2166136261；逐字符 h^=code; h=Math.imul(h,16777619)>>>0；
//     h%100<80 ? -12+(Math.floor(h/100)%22) : 10+(Math.floor(h/100)%21)
//   monthCapForBudget(cents)=Math.floor(cents*109/100)
//   dailyBaseForBudget({budgetCents,goalCents,spentCents,daysLeft}) = floor(max(0,B-G-S)/N)，N<=0 时 0
//   buildTipSnapshot({date,budgetCents,goalCents,spentCents,daysLeft}) 返回
//     {date,budgetCents,goalCents,spentCents,daysLeft,capCents,baseCents,percent,tipCents,extraCents}
//   weeklyBaseSummary({baseCents,date}) 返回 {days,totalCents}：今天到本周日、截到本月末
// Store API：getMonthGoal / setMonthGoal(month,cents)；getTipSettings / setTipSettings(patch)；
//   getTipDay(date) / setTipDay(date,snapshot)。默认提示设置：
//   {enabled:true,weather:true,notify:true,notifyTime:'08:30',savePool:true,poolCapCents:null}
// UI testid：goal-hint、goal-input、goal-save、budget-status、budget-cap、budget-daily、home-tip。
import { suite, test, finish, assert, eq, deepEq, rejects } from './harness.mjs';
import { launchApp, tap, text, fill, noOverflow, tapTargets, settingsTab, storeBudget, storeGoal, storeTipDay } from './e2e.mjs';

suite('T-251', '每日预算提示与月储蓄目标');

let tipsMod = null;
let storeMod = null;

async function ensureTips() {
  if (tipsMod) return tipsMod;
  try {
    tipsMod = await import('../js/tips.js');
  } catch (e) {
    throw new Error(`js/tips.js 未实现或导入失败：${e.message}`);
  }
  for (const name of ['tipPercentForDate', 'monthCapForBudget', 'dailyBaseForBudget', 'buildTipSnapshot', 'weeklyBaseSummary']) {
    assert(typeof tipsMod[name] === 'function', `js/tips.js 缺少导出函数 ${name}`);
  }
  return tipsMod;
}

async function ensureStore() {
  if (storeMod) return storeMod;
  try {
    storeMod = await import('../js/store.js');
  } catch (e) {
    throw new Error(`js/store.js 导入失败：${e.message}`);
  }
  assert(typeof storeMod.createStore === 'function', 'js/store.js 缺少 createStore');
  return storeMod;
}

const pad2 = (n) => String(n).padStart(2, '0');
const dateAtNoon = (d) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
const BAD_DATE = /日期/;
const NOW_TIPS = '2026-01-09T09:00:00+08:00'; // 周五，p=+6，距周日 3 天，1 月还剩 23 天
const NOW_GOAL = '2026-01-11T09:00:00+08:00'; // 周日，1 月还剩 21 天
const DEFAULT_TIPS = { enabled: true, weather: true, notify: true, notifyTime: '08:30', savePool: true, poolCapCents: null };

function subset(actual, expected, label = '') {
  assert(actual && typeof actual === 'object', `${label}: 需要对象，实际是 ${JSON.stringify(actual)}`);
  for (const key of Object.keys(expected)) {
    assert(Object.prototype.hasOwnProperty.call(actual, key), `${label}: 缺少字段 ${key}`);
    deepEq(actual[key], expected[key], `${label}.${key}`);
  }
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

async function waitToast(page, pattern, label) {
  try {
    await page.waitForFunction((source) => {
      const rx = new RegExp(source);
      return [...document.querySelectorAll('[data-testid="toast"]')].some((el) => rx.test(el.textContent || ''));
    }, pattern.source, { timeout: 8000 });
  } catch {
    const toasts = await page.locator('[data-testid="toast"]').allInnerTexts().catch(() => []);
    throw new Error(`${label}：未出现匹配 /${pattern.source}/ 的提示，当前提示：${JSON.stringify(toasts)}`);
  }
}

await test('1', '日期种子：同一天稳定、区间与 80/20 分布，非法日期抛中文错误', async () => {
  const T = await ensureTips();
  const vectors = [
    ['2026-01-01', 20], ['2026-01-02', -1], ['2026-01-09', 6], ['2026-01-11', 8],
    ['2026-01-12', 4], ['2026-01-13', 0], ['2026-01-31', 8], ['2026-02-01', 18],
    ['2026-02-06', -8], ['2026-02-07', -12], ['2026-02-13', 15], ['2026-02-28', -7],
    ['2026-03-01', -4], ['2026-03-26', 30], ['2026-03-31', 9], ['2026-12-01', 13],
    ['2026-12-02', 0], ['2026-12-04', -3], ['2026-12-06', 5], ['2026-12-30', 3],
    ['2026-12-31', -1], ['2027-01-01', 18], ['2027-01-31', -9], ['2027-02-01', -7],
    ['2027-02-28', 8], ['2027-03-01', 5], ['2027-03-31', -5], ['2027-12-01', -1],
    ['2027-12-31', -2],
  ];
  for (const [date, expected] of vectors) {
    eq(T.tipPercentForDate(date), expected, `${date} 的浮动百分比`);
    eq(T.tipPercentForDate(date), expected, `${date} 再次调用应稳定`);
  }
  eq(T.tipPercentForDate(new Date(2026, 0, 11, 12)), 8, 'Date 入参应取本地日历日');

  let normal = 0;
  let surprise = 0;
  let min = 99;
  let max = -99;
  for (let month = 1; month <= 12; month += 1) {
    const days = new Date(2026, month, 0).getDate();
    for (let day = 1; day <= days; day += 1) {
      const p = T.tipPercentForDate(`2026-${pad2(month)}-${pad2(day)}`);
      assert(Number.isInteger(p), `${month}/${day} 应为整数百分比`);
      assert(p >= -12 && p <= 30, `${month}/${day} 超出 [-12,30]：${p}`);
      if (p <= 9) normal += 1;
      else surprise += 1;
      min = Math.min(min, p);
      max = Math.max(max, p);
    }
  }
  eq(normal, 298, '2026 普通区间（≤9）天数');
  eq(surprise, 67, '2026 惊喜区间（≥10）天数');
  eq(min, -12, '最小值');
  eq(max, 30, '最大值');

  for (const bad of ['2026-02-29', '2026-02-30', '2026-13-01', '2026-00-10', '2026-1-1', '2026/01/01', '', 'abc', null, undefined, 20260111, {}, []]) {
    await rejects(() => T.tipPercentForDate(bad), BAD_DATE, `非法日期 ${JSON.stringify(bad)}`);
  }
});

await test('2', '月宽限上限与日基准：B×1.09 向下取整，日基准扣除目标与已花', async () => {
  const T = await ensureTips();
  eq(T.monthCapForBudget(0), 0, '0 预算');
  eq(T.monthCapForBudget(100000), 109000, '1000 元 → 1090 元');
  eq(T.monthCapForBudget(12345), 13456, '123.45 元 → 134.56 元（向下取整）');
  for (const bad of [-1, 12.5, '1000', null, undefined, NaN, Infinity]) {
    await rejects(() => T.monthCapForBudget(bad), /预算|金额|整数/, `非法预算 ${String(bad)}`);
  }

  eq(T.dailyBaseForBudget({ budgetCents: 100000, goalCents: 0, spentCents: 0, daysLeft: 3 }), 33333, '1000/3');
  eq(T.dailyBaseForBudget({ budgetCents: 100000, goalCents: 20000, spentCents: 30000, daysLeft: 7 }), 7142, '扣除目标与花费');
  eq(T.dailyBaseForBudget({ budgetCents: 100000, goalCents: 20000, spentCents: 80000, daysLeft: 3 }), 0, '可花预算已用完');
  eq(T.dailyBaseForBudget({ budgetCents: 100000, goalCents: 0, spentCents: 100000, daysLeft: 5 }), 0, '已花完');
  eq(T.dailyBaseForBudget({ budgetCents: 100000, goalCents: 0, spentCents: 0, daysLeft: 0 }), 0, '无剩余天数');
  eq(T.dailyBaseForBudget({ budgetCents: 100000, goalCents: 200000, spentCents: 0, daysLeft: 5 }), 0, '目标高于预算');
  await rejects(() => T.dailyBaseForBudget({ budgetCents: 100000, goalCents: 0, spentCents: 0, daysLeft: -1 }), /天数/, '负天数');
  await rejects(() => T.dailyBaseForBudget({ budgetCents: 100000, goalCents: 0, spentCents: 0 }), /天数/, '缺少天数');
  await rejects(() => T.dailyBaseForBudget({ budgetCents: -1, goalCents: 0, spentCents: 0, daysLeft: 3 }), /预算|金额/, '负预算');
  await rejects(() => T.dailyBaseForBudget({ budgetCents: 100000, goalCents: -1, spentCents: 0, daysLeft: 3 }), /储蓄目标|金额/, '负目标');
});

await test('3', '今日快照：在首次打开时锁定基准、百分比、金额与额外额度', async () => {
  const T = await ensureTips();
  const common = { date: '2026-01-01', budgetCents: 100000, goalCents: 20000, spentCents: 10000, daysLeft: 20 };
  const snap = T.buildTipSnapshot(common);
  subset(snap, {
    ...common, capCents: 109000, baseCents: 3500, percent: 20, tipCents: 4200, extraCents: 700,
  }, '2026-01-01 快照');

  const flat = T.buildTipSnapshot({ date: '2026-01-13', budgetCents: 100000, goalCents: 0, spentCents: 0, daysLeft: 10 });
  subset(flat, { baseCents: 10000, percent: 0, tipCents: 10000, extraCents: 0 }, '持平日');

  const down = T.buildTipSnapshot({ date: '2026-02-07', budgetCents: 100000, goalCents: 0, spentCents: 0, daysLeft: 10 });
  subset(down, { baseCents: 10000, percent: -12, tipCents: 8800, extraCents: 0 }, '下浮日');

  const beyondBudget = T.buildTipSnapshot({ date: '2026-03-26', budgetCents: 100000, goalCents: 0, spentCents: 108900, daysLeft: 1 });
  subset(beyondBudget, { baseCents: 0, percent: 30, tipCents: 0, extraCents: 0, capCents: 109000 }, '超出预算但在9%宽限内：基准为0');
  const capped = T.buildTipSnapshot({ date: '2026-03-26', budgetCents: 100000, goalCents: 0, spentCents: 0, daysLeft: 1 });
  subset(capped, { baseCents: 100000, percent: 30, tipCents: 109000, extraCents: 9000, capCents: 109000 }, '9% 上限封顶');

  const exhausted = T.buildTipSnapshot({ date: '2026-02-07', budgetCents: 100000, goalCents: 20000, spentCents: 85000, daysLeft: 20 });
  subset(exhausted, { baseCents: 0, percent: -12, tipCents: 0, extraCents: 0 }, '可花预算用完但目标被占用');

  const overGoal = T.buildTipSnapshot({ date: '2026-01-01', budgetCents: 50000, goalCents: 60000, spentCents: 0, daysLeft: 10 });
  subset(overGoal, { baseCents: 0, percent: 20, tipCents: 0, extraCents: 0 }, '目标高于预算');

  await rejects(() => T.buildTipSnapshot({ ...common, date: '2026-02-30' }), BAD_DATE, '非法日期');
  await rejects(() => T.buildTipSnapshot({ ...common, budgetCents: -1 }), /预算|金额/, '负预算');
  await rejects(() => T.buildTipSnapshot({ ...common, goalCents: -1 }), /储蓄目标|金额/, '负目标');
});

await test('4', '周汇总：只算今天到本周日且截到本月末的基准合计', async () => {
  const T = await ensureTips();
  const cases = [
    ['2026-01-05', 7], ['2026-01-09', 3], ['2026-01-11', 1],
    ['2026-01-30', 2], ['2026-01-31', 1], ['2026-02-23', 6],
    ['2026-02-28', 1], ['2026-03-01', 1],
  ];
  for (const [date, days] of cases) {
    subset(T.weeklyBaseSummary({ baseCents: 10000, date }), { days, totalCents: days * 10000 }, `${date} 周汇总`);
  }
  subset(T.weeklyBaseSummary({ baseCents: 0, date: '2026-01-05' }), { days: 7, totalCents: 0 }, '零基准');
  await rejects(() => T.weeklyBaseSummary({ baseCents: -1, date: '2026-01-05' }), /日基准|金额/, '负日基准');
  await rejects(() => T.weeklyBaseSummary({ baseCents: 100, date: '2026-02-30' }), BAD_DATE, '非法日期');
});

await test('5', 'store 月储蓄目标：默认 0、无预算拒绝、不超预算、降预算不自动截断、清预算同时清目标', async () => {
  const { createStore } = await ensureStore();
  const s = createStore();

  eq(s.getMonthGoal('2026-01'), 0, '默认目标');
  await rejects(() => s.setMonthGoal('2026-01', 1000), /预算/, '无预算不能设目标');
  eq(s.getMonthGoal('2026-01'), 0, '失败后仍为 0');

  await s.setBudget('2026-01', 100000);
  eq(s.getMonthGoal('2026-01'), 0, '有预算但未设目标');
  await s.setMonthGoal('2026-01', 20000);
  eq(s.getMonthGoal('2026-01'), 20000, '目标已保存');
  eq(s.getMonthGoal('2026-02'), 0, '其他月份仍为 0');

  for (const bad of [-1, 12.5, '100', null, undefined, NaN]) {
    await rejects(() => s.setMonthGoal('2026-01', bad), /储蓄目标|金额|整数/, `非法目标 ${String(bad)}`);
  }
  await rejects(() => s.setMonthGoal('2026-01', 100001), /不能超过月预算/, '目标不得超过预算');
  await rejects(() => s.setMonthGoal('2026-1', 1000), /月份/, '月份格式');
  eq(s.getMonthGoal('2026-01'), 20000, '失败后目标保持');

  await s.setBudget('2026-01', 10000);
  eq(s.getMonthGoal('2026-01'), 20000, '降低预算不应自动截断目标');
  await rejects(() => s.setMonthGoal('2026-01', 15000), /不能超过月预算/, '降低后的预算仍限制新目标');
  eq(s.getMonthGoal('2026-01'), 20000, '被拒后目标保持');

  await s.setBudget('2026-01', 100000);
  eq(s.getMonthGoal('2026-01'), 20000, '提高预算不改变目标');
  await s.setBudget('2026-01', 0);
  eq(s.getMonthGoal('2026-01'), 0, '清空预算时目标同时清空');
});

await test('6', 'store 提示设置：默认值、布尔/时间/上限校验、部分更新与拷贝', async () => {
  const { createStore } = await ensureStore();
  const s = createStore();

  subset(s.getTipSettings(), DEFAULT_TIPS, '默认值');
  const copy = s.getTipSettings();
  copy.enabled = false;
  eq(s.getTipSettings().enabled, true, '返回值应是拷贝');

  await s.setTipSettings({ enabled: false, weather: false, notify: false, notifyTime: '07:15', savePool: false, poolCapCents: 5000 });
  subset(s.getTipSettings(), { enabled: false, weather: false, notify: false, notifyTime: '07:15', savePool: false, poolCapCents: 5000 }, '全量更新');

  await s.setTipSettings({ notifyTime: '09:05' });
  subset(s.getTipSettings(), { enabled: false, weather: false, notify: false, notifyTime: '09:05', savePool: false, poolCapCents: 5000 }, '部分更新保留其他字段');

  for (const bad of ['25:00', '7:15', '08:60', 'abc', '', null]) {
    await rejects(() => s.setTipSettings({ notifyTime: bad }), /时间/, `非法时间 ${JSON.stringify(bad)}`);
  }
  for (const key of ['enabled', 'weather', 'notify', 'savePool']) {
    await rejects(() => s.setTipSettings({ [key]: 1 }), /提示|设置|开关/, `${key} 应为布尔`);
    await rejects(() => s.setTipSettings({ [key]: null }), /提示|设置|开关/, `${key} 不接受 null`);
  }
  for (const bad of [-1, 1.5, '5000', NaN, Infinity]) {
    await rejects(() => s.setTipSettings({ poolCapCents: bad }), /上限|金额/, `非法上限 ${String(bad)}`);
  }
  subset(s.getTipSettings(), { notifyTime: '09:05', poolCapCents: 5000, enabled: false }, '失败不影响已有值');

  await s.setTipSettings({ poolCapCents: null });
  subset(s.getTipSettings(), { poolCapCents: null, notifyTime: '09:05', enabled: false }, '清空上限');
});

await test('7', 'store 每日快照与导入导出：持久化、旧备份兼容、clearAll 清空', async () => {
  const { createStore } = await ensureStore();
  const s = createStore();
  const snapshot = {
    date: '2026-01-11', budgetCents: 100000, goalCents: 20000, spentCents: 10000,
    daysLeft: 21, capCents: 109000, baseCents: 3333, percent: 8, tipCents: 3599, extraCents: 266,
  };

  eq(s.getTipDay('2026-01-11'), null, '默认无快照');
  await s.setBudget('2026-01', 100000);
  await s.setMonthGoal('2026-01', 20000);
  await s.setTipSettings({ weather: false, notifyTime: '07:15', poolCapCents: 5000 });
  await s.setTipDay('2026-01-11', snapshot);

  subset(s.getTipDay('2026-01-11'), snapshot, '保存后读取');
  eq(s.getTipDay('2026-01-12'), null, '其他日期无快照');
  const read = s.getTipDay('2026-01-11');
  read.tipCents = 1;
  subset(s.getTipDay('2026-01-11'), { tipCents: 3599 }, '读取应返回快照拷贝');
  eq(s.getBudget('2026-01'), 100000, '快照不影响预算');
  eq(s.getMonthGoal('2026-01'), 20000, '快照不影响目标');
  await rejects(() => s.setTipDay('2026-02-30', snapshot), BAD_DATE, '非法日期不应写入快照');

  const exported = s.exportJSON();
  const parsed = JSON.parse(exported);
  eq(parsed.goals['2026-01'], 20000, '导出包含 goals');
  subset(parsed.tipDays['2026-01-11'], snapshot, '导出包含 tipDays');
  subset(parsed.settings.tips, { weather: false, notifyTime: '07:15', poolCapCents: 5000 }, '导出包含 settings.tips');

  const old = JSON.parse(exported);
  delete old.goals;
  delete old.tipDays;
  delete old.settings.tips;
  const fresh = createStore();
  await fresh.importJSON(JSON.stringify(old), 'replace');
  eq(fresh.getMonthGoal('2026-01'), 0, '旧备份无 goals 时默认为 0');
  eq(fresh.getTipDay('2026-01-11'), null, '旧备份无 tipDays 时为空');
  subset(fresh.getTipSettings(), DEFAULT_TIPS, '旧备份提示设置回默认');

  const restored = createStore();
  await restored.importJSON(exported, 'replace');
  eq(restored.getBudget('2026-01'), 100000, '导入恢复预算');
  eq(restored.getMonthGoal('2026-01'), 20000, '导入恢复目标');
  subset(restored.getTipDay('2026-01-11'), snapshot, '导入恢复快照');
  subset(restored.getTipSettings(), { weather: false, notifyTime: '07:15', poolCapCents: 5000 }, '导入恢复提示设置');

  await restored.clearAll();
  eq(restored.getMonthGoal('2026-01'), 0, 'clearAll 后目标清空');
  eq(restored.getTipDay('2026-01-11'), null, 'clearAll 后快照清空');
  subset(restored.getTipSettings(), DEFAULT_TIPS, 'clearAll 后提示设置回默认');
});

await test('8', '首页今日提示：首次打开锁定、切换/重载不变、预算卡日均实时变化、关闭后隐藏', async () => {
  const app = await launchApp({ now: NOW_TIPS });
  try {
    const page = app.page;
    const p = page;
    await p.locator('[data-testid="home"]').waitFor({ state: 'visible' });
    eq(await p.locator('[data-testid="home-tip"]').count(), 0, '没有月预算时不显示今日提示');

    await p.evaluate(async () => {
      const { createStore } = await import('/js/store.js');
      const s = createStore(localStorage);
      await s.setBudget('2026-01', 100000);
      await s.setMonthGoal('2026-01', 20000);
      await s.addRecord({ kind: 'expense', amountCents: 10000, categoryId: 'food', date: '2026-01-09', note: 'T-251 首日', account: '' });
    });
    await p.reload({ waitUntil: 'load' });
    await p.locator('[data-testid="home-tip"]').waitFor({ state: 'visible' });

    let tipText = await text(p, 'home-tip');
    assert(tipText.includes('32.25'), `应显示锁定金额 32.25，实际：${tipText}`);
    assert(/比平常多\s*6\s*[%％]/.test(tipText), `应显示比平常多 6%，实际：${tipText}`);
    assert(tipText.includes('平常一天') && tipText.includes('30.43'), `应显示平常一天 30.43，实际：${tipText}`);
    assert(tipText.includes('本周') && tipText.includes('91.29'), `应显示周基准汇总 91.29，实际：${tipText}`);
    await noOverflow(p, 'T-251 今日提示');

    subset(await storeTipDay(p, '2026-01-09'), {
      date: '2026-01-09', baseCents: 3043, percent: 6, tipCents: 3225, extraCents: 182,
    }, '首次打开的快照');

    await tap(p, 'tab-settings');
    await settingsTab(p, 'ledger');
    await tap(p, 'tab-home');
    await p.locator('[data-testid="home-tip"]').waitFor({ state: 'visible' });
    subset(await storeTipDay(p, '2026-01-09'), { tipCents: 3225, baseCents: 3043 }, '切换页面后快照不变');

    await p.evaluate(async () => {
      const { createStore } = await import('/js/store.js');
      await createStore(localStorage).addRecord({ kind: 'expense', amountCents: 10000, categoryId: 'food', date: '2026-01-09', note: 'T-251 后续', account: '' });
    });
    await p.reload({ waitUntil: 'load' });
    await p.locator('[data-testid="home-tip"]').waitFor({ state: 'visible' });
    tipText = await text(p, 'home-tip');
    assert(tipText.includes('32.25'), `重载后今日提示应保持 32.25，实际：${tipText}`);
    assert(tipText.includes('91.29'), `周汇总应仍用锁定基准，实际：${tipText}`);
    const budgetText = await text(p, 'home-budget');
    assert(budgetText.includes('26.08'), `月预算卡日均应实时重算为 26.08，实际：${budgetText}`);
    subset(await storeTipDay(p, '2026-01-09'), { tipCents: 3225, baseCents: 3043 }, '消费变化后快照不变');

    await p.evaluate(async () => {
      const { createStore } = await import('/js/store.js');
      await createStore(localStorage).setTipSettings({ enabled: false });
    });
    await p.reload({ waitUntil: 'load' });
    eq(await p.locator('[data-testid="home-tip"]').count(), 0, '关闭每日预算提示后首页不显示');
    subset(await storeTipDay(p, '2026-01-09'), { tipCents: 3225 }, '关闭提示后当日快照仍保留');

    await p.evaluate(async () => {
      const { createStore } = await import('/js/store.js');
      await createStore(localStorage).setTipSettings({ enabled: true, weather: false });
    });
    await p.reload({ waitUntil: 'load' });
    await p.locator('[data-testid="home-tip"]').waitFor({ state: 'visible' });
    assert((await text(p, 'home-tip')).includes('32.25'), '关闭天气提示后预算提示仍可用');
    app.noErrors('T-251 今日提示');
  } finally {
    await app.close();
  }
});

await test('9', '设置页月储蓄目标：提示、校验、9% 宽限、降预算提示与清除预算', async () => {
  const app = await launchApp({ now: NOW_GOAL });
  try {
    const p = app.page;
    await tap(p, 'tab-settings');
    await settingsTab(p, 'ledger');
    await waitText(p, 'goal-hint', '先设置本月预算', '无预算时的目标提示');

    await fill(p, 'budget-input', '1000');
    await tap(p, 'budget-save');
    await waitValue(() => storeBudget(p, '2026-01'), 100000, '预算保存');
    await waitText(p, 'goal-hint', '未设月储蓄目标', '设置预算后目标提示');

    await fill(p, 'goal-input', '200');
    await tap(p, 'goal-save');
    await waitValue(() => storeGoal(p, '2026-01'), 20000, '目标保存');
    await waitText(p, 'goal-hint', '已预留', '目标已预留提示');
    await waitText(p, 'goal-hint', '200.00', '目标金额');
    await waitText(p, 'budget-daily', '38.09', '日均可花');
    await waitText(p, 'budget-status', '预算内', '预算状态');
    await waitText(p, 'budget-cap', '1090.00', '月宽限上限');

    await fill(p, 'goal-input', 'abc');
    await tap(p, 'goal-save');
    await waitToast(p, /正确的储蓄目标金额/, '目标格式错误');
    eq(await storeGoal(p, '2026-01'), 20000, '格式错误不改目标');

    await fill(p, 'goal-input', '2000');
    await tap(p, 'goal-save');
    await waitToast(p, /不能超过月预算/, '目标超过月预算');
    eq(await storeGoal(p, '2026-01'), 20000, '超预算不改目标');

    await fill(p, 'goal-input', '0');
    await tap(p, 'goal-save');
    await waitValue(() => storeGoal(p, '2026-01'), 0, '目标清零');
    await waitText(p, 'goal-hint', '未设月储蓄目标', '清零后的提示');

    await fill(p, 'goal-input', '200');
    await tap(p, 'goal-save');
    await waitValue(() => storeGoal(p, '2026-01'), 20000, '目标重设');
    await tapTargets(p, 'T-251 设置页');
    await noOverflow(p, 'T-251 设置页');

    await p.reload({ waitUntil: 'load' });
    await settingsTab(p, 'ledger');
    await waitText(p, 'budget-daily', '38.09', '重载后日均');
    await waitText(p, 'goal-hint', '200.00', '重载后目标');

    await p.evaluate(async () => {
      const { createStore } = await import('/js/store.js');
      await createStore(localStorage).setBudget('2026-01', 10000);
    });
    await p.reload({ waitUntil: 'load' });
    await settingsTab(p, 'ledger');
    await waitText(p, 'goal-hint', '高于月预算', '降低预算后的目标提示');
    await waitText(p, 'budget-status', '月储蓄目标高于月预算', '目标高于预算的状态');
    eq(await storeGoal(p, '2026-01'), 20000, '通过 API 降低预算不截断目标');

    await fill(p, 'budget-input', '1000');
    await tap(p, 'budget-save');
    await waitValue(() => storeBudget(p, '2026-01'), 100000, '预算恢复');
    await waitText(p, 'goal-hint', '已预留', '恢复预算后目标重新可用');
    eq(await storeGoal(p, '2026-01'), 20000, '保存预算不清空目标');

    await tap(p, 'budget-clear');
    await p.locator('[data-testid="confirm-dialog"]').waitFor({ state: 'visible', timeout: 5000 });
    await tap(p, 'confirm-ok');
    await waitValue(() => storeBudget(p, '2026-01'), 0, '预算清除');
    eq(await storeGoal(p, '2026-01'), 0, '清除预算同时清空目标');
    await waitText(p, 'goal-hint', '先设置本月预算', '清除预算后的提示');
    app.noErrors('T-251 设置页目标');
  } finally {
    await app.close();
  }
});

finish();
