// js/domain.js — 记录的领域模型：账户列表、记录构造、记录校验、日期校验
// 纯数据逻辑，不碰 DOM 和存储（存储见 store.js）。
// 记录类型三种：支出 expense / 收入 income / 转账 transfer。转账不计收支、没有分类，
// 用 account（转出账户）+ toAccount（转入账户）表示方向，两者不能相同。
// 标签（T-225）：一条记录最多 6 个标签，每个 1～10 个字；标签不参与统计，只用于标记和搜索。

export const ACCOUNTS = Object.freeze(['现金', '微信', '支付宝', '银行卡']);

const KINDS = ['expense', 'income', 'transfer'];
const NOTE_MAX_LENGTH = 200;
// 标签上限。个数先于字数校验：已经加满时再加，提示的是“最多 6 个”
export const TAG_MAX_COUNT = 6;
export const TAG_MAX_LENGTH = 10;
const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MONTH_DAYS = [31, 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31];

function isLeapYear(year) {
  return (year % 4 === 0 && year % 100 !== 0) || year % 400 === 0;
}

/**
 * 判断是否为真实存在的日历日期（YYYY-MM-DD，闰年正确）。
 * @param {unknown} str
 * @returns {boolean}
 */
export function isValidDate(str) {
  if (typeof str !== 'string') return false;
  const m = DATE_RE.exec(str);
  if (!m) return false;
  const year = Number(m[1]);
  const month = Number(m[2]);
  const day = Number(m[3]);
  if (month < 1 || month > 12 || day < 1) return false;
  const days = month === 2 && isLeapYear(year) ? 29 : MONTH_DAYS[month - 1];
  return day <= days;
}

let idSeq = 0;

// 时间戳（36 进制）+ 模块内自增序号 + 随机数：同一毫秒内连续调用也不会重复
function newId() {
  idSeq = (idSeq + 1) % 36 ** 4;
  const time = Date.now().toString(36).padStart(9, '0');
  const seq = idSeq.toString(36).padStart(4, '0');
  const rand = Math.random().toString(36).slice(2, 8).padEnd(6, '0');
  return `${time}${seq}${rand}`;
}

// 合法的账户名：默认四账户之一（与 ACCOUNTS 一致；非转账记录的 account 还允许为空）
function isAccountName(name) {
  return typeof name === 'string' && ACCOUNTS.includes(name);
}

/**
 * 由表单输入构造一条新记录。本函数不做校验，校验请用 validateRecord。
 * 转账（kind = 'transfer'）没有分类：categoryId 固定为 ''，转入账户放在 toAccount；非转账记录的 toAccount 固定为 ''。
 * tags 原样透传（拷贝一份，缺省为 []）；规范化与校验分别在 normalizeRecord / validateRecord 里做。
 * @param {object} input { kind, amountCents, categoryId, date, note?, account?, toAccount?, tags? }
 * @returns {{id:string, kind:*, amountCents:*, categoryId:*, date:*, note:string, account:string, toAccount:string, tags:string[], createdAt:string, updatedAt:string}}
 */
export function createRecord(input) {
  const src = input && typeof input === 'object' ? input : {};
  const now = new Date().toISOString();
  const transfer = src.kind === 'transfer';
  return {
    id: newId(),
    kind: src.kind,
    amountCents: src.amountCents,
    categoryId: transfer ? '' : src.categoryId,
    date: src.date,
    note: src.note ?? '',
    account: src.account ?? '',
    toAccount: transfer && typeof src.toAccount === 'string' ? src.toAccount : '',
    tags: Array.isArray(src.tags) ? [...src.tags] : [],
    createdAt: now,
    updatedAt: now,
  };
}

/**
 * 规范化标签数组：去掉首尾空格、丢掉空串、按出现顺序去重；不是数组的输入一律视为没有标签。
 * @param {unknown} tags
 * @returns {string[]}
 */
export function normalizeTags(tags) {
  if (!Array.isArray(tags)) return [];
  const out = [];
  for (const item of tags) {
    if (typeof item !== 'string') continue;
    const tag = item.trim();
    if (tag && !out.includes(tag)) out.push(tag);
  }
  return out;
}

