// js/store.js — 存储层：键值存储持久化 + 记录/分类/账户/模板/预算/设置的 CRUD + 导入导出 + 订阅通知
// 纯数据逻辑，不碰 DOM；所有 API 同步。金额一律为整数分（见 money.js），校验复用 domain.js / categories.js。
// 存储适配（T-230）：本模块不直接接触 localStorage，只读写传给 createStore(storage) 的 localStorage 兼容门面（由 js/storage.js 提供；
// 真实落盘时机——防抖合并、异步后端、原生桥——都封装在门面里，见 js/storage.js 文件头）。不传 storage（或对象不可用）时退回纯内存 Map。
// 持久化：键 qingji.v1，内容 { version: 1, records, categories, accounts, budgets: { 'YYYY-MM': 分 }, settings, templates, rules, trash, books, activeBookId }，每次变更整体写回。
// settings.categoryBudgets：{ 分类 id: 每月预算（分） }（分类预算，接口 getCategoryBudgets / setCategoryBudget），随 settings 一起备份与导入。
// 转账记录（kind = 'transfer'）：categoryId 为 ''，account 为转出账户、toAccount 为转入账户（非转账记录的 toAccount 为 ''）。
// 账本（books）：[{ id, name, createdAt, updatedAt }]，id 形如 b-1；默认账本 id 固定为 'default'（名字默认为「日常」，可改名）。每条记录属于一个账本（bookId），
// listRecords 默认只返回当前账本（activeBookId）的记录，{ book: 'all' } 返回全部。分类 / 账户 / 预算 / 模板为所有账本共用；
// 周期规则也带 bookId（补记的记录归创建规则时所在的账本）。旧数据没有 books 字段：读取时补建默认账本，记录的 bookId 一律按 'default' 处理。
// 模板（templates）：把一类常记的账（类型 / 金额 / 分类 / 账户 / 备注）存起来，之后在“记一笔”页一键套用；id 形如 t-1。
// 只有支出 / 收入能存模板（转账没有分类）；模板引用的分类 / 账户之后被删掉也没关系，套用时按“已不存在”处理。
// 周期规则（rules）：按 每天 / 每周几 / 每月几号 重复的一笔账；id 形如 r-1。applyDueRules(now) 把到期的日期补记成普通记录
// （记录带 ruleId 指向规则；RECORD_FIELDS 不含 ruleId，updateRecord 改不到它），并把规则的 lastApplied 推到“今天”，所以同一天多次调用不会重复。
// 回收站（trash）：[{ record, deletedAt }]。deleteRecord 是软删除（记录移到这里，保留 TRASH_KEEP_DAYS 天，期间可 restoreRecord 恢复），
// 过期条目由 applyDueRules 顺带彻底清掉；purgeRecord / emptyTrash 立即彻底删除。回收站不进导出文件，也不随导入改变。
// 标签（tags，T-225）：记录上的字符串数组，最多 6 个、每个 1～10 个字（上限在 domain.js）；读入时统一规范化（normalizeRecord），
// 写入前统一校验（validateRecord）。listTags() 汇总历史标签及使用次数，供“记一笔”页做建议；搜索（listRecords 的 keyword）也会匹配标签。
// CSV 导出的最后一列是 tags（多个标签用「;」连接，没有标签为空）；CSV 只用于导出，导入走 JSON（JSON 导入导出自然带上 tags）。
// 应用锁（settings.lock，T-228）：{ salt: 16 位十六进制, hash: 64 位十六进制, length: PIN 位数 }，未开启时没有这个键。
//   hash = SHA-256(salt + PIN) 的十六进制（Web Crypto；不可用时用文件内的纯 JS 实现），绝不保存明文 PIN；接口 setLock / verifyPin / clearLock / getLock。
//   length 只记位数，用来让锁屏在输满时自动校验并显示错误；接口 setLock / verifyPin 是仅有的两个异步 API（摘要计算是异步的）。
// 每日提醒（settings.reminder，T-228）：{ enabled: boolean, time: 'HH:MM' }，缺省 { enabled: false, time: '21:30' }；接口 getReminder / setReminder。
//   两项都随 settings 一起备份与导入。
// 每日预算提示（T-251）：目标 goals = { 'YYYY-MM': 分 }（接口 getMonthGoal / setMonthGoal），
//   今日快照 tipDays = { 'YYYY-MM-DD': 快照 }（接口 getTipDay / setTipDay），提示设置 settings.tips（接口 getTipSettings / setTipSettings）。
//   goals / tipDays 与 budgets 同级；settings.tips 随 settings 备份与导入；旧数据缺这些字段时给默认值。
import { formatAmount } from './money.js';
import { defaultCategories, makeCategoryId, validateCategory } from './categories.js';
import { ACCOUNTS, createRecord, isValidDate, normalizeTags, validateRecord } from './domain.js';

export const STORAGE_KEY = 'qingji.v1';

const DATA_VERSION = 1;
const THEMES = ['auto', 'light', 'dark'];
const KINDS = ['expense', 'income'];
const TEMPLATE_NAME_MAX_LENGTH = 12; // 模板名称最多 12 个字（按字符数计）
const RULE_KINDS = ['expense', 'income', 'transfer'];
const FREQS = ['daily', 'weekly', 'monthly'];
// 规则的 day 上限：每月几号 1～28（避开 29～31 这些不是每个月都有的日期）；周几 0～6（周日 = 0）
const RULE_DAY_MAX = { monthly: 28, weekly: 6 };
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
// 每日预算提示设置（T-251）的缺省值
const DEFAULT_TIPS = Object.freeze({ enabled: true, weather: true, notify: true, notifyTime: '08:30', savePool: true, poolCapCents: null });
const DEFAULT_SETTINGS = Object.freeze({ currency: '¥', theme: 'auto', tips: DEFAULT_TIPS });
// 每日提醒的缺省值：关闭、每晚 21:30
const DEFAULT_REMINDER = Object.freeze({ enabled: false, time: '21:30' });
const PIN_RE = /^\d{4,8}$/; // 应用锁 PIN：4～8 位数字
const TIME_RE = /^([01]\d|2[0-3]):([0-5]\d)$/; // 提醒时间 HH:MM
const LOCK_SALT_RE = /^[0-9a-f]{16}$/;
const LOCK_HASH_RE = /^[0-9a-f]{64}$/;
export const DEFAULT_BOOK_ID = 'default';
const DEFAULT_BOOK_NAME = '日常';
const BOOK_NAME_MAX_LENGTH = 12; // 账本名称最多 12 个字（按字符数计）
// 回收站保留天数：删除时间早于“now − 30 天”的条目由 applyDueRules 彻底清掉
const TRASH_KEEP_DAYS = 30;
// 默认账户：现金 / 微信 / 支付宝 / 银行卡（名字来自 domain.js 的 ACCOUNTS），id 与 name 相同；顺序即 order（从 1 递增）
const DEFAULT_ACCOUNTS = Object.freeze(ACCOUNTS.map((id, index) => Object.freeze({ id, name: id, initialCents: 0, order: index + 1 })));
// 允许通过 updateRecord / updateCategory 的 patch 修改的字段（id、builtin、时间戳等不能被 patch 改动）
const RECORD_FIELDS = ['kind', 'amountCents', 'categoryId', 'date', 'note', 'account', 'toAccount', 'tags'];
const CATEGORY_FIELDS = ['name', 'icon', 'kind', 'color'];
const CSV_HEADER = 'id,kind,amount,date,category,account,note,createdAt,tags';

// ---------- 通用小工具 ----------

function isObject(value) {
  return !!value && typeof value === 'object' && !Array.isArray(value);
}

function hasOwn(obj, key) {
  return Object.prototype.hasOwnProperty.call(obj, key);
}

// 日期降序比较（字符串比较；时间戳在写入时已统一为 toISOString 格式）
function descend(a, b) {
  return a < b ? 1 : a > b ? -1 : 0;
}

// 时间升序比较（字符串比较；时间戳在写入时已统一为 toISOString 格式）
function ascend(a, b) {
  return a < b ? -1 : a > b ? 1 : 0;
}

// 可解析的时间字符串 → 标准 ISO 字符串；否则返回 fallback
function toIso(value, fallback) {
  if (typeof value === 'string' && !Number.isNaN(Date.parse(value))) return new Date(value).toISOString();
  return fallback;
}

// 货币符号：长度为 1 的非空白字符
function isCurrencySymbol(value) {
  return typeof value === 'string' && [...value].length === 1 && value.trim() !== '';
}

// ---------- 日期小工具（周期规则用）----------
// 全部按 'YYYY-MM-DD' 字符串运算：日期比较即字符串比较，加减天数走 UTC，不受设备时区 / 夏令时影响。

function pad2(value) {
  return String(value).padStart(2, '0');
}

// 某一时刻在设备本地时区的日历日期（“今天”与 js/ui.js 的 todayISO 口径一致）
function localDateISO(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

// 'YYYY-MM-DD' 加 n 天（n 可为负）
function shiftDate(iso, days) {
  return new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86400000).toISOString().slice(0, 10);
}

// 'YYYY-MM-DD' 是星期几（周日 = 0）
function weekdayOf(iso) {
  return new Date(`${iso}T12:00:00Z`).getUTCDay();
}

// 规则的 day 是否合法：daily 不用 day（视为合法）；monthly 为 1～28 的整数，weekly 为 0～6 的整数
function isValidRuleDay(freq, day) {
  if (freq === 'daily') return true;
  if (!Object.hasOwn(RULE_DAY_MAX, freq)) return false;
  return Number.isInteger(day) && day >= (freq === 'monthly' ? 1 : 0) && day <= RULE_DAY_MAX[freq];
}

// 规则所在周期的起点：每月 → 创建当月的 1 日；每周 → 创建当周的周一；每日 → 创建当天。
// 规则第一次补记从这个日期开始（见 applyDueRules）：新加的“每月 1 日 · 房租”会补记本月 1 日那一笔，但不会一路补到规则出现之前。
function periodStart(freq, iso) {
  if (freq === 'monthly') return `${iso.slice(0, 7)}-01`;
  if (freq === 'weekly') return shiftDate(iso, -((weekdayOf(iso) + 6) % 7));
  return iso;
}

// 规则在 [start, end]（闭区间，'YYYY-MM-DD'）内到期的全部日期，按日期升序
function dueDates(freq, day, start, end) {
  const out = [];
  if (start > end) return out;
  if (freq === 'daily') {
    for (let d = start; d <= end; d = shiftDate(d, 1)) out.push(d);
  } else if (freq === 'weekly') {
    // 从 start 起（含当天）第一个星期 day 开始，每 7 天一次
    for (let d = shiftDate(start, (day - weekdayOf(start) + 7) % 7); d <= end; d = shiftDate(d, 7)) out.push(d);
  } else {
    let year = Number(start.slice(0, 4));
    let month = Number(start.slice(5, 7));
    for (let d = `${start.slice(0, 7)}-${pad2(day)}`; d <= end; d = `${year}-${pad2(month)}-${pad2(day)}`) {
      if (d >= start) out.push(d);
      month += 1;
      if (month > 12) {
        month = 1;
        year += 1;
      }
    }
  }
  return out;
}

// ---------- 应用锁：SHA-256 ----------

function rotr(x, n) {
  return ((x >>> n) | (x << (32 - n))) >>> 0;
}

