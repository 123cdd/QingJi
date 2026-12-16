// js/domain.js — 记录的领域模型：账户列表、记录构造、记录校验、日期校验
// 纯数据逻辑，不碰 DOM 和存储（存储见 store.js）。
// 记录类型三种：支出 expense / 收入 income / 转账 transfer。转账不计收支、没有分类，
// 用 account（转出账户）+ toAccount（转入账户）表示方向，两者不能相同。

export const ACCOUNTS = Object.freeze(['现金', '微信', '支付宝', '银行卡']);

const KINDS = ['expense', 'income', 'transfer'];
const NOTE_MAX_LENGTH = 200;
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
 * @param {object} input { kind, amountCents, categoryId, date, note?, account?, toAccount? }
 * @returns {{id:string, kind:*, amountCents:*, categoryId:*, date:*, note:string, account:string, toAccount:string, createdAt:string, updatedAt:string}}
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
    createdAt: now,
    updatedAt: now,
  };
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
 * @param {object} rec 记录
 * @param {Array<{id:string, kind:string}>} categories 全部分类（含隐藏）
 * @returns {string|null}
 */
export function validateRecord(rec, categories) {
  if (!rec || typeof rec !== 'object') return '记录数据不合法';
  if (!KINDS.includes(rec.kind)) return '请选择收入、支出或转账';
  if (!Number.isInteger(rec.amountCents) || rec.amountCents <= 0) return '金额必须大于 0，且最多两位小数';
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