/**
 * 校验标签数组：最多 TAG_MAX_COUNT 个，每个 1～TAG_MAX_LENGTH 个字（按码点计，与备注的数法一致）。
 * 不要求先规范化：带空格的标签按去掉首尾空格后的长度判断，空串按“不能为空”报错。
 * @param {unknown} tags
 * @returns {string|null} null 表示合法，否则是可直接展示的中文文案
 */
export function validateTags(tags) {
  if (tags === undefined || tags === null) return null;
  if (!Array.isArray(tags)) return '标签格式不正确';
  if (tags.length > TAG_MAX_COUNT) return `标签最多 ${TAG_MAX_COUNT} 个`;
  for (const item of tags) {
    if (typeof item !== 'string' || item.trim() === '') return '标签不能为空';
    if ([...item.trim()].length > TAG_MAX_LENGTH) return `标签不能超过 ${TAG_MAX_LENGTH} 个字`;
  }
  return null;
}

/**
 * 把标签输入框里的一段文字拆成标签：逗号（中英文）、顿号、空白都可以做分隔符，结果已规范化。
 * 这样“出差 报销”一次能加两个标签；标签本身不含空格（“出差 报销”不会被当成一个标签）。
 * @param {string} text
 * @returns {string[]}
 */
export function parseTagInput(text) {
  if (typeof text !== 'string') return [];
  return normalizeTags(text.split(/[,，、\s]+/));
}

// 转账记录的校验（金额、类型已由 validateRecord 检查过）：不查分类；转出 / 转入账户都必须是合法账户且不能相同
function validateTransfer(rec) {
  if (!isValidDate(rec.date)) return '日期格式不正确';
  const note = rec.note ?? '';
  if (typeof note !== 'string') return '备注必须是文本';
  if ([...note].length > NOTE_MAX_LENGTH) return `备注最多 ${NOTE_MAX_LENGTH} 个字`;
  const from = rec.account ?? '';
  const to = rec.toAccount ?? '';
  if (!isAccountName(from)) return '请选择转出账户';
  if (!isAccountName(to)) return '请选择转入账户';
  if (from === to) return '转出账户与转入账户不能相同';
  return null;
}

/**
 * 校验一条记录；返回 null 表示合法，否则返回中文错误文案（可直接展示给用户）。
 * 被隐藏（hidden: true）的分类仍然有效。
 * 转账记录不检查分类（categoryId 应为 ''），改为检查转出 / 转入账户。
 * 标签对三种类型都检查：没有 tags 字段（旧数据）视为没有标签。
 * @param {object} rec 记录
 * @param {Array<{id:string, kind:string}>} categories 全部分类（含隐藏）
 * @returns {string|null}
 */
export function validateRecord(rec, categories) {
  if (!rec || typeof rec !== 'object') return '记录数据不合法';
  if (!KINDS.includes(rec.kind)) return '请选择收入、支出或转账';
  if (!Number.isInteger(rec.amountCents) || rec.amountCents <= 0) return '金额必须大于 0，且最多两位小数';
  const tagError = validateTags(rec.tags);
  if (tagError) return tagError;
  if (rec.kind === 'transfer') return validateTransfer(rec);
  const list = Array.isArray(categories) ? categories : [];
  const category = list.find((item) => item && typeof item === 'object' && item.id === rec.categoryId);
  if (!category) return '请选择分类';
  if (category.kind !== rec.kind) return '分类与收支类型不匹配';
  if (!isValidDate(rec.date)) return '日期格式不正确';
  const note = rec.note ?? '';
  if (typeof note !== 'string') return '备注必须是文本';
  if ([...note].length > NOTE_MAX_LENGTH) return `备注最多 ${NOTE_MAX_LENGTH} 个字`;
  const account = rec.account ?? '';
  if (typeof account !== 'string' || (account !== '' && !isAccountName(account))) return '账户不合法';
  return null;
}
