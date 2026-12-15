// js/money.js — 金额工具：用户输入 → 整数分；整数分 → 展示文本
// 约定：金额一律以「分」的整数保存和计算，避免浮点误差；最多 9 位整数、2 位小数。

// 格式：整数[.小数]。允许以 "." 开头（".5"）或以 "." 结尾（"12."），但至少要有一位数字。
// 前瞻断言 (?=\d|\.\d) 用来排除 "" 和 "." 这两种没有数字的输入。
// 只接受 ASCII 数字：负号、空格、千分位、科学计数法、全角数字等一律不匹配。
const AMOUNT_RE = /^(?=\d|\.\d)(\d{0,9})(?:\.(\d{0,2}))?$/;

/**
 * 把用户输入的金额文本解析为整数分。
 * @param {string} str 形如 "12"、"12.5"、".5"、"12."
 * @returns {number|null} 整数分；输入不合法时返回 null
 */
export function parseAmount(str) {
  if (typeof str !== 'string') return null;
  const m = AMOUNT_RE.exec(str);
  if (!m) return null;
  const intPart = m[1] || '0';
  const fracPart = (m[2] || '').padEnd(2, '0'); // "5" → "50"，"" → "00"
  return Number(intPart) * 100 + Number(fracPart);
}

/**
 * 把整数分格式化为 "12.50"（始终两位小数）。
 * @param {number} cents 非负整数（分）
 * @returns {string}
 * @throws {Error} cents 不是非负整数时抛出（文案为中文）
 */
export function formatAmount(cents) {
  if (!Number.isInteger(cents) || cents < 0) {
    throw new Error(`金额（分）必须是非负整数，收到：${String(cents)}`);
  }
  const intPart = Math.trunc(cents / 100);
  const fracPart = cents - intPart * 100;
  return `${intPart}.${String(fracPart).padStart(2, '0')}`;
}

/**
 * 带货币符号的金额文本，默认人民币符号。
 * @param {number} cents 非负整数（分）
 * @param {string} [symbol='¥']
 * @returns {string} 形如 "¥12.50"
 */
export function formatMoney(cents, symbol = '¥') {
  return `${symbol}${formatAmount(cents)}`;
}

/**
 * 求一组整数分之和。
 * @param {number[]} arr 整数（分）数组
 * @returns {number} 空数组返回 0
 * @throws {Error} arr 不是数组，或含有非整数元素时抛出（文案为中文）
 */
export function sumCents(arr) {
  if (!Array.isArray(arr)) {
    throw new Error('sumCents 需要一个由整数（分）组成的数组');
  }
  let total = 0;
  for (const value of arr) {
    if (!Number.isInteger(value)) {
      throw new Error(`金额（分）必须是整数，收到：${String(value)}`);
    }
    total += value;
  }
  return total;
}