// 纯 JS SHA-256（输入字节，输出 64 位小写十六进制）。只在 Web Crypto 不可用时使用（非安全来源，如 http://局域网 IP）。
function sha256Fallback(bytes) {
  const K = new Uint32Array([
    0x428a2f98, 0x71374491, 0xb5c0fbcf, 0xe9b5dba5, 0x3956c25b, 0x59f111f1, 0x923f82a4, 0xab1c5ed5, 0xd807aa98, 0x12835b01, 0x243185be, 0x550c7dc3,
    0x72be5d74, 0x80deb1fe, 0x9bdc06a7, 0xc19bf174, 0xe49b69c1, 0xefbe4786, 0x0fc19dc6, 0x240ca1cc, 0x2de92c6f, 0x4a7484aa, 0x5cb0a9dc, 0x76f988da,
    0x983e5152, 0xa831c66d, 0xb00327c8, 0xbf597fc7, 0xc6e00bf3, 0xd5a79147, 0x06ca6351, 0x14292967, 0x27b70a85, 0x2e1b2138, 0x4d2c6dfc, 0x53380d13,
    0x650a7354, 0x766a0abb, 0x81c2c92e, 0x92722c85, 0xa2bfe8a1, 0xa81a664b, 0xc24b8b70, 0xc76c51a3, 0xd192e819, 0xd6990624, 0xf40e3585, 0x106aa070,
    0x19a4c116, 0x1e376c08, 0x2748774c, 0x34b0bcb5, 0x391c0cb3, 0x4ed8aa4a, 0x5b9cca4f, 0x682e6ff3, 0x748f82ee, 0x78a5636f, 0x84c87814, 0x8cc70208,
    0x90befffa, 0xa4506ceb, 0xbef9a3f7, 0xc67178f2,
  ]);
  const H = new Uint32Array([0x6a09e667, 0xbb67ae85, 0x3c6ef372, 0xa54ff53a, 0x510e527f, 0x9b05688c, 0x1f83d9ab, 0x5be0cd19]);
  const bitLength = bytes.length * 8;
  // 末尾补 0x80，再补零到 56 (mod 64)，最后 8 字节是大端位长
  const padded = new Uint8Array(Math.ceil((bytes.length + 9) / 64) * 64);
  padded.set(bytes);
  padded[bytes.length] = 0x80;
  const view = new DataView(padded.buffer);
  view.setUint32(padded.length - 8, Math.floor(bitLength / 0x100000000));
  view.setUint32(padded.length - 4, bitLength >>> 0);
  const W = new Uint32Array(64);
  for (let offset = 0; offset < padded.length; offset += 64) {
    for (let i = 0; i < 16; i += 1) W[i] = view.getUint32(offset + i * 4);
    for (let i = 16; i < 64; i += 1) {
      const s0 = (rotr(W[i - 15], 7) ^ rotr(W[i - 15], 18) ^ (W[i - 15] >>> 3)) >>> 0;
      const s1 = (rotr(W[i - 2], 17) ^ rotr(W[i - 2], 19) ^ (W[i - 2] >>> 10)) >>> 0;
      W[i] = (W[i - 16] + s0 + W[i - 7] + s1) >>> 0;
    }
    let [a, b, c, d, e, f, g, hh] = H;
    for (let i = 0; i < 64; i += 1) {
      const S1 = (rotr(e, 6) ^ rotr(e, 11) ^ rotr(e, 25)) >>> 0;
      const ch = ((e & f) ^ (~e & g)) >>> 0;
      const t1 = (hh + S1 + ch + K[i] + W[i]) >>> 0;
      const S0 = (rotr(a, 2) ^ rotr(a, 13) ^ rotr(a, 22)) >>> 0;
      const maj = ((a & b) ^ (a & c) ^ (b & c)) >>> 0;
      const t2 = (S0 + maj) >>> 0;
      hh = g;
      g = f;
      f = e;
      e = (d + t1) >>> 0;
      d = c;
      c = b;
      b = a;
      a = (t1 + t2) >>> 0;
    }
    H[0] = (H[0] + a) >>> 0;
    H[1] = (H[1] + b) >>> 0;
    H[2] = (H[2] + c) >>> 0;
    H[3] = (H[3] + d) >>> 0;
    H[4] = (H[4] + e) >>> 0;
    H[5] = (H[5] + f) >>> 0;
    H[6] = (H[6] + g) >>> 0;
    H[7] = (H[7] + hh) >>> 0;
  }
  return Array.from(H, (word) => word.toString(16).padStart(8, '0')).join('');
}

// SHA-256(text) → 64 位小写十六进制（UTF-8 编码）；优先 Web Crypto
async function sha256Hex(text) {
  const bytes = new TextEncoder().encode(text);
  const subtle = globalThis.crypto && globalThis.crypto.subtle;
  if (subtle && typeof subtle.digest === 'function') {
    const digest = await subtle.digest('SHA-256', bytes);
    return Array.from(new Uint8Array(digest), (byte) => byte.toString(16).padStart(2, '0')).join('');
  }
  return sha256Fallback(bytes);
}

