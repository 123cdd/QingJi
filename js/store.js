// js/store.js — 存储层：localStorage 持久化 + 记录/分类/账户/模板/预算/设置的 CRUD + 导入导出 + 订阅通知
// 纯数据逻辑，不碰 DOM；所有 API 同步。金额一律为整数分（见 money.js），校验复用 domain.js / categories.js。
// 持久化：键 qingji.v1，内容 { version: 1, records, categories, accounts, budgets: { 'YYYY-MM': 分 }, settings, templates }，每次变更整体写回。
// 转账记录（kind = 'transfer'）：categoryId 为 ''，account 为转出账户、toAccount 为转入账户（非转账记录的 toAccount 为 ''）。
// 模板（templates）：把一类常记的账（类型 / 金额 / 分类 / 账户 / 备注）存起来，之后在“记一笔”页一键套用；id 形如 t-1。
// 只有支出 / 收入能存模板（转账没有分类）；模板引用的分类 / 账户之后被删掉也没关系，套用时按“已不存在”处理。
import { formatAmount } from './money.js';
import { defaultCategories, makeCategoryId, validateCategory } from './categories.js';
import { ACCOUNTS, createRecord, validateRecord } from './domain.js';

export const STORAGE_KEY = 'qingji.v1';

const DATA_VERSION = 1;
const THEMES = ['auto', 'light', 'dark'];
const KINDS = ['expense', 'income'];
const TEMPLATE_NAME_MAX_LENGTH = 12; // 模板名称最多 12 个字（按字符数计）
const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const DEFAULT_SETTINGS = Object.freeze({ currency: '¥', theme: 'auto' });
// 默认账户：现金 / 微信 / 支付宝 / 银行卡（名字来自 domain.js 的 ACCOUNTS），id 与 name 相同；顺序即 order（从 1 递增）
const DEFAULT_ACCOUNTS = Object.freeze(ACCOUNTS.map((id, index) => Object.freeze({ id, name: id, initialCents: 0, order: index + 1 })));
// 允许通过 updateRecord / updateCategory 的 patch 修改的字段（id、builtin、时间戳等不能被 patch 改动）
const RECORD_FIELDS = ['kind', 'amountCents', 'categoryId', 'date', 'note', 'account', 'toAccount'];
const CATEGORY_FIELDS = ['name', 'icon', 'kind', 'color'];
const CSV_HEADER = 'id,kind,amount,date,category,account,note,createdAt';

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

// 从 raw 中挑出合法的设置项叠加到 base 上
function normalizeSettings(raw, base = DEFAULT_SETTINGS) {
  const out = { ...base };
  if (!isObject(raw)) return out;
  if (THEMES.includes(raw.theme)) out.theme = raw.theme;
  if (isCurrencySymbol(raw.currency)) out.currency = raw.currency;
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

// 统一记录的字段形状（不校验业务合法性，那由 validateRecord 负责）；
// 转账没有分类（categoryId 置空），非转账记录没有转入账户（toAccount 置空），与 createRecord 一致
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
    createdAt: toIso(raw.createdAt, now),
    updatedAt: toIso(raw.updatedAt, now),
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

function defaultState() {
  return { records: [], categories: defaultCategories(), accounts: defaultAccounts(), budgets: {}, settings: { ...DEFAULT_SETTINGS }, templates: [] };
}

// ---------- 存储后端 ----------

// 把 localStorage 兼容对象包成永不抛错的读/写：读失败按“没有数据”处理，写失败（超配额、隐私模式等）静默忽略。
// 只要求对象提供 getItem / setItem（removeItem 用不到，可有可无）；未传入或对象不可用时退回纯内存 Map，所有功能照常可用。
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
  const records = parsed.records
    .filter((item) => isObject(item) && typeof item.id === 'string' && item.id)
    .map((item) => normalizeRecord(item, now));
  const categories = parsed.categories
    .filter((item) => isObject(item) && typeof item.id === 'string' && item.id)
    .map((item, index) => normalizeCategory(item, index + 1));
  return {
    records,
    categories: categories.length ? categories : defaultCategories(),
    accounts: normalizeAccounts(parsed.accounts),
    budgets: normalizeBudgets(parsed.budgets),
    settings: normalizeSettings(parsed.settings),
    templates: normalizeTemplates(parsed.templates, now),
  };
}

// ---------- CSV ----------

