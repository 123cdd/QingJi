// js/keypad.js — 金额键盘的纯状态机（不访问 DOM，Node 可直接 import）
// createAmountInput() → { value, press(key), clear(), cents() }
//   value      当前金额文本，形如 '0'、'12'、'12.'、'12.5'、'12.55'
//   press(key) 接受 '0'–'9'、'.'、'back'，其他键忽略
//   clear()    回到 '0'
//   cents()    整数分（按字符串拆出整数 / 小数部分计算，不做浮点运算）
// 规则：最多两位小数（第三个数字忽略、第二个小数点忽略）；整数部分最多 9 位；前导 0 被替换（'0'+'5' → '5'）；
//       退格删最后一位，删空回到 '0'（'5.' 退格 → '5'）；'.' 在 '0' 后得 '0.'。

const MAX_INT_DIGITS = 9;
const MAX_FRAC_DIGITS = 2;

// 只接受 ASCII 数字（全角数字等一律忽略）
function isDigit(key) {
  return typeof key === 'string' && key.length === 1 && key >= '0' && key <= '9';
}

/**
 * 创建一个金额输入状态机。
 * @returns {{ value: string, press: (key: string) => void, clear: () => void, cents: () => number }}
 */
export function createAmountInput() {
  let value = '0';

  function press(key) {
    if (key === 'back') {
      value = value.length > 1 ? value.slice(0, -1) : '0';
      return;
    }
    if (key === '.') {
      // 已有小数点时忽略（'0' + '.' → '0.'）
      if (!value.includes('.')) value += '.';
      return;
    }
    if (!isDigit(key)) return;
    const dot = value.indexOf('.');
    if (dot === -1) {
      // 整数部分：'0' 被替换（'0'+'5' → '5'，'0'+'0' 仍是 '0'）；满 9 位后忽略
      if (value === '0') value = key;
      else if (value.length < MAX_INT_DIGITS) value += key;
    } else if (value.length - dot - 1 < MAX_FRAC_DIGITS) {
      // 小数部分：满两位后忽略
      value += key;
    }
  }

  // '12.55' → 1255，'5.' → 500，'0' → 0：小数部分右侧补 0 到两位，再按位拼接成整数
  function cents() {
    const dot = value.indexOf('.');
    const intPart = dot === -1 ? value : value.slice(0, dot);
    const fracPart = dot === -1 ? '' : value.slice(dot + 1);
    return Number(intPart) * 100 + Number(fracPart.padEnd(2, '0'));
  }

  return {
    get value() {
      return value;
    },
    press,
    clear() {
      value = '0';
    },
    cents,
  };
}