// 随机盐：byteLength 字节 → 2×byteLength 位十六进制
function randomHex(byteLength) {
  const bytes = new Uint8Array(byteLength);
  const cryptoApi = globalThis.crypto;
  if (cryptoApi && typeof cryptoApi.getRandomValues === 'function') cryptoApi.getRandomValues(bytes);
  else for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

// 逐字符比较（不因相同前缀提前返回）
function sameHex(a, b) {
  let diff = 0;
  for (let i = 0; i < a.length; i += 1) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

// ---------- 设置归一化 ----------

// 每日提醒：{ enabled, time }；time 不合法时沿用 base 的
function normalizeReminder(raw, base = DEFAULT_REMINDER) {
  const source = isObject(raw) ? raw : {};
  const baseTime = isObject(base) && TIME_RE.test(base.time || '') ? base.time : DEFAULT_REMINDER.time;
  return { enabled: source.enabled === true, time: TIME_RE.test(source.time || '') ? source.time : baseTime };
}

// 应用锁：salt / hash 格式不对就当作没有锁；length 记录 PIN 位数（旧数据没有时按 4 位）
function normalizeLock(raw) {
  if (!isObject(raw) || typeof raw.salt !== 'string' || typeof raw.hash !== 'string') return null;
  if (!LOCK_SALT_RE.test(raw.salt) || !LOCK_HASH_RE.test(raw.hash)) return null;
  const length = Number.isInteger(raw.length) && raw.length >= 4 && raw.length <= 8 ? raw.length : 4;
  return { salt: raw.salt.toLowerCase(), hash: raw.hash.toLowerCase(), length };
}

// 从 raw 中挑出合法的设置项叠加到 base 上
function normalizeSettings(raw, base = DEFAULT_SETTINGS) {
  // 分类预算 / 提醒单独归一化：始终产出新对象（不与 base 共用引用）
  const out = {
    ...base,
    categoryBudgets: normalizeCategoryBudgets(isObject(raw) ? raw.categoryBudgets : null, base.categoryBudgets),
    reminder: normalizeReminder(isObject(raw) ? raw.reminder : null, base.reminder),
    tips: normalizeTips(isObject(raw) ? raw.tips : null, base.tips),
  };
  // 应用锁：base 有就先沿用（导入合并时不会丢掉当前的锁）；raw 里有合法的锁则覆盖；没有锁时不写 lock 键（保持 undefined）
  if (isObject(base) && base.lock) out.lock = normalizeLock(base.lock);
  const lock = normalizeLock(isObject(raw) ? raw.lock : null);
  if (lock) out.lock = lock;
  else if (!out.lock) delete out.lock;
  if (!isObject(raw)) return out;
  if (THEMES.includes(raw.theme)) out.theme = raw.theme;
  if (isCurrencySymbol(raw.currency)) out.currency = raw.currency;
  return out;
}

// 分类预算：{ 分类 id: 预算（分） }。只保留预算为正整数的项；叠加在 base 上（base 有的先保留，raw 的同名项覆盖）
function normalizeCategoryBudgets(raw, base) {
  const out = {};
  for (const table of [base, raw]) {
    if (!isObject(table)) continue;
    for (const [categoryId, cents] of Object.entries(table)) {
      if (categoryId && Number.isInteger(cents) && cents > 0) out[categoryId] = cents;
    }
  }
  return out;
}

function normalizeBudgets(raw) {
  const out = {};
  if (!isObject(raw)) return out;
  for (const [month, cents] of Object.entries(raw)) {
    if (MONTH_RE.test(month) && Number.isInteger(cents) && cents >= 0) out[month] = cents;
  }
  return out;
}

// 提示设置：{ enabled, weather, notify, notifyTime, savePool, poolCapCents }。缺失或非法的项沿用 base（旧数据回默认）
function normalizeTips(raw, base = DEFAULT_TIPS) {
  const source = isObject(raw) ? raw : {};
  const prior = isObject(base) ? base : DEFAULT_TIPS;
  const boolOf = (key) => (typeof source[key] === 'boolean' ? source[key] : typeof prior[key] === 'boolean' ? prior[key] : DEFAULT_TIPS[key]);
  const priorTime = typeof prior.notifyTime === 'string' && TIME_RE.test(prior.notifyTime) ? prior.notifyTime : DEFAULT_TIPS.notifyTime;
  const priorCap = prior.poolCapCents === null || (Number.isInteger(prior.poolCapCents) && prior.poolCapCents >= 0) ? prior.poolCapCents : DEFAULT_TIPS.poolCapCents;
  let poolCapCents = priorCap;
  if (hasOwn(source, 'poolCapCents')) {
    if (source.poolCapCents === null) poolCapCents = null;
    else if (Number.isInteger(source.poolCapCents) && source.poolCapCents >= 0) poolCapCents = source.poolCapCents;
  }
  return {
    enabled: boolOf('enabled'),
    weather: boolOf('weather'),
    notify: boolOf('notify'),
    notifyTime: typeof source.notifyTime === 'string' && TIME_RE.test(source.notifyTime) ? source.notifyTime : priorTime,
    savePool: boolOf('savePool'),
    poolCapCents,
  };
}

// 月储蓄目标：{ 'YYYY-MM': 分 }；只保留月份合法且为正整数的项（旧数据没有时为空表）
function normalizeGoals(raw) {
  const out = {};
  if (!isObject(raw)) return out;
  for (const [month, cents] of Object.entries(raw)) {
    if (MONTH_RE.test(month) && Number.isInteger(cents) && cents > 0) out[month] = cents;
  }
  return out;
}

// 每日提示快照：{ 'YYYY-MM-DD': 快照 }；只保留日期合法且为对象的项（旧数据没有时为空表）
function normalizeTipDays(raw) {
  const out = {};
  if (!isObject(raw)) return out;
  for (const [date, snapshot] of Object.entries(raw)) {
    if (!isValidDate(date) || !isObject(snapshot)) continue;
    out[date] = { ...snapshot, date };
  }
  return out;
}

// 弹性额度池（T-252）：{ month: 'YYYY-MM' | null, balanceCents }；缺失或非法时回默认零
function normalizeTipPool(raw) {
  if (!isObject(raw)) return { month: null, balanceCents: 0 };
  const month = typeof raw.month === 'string' && MONTH_RE.test(raw.month) ? raw.month : null;
  const balanceCents = Number.isInteger(raw.balanceCents) && raw.balanceCents >= 0 ? raw.balanceCents : 0;
  return { month, balanceCents };
}

// 当日已预留额度（T-252）：{ 'YYYY-MM-DD': 分 }；只保留合法日期与正整数
function normalizeTipUses(raw) {
  const out = {};
  if (!isObject(raw)) return out;
  for (const [date, cents] of Object.entries(raw)) {
    if (isValidDate(date) && Number.isInteger(cents) && cents > 0) out[date] = cents;
  }
  return out;
}

// 已结算过的快照日（T-252）：{ 'YYYY-MM-DD': true }；已结算日补记 / 修改支出不追溯
function normalizeTipSettled(raw) {
  const out = {};
  if (!isObject(raw)) return out;
  for (const [date, settled] of Object.entries(raw)) {
    if (isValidDate(date) && settled === true) out[date] = true;
  }
  return out;
}

// 统一记录的字段形状（不校验业务合法性，那由 validateRecord 负责）；
// 转账没有分类（categoryId 置空），非转账记录没有转入账户（toAccount 置空），与 createRecord 一致
// ruleId：由周期规则补记的记录指向它的规则（普通记录没有这个字段）；updateRecord 的 patch 改不到它
// bookId：所属账本；旧数据没有这个字段，按默认账本处理。RECORD_FIELDS 不含它，updateRecord 的 patch 改不到它
function normalizeRecord(raw, now) {
  const transfer = raw.kind === 'transfer';
  return {
    id: raw.id,
    kind: raw.kind,
    amountCents: raw.amountCents,
    categoryId: transfer ? '' : raw.categoryId,
    date: typeof raw.date === 'string' ? raw.date : '',
    note: typeof raw.note === 'string' ? raw.note : '',
    account: typeof raw.account === 'string' ? raw.account : '',
    toAccount: transfer && typeof raw.toAccount === 'string' ? raw.toAccount : '',
    tags: normalizeTags(raw.tags),
    bookId: typeof raw.bookId === 'string' && raw.bookId ? raw.bookId : DEFAULT_BOOK_ID,
    createdAt: toIso(raw.createdAt, now),
    updatedAt: toIso(raw.updatedAt, now),
    ...(typeof raw.ruleId === 'string' && raw.ruleId ? { ruleId: raw.ruleId } : {}),
  };
}

function normalizeCategory(raw, fallbackOrder) {
  return {
    id: raw.id,
    name: typeof raw.name === 'string' ? raw.name : '',
    icon: typeof raw.icon === 'string' ? raw.icon : '',
    kind: KINDS.includes(raw.kind) ? raw.kind : 'expense',
    color: typeof raw.color === 'string' ? raw.color : '#868e96',
    builtin: raw.builtin === true,
    hidden: raw.hidden === true,
    order: Number.isInteger(raw.order) ? raw.order : fallbackOrder,
  };
}

// 统一账户的字段形状：name 缺省用 id；initialCents 不是非负整数时按 0
function normalizeAccount(raw, fallbackOrder) {
  return {
    id: raw.id,
    name: typeof raw.name === 'string' && raw.name ? raw.name : raw.id,
    initialCents: Number.isInteger(raw.initialCents) && raw.initialCents >= 0 ? raw.initialCents : 0,
    order: Number.isInteger(raw.order) ? raw.order : fallbackOrder,
  };
}

// 默认四账户的深拷贝
function defaultAccounts() {
  return DEFAULT_ACCOUNTS.map((account) => ({ ...account }));
}

// 从本地存储恢复账户表：字段缺失 / 不是数组 / 没有一条有效账户时回退默认四账户；id 重复时先出现的优先
function normalizeAccounts(raw) {
  if (!Array.isArray(raw)) return defaultAccounts();
  const accounts = [];
  const seen = new Set();
  raw.forEach((item, index) => {
    if (!isObject(item) || typeof item.id !== 'string' || !item.id || seen.has(item.id)) return;
    seen.add(item.id);
    accounts.push(normalizeAccount(item, index + 1));
  });
  return accounts.length ? accounts : defaultAccounts();
}

// 统一账本的字段形状：名称去掉首尾空白，缺失时用 id 顶替（默认账本顶替为「日常」）；时间戳缺失 / 不合法时取 now
function normalizeBook(raw, now) {
  const name = typeof raw.name === 'string' ? raw.name.trim() : '';
  return {
    id: raw.id,
    name: name || (raw.id === DEFAULT_BOOK_ID ? DEFAULT_BOOK_NAME : raw.id),
    createdAt: toIso(raw.createdAt, now),
    updatedAt: toIso(raw.updatedAt, now),
  };
}

// 新建一个默认账本：id 固定为 'default'，名字「日常」
function defaultBook(now) {
  return normalizeBook({ id: DEFAULT_BOOK_ID, name: DEFAULT_BOOK_NAME }, now);
}

// 校验账本名称：不能为空、最多 12 个字（重名由 addBook / renameBook 结合现有账本判断）；返回 null 表示合法，否则返回中文错误文案
function validateBookName(name) {
  const text = typeof name === 'string' ? name.trim() : '';
  if (!text) return '请输入账本名称';
  if ([...text].length > BOOK_NAME_MAX_LENGTH) return `账本名称最多 ${BOOK_NAME_MAX_LENGTH} 个字`;
  return null;
}

// 从本地存储恢复账本表：字段缺失 / 不是数组 / 一条有效账本都没有时只剩默认账本；id 重复时先出现的优先；
// 默认账本缺失（数据被手工改过）时补在最后，保证它一定存在
function normalizeBooks(raw, now) {
  const books = [];
  const seen = new Set();
  if (Array.isArray(raw)) {
    raw.forEach((item) => {
      if (!isObject(item) || typeof item.id !== 'string' || !item.id || seen.has(item.id)) return;
      seen.add(item.id);
      books.push(normalizeBook(item, now));
    });
  }
  if (!books.length) return [defaultBook(now)];
  if (!seen.has(DEFAULT_BOOK_ID)) books.push(defaultBook(now));
  return books;
}

// 统一模板的字段形状（只保证每个字段类型正确，业务合法性由 validateTemplate 负责）
function normalizeTemplate(raw, now) {
  return {
    id: raw.id,
    name: typeof raw.name === 'string' ? raw.name : '',
    kind: KINDS.includes(raw.kind) ? raw.kind : 'expense',
    amountCents: Number.isInteger(raw.amountCents) && raw.amountCents >= 0 ? raw.amountCents : 0,
    categoryId: typeof raw.categoryId === 'string' ? raw.categoryId : '',
    account: typeof raw.account === 'string' ? raw.account : '',
    note: typeof raw.note === 'string' ? raw.note : '',
    createdAt: toIso(raw.createdAt, now),
    updatedAt: toIso(raw.updatedAt, now),
  };
}

// 校验模板的业务合法性；返回 null 表示合法，否则返回中文错误文案（可直接展示给用户）
// 金额可以不填（undefined / null 按 0，即“套用时保留当前输入”），但填了就必须是不小于 0 的整数（单位：分）
function validateTemplate(input) {
  if (!isObject(input)) return '模板数据不合法';
  const name = typeof input.name === 'string' ? input.name.trim() : '';
  if (!name) return '请输入模板名称';
  if ([...name].length > TEMPLATE_NAME_MAX_LENGTH) return `模板名称最多 ${TEMPLATE_NAME_MAX_LENGTH} 个字`;
  if (!KINDS.includes(input.kind)) return '模板类型不合法，只能是支出或收入';
  if (input.amountCents != null && !(Number.isInteger(input.amountCents) && input.amountCents >= 0)) {
    return '模板金额必须是不小于 0 的整数（单位：分）';
  }
  return null;
}

// 从本地存储恢复模板表：字段缺失 / 不是数组时为空表（旧版本的数据没有这个字段）；id 重复时先出现的优先
function normalizeTemplates(raw, now) {
  if (!Array.isArray(raw)) return [];
  const templates = [];
  const seen = new Set();
  for (const item of raw) {
    if (!isObject(item) || typeof item.id !== 'string' || !item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    templates.push(normalizeTemplate(item, now));
  }
  return templates;
}

// 从本地存储恢复回收站：[{ record, deletedAt }]；字段缺失 / 不是数组时为空表（旧版本的数据没有这个字段）；
// 结构不完整的条目丢弃；同一 id 出现多次时先出现的优先。记录字段按 normalizeRecord 统一形状，deletedAt 落成 ISO 字符串
function normalizeTrash(raw, now) {
  if (!Array.isArray(raw)) return [];
  const trash = [];
  const seen = new Set();
  for (const item of raw) {
    if (!isObject(item) || !isObject(item.record) || typeof item.record.id !== 'string' || !item.record.id || seen.has(item.record.id)) continue;
    seen.add(item.record.id);
    trash.push({ record: normalizeRecord(item.record, now), deletedAt: toIso(item.deletedAt, now) });
  }
  return trash;
}

// 统一周期规则的字段形状（只保证每个字段类型正确，业务合法性由 validateRule 负责）。
// until / lastApplied 只接受真实存在的日历日期，否则按''（不限 / 从未补记）；day 不合法时取该频率的默认值
// bookId：规则所在的账本（补记的记录归这个账本）；旧数据没有这个字段，按默认账本处理
function normalizeRule(raw, now) {
  const transfer = raw.kind === 'transfer';
  const kind = RULE_KINDS.includes(raw.kind) ? raw.kind : 'expense';
  const freq = FREQS.includes(raw.freq) ? raw.freq : 'daily';
  // day 一律落成整数：daily 忽略 day（统一记 0）；monthly / weekly 不合法时取该频率的默认值
  const day = freq === 'daily' ? (Number.isInteger(raw.day) ? raw.day : 0) : isValidRuleDay(freq, raw.day) ? raw.day : freq === 'monthly' ? 1 : 0;
  return {
    id: raw.id,
    kind,
    amountCents: Number.isInteger(raw.amountCents) && raw.amountCents >= 0 ? raw.amountCents : 0,
    categoryId: transfer || typeof raw.categoryId !== 'string' ? '' : raw.categoryId,
    note: typeof raw.note === 'string' ? raw.note : '',
    account: typeof raw.account === 'string' ? raw.account : '',
    toAccount: transfer && typeof raw.toAccount === 'string' ? raw.toAccount : '',
    bookId: typeof raw.bookId === 'string' && raw.bookId ? raw.bookId : DEFAULT_BOOK_ID,
    freq,
    day,
    until: isValidDate(raw.until) ? raw.until : '',
    lastApplied: isValidDate(raw.lastApplied) ? raw.lastApplied : '',
    createdAt: toIso(raw.createdAt, now),
    updatedAt: toIso(raw.updatedAt, now),
  };
}

// 校验周期规则的业务合法性；返回 null 表示合法，否则返回中文错误文案（可直接展示给用户）。
// 类型 / 频率 / day / 截止日期由本函数检查；金额、分类、账户、备注与普通记录完全一致 —— 拼成一条记录交给 validateRecord
// （转账不需要分类；分类须存在且类型匹配；账户须是合法账户，转账的转出 / 转入账户不能相同）
function validateRule(input, categories) {
  if (!isObject(input)) return '规则数据不合法';
  if (!RULE_KINDS.includes(input.kind)) return '规则类型不合法，只能是支出、收入或转账';
  if (!FREQS.includes(input.freq)) return '重复频率不合法，只能是每日、每周或每月';
  if (!isValidRuleDay(input.freq, input.day)) {
    return input.freq === 'monthly' ? '每月几号应是 1 到 28 的整数' : '星期几应是 0 到 6 的整数（周日为 0）';
  }
  if (input.until != null && input.until !== '' && !isValidDate(input.until)) return '截止日期格式不正确，应为 YYYY-MM-DD';
  const transfer = input.kind === 'transfer';
  return validateRecord({
    kind: input.kind,
    amountCents: input.amountCents,
    categoryId: transfer ? '' : input.categoryId,
    date: '2000-01-01', // 规则本身没有日期；这里只是让 validateRecord 的日期检查通过
    note: input.note ?? '',
    account: input.account ?? '',
    toAccount: transfer ? input.toAccount ?? '' : '',
  }, categories);
}

// 从本地存储恢复规则表：字段缺失 / 不是数组时为空表（旧版本的数据没有这个字段）；id 重复时先出现的优先
function normalizeRules(raw, now) {
  if (!Array.isArray(raw)) return [];
  const rules = [];
  const seen = new Set();
  for (const item of raw) {
    if (!isObject(item) || typeof item.id !== 'string' || !item.id || seen.has(item.id)) continue;
    seen.add(item.id);
    rules.push(normalizeRule(item, now));
  }
  return rules;
}

function defaultState() {
  const now = new Date().toISOString();
  return {
    records: [],
    categories: defaultCategories(),
    accounts: defaultAccounts(),
    budgets: {},
    goals: {},
    tipDays: {},
    tipPool: { month: null, balanceCents: 0 },
    tipUses: {},
    tipSettled: {},
    settings: normalizeSettings(),
    templates: [],
    rules: [],
    trash: [],
    books: normalizeBooks(null, now),
    activeBookId: DEFAULT_BOOK_ID,
  };
}

// ---------- 存储后端 ----------

// 把 localStorage 兼容对象（通常是 js/storage.js 的存储门面）包成永不抛错的读/写：读失败按“没有数据”处理，写失败静默忽略。
// 只要求对象提供 getItem / setItem（removeItem 用不到，可有可无）；未传入或对象不可用时退回纯内存 Map，所有功能照常可用。
// 注意：这里只接受传入的 storage 参数，模块内任何地方都不直接引用 window.localStorage（测试会以无参方式在 Node 里创建纯内存 store）。
function createBackend(storage) {
  const usable = isObject(storage)
    && typeof storage.getItem === 'function'
    && typeof storage.setItem === 'function';
  const memory = new Map();
  if (!usable) {
    return {
      read: (key) => (memory.has(key) ? memory.get(key) : null),
      write: (key, value) => void memory.set(key, value),
    };
  }
  return {
    read(key) {
      try {
        const value = storage.getItem(key);
        return typeof value === 'string' ? value : null;
      } catch {
        return null;
      }
    },
    write(key, value) {
      try {
        storage.setItem(key, value);
      } catch {
        // 持久化失败不影响当前会话：内存状态已经更新
      }
    },
  };
}

function loadState(backend) {
  const raw = backend.read(STORAGE_KEY);
  if (typeof raw !== 'string' || raw === '') return defaultState();
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return defaultState();
  }
  if (!isObject(parsed) || parsed.version !== DATA_VERSION || !Array.isArray(parsed.records) || !Array.isArray(parsed.categories)) {
    return defaultState();
  }
  const now = new Date().toISOString();
  const books = normalizeBooks(parsed.books, now);
  const bookIds = new Set(books.map((book) => book.id));
  const records = parsed.records
    .filter((item) => isObject(item) && typeof item.id === 'string' && item.id)
    .map((item) => normalizeRecord(item, now))
    // 记录指向的账本已不存在（数据被手工改过）时归入默认账本
    .map((record) => (bookIds.has(record.bookId) ? record : { ...record, bookId: DEFAULT_BOOK_ID }));
  const categories = parsed.categories
    .filter((item) => isObject(item) && typeof item.id === 'string' && item.id)
    .map((item, index) => normalizeCategory(item, index + 1));
  // 当前账本已不存在时回到默认账本
  const activeBookId = typeof parsed.activeBookId === 'string' && bookIds.has(parsed.activeBookId) ? parsed.activeBookId : DEFAULT_BOOK_ID;
  const rules = normalizeRules(parsed.rules, now).map((rule) => (bookIds.has(rule.bookId) ? rule : { ...rule, bookId: DEFAULT_BOOK_ID }));
  return {
    records,
    books,
    activeBookId,
    categories: categories.length ? categories : defaultCategories(),
    accounts: normalizeAccounts(parsed.accounts),
    budgets: normalizeBudgets(parsed.budgets),
    goals: normalizeGoals(parsed.goals),
    tipDays: normalizeTipDays(parsed.tipDays),
    tipPool: normalizeTipPool(parsed.tipPool),
    tipUses: normalizeTipUses(parsed.tipUses),
    tipSettled: normalizeTipSettled(parsed.tipSettled),
    settings: normalizeSettings(parsed.settings),
    templates: normalizeTemplates(parsed.templates, now),
    rules,
    trash: normalizeTrash(parsed.trash, now),
  };
}

// ---------- CSV ----------

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * 创建一个数据仓库实例（应用内应全局唯一；app.js 传入 js/storage.js 的 createAppStorage() 结果，测试里也常传 window.localStorage）。
 * @param {{getItem: Function, setItem: Function, removeItem?: Function}} [storage] localStorage 兼容对象（同步门面）；省略则为纯内存
 * @returns {{
 *   listRecords: Function, getRecord: Function, listTags: Function, addRecord: Function, updateRecord: Function, deleteRecord: Function,
 *   getCategories: Function, getCategory: Function, addCategory: Function, updateCategory: Function,
 *   setCategoryHidden: Function, deleteCategory: Function, getAccounts: Function, setAccountInitial: Function,
  *   getBudget: Function, setBudget: Function,
 *   listTemplates: Function, addTemplate: Function, deleteTemplate: Function,
 *   listRules: Function, addRule: Function, deleteRule: Function, applyDueRules: Function,
 *   listTrash: Function, restoreRecord: Function, purgeRecord: Function, emptyTrash: Function,
  *   getSettings: Function, updateSettings: Function, getCategoryBudgets: Function, setCategoryBudget: Function,
  *   exportJSON: Function, importJSON: Function,
 *   exportCSV: Function, clearAll: Function, subscribe: Function
 * }}
 */
export function createStore(storage) {
  const backend = createBackend(storage);
  const state = loadState(backend);
  const listeners = new Set();

  const findRecordIndex = (id) => state.records.findIndex((record) => record.id === id);
  const findCategoryIndex = (id) => state.categories.findIndex((category) => category.id === id);
  const findAccountIndex = (id) => state.accounts.findIndex((account) => account.id === id);
  const findTemplateIndex = (id) => state.templates.findIndex((template) => template.id === id);
  const findRuleIndex = (id) => state.rules.findIndex((rule) => rule.id === id);
  const findTrashIndex = (id) => state.trash.findIndex((entry) => entry.record.id === id);
  const findBookIndex = (id) => state.books.findIndex((book) => book.id === id);
  const bookExists = (id) => findBookIndex(id) !== -1;
  // 记录 / 规则归属的账本：给定的账本存在就用它，否则（没给、或已被删掉）用当前账本
  const resolveBookId = (id) => (bookExists(id) ? id : state.activeBookId);
  const categoryIsUsed = (id) => state.records.some((record) => record.categoryId === id);
  const categoryNames = () => new Map(state.categories.map((category) => [category.id, category.name]));

  function persist() {
    const data = { version: DATA_VERSION, records: state.records, categories: state.categories, accounts: state.accounts, budgets: state.budgets, goals: state.goals, tipDays: state.tipDays, tipPool: state.tipPool, tipUses: state.tipUses, tipSettled: state.tipSettled, settings: state.settings, templates: state.templates, rules: state.rules, trash: state.trash, books: state.books, activeBookId: state.activeBookId };
    backend.write(STORAGE_KEY, JSON.stringify(data));
  }

  // 每次成功变更：先写回存储，再通知订阅者（订阅者抛错不影响数据层，错误延后重新抛出以便在控制台可见）
  function commit(type, action) {
    persist();
    for (const listener of [...listeners]) {
      try {
        listener({ type, action });
      } catch (error) {
        queueMicrotask(() => {
          throw error;
        });
      }
    }
  }

  // ---------- 记录 ----------

  function listRecords(filter) {
    const f = isObject(filter) ? filter : {};
    const keyword = typeof f.keyword === 'string' ? f.keyword.trim().toLowerCase() : '';
    const names = categoryNames();
    const hits = state.records
      .map((record, index) => ({ record, index }))
      .filter(({ record }) => {
        if (f.year != null && Number(record.date.slice(0, 4)) !== Number(f.year)) return false;
        if (f.month != null && Number(record.date.slice(5, 7)) !== Number(f.month)) return false;
        if (f.kind != null && record.kind !== f.kind) return false;
        if (f.categoryId != null && record.categoryId !== f.categoryId) return false;
        if (f.from != null && record.date < String(f.from)) return false;
        if (f.to != null && record.date > String(f.to)) return false;
        // book: 'all' → 全部账本的记录；其余情况（含没有 book 字段）只看当前账本
        if (f.book !== 'all' && record.bookId !== state.activeBookId) return false;
        if (keyword) {
          const haystack = `${record.note} ${names.get(record.categoryId) ?? ''}`.toLowerCase();
          // 标签也算搜索目标：关键词是任意一个标签的一部分即命中（如搜“报销”找到只靠标签匹配的记录）
          const tags = Array.isArray(record.tags) ? record.tags : [];
          const hitTag = tags.some((tag) => typeof tag === 'string' && tag.toLowerCase().includes(keyword));
          if (!haystack.includes(keyword) && !hitTag) return false;
        }
        return true;
      });
    // 日期降序 → 同日按创建时间降序 → 仍相同则后加入的在前（数组下标即加入顺序）
    hits.sort((a, b) => descend(a.record.date, b.record.date)
      || descend(a.record.createdAt, b.record.createdAt)
      || b.index - a.index);
    return hits.map(({ record }) => ({ ...record }));
  }

  // 用过的标签及使用次数 [{ tag, count }]：按次数倒序，次数相同的按第一次出现的先后。
  // 统计所有账本的记录（标签是整套数据共用的词汇，不分账本）；只数还在记录表里的，回收站里的不算
  function listTags() {
    const counts = new Map();
    for (const record of state.records) {
      for (const tag of normalizeTags(record.tags)) counts.set(tag, (counts.get(tag) ?? 0) + 1);
    }
    return [...counts]
      .map(([tag, count], order) => ({ tag, count, order }))
      .sort((a, b) => descend(a.count, b.count) || a.order - b.order)
      .map(({ tag, count }) => ({ tag, count }));
  }

  function getRecord(id) {
    const index = findRecordIndex(id);
    return index === -1 ? null : { ...state.records[index] };
  }

  // 由输入构造并校验一条记录（不写入）：不合法时抛中文 Error。addRecord 与 applyDueRules 共用
  function buildRecord(input) {
    if (!isObject(input)) throw new Error('记录数据不合法');
    const record = createRecord(input);
    // 调用方显式给出 id / 时间戳（如测试造数、数据恢复）时沿用；id 与现有记录冲突视为错误
    if (input.id != null) {
      if (typeof input.id !== 'string' || !input.id) throw new Error('记录 id 不合法');
      if (findRecordIndex(input.id) !== -1) throw new Error(`已存在 id 为「${input.id}」的记录`);
      record.id = input.id;
    }
    record.createdAt = toIso(input.createdAt, record.createdAt);
    record.updatedAt = toIso(input.updatedAt, record.updatedAt);
    // 由周期规则补记的记录：记下规则的 id（普通记录不带这个字段）
    if (typeof input.ruleId === 'string' && input.ruleId) record.ruleId = input.ruleId;
    // 所属账本：调用方显式给出（且账本存在）时沿用，否则记到当前账本
    record.bookId = resolveBookId(input.bookId);
    // 标签：先规范化再校验，存进去的形状与之后读出来的一致（去空格、去空、去重）
    record.tags = normalizeTags(record.tags);
    const error = validateRecord(record, state.categories);
    if (error) throw new Error(error);
    return record;
  }

  function addRecord(input) {
    const record = buildRecord(input);
    state.records.push(record);
    commit('records', 'add');
    return { ...record };
  }

  function updateRecord(id, patch) {
    const index = findRecordIndex(id);
    if (index === -1) throw new Error(`找不到要修改的记录（id：${String(id)}）`);
    if (!isObject(patch)) throw new Error('记录数据不合法');
    const next = { ...state.records[index] };
    for (const field of RECORD_FIELDS) {
      if (patch[field] !== undefined) next[field] = patch[field];
    }
    // 转账没有分类，非转账记录没有转入账户：按新的类型整理，避免类型切换后留下旧字段
    if (next.kind === 'transfer') next.categoryId = '';
    else next.toAccount = '';
    // 标签同理：patch 里的 tags 先规范化再校验；不合法（超过 6 个或单个超过 10 个字）时抛中文 Error，原记录不变
    next.tags = normalizeTags(next.tags);
    next.updatedAt = new Date().toISOString();
    const error = validateRecord(next, state.categories);
    if (error) throw new Error(error);
    state.records[index] = next;
    commit('records', 'update');
    return { ...next };
  }

  function deleteRecord(id) {
    const index = findRecordIndex(id);
    if (index === -1) return false;
    // 软删除：记录移进回收站（保留 30 天，期间可恢复）。同一 id 不在回收站里出现两次
    //（例如删除后通过导入又出现了同 id 的记录，再次删除时用新条目替换旧的）
    const [record] = state.records.splice(index, 1);
    const stale = findTrashIndex(id);
    if (stale !== -1) state.trash.splice(stale, 1);
    state.trash.push({ record, deletedAt: new Date().toISOString() });
    commit('records', 'delete');
    return true;
  }

  // ---------- 回收站 ----------

  // 回收站列表：按删除时间倒序（同一时刻删除的，后删的在前），返回 [{ record, deletedAt }] 的浅拷贝
  function listTrash() {
    return state.trash
      .map((entry, index) => ({ entry, index }))
      .sort((a, b) => descend(a.entry.deletedAt, b.entry.deletedAt) || b.index - a.index)
      .map(({ entry }) => ({ record: { ...entry.record }, deletedAt: entry.deletedAt }));
  }

  // 从回收站恢复：记录放回 records，并从回收站移除。
  // id 冲突（例如导入带来了同 id 的记录）或记录已不合法（例如引用的分类被彻底删掉）时抛中文错误，回收站保持不变
  function restoreRecord(id) {
    const index = findTrashIndex(id);
    if (index === -1) throw new Error('回收站里没有这条记录');
    const { record } = state.trash[index];
    if (findRecordIndex(id) !== -1) throw new Error('已有一条 id 相同的记录，无法恢复');
    const error = validateRecord(record, state.categories);
    if (error) throw new Error(`这条记录无法恢复：${error}`);
    // 记录回到它原来所在的账本；那个账本已经被删掉时回到默认账本
    const restored = { ...record, bookId: bookExists(record.bookId) ? record.bookId : DEFAULT_BOOK_ID };
    state.records.push(restored);
    state.trash.splice(index, 1);
    commit('records', 'restore');
    return { ...restored };
  }

  // 彻底删除回收站里的一条；返回是否真的删了
  function purgeRecord(id) {
    const index = findTrashIndex(id);
    if (index === -1) return false;
    state.trash.splice(index, 1);
    commit('trash', 'purge');
    return true;
  }

  // 清空回收站，返回清掉的条数（回收站本来就空时不写存储、不通知）
  function emptyTrash() {
    const count = state.trash.length;
    if (!count) return 0;
    state.trash = [];
    commit('trash', 'empty');
    return count;
  }

  // ---------- 分类 ----------

  function getCategories() {
    return state.categories
      .map((category, index) => ({ category, index }))
      .sort((a, b) => a.category.order - b.category.order || a.index - b.index)
      .map(({ category }) => ({ ...category }));
  }

  function getCategory(id) {
    const index = findCategoryIndex(id);
    return index === -1 ? null : { ...state.categories[index] };
  }

  function assertNameFree(name, kind, exceptId) {
    const duplicated = state.categories.some((category) => category.id !== exceptId && category.kind === kind && category.name === name);
    if (duplicated) throw new Error(`${kind === 'income' ? '收入' : '支出'}类型下已存在同名分类「${name}」`);
  }

  function addCategory(input) {
    const error = validateCategory(input);
    if (error) throw new Error(error);
    const name = input.name.trim();
    assertNameFree(name, input.kind, null);
    let id = makeCategoryId(state.categories);
    while (findCategoryIndex(id) !== -1) id = `c-${Number(id.slice(2)) + 1}`;
    const lastOrder = Math.max(0, ...state.categories.map((category) => category.order));
    const category = { id, name, icon: input.icon.trim(), kind: input.kind, color: input.color, builtin: false, hidden: false, order: lastOrder + 1 };
    state.categories.push(category);
    commit('categories', 'add');
    return { ...category };
  }

  function updateCategory(id, patch) {
    const index = findCategoryIndex(id);
    if (index === -1) throw new Error(`找不到要修改的分类（id：${String(id)}）`);
    if (!isObject(patch)) throw new Error('分类数据不合法');
    const current = state.categories[index];
    const next = { ...current };
    for (const field of CATEGORY_FIELDS) {
      if (patch[field] !== undefined) next[field] = patch[field];
    }
    if (patch.hidden !== undefined) next.hidden = Boolean(patch.hidden);
    next.name = typeof next.name === 'string' ? next.name.trim() : next.name;
    next.icon = typeof next.icon === 'string' ? next.icon.trim() : next.icon;
    if (next.kind !== current.kind && categoryIsUsed(id)) throw new Error('该分类已被记录使用，不能修改类型');
    const error = validateCategory(next);
    if (error) throw new Error(error);
    assertNameFree(next.name, next.kind, id);
    state.categories[index] = next;
    commit('categories', 'update');
    return { ...next };
  }

  function setCategoryHidden(id, hidden) {
    return updateCategory(id, { hidden: Boolean(hidden) });
  }

  function deleteCategory(id) {
    const index = findCategoryIndex(id);
    if (index === -1) return false;
    if (state.categories[index].builtin || categoryIsUsed(id)) return false;
    state.categories.splice(index, 1);
    // 分类删掉后，它的分类预算一并清掉
    if (hasOwn(state.settings.categoryBudgets, id)) {
      const budgets = { ...state.settings.categoryBudgets };
      delete budgets[id];
      state.settings = { ...state.settings, categoryBudgets: budgets };
    }
    commit('categories', 'delete');
    return true;
  }

  // ---------- 账户 ----------

  // 账户表（深拷贝）：按 order 升序，order 相同的按存储顺序
  function getAccounts() {
    return state.accounts
      .map((account, index) => ({ account, index }))
      .sort((a, b) => a.account.order - b.account.order || a.index - b.index)
      .map(({ account }) => ({ ...account }));
  }

  // 设置某账户的初始余额（分）；账户不存在、金额不是不小于 0 的整数时抛中文 Error
  function setAccountInitial(id, cents) {
    const index = findAccountIndex(id);
    if (index === -1) throw new Error(`找不到账户「${String(id)}」`);
    if (!Number.isInteger(cents) || cents < 0) throw new Error('初始余额必须是不小于 0 的整数（单位：分）');
    const next = { ...state.accounts[index], initialCents: cents };
    state.accounts[index] = next;
    commit('accounts', 'update');
    return { ...next };
  }

  // ---------- 账本 ----------

  // 账本列表（浅拷贝）：按创建时间升序，创建时间相同的按存储顺序（先建的排前面）
  function listBooks() {
    return state.books
      .map((book, index) => ({ book, index }))
      .sort((a, b) => ascend(a.book.createdAt, b.book.createdAt) || a.index - b.index)
      .map(({ book }) => ({ ...book }));
  }

  function getBook(id) {
    const index = findBookIndex(id);
    return index === -1 ? null : { ...state.books[index] };
  }

  function getActiveBookId() {
    return state.activeBookId;
  }

  // 这个名称是否已被别的账本占用（比较去掉首尾空白后的名称）
  function bookNameTaken(name, exceptId) {
    const text = name.trim();
    return state.books.some((book) => book.id !== exceptId && book.name === text);
  }

  // 新账本的 id：b-1、b-2 …（现有最大序号 + 1，删除后不复用旧序号）
  function nextBookId() {
    let max = 0;
    for (const book of state.books) {
      const match = /^b-(\d+)$/.exec(book.id);
      if (match) max = Math.max(max, Number(match[1]));
    }
    return `b-${max + 1}`;
  }

  // 新建账本：name 为 1～12 个字，且不能与现有账本重名，否则抛中文 Error。
  // 调用方显式给出 id / 时间戳（测试造数、数据恢复）时沿用；id 与现有账本冲突视为错误
  function addBook(input) {
    if (!isObject(input)) throw new Error('账本数据不合法');
    const error = validateBookName(input.name) || (bookNameTaken(input.name) ? `已有名为「${input.name.trim()}」的账本` : null);
    if (error) throw new Error(error);
    const book = normalizeBook({ ...input, name: input.name.trim() }, new Date().toISOString());
    if (input.id != null) {
      if (typeof input.id !== 'string' || !input.id) throw new Error('账本 id 不合法');
      if (findBookIndex(input.id) !== -1) throw new Error(`已存在 id 为「${input.id}」的账本`);
    } else {
      book.id = nextBookId();
    }
    state.books.push(book);
    commit('books', 'add');
    return { ...book };
  }

  // 修改账本名称：规则同 addBook（1～12 个字，不能与别的账本重名）；id 不存在时抛中文 Error
  function renameBook(id, name) {
    const index = findBookIndex(id);
    if (index === -1) throw new Error(`找不到要修改的账本（id：${String(id)}）`);
    const error = validateBookName(name) || (bookNameTaken(name, id) ? `已有名为「${name.trim()}」的账本` : null);
    if (error) throw new Error(error);
    state.books[index] = { ...state.books[index], name: name.trim(), updatedAt: new Date().toISOString() };
    commit('books', 'rename');
    return { ...state.books[index] };
  }

  // 删除账本；id 不存在时返回 false（不抛错）。默认账本、还有记录的账本不能删（抛中文 Error）：先把里面的记录删掉
  // 回收站里属于这个账本的记录不动（之后恢复时归入默认账本）；指向这个账本的周期规则改归默认账本
  function deleteBook(id) {
    const index = findBookIndex(id);
    if (index === -1) return false;
    if (id === DEFAULT_BOOK_ID) throw new Error('默认账本不能删除');
    const count = state.records.filter((record) => record.bookId === id).length;
    if (count) throw new Error(`账本「${state.books[index].name}」里还有 ${count} 笔记录，请先删除这些记录`);
    for (const rule of state.rules) {
      if (rule.bookId === id) rule.bookId = DEFAULT_BOOK_ID;
    }
    state.books.splice(index, 1);
    commit('books', 'delete');
    return true;
  }

  // 切换当前账本；id 不存在时抛中文 Error。之后新记的记录都归这个账本，列表 / 统计也只看它。
  // 切到当前账本时不写存储、不通知
  function setActiveBook(id) {
    if (!bookExists(id)) throw new Error('找不到这个账本');
    if (id === state.activeBookId) return state.activeBookId;
    state.activeBookId = id;
    commit('books', 'switch');
    return state.activeBookId;
  }

  // ---------- 预算 / 设置 ----------

  function getBudget(month) {
    return typeof month === 'string' && hasOwn(state.budgets, month) ? state.budgets[month] : 0;
  }

  function setBudget(month, cents) {
    if (typeof month !== 'string' || !MONTH_RE.test(month)) throw new Error('月份格式不正确，应为 YYYY-MM');
    if (!Number.isInteger(cents) || cents < 0) throw new Error('预算金额必须是不小于 0 的整数（单位：分）');
    state.budgets[month] = cents;
    // 清空预算时同时清掉该月储蓄目标；降低非零预算不自动截断已有目标
    if (cents === 0) delete state.goals[month];
    commit('budgets', 'set');
    return cents;
  }

  // ---------- 月储蓄目标（goals：{ 'YYYY-MM': 分 }，T-251）----------

  function getMonthGoal(month) {
    if (typeof month !== 'string' || !MONTH_RE.test(month)) throw new Error('月份格式不正确，应为 YYYY-MM');
    return hasOwn(state.goals, month) ? state.goals[month] : 0;
  }

  // 设置 / 清除某月的储蓄目标：必须先有正数预算，目标不得超过该月预算；0 表示清除目标
  function setMonthGoal(month, cents) {
    if (typeof month !== 'string' || !MONTH_RE.test(month)) throw new Error('月份格式不正确，应为 YYYY-MM');
    if (!Number.isInteger(cents) || cents < 0) throw new Error('储蓄目标金额必须是不小于 0 的整数（单位：分）');
    const budget = getBudget(month);
    if (!(budget > 0)) throw new Error('请先设置本月预算，再设置储蓄目标');
    if (cents > budget) throw new Error('储蓄目标不能超过月预算');
    if (cents === 0) delete state.goals[month];
    else state.goals[month] = cents;
    commit('goals', 'set');
    return cents;
  }

  // ---------- 每日提示设置（settings.tips）与今日快照（tipDays：{ 'YYYY-MM-DD': 快照 }，T-251）----------

  function getTipSettings() {
    return normalizeTips(state.settings.tips);
  }

  // 部分更新提示设置；全部校验通过后才写入，失败不改动已有值
  function setTipSettings(patch) {
    if (!isObject(patch)) throw new Error('提示设置不合法，应为对象');
    const next = getTipSettings();
    for (const key of ['enabled', 'weather', 'notify', 'savePool']) {
      if (!hasOwn(patch, key)) continue;
      if (typeof patch[key] !== 'boolean') throw new Error('提示设置里的开关必须是布尔值');
      next[key] = patch[key];
    }
    if (hasOwn(patch, 'notifyTime')) {
      if (typeof patch.notifyTime !== 'string' || !TIME_RE.test(patch.notifyTime)) throw new Error('提示时间格式不正确，应为 HH:MM');
      next.notifyTime = patch.notifyTime;
    }
    if (hasOwn(patch, 'poolCapCents')) {
      if (patch.poolCapCents !== null && !(Number.isInteger(patch.poolCapCents) && patch.poolCapCents >= 0)) {
        throw new Error('提示上限必须是不小于 0 的整数（单位：分）或 null');
      }
      next.poolCapCents = patch.poolCapCents;
    }
    state.settings = { ...state.settings, tips: next };
    commit('settings', 'tips');
    return { ...next };
  }

  function getTipDay(date) {
    if (!isValidDate(date)) throw new Error('日期格式不正确，应为 YYYY-MM-DD');
    const snapshot = state.tipDays[date];
    return snapshot ? { ...snapshot } : null;
  }

  // 保存某天的今日提示快照（同一天覆盖）；日期按 'YYYY-MM-DD' 严格校验
  function setTipDay(date, snapshot) {
    if (!isValidDate(date)) throw new Error('日期格式不正确，应为 YYYY-MM-DD');
    if (!isObject(snapshot)) throw new Error('今日提示快照不合法，应为对象');
    state.tipDays[date] = { ...snapshot, date };
    commit('tipDays', 'set');
    return getTipDay(date);
  }

  // ---------- 弹性额度池（T-252）----------

  // 与首页月预算的 spent 同口径：当前账本、kind=expense、整数金额
  const expenseCentsOnDate = (date) => state.records.reduce(
    (sum, record) => (record.bookId === state.activeBookId && record.kind === 'expense' && record.date === date && Number.isInteger(record.amountCents) ? sum + record.amountCents : sum),
    0,
  );
  const expenseCentsInMonth = (month) => state.records.reduce(
    (sum, record) => (record.bookId === state.activeBookId && record.kind === 'expense' && typeof record.date === 'string' && record.date.slice(0, 7) === month && Number.isInteger(record.amountCents) ? sum + record.amountCents : sum),
    0,
  );

  function getTipPool() {
    return { month: state.tipPool.month, balanceCents: state.tipPool.balanceCents };
  }

  function getTipUse(date) {
    const cents = state.tipUses[date];
    return Number.isInteger(cents) && cents > 0 ? cents : 0;
  }

  // 预留当天可多花的额度：不立即扣余额；0 表示清除。校验先于写入，失败不改动任何状态
  async function reserveTipUse(date, cents) {
    if (!isValidDate(date)) throw new Error('日期格式不正确，应为 YYYY-MM-DD');
    if (!Number.isInteger(cents) || cents < 0) throw new Error('预留金额必须是不小于 0 的整数（单位：分）');
    const month = date.slice(0, 7);
    if (state.tipPool.month !== month) throw new Error('只有当前月的快照日才能预留弹性额度');
    const snapshot = state.tipDays[date];
    if (!snapshot) throw new Error('这一天还没有今日提示快照，请先打开首页揭晓');
    if (state.tipSettled[date]) throw new Error('这一天已经结算，不能再预留弹性额度');
    if (cents === 0) {
      delete state.tipUses[date];
      commit('tipPool', 'reserve');
      return 0;
    }
    const capCents = Number.isInteger(snapshot.capCents) ? snapshot.capCents : Infinity;
    const tipCents = Number.isInteger(snapshot.tipCents) ? snapshot.tipCents : 0;
    const monthLeft = Math.max(0, capCents - expenseCentsInMonth(month) - tipCents);
    const limit = Math.min(state.tipPool.balanceCents, monthLeft);
    if (cents > limit) throw new Error(`预留金额超出可用额度（最多 ${formatAmount(limit)} 元）`);
    state.tipUses[date] = cents;
    commit('tipPool', 'reserve');
    return cents;
  }

  // 月结：按日期升序结算当月所有 < today 且未结算的快照日。
  // 上一月未结算的快照直接丢弃（标记已结算）；跨月时余额清零、旧月预留清空。
  async function settleTipPool(today) {
    if (!isValidDate(today)) throw new Error('日期格式不正确，应为 YYYY-MM-DD');
    const month = today.slice(0, 7);
    let changed = false;
    if (state.tipPool.month !== month) {
      state.tipPool = { month, balanceCents: 0 };
      state.tipUses = {};
      for (const date of Object.keys(state.tipDays)) {
        if (date.slice(0, 7) < month) state.tipSettled[date] = true;
      }
      changed = true;
    }
    const dates = Object.keys(state.tipDays)
      .filter((date) => date.slice(0, 7) === month && date < today && !state.tipSettled[date])
      .sort();
    const tips = getTipSettings();
    for (const date of dates) {
      const snapshot = state.tipDays[date];
      const T = Number.isInteger(snapshot.tipCents) ? snapshot.tipCents : 0;
      const E = Number.isInteger(snapshot.extraCents) ? snapshot.extraCents : 0;
      const D = expenseCentsOnDate(date);
      const used = Math.min(getTipUse(date), Math.max(0, D - T));
      let balance = Math.max(0, state.tipPool.balanceCents - used);
      const saved = snapshot.percent > 0 ? Math.min(E, Math.max(0, T - D)) : 0;
      if (tips.savePool && saved > 0) {
        if (tips.poolCapCents === null) balance += saved;
        else if (balance < tips.poolCapCents) balance = Math.min(tips.poolCapCents, balance + saved);
      }
      state.tipPool.balanceCents = balance;
      state.tipSettled[date] = true;
      delete state.tipUses[date];
      changed = true;
    }
    if (changed) commit('tipPool', 'settle');
    return getTipPool();
  }

  // ---------- 模板 ----------

  // 模板列表（浅拷贝）：按创建时间升序，创建时间相同的按存储顺序（先存的排前面）
  function listTemplates() {
    return state.templates
      .map((template, index) => ({ template, index }))
      .sort((a, b) => ascend(a.template.createdAt, b.template.createdAt) || a.index - b.index)
      .map(({ template }) => ({ ...template }));
  }

  // 新模板的 id：t-1、t-2 …（现有最大序号 + 1，删除后不复用旧序号）
  function nextTemplateId() {
    let max = 0;
    for (const template of state.templates) {
      const match = /^t-(\d+)$/.exec(template.id);
      if (match) max = Math.max(max, Number(match[1]));
    }
    return `t-${max + 1}`;
  }

  // 新增模板：name 去首尾空格后 1~12 个字；kind 只能是 expense / income；amountCents 不填或为不小于 0 的整数（分）。
  // 不合法时抛中文 Error。调用方显式给出 id / 时间戳（测试造数、数据恢复）时沿用；id 与现有模板冲突视为错误
  function addTemplate(input) {
    if (!isObject(input)) throw new Error('模板数据不合法');
    const error = validateTemplate(input);
    if (error) throw new Error(error);
    const now = new Date().toISOString();
    const template = normalizeTemplate({ ...input, name: input.name.trim(), amountCents: input.amountCents ?? 0 }, now);
    if (input.id != null) {
      if (typeof input.id !== 'string' || !input.id) throw new Error('模板 id 不合法');
      if (findTemplateIndex(input.id) !== -1) throw new Error(`已存在 id 为「${input.id}」的模板`);
    } else {
      template.id = nextTemplateId();
    }
    state.templates.push(template);
    commit('templates', 'add');
    return { ...template };
  }

  // 删除模板；id 不存在时返回 false（不抛错）
  function deleteTemplate(id) {
    const index = findTemplateIndex(id);
    if (index === -1) return false;
    state.templates.splice(index, 1);
    commit('templates', 'delete');
    return true;
  }

  // ---------- 周期规则 ----------

  // 规则列表（浅拷贝）：按创建时间升序，创建时间相同的按存储顺序（先存的排前面）
  function listRules() {
    return state.rules
      .map((rule, index) => ({ rule, index }))
      .sort((a, b) => ascend(a.rule.createdAt, b.rule.createdAt) || a.index - b.index)
      .map(({ rule }) => ({ ...rule }));
  }

  // 新规则的 id：r-1、r-2 …（现有最大序号 + 1，删除后不复用旧序号）
  function nextRuleId() {
    let max = 0;
    for (const rule of state.rules) {
      const match = /^r-(\d+)$/.exec(rule.id);
      if (match) max = Math.max(max, Number(match[1]));
    }
    return `r-${max + 1}`;
  }

  // 新增周期规则：kind 只能是 expense / income / transfer；amountCents 为大于 0 的整数（分）；expense / income 必须带存在且类型匹配的
  // categoryId（transfer 可空）；account 必须是合法账户（transfer 还需要与之不同的 toAccount）；freq 为 daily / weekly / monthly；
  // day：monthly 为 1～28、weekly 为 0～6、daily 忽略；until 为 'YYYY-MM-DD' 或 ''。不合法时抛中文 Error。
  // 调用方显式给出 id / 时间戳 / lastApplied（测试造数、数据恢复）时沿用；id 与现有规则冲突视为错误
  function addRule(input) {
    if (!isObject(input)) throw new Error('规则数据不合法');
    const error = validateRule(input, state.categories);
    if (error) throw new Error(error);
    const now = new Date().toISOString();
    // 规则所在的账本：调用方指定（且账本存在）时沿用，否则用当前账本
    const rule = normalizeRule({ ...input, day: input.freq === 'daily' ? 0 : input.day, until: input.until ?? '', bookId: input.bookId ?? state.activeBookId }, now);
    rule.bookId = resolveBookId(rule.bookId);
    if (input.id != null) {
      if (typeof input.id !== 'string' || !input.id) throw new Error('规则 id 不合法');
      if (findRuleIndex(input.id) !== -1) throw new Error(`已存在 id 为「${input.id}」的规则`);
    } else {
      rule.id = nextRuleId();
    }
    state.rules.push(rule);
    commit('rules', 'add');
    return { ...rule };
  }

  // 删除周期规则；id 不存在时返回 false（不抛错）。已经由它生成的记录是独立的普通记录（只带着 ruleId），不受影响
  function deleteRule(id) {
    const index = findRuleIndex(id);
    if (index === -1) return false;
    state.rules.splice(index, 1);
    commit('rules', 'delete');
    return true;
  }

  // 把所有规则的到期日期补记成普通记录，返回本次新建的记录条数。
  // 幂等：每条规则只处理“还没补记过”的日期段 —— 起点 max(lastApplied + 1 天, 规则创建时所在周期的起点)，
  // 终点 min(今天, until)；处理完把 lastApplied 记为今天。于是同一天无论调用多少次都只有第一次会生成记录，
  // 隔了几天再打开时会补齐中间漏掉的日期，until 之后不再生成。
  // “首次从创建时所在周期的起点开始”的含义：新加的“每月 1 日 · 房租”会补记本月 1 日那一笔，但不会一路补到规则出现之前。
  // now 可注入（默认当前时间）：“今天”取它在设备本地时区的日历日期，新建记录的 createdAt / updatedAt 取它的时间戳。
    // 规则引用的分类 / 账户已不存在时这条规则无法生成记录：跳过它（不抛错、lastApplied 不变），其余规则照常处理
    function applyDueRules(now = new Date()) {
    const at = now instanceof Date ? now : new Date(now);
    if (Number.isNaN(at.getTime())) throw new Error('时间不合法');
    const today = localDateISO(at);
    const stamp = at.toISOString();
    // 回收站只保留 TRASH_KEEP_DAYS 天：删除时间早于“now − 30 天”的条目顺手彻底清掉。
    // 放在规则处理之前，所以即使没有到期规则、规则 lastApplied 没变，过期条目也会被清理并写回
    const trashCutoff = new Date(at.getTime() - TRASH_KEEP_DAYS * 86400000).toISOString();
    let purged = false;
    if (state.trash.some((entry) => entry.deletedAt < trashCutoff)) {
      state.trash = state.trash.filter((entry) => entry.deletedAt >= trashCutoff);
      purged = true;
    }
    let created = 0;
    let touched = false;
    for (const rule of state.rules) {
      const first = periodStart(rule.freq, localDateISO(new Date(rule.createdAt)));
      const from = rule.lastApplied && shiftDate(rule.lastApplied, 1) > first ? shiftDate(rule.lastApplied, 1) : first;
      const to = rule.until && rule.until < today ? rule.until : today;
      const dates = from <= to ? dueDates(rule.freq, rule.day, from, to) : [];
      if (dates.length) {
        // 补记的记录归规则所在的账本
        const fields = { kind: rule.kind, amountCents: rule.amountCents, categoryId: rule.categoryId, note: rule.note, account: rule.account, toAccount: rule.toAccount, bookId: rule.bookId, ruleId: rule.id, createdAt: stamp, updatedAt: stamp };
        try {
          for (const date of dates) {
            state.records.push(buildRecord({ ...fields, date }));
            created += 1;
          }
        } catch {
          continue;
        }
      }
      if (rule.lastApplied !== today) {
        rule.lastApplied = today;
        touched = true;
      }
    }
    // 同时改了 records 与回收站时按 all 通知；只动了回收站按 trash 通知
    if (created || (touched && purged)) commit('all', 'apply');
    else if (touched) commit('rules', 'apply');
    else if (purged) commit('trash', 'purge');
    return created;
  }

  function getSettings() {
    const out = { ...state.settings };
    if (isObject(out.tips)) out.tips = { ...out.tips };
    return out;
  }

  function updateSettings(patch) {
    if (!isObject(patch)) throw new Error('设置数据不合法');
    if (patch.theme !== undefined && !THEMES.includes(patch.theme)) throw new Error('主题取值不合法，只能是 auto、light 或 dark');
    if (patch.currency !== undefined && !isCurrencySymbol(patch.currency)) throw new Error('货币符号不合法，必须是单个非空白字符');
    for (const field of ['currency', 'theme']) {
      if (patch[field] !== undefined) state.settings[field] = patch[field];
    }
    commit('settings', 'update');
    return getSettings();
  }

  // ---------- 应用锁（settings.lock：{ salt, hash, length }，不存明文）----------

  // 当前锁的信息（副本）；没有锁时为 null。返回值里只有盐、摘要与位数，没有明文 PIN
  function getLock() {
    const lock = state.settings.lock;
    return lock ? { salt: lock.salt, hash: lock.hash, length: lock.length } : null;
  }

  /**
   * 设置 / 重置应用锁：生成随机盐，只保存 SHA-256(salt + PIN)。
   * @param {string} pin 4～8 位数字
   * @returns {Promise<{ salt: string, hash: string, length: number }}> 保存后的锁（不含明文）
   */
  async function setLock(pin) {
    if (typeof pin !== 'string' || !PIN_RE.test(pin)) throw new Error('PIN 应为 4～8 位数字');
    const salt = randomHex(8);
    const hash = await sha256Hex(salt + pin);
    state.settings = { ...state.settings, lock: { salt, hash, length: pin.length } };
    commit('settings', 'lock');
    return getLock();
  }

  /**
   * 校验 PIN：重新计算摘要并与保存的比对。
   * @param {string} pin
   * @returns {Promise<boolean>} 正确 → true
   */
  async function verifyPin(pin) {
    const lock = state.settings.lock;
    if (!lock || typeof pin !== 'string' || !PIN_RE.test(pin) || pin.length !== lock.length) return false;
    const hash = await sha256Hex(lock.salt + pin);
    return sameHex(hash, lock.hash);
  }

  // 关闭应用锁：从设置里删掉 lock 键；返回是否真的删了
  function clearLock() {
    if (!state.settings.lock) return false;
    state.settings = { ...state.settings };
    delete state.settings.lock;
    commit('settings', 'lock');
    return true;
  }

  // ---------- 每日提醒（settings.reminder：{ enabled, time }）----------

  // 当前提醒设置（副本）
  function getReminder() {
    return normalizeReminder(state.settings.reminder);
  }

  /**
   * 修改提醒设置：patch 里有什么就改什么（enabled 布尔、time 'HH:MM'）。
   * @param {{ enabled?: boolean, time?: string }} patch
   * @returns {{ enabled: boolean, time: string }} 修改后的提醒设置
   */
  function setReminder(patch) {
    if (!isObject(patch)) throw new Error('提醒设置不合法');
    if (patch.time !== undefined && (typeof patch.time !== 'string' || !TIME_RE.test(patch.time))) throw new Error('提醒时间格式应为 HH:MM');
    const next = normalizeReminder({ ...getReminder(), ...patch });
    state.settings = { ...state.settings, reminder: next };
    commit('settings', 'reminder');
    return { ...next };
  }

  // ---------- 分类预算（settings.categoryBudgets：{ 分类 id: 每月预算（分） }）----------

  // 分类预算表（浅拷贝）：{ 分类 id: 预算（分） }，只含设了预算（正整数）的分类
  function getCategoryBudgets() {
    return { ...(state.settings.categoryBudgets || {}) };
  }

  /**
   * 设置 / 取消某分类的每月预算。
   * @param {string} categoryId 分类 id
   * @param {number|null|undefined|string} cents 每月预算（分，正整数）；为 0 / 空表示取消该分类的预算
   * @returns {boolean} 是否改变了预算表
   */
  function setCategoryBudget(categoryId, cents) {
    if (typeof categoryId !== 'string' || !categoryId) throw new Error('分类不合法，应为分类 id');
    const current = state.settings.categoryBudgets || {};
    const remove = cents === undefined || cents === null || cents === '' || cents === 0;
    if (!remove && !(Number.isInteger(cents) && cents > 0)) throw new Error('预算金额必须是大于 0 的整数（单位：分）');
    if (remove ? !hasOwn(current, categoryId) : current[categoryId] === cents) return false;
    const budgets = { ...current };
    if (remove) delete budgets[categoryId];
    else budgets[categoryId] = cents;
    state.settings = { ...state.settings, categoryBudgets: budgets };
    commit('settings', 'categoryBudget');
    return true;
  }

  // ---------- 导入 / 导出 ----------

    function exportJSON() {
      const data = {
        app: 'qingji',
        version: DATA_VERSION,
        exportedAt: new Date().toISOString(),
        // 备份含全部账本与全部账本的记录（listRecords 默认只看当前账本）
        books: listBooks(),
        activeBookId: state.activeBookId,
        records: listRecords({ book: 'all' }),
        categories: getCategories(),
        accounts: getAccounts(),
        budgets: { ...state.budgets },
        goals: { ...state.goals },
        tipDays: { ...state.tipDays },
        tipPool: { ...state.tipPool },
        tipUses: { ...state.tipUses },
        tipSettled: { ...state.tipSettled },
        settings: getSettings(),
        templates: listTemplates(),
        rules: listRules(),
      };
      return JSON.stringify(data);
    }

  function exportCSV() {
    const names = categoryNames();
    const lines = [CSV_HEADER];
    // 与 JSON 备份一致：导出全部账本的记录（CSV 里没有账本一列）；最后一列是标签，多个用「;」连接，没有标签为空
    for (const record of listRecords({ book: 'all' })) {
      const tags = Array.isArray(record.tags) ? record.tags : [];
      const cells = [record.id, record.kind, formatAmount(record.amountCents), record.date, names.get(record.categoryId) ?? record.categoryId, record.account, record.note, record.createdAt, tags.join(';')];
      lines.push(cells.map(csvCell).join(','));
    }
    return lines.join('\n');
  }

  // 校验并整理导入文件里的分类；任何问题都抛中文 Error
  function parseFileCategories(raw) {
    if (raw == null) return [];
    if (!Array.isArray(raw)) throw new Error('导入失败：文件里的分类数据不合法');
    const seen = new Set();
    return raw.map((item, index) => {
      if (!isObject(item) || typeof item.id !== 'string' || !item.id) throw new Error('导入失败：文件里的分类数据不合法');
      if (seen.has(item.id)) throw new Error(`导入失败：分类 id「${item.id}」重复`);
      const error = validateCategory(item);
      if (error) throw new Error(`导入失败：分类「${typeof item.name === 'string' ? item.name : item.id}」不合法（${error}）`);
      seen.add(item.id);
      return normalizeCategory(item, index + 1);
    });
  }

  // 校验并整理导入文件里的账本；文件里没有 books 字段（旧版备份）时返回 []（由调用方补默认账本）；任何问题都抛中文 Error
  function parseFileBooks(raw, now) {
    if (raw == null) return [];
    if (!Array.isArray(raw)) throw new Error('导入失败：文件里的账本数据不合法');
    const seen = new Set();
    const names = new Set();
    return raw.map((item) => {
      if (!isObject(item) || typeof item.id !== 'string' || !item.id) throw new Error('导入失败：文件里的账本数据不合法');
      if (seen.has(item.id)) throw new Error(`导入失败：账本 id「${item.id}」重复`);
      const error = validateBookName(item.name);
      if (error) throw new Error(`导入失败：账本「${typeof item.name === 'string' && item.name ? item.name : item.id}」不合法（${error}）`);
      const name = item.name.trim();
      if (names.has(name)) throw new Error(`导入失败：账本名称「${name}」重复`);
      seen.add(item.id);
      names.add(name);
      return normalizeBook({ ...item, name }, now);
    });
  }

  // 校验并整理导入文件里的记录；categories 为记录可以引用的全部分类，bookIds 为记录可以归属的全部账本
  //（都不在其中时归入默认账本，例如手工改过的文件）
  function parseFileRecords(raw, categories, now, bookIds) {
    const seen = new Set();
    return raw.map((item) => {
      if (!isObject(item) || typeof item.id !== 'string' || !item.id) throw new Error('导入失败：文件里的记录数据不合法');
      if (seen.has(item.id)) throw new Error(`导入失败：记录 id「${item.id}」重复`);
      const record = normalizeRecord(item, now);
      if (!bookIds.has(record.bookId)) record.bookId = DEFAULT_BOOK_ID;
      const error = validateRecord(record, categories);
      if (error) throw new Error(`导入失败：记录不合法（${error}）`);
      seen.add(item.id);
      return record;
    });
  }

  // 校验并整理导入文件里的账户；文件里没有 accounts 字段时返回 []（由调用方决定沿用什么）；任何问题都抛中文 Error
  function parseFileAccounts(raw) {
    if (raw == null) return [];
    if (!Array.isArray(raw)) throw new Error('导入失败：文件里的账户数据不合法');
    const seen = new Set();
    return raw.map((item, index) => {
      if (!isObject(item) || typeof item.id !== 'string' || !item.id) throw new Error('导入失败：文件里的账户数据不合法');
      if (seen.has(item.id)) throw new Error(`导入失败：账户 id「${item.id}」重复`);
      if (item.initialCents !== undefined && !(Number.isInteger(item.initialCents) && item.initialCents >= 0)) {
        throw new Error(`导入失败：账户「${typeof item.name === 'string' && item.name ? item.name : item.id}」的初始余额不合法（应为不小于 0 的整数，单位：分）`);
      }
      seen.add(item.id);
      return normalizeAccount(item, index + 1);
    });
  }

  // 校验并整理导入文件里的模板；文件里没有 templates 字段（旧版备份）时返回 null，由调用方决定沿用还是清空；任何问题都抛中文 Error
  function parseFileTemplates(raw, now) {
    if (raw == null) return null;
    if (!Array.isArray(raw)) throw new Error('导入失败：文件里的模板数据不合法');
    const seen = new Set();
    return raw.map((item) => {
      if (!isObject(item) || typeof item.id !== 'string' || !item.id) throw new Error('导入失败：文件里的模板数据不合法');
      if (seen.has(item.id)) throw new Error(`导入失败：模板 id「${item.id}」重复`);
      const error = validateTemplate(item);
      if (error) throw new Error(`导入失败：模板「${typeof item.name === 'string' && item.name ? item.name : item.id}」不合法（${error}）`);
      seen.add(item.id);
      return normalizeTemplate({ ...item, name: item.name.trim(), amountCents: item.amountCents ?? 0 }, now);
    });
  }

  // 校验并整理导入文件里的规则（categories 为规则可以引用的全部分类）；文件里没有 rules 字段（旧版备份）时返回 null，
  // 由调用方决定沿用还是清空；任何问题都抛中文 Error
  function parseFileRules(raw, categories, now) {
    if (raw == null) return null;
    if (!Array.isArray(raw)) throw new Error('导入失败：文件里的规则数据不合法');
    const seen = new Set();
    return raw.map((item) => {
      if (!isObject(item) || typeof item.id !== 'string' || !item.id) throw new Error('导入失败：文件里的规则数据不合法');
      if (seen.has(item.id)) throw new Error(`导入失败：规则 id「${item.id}」重复`);
      const error = validateRule(item, categories);
      if (error) throw new Error(`导入失败：周期规则不合法（${error}）`);
      seen.add(item.id);
      return normalizeRule({ ...item, day: item.freq === 'daily' ? 0 : item.day }, now);
    });
  }

  // 先完整校验文件，再一次性套用：文件有任何问题都会抛错且不改动现有数据
  function importJSON(text, mode = 'merge') {
    if (mode !== 'merge' && mode !== 'replace') throw new Error('导入模式不合法，只能是 merge 或 replace');
    let data;
    try {
      data = JSON.parse(text);
    } catch {
      throw new Error('导入失败：文件不是有效的 JSON');
    }
    if (!isObject(data) || data.app !== 'qingji' || data.version !== DATA_VERSION || !Array.isArray(data.records)) {
      throw new Error('导入失败：文件格式不正确，需要轻记导出的 JSON 文件');
    }
    const now = new Date().toISOString();
    const fileBooks = parseFileBooks(data.books, now);
    const fileBookIds = new Set(fileBooks.map((book) => book.id));
    // 文件里的记录可以归属的账本：文件里的账本，合并时再加上现有的账本
    const knownBookIds = new Set(mode === 'merge' ? [...state.books, ...fileBooks].map((book) => book.id) : fileBookIds);
    const fileCategories = parseFileCategories(data.categories);
    const replaceCategories = fileCategories.length ? fileCategories : defaultCategories();
    // 文件里没有账户（旧版备份）时用默认四账户
    const fileAccounts = parseFileAccounts(data.accounts);
    const replaceAccounts = fileAccounts.length ? fileAccounts : defaultAccounts();
    const baseCategories = mode === 'merge' ? state.categories : replaceCategories;
    // 记录校验时允许引用：现有分类 + 文件里的分类（merge），或替换后的分类（replace）
    const lookup = new Map(baseCategories.map((category) => [category.id, category]));
    for (const category of fileCategories) lookup.set(category.id, category);
    const fileRecords = parseFileRecords(data.records, [...lookup.values()], now, knownBookIds);
    const fileBudgets = normalizeBudgets(data.budgets);
    const fileGoals = normalizeGoals(data.goals);
    const fileTipDays = normalizeTipDays(data.tipDays);
    const fileTipPool = normalizeTipPool(data.tipPool);
    const fileTipUses = normalizeTipUses(data.tipUses);
    const fileTipSettled = normalizeTipSettled(data.tipSettled);
    const fileTemplates = parseFileTemplates(data.templates, now);
    const fileRules = parseFileRules(data.rules, [...lookup.values()], now);

    let added = 0;
    let updated = 0;
    if (mode === 'replace') {
      for (const record of fileRecords) {
        if (findRecordIndex(record.id) === -1) added += 1;
        else updated += 1;
      }
      state.records = fileRecords;
      // 账本以文件为准；旧版备份没有 books 字段时只剩默认账本（文件里的记录都已归入它）。当前账本优先沿用文件里的
      state.books = fileBooks.length ? normalizeBooks(fileBooks, now) : normalizeBooks(null, now);
      state.activeBookId = fileBookIds.has(data.activeBookId) ? data.activeBookId : DEFAULT_BOOK_ID;
      state.categories = replaceCategories;
      state.accounts = replaceAccounts;
      state.budgets = fileBudgets;
      state.goals = fileGoals;
      state.tipDays = fileTipDays;
      state.tipPool = fileTipPool;
      state.tipUses = fileTipUses;
      state.tipSettled = fileTipSettled;
      state.settings = normalizeSettings(data.settings);
      // 替换：以文件为准；旧版备份没有 templates 字段时模板为空
      state.templates = fileTemplates ?? [];
      state.rules = fileRules ?? [];
    } else {
      for (const record of fileRecords) {
        const index = findRecordIndex(record.id);
        if (index === -1) {
          state.records.push(record);
          added += 1;
        } else {
          state.records[index] = record;
          updated += 1;
        }
      }
      for (const category of fileCategories) {
        const index = findCategoryIndex(category.id);
        if (index === -1) state.categories.push(category);
        else state.categories[index] = category;
      }
      for (const account of fileAccounts) {
        const index = findAccountIndex(account.id);
        if (index === -1) state.accounts.push(account);
        else state.accounts[index] = account;
      }
      Object.assign(state.budgets, fileBudgets);
      Object.assign(state.goals, fileGoals);
      Object.assign(state.tipDays, fileTipDays);
      // 弹性额度：文件带 tipPool 时以文件为准；没有（旧备份）则不动现有池。
      // 同月的预留合并（文件覆盖同日）；换月时预跟随文件的月份，避免留下旧月预留。
      if (isObject(data.tipPool)) {
        const sameMonth = state.tipPool.month === fileTipPool.month;
        state.tipPool = fileTipPool;
        state.tipUses = sameMonth ? { ...state.tipUses, ...fileTipUses } : { ...fileTipUses };
        state.tipSettled = { ...state.tipSettled, ...fileTipSettled };
      } else {
        Object.assign(state.tipUses, fileTipUses);
        Object.assign(state.tipSettled, fileTipSettled);
      }
      state.settings = normalizeSettings(data.settings, state.settings);
      // 合并：文件里的账本按 id 合并，没有的追加；两边都有时保留较新改动的那一份（避免导入旧备份把改过的名字改回去）
      for (const book of fileBooks) {
        const index = findBookIndex(book.id);
        if (index === -1) state.books.push(book);
        else if (book.updatedAt > state.books[index].updatedAt) state.books[index] = book;
      }
      // 合并：文件里的模板按 id 覆盖，没有的追加；旧版备份没有 templates 字段时不动现有模板
      for (const template of fileTemplates ?? []) {
        const index = findTemplateIndex(template.id);
        if (index === -1) state.templates.push(template);
        else state.templates[index] = template;
      }
      // 合并：文件里的规则按 id 覆盖，没有的追加；旧版备份没有 rules 字段时不动现有规则。
      // 覆盖时取两边较晚的 lastApplied（以及较早的 createdAt）：避免把“已经补记过的日期段”重新变成待补记而重复生成
      for (const rule of fileRules ?? []) {
        const index = findRuleIndex(rule.id);
        if (index === -1) {
          state.rules.push(rule);
          continue;
        }
        const local = state.rules[index];
        state.rules[index] = {
          ...rule,
          createdAt: rule.createdAt < local.createdAt ? rule.createdAt : local.createdAt,
          lastApplied: rule.lastApplied > local.lastApplied ? rule.lastApplied : local.lastApplied,
        };
      }
    }
    // 规则指向的账本在合并后已不存在时（例如替换成了不含该账本的备份）归入默认账本
    for (const rule of state.rules) {
      if (!bookExists(rule.bookId)) rule.bookId = DEFAULT_BOOK_ID;
    }
    commit('all', 'import');
    return { added, updated };
  }

  // ---------- 其他 ----------

  function clearAll() {
    const fresh = defaultState();
    state.records = fresh.records;
    state.categories = fresh.categories;
    state.accounts = fresh.accounts;
    state.budgets = fresh.budgets;
    state.goals = fresh.goals;
    state.tipDays = fresh.tipDays;
    state.tipPool = fresh.tipPool;
    state.tipUses = fresh.tipUses;
    state.tipSettled = fresh.tipSettled;
    state.settings = fresh.settings;
    state.templates = fresh.templates;
    state.rules = fresh.rules;
    state.trash = fresh.trash;
    state.books = fresh.books;
    state.activeBookId = fresh.activeBookId;
    commit('all', 'clear');
  }

  // 订阅数据变更；返回取消订阅函数。listener 收到 { type, action }（type: records|categories|accounts|templates|rules|trash|budgets|goals|tipDays|settings|all）
  // books 类型：账本的增删改与切换当前账本（books / activeBookId 变化；导入、清空这类整体变更按 all 通知）
  // trash 类型只在“仅回收站变化”时发出（purgeRecord / emptyTrash / applyDueRules 清理过期条目）；删除与恢复同时改变 records，按 records 类型通知
  function subscribe(listener) {
    if (typeof listener !== 'function') throw new Error('订阅者必须是函数');
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  }

  return {
    listRecords,
    getRecord,
    listTags,
    addRecord,
    updateRecord,
    deleteRecord,
    getCategories,
    getCategory,
    addCategory,
    updateCategory,
    setCategoryHidden,
    deleteCategory,
    getAccounts,
    setAccountInitial,
    listBooks,
    getBook,
    getActiveBookId,
    addBook,
    renameBook,
    deleteBook,
    setActiveBook,
    getBudget,
    setBudget,
    getMonthGoal,
    setMonthGoal,
    getTipSettings,
    setTipSettings,
    getTipDay,
    setTipDay,
    getTipPool,
    getTipUse,
    reserveTipUse,
    settleTipPool,
    listTemplates,
    addTemplate,
    deleteTemplate,
    listRules,
    addRule,
    deleteRule,
    applyDueRules,
    listTrash,
    restoreRecord,
    purgeRecord,
    emptyTrash,
    getSettings,
    updateSettings,
    getLock,
    setLock,
    verifyPin,
    clearLock,
    getReminder,
    setReminder,
    getCategoryBudgets,
    setCategoryBudget,
    exportJSON,
    importJSON,
    exportCSV,
    clearAll,
    subscribe,
  };
}
