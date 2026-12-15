// js/categories.js — 内置分类、自定义分类的 id 生成与校验
// 支出用暖色、收入用冷色；20 个颜色互不相同（统计环图按分类着色）。
// 分类字段：{ id, name, icon, kind, color, builtin, hidden, order }

const KINDS = ['expense', 'income'];
const COLOR_RE = /^#[0-9a-f]{6}$/i;
const NAME_MAX_LENGTH = 8;
const CUSTOM_ID_RE = /^c-(\d+)$/;

// [id, 名称, 图标, 类型, 颜色] —— 顺序即默认 order（从 1 递增）
const BUILTIN_ROWS = [
  ['food', '餐饮', '🍜', 'expense', '#e8590c'],
  ['transport', '交通', '🚌', 'expense', '#ffd43b'],
  ['shopping', '购物', '🛍️', 'expense', '#e64980'],
  ['house', '居住', '🏠', 'expense', '#a47148'],
  ['fun', '娱乐', '🎮', 'expense', '#c2255c'],
  ['medical', '医疗', '💊', 'expense', '#ff6b6b'],
  ['edu', '教育', '📚', 'expense', '#f59f00'],
  ['phone', '通讯', '📱', 'expense', '#d4a373'],
  ['gift', '人情', '🎁', 'expense', '#f783ac'],
  ['pet', '宠物', '🐾', 'expense', '#ff922b'],
  ['travel', '旅行', '✈️', 'expense', '#d9480f'],
  ['digital', '数码', '💻', 'expense', '#a61e4d'],
  ['clothes', '服饰', '👔', 'expense', '#ffc078'],
  ['other', '其他', '📦', 'expense', '#e9c46a'],
  ['salary', '工资', '💰', 'income', '#1971c2'],
  ['bonus', '奖金', '🎉', 'income', '#9775fa'],
  ['invest', '理财', '📈', 'income', '#0ca678'],
  ['redpacket', '红包', '🧧', 'income', '#7048e8'],
  ['parttime', '兼职', '🛠️', 'income', '#22b8cf'],
  ['other-income', '其他', '➕', 'income', '#51cf66'],
];

const BUILTIN = BUILTIN_ROWS.map(([id, name, icon, kind, color], index) => ({
  id,
  name,
  icon,
  kind,
  color,
  builtin: true,
  hidden: false,
  order: index + 1,
}));

/**
 * 20 个内置分类的深拷贝（每次调用都是新对象，修改返回值不会影响后续调用）。
 * @returns {Array<{id:string, name:string, icon:string, kind:string, color:string, builtin:boolean, hidden:boolean, order:number}>}
 */
export function defaultCategories() {
  return BUILTIN.map((category) => ({ ...category }));
}

/**
 * 为自定义分类生成新的 id："c-N"，N 为现有 "c-数字" id 中最大的 N 加 1（没有则为 1）。
 * 不修改传入的数组。
 * @param {Array<{id:string}>} categories 现有分类
 * @returns {string}
 */
export function makeCategoryId(categories) {
  const list = Array.isArray(categories) ? categories : [];
  let max = 0;
  for (const item of list) {
    const id = item && typeof item === 'object' ? item.id : item;
    if (typeof id !== 'string') continue;
    const m = CUSTOM_ID_RE.exec(id);
    if (m) max = Math.max(max, Number(m[1]));
  }
  return `c-${max + 1}`;
}

/**
 * 校验一个分类；返回 null 表示合法，否则返回中文错误文案（可直接展示给用户）。
 * @param {object} cat { name, icon, kind, color }
 * @returns {string|null}
 */
export function validateCategory(cat) {
  if (!cat || typeof cat !== 'object') return '分类数据不合法';
  const name = typeof cat.name === 'string' ? cat.name.trim() : '';
  const nameLength = [...name].length;
  if (nameLength < 1) return '请输入分类名称';
  if (nameLength > NAME_MAX_LENGTH) return `分类名称最多 ${NAME_MAX_LENGTH} 个字`;
  if (typeof cat.icon !== 'string' || !cat.icon.trim()) return '请选择分类图标';
  if (!KINDS.includes(cat.kind)) return '分类类型不合法';
  if (typeof cat.color !== 'string' || !COLOR_RE.test(cat.color)) return '分类颜色不合法';
  return null;
}