function csvCell(value) {
  const text = String(value ?? '');
  return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

/**
 * 创建一个数据仓库实例（应用内应全局唯一，例如 createStore(localStorage)）。
 * @param {{getItem: Function, setItem: Function, removeItem?: Function}} [storage] localStorage 兼容对象；省略则为纯内存
 * @returns {{
 *   listRecords: Function, getRecord: Function, addRecord: Function, updateRecord: Function, deleteRecord: Function,
 *   getCategories: Function, getCategory: Function, addCategory: Function, updateCategory: Function,
 *   setCategoryHidden: Function, deleteCategory: Function, getAccounts: Function, setAccountInitial: Function,
  *   getBudget: Function, setBudget: Function,
  *   listTemplates: Function, addTemplate: Function, deleteTemplate: Function,
 *   getSettings: Function, updateSettings: Function, exportJSON: Function, importJSON: Function,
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
  const categoryIsUsed = (id) => state.records.some((record) => record.categoryId === id);
  const categoryNames = () => new Map(state.categories.map((category) => [category.id, category.name]));

  function persist() {
    const data = { version: DATA_VERSION, records: state.records, categories: state.categories, accounts: state.accounts, budgets: state.budgets, settings: state.settings, templates: state.templates };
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
        if (keyword) {
          const haystack = `${record.note} ${names.get(record.categoryId) ?? ''}`.toLowerCase();
          if (!haystack.includes(keyword)) return false;
        }
        return true;
      });
    // 日期降序 → 同日按创建时间降序 → 仍相同则后加入的在前（数组下标即加入顺序）
    hits.sort((a, b) => descend(a.record.date, b.record.date)
      || descend(a.record.createdAt, b.record.createdAt)
      || b.index - a.index);
    return hits.map(({ record }) => ({ ...record }));
  }

  function getRecord(id) {
    const index = findRecordIndex(id);
    return index === -1 ? null : { ...state.records[index] };
  }

  function addRecord(input) {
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
    const error = validateRecord(record, state.categories);
    if (error) throw new Error(error);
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
    state.records.splice(index, 1);
    commit('records', 'delete');
    return true;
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

  // ---------- 预算 / 设置 ----------

  function getBudget(month) {
    return typeof month === 'string' && hasOwn(state.budgets, month) ? state.budgets[month] : 0;
  }

  function setBudget(month, cents) {
    if (typeof month !== 'string' || !MONTH_RE.test(month)) throw new Error('月份格式不正确，应为 YYYY-MM');
    if (!Number.isInteger(cents) || cents < 0) throw new Error('预算金额必须是不小于 0 的整数（单位：分）');
    state.budgets[month] = cents;
    commit('budgets', 'set');
    return cents;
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

  function getSettings() {
    return { ...state.settings };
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

  // ---------- 导入 / 导出 ----------

    function exportJSON() {
      const data = {
        app: 'qingji',
        version: DATA_VERSION,
        exportedAt: new Date().toISOString(),
        records: listRecords(),
        categories: getCategories(),
        accounts: getAccounts(),
        budgets: { ...state.budgets },
        settings: getSettings(),
        templates: listTemplates(),
      };
    return JSON.stringify(data);
  }

  function exportCSV() {
    const names = categoryNames();
    const lines = [CSV_HEADER];
    for (const record of listRecords()) {
      const cells = [record.id, record.kind, formatAmount(record.amountCents), record.date, names.get(record.categoryId) ?? record.categoryId, record.account, record.note, record.createdAt];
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

  // 校验并整理导入文件里的记录；categories 为记录可以引用的全部分类
  function parseFileRecords(raw, categories, now) {
    const seen = new Set();
    return raw.map((item) => {
      if (!isObject(item) || typeof item.id !== 'string' || !item.id) throw new Error('导入失败：文件里的记录数据不合法');
      if (seen.has(item.id)) throw new Error(`导入失败：记录 id「${item.id}」重复`);
      const record = normalizeRecord(item, now);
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
    const fileCategories = parseFileCategories(data.categories);
    const replaceCategories = fileCategories.length ? fileCategories : defaultCategories();
    // 文件里没有账户（旧版备份）时用默认四账户
    const fileAccounts = parseFileAccounts(data.accounts);
    const replaceAccounts = fileAccounts.length ? fileAccounts : defaultAccounts();
    const baseCategories = mode === 'merge' ? state.categories : replaceCategories;
    // 记录校验时允许引用：现有分类 + 文件里的分类（merge），或替换后的分类（replace）
    const lookup = new Map(baseCategories.map((category) => [category.id, category]));
    for (const category of fileCategories) lookup.set(category.id, category);
    const fileRecords = parseFileRecords(data.records, [...lookup.values()], now);
    const fileBudgets = normalizeBudgets(data.budgets);
    const fileTemplates = parseFileTemplates(data.templates, now);

    let added = 0;
    let updated = 0;
    if (mode === 'replace') {
      for (const record of fileRecords) {
        if (findRecordIndex(record.id) === -1) added += 1;
        else updated += 1;
      }
      state.records = fileRecords;
      state.categories = replaceCategories;
      state.accounts = replaceAccounts;
      state.budgets = fileBudgets;
      state.settings = normalizeSettings(data.settings);
      // 替换：以文件为准；旧版备份没有 templates 字段时模板为空
      state.templates = fileTemplates ?? [];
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
      state.settings = normalizeSettings(data.settings, state.settings);
      // 合并：文件里的模板按 id 覆盖，没有的追加；旧版备份没有 templates 字段时不动现有模板
      for (const template of fileTemplates ?? []) {
        const index = findTemplateIndex(template.id);
        if (index === -1) state.templates.push(template);
        else state.templates[index] = template;
      }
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
    state.settings = fresh.settings;
    state.templates = fresh.templates;
    commit('all', 'clear');
  }

  // 订阅数据变更；返回取消订阅函数。listener 收到 { type, action }（type: records|categories|accounts|templates|budgets|settings|all）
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
    getBudget,
    setBudget,
    listTemplates,
    addTemplate,
    deleteTemplate,
    getSettings,
    updateSettings,
    exportJSON,
    importJSON,
    exportCSV,
    clearAll,
    subscribe,
  };
}
