// T-230 存储适配层：store 不再直接依赖 localStorage —— js/storage.js 在启动时选择后端（localStorage / 异步后端 / 原生桥），
// 对 store 提供同步的 {getItem,setItem,removeItem} 门面；数据在异步后端下也能跨刷新保留
import { suite, test, finish, assert, eq } from './harness.mjs';
import { launchApp, tap, text, noErrors, rec, seedRecords } from './e2e.mjs';

const storeEval = (page, fn) => page.evaluate(async (src) => { const { createStore } = await import('/js/store.js'); const s = createStore(window.localStorage); return new Function('s', `return (${src})(s)`)(s); }, fn.toString());

// 伪原生桥：与 T-231 打包进 APK 的 native/bridge.js 同一接口，数据放 localStorage 的另一个键，用来证明「原生路径不经过 qingji.v1」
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

// 通过 UI 记一笔：金额 amount（元，字符串按键序列），分类默认，备注 note
async function addRecordViaUi(page, keys, note) {
  await tap(page, 'tab-add');
  const key = (k) => page.locator(`[data-testid="keypad"] [data-key="${k}"]`).first().tap();
  for (const k of keys) await key(k);
  await page.locator('[data-testid="note"]').fill(note);
  await tap(page, 'save');
  await page.locator('[data-testid="toast"]').waitFor();
}

suite('T-230', '存储适配层');

// 1) 默认：浏览器环境仍走 localStorage
{
  const app = await launchApp();
  try {
    const { page, noErrors } = app;
    await test('1', '默认启动：后端类型为 local；数据仍写入 localStorage 的 qingji.v1', async () => {
      eq(await page.evaluate(() => window.__QINGJI_STORAGE_KIND__), 'local', 'kind');
      await addRecordViaUi(page, ['1', '2'], '本地');
      assert((await page.evaluate(() => localStorage.getItem('qingji.v1') || '')).includes('本地'), 'written to qingji.v1');
      const n = await page.evaluate(async () => { const { createStore } = await import('/js/store.js'); return createStore(window.localStorage).listRecords().length; });
      eq(n, 1, 'one record');
      await noErrors();
    });
  } finally {
    await app.close();
  }
}

// 2) ?storage=async：异步后端（模拟原生存储的异步读写），store 对外仍是同步 API
{
  const app = await launchApp({ url: '/?storage=async' });
  try {
    const { page, noErrors } = app;
    await test('2', '异步后端：类型为 async；记一笔后 qingji.v1 不被使用、数据落在异步后端；刷新后记录仍在', async () => {
      eq(await page.evaluate(() => window.__QINGJI_STORAGE_KIND__), 'async', 'kind');
      await addRecordViaUi(page, ['2', '5'], '异步');
      await page.evaluate(() => window.__qingjiStorage.flush());
      eq(await page.evaluate(() => localStorage.getItem('qingji.v1')), null, 'qingji.v1 untouched');
      const keys = await page.evaluate(() => Object.keys(localStorage).filter((k) => k !== 'qingji.v1'));
      assert(keys.length >= 1, `async backend keys: ${keys}`);
      await page.reload({ waitUntil: 'load' });
      eq(await page.evaluate(() => window.__QINGJI_STORAGE_KIND__), 'async', 'kind after reload');
      const list = await page.evaluate(async () => { const { createStore } = await import('/js/store.js'); const { createAppStorage } = await import('/js/storage.js'); return createStore(await createAppStorage()).listRecords(); });
      eq(list.length, 1, 'one record after reload');
      eq(list[0].note, '异步', 'note kept');
      await noErrors();
    });
    await test('3', '异步后端：连续 3 次快速修改后刷新全部保留（写合并不丢最后一次）', async () => {
      for (const n of ['一', '二', '三']) await addRecordViaUi(page, ['1'], n);
      await page.evaluate(() => window.__qingjiStorage.flush());
      await page.reload({ waitUntil: 'load' });
      const list = await page.evaluate(async () => { const { createStore } = await import('/js/store.js'); const { createAppStorage } = await import('/js/storage.js'); return createStore(await createAppStorage()).listRecords(); });
      eq(list.length, 4, 'four records');
      await noErrors();
    });
  } finally {
    await app.close();
  }
}

// 3) 伪原生桥：Capacitor.isNativePlatform() === true 时走原生桥，数据不经过 localStorage 的 qingji.v1
{
  const app = await launchApp({ initScript: fakeNativeBridge });
  try {
    const { page, noErrors } = app;
    await test('4', '原生路径：类型为 native；记一笔后数据写入原生桥（native-fake.v1），qingji.v1 为空；刷新后记录仍在', async () => {
      eq(await page.evaluate(() => window.__QINGJI_STORAGE_KIND__), 'native', 'kind');
      await addRecordViaUi(page, ['8'], '原生');
      await page.evaluate(() => window.__qingjiStorage.flush());
      eq(await page.evaluate(() => localStorage.getItem('qingji.v1')), null, 'qingji.v1 untouched');
      assert((await page.evaluate(() => localStorage.getItem('native-fake.v1') || '')).includes('原生'), 'written through bridge');
      await page.reload({ waitUntil: 'load' });
      eq(await page.evaluate(() => window.__QINGJI_STORAGE_KIND__), 'native', 'kind after reload');
      const list = await page.evaluate(async () => { const { createStore } = await import('/js/store.js'); const { createAppStorage } = await import('/js/storage.js'); return createStore(await createAppStorage()).listRecords(); });
      eq(list.length, 1, 'one record after reload');
      eq(list[0].note, '原生', 'note kept');
      await noErrors();
    });
  } finally {
    await app.close();
  }
}

// 4) 纯函数：门面在异步后端下提供同步读写语义
{
  const app = await launchApp();
  try {
    const { page } = app;
    await test('5', 'createStorageFacade：ready 后 load 预填内存、getItem 同步返回、setItem 立即可读并触发 save（合并）、flush 后 save 收到最终值、removeItem 生效、save 抛错时 onError 被调用且不抛出', async () => {
      const r = await page.evaluate(async () => {
        const { createStorageFacade } = await import('/js/storage.js');
        const saves = [];
        let errors = 0;
        const f = createStorageFacade({
          load: async () => ({ pre: '1' }),
          save: async (map) => { saves.push(JSON.stringify([...map])); },
          onError: () => { errors += 1; },
        });
        await f.ready;
        const pre = f.getItem('pre');
        const missing = f.getItem('nope');
        f.setItem('a', 'x');
        f.setItem('a', 'y');
        f.setItem('b', 'z');
        const immediate = f.getItem('a');
        f.removeItem('pre');
        await f.flush();
        const bad = createStorageFacade({ load: async () => ({}), save: async () => { throw new Error('disk full'); }, onError: () => { errors += 1; } });
        bad.setItem('k', 'v');
        await bad.flush();
        return { pre, missing, immediate, removed: f.getItem('pre'), saves: saves.length, last: JSON.parse(saves[saves.length - 1]), errors };
      });
      eq(r.pre, '1', 'preload');
      eq(r.missing, null, 'missing → null');
      eq(r.immediate, 'y', 'sync read');
      eq(r.removed, null, 'removed');
      eq(r.saves, 1, 'coalesced into one save');
      eq(JSON.stringify(r.last), JSON.stringify([['a', 'y'], ['b', 'z']]), 'final map');
      eq(r.errors, 1, 'onError called once');
    });
  } finally {
    await app.close();
  }
}
finish();
