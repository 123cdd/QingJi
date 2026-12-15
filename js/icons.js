// js/icons.js — 线性 SVG 图标库（DESIGN.md §2）
// 约定：图标是纯字符串，无 emoji、无外部依赖；模块顶层不访问 document / window（Node 可直接 import），
// 需要 DOM 节点时在浏览器里调用 iconEl()。
// 规格：24×24 viewBox，stroke="currentColor"，stroke-width 1.8，圆角端点与拐角，fill none。
// 导出：icon(name, { size, className })、iconEl(name, options)、ICON_NAMES、hasIcon(name)、categoryIconName(category)

// 图标名 → <svg> 内部图形。坐标基于 24×24 网格，四周留 2～3 单位边距。
// 每个图标由 1～5 个基本形状（path / circle / rect / ellipse）组成。
const PATHS = {
  // ---- 底部 Tab ----
  // 记一笔：带 + 号的小票
  add: '<path d="M8 3h8a2 2 0 0 1 2 2v16l-3-2-3 2-3-2-3 2V5a2 2 0 0 1 2-2z"/><path d="M12 7.5v6M9 10.5h6"/>',
  // 明细：三行列表
  list: '<path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01"/>',
  // 统计：柱状图
  stats: '<path d="M6 20v-6M12 20V4M18 20v-10"/>',
  // 设置：齿轮
  settings: '<path d="M12 15.5a3.5 3.5 0 1 0 0-7 3.5 3.5 0 0 0 0 7z"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/>',

  // ---- 分类（20）----
  // 餐饮：面碗 + 筷子
  food: '<path d="M3 11h18a9 9 0 0 1-18 0z"/><path d="M8.5 3l2.5 6M15.5 3l-2.5 6"/>',
  // 交通：公交车
  transport: '<rect x="4" y="3" width="16" height="13" rx="2.5"/><path d="M4 10h16M6.5 18h3M14.5 18h3"/>',
  // 购物：购物袋
  shopping: '<path d="M5 8h14l-1 12a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2z"/><path d="M9 8V6a3 3 0 0 1 6 0v2"/>',
  // 居住：房子
  house: '<path d="M3 11.5L12 4l9 7.5"/><path d="M5.5 9.5V20a1 1 0 0 0 1 1h11a1 1 0 0 0 1-1V9.5"/><path d="M10 21v-5.5h4V21"/>',
  // 娱乐：游戏手柄
  fun: '<path d="M7 6h10a4 4 0 0 1 4 4v3a3 3 0 0 1-3 3c-1 0-1.5-.5-2-1l-1-1a2 2 0 0 0-1.4-.6h-3.2a2 2 0 0 0-1.4.6l-1 1c-.5.5-1 1-2 1a3 3 0 0 1-3-3v-3a4 4 0 0 1 4-4z"/><path d="M8 10v4M6 12h4"/><path d="M15.5 11h.01M18 13.5h.01"/>',
  // 医疗：胶囊
  medical: '<path d="M10.5 20.5l-7-7a4.95 4.95 0 1 1 7-7l7 7a4.95 4.95 0 1 1-7 7z"/><path d="M8.5 8.5l7 7"/>',
  // 教育：翻开的书
  edu: '<path d="M2 4h6a4 4 0 0 1 4 4v12a3 3 0 0 0-3-3H2z"/><path d="M22 4h-6a4 4 0 0 0-4 4v12a3 3 0 0 1 3-3h7z"/>',
  // 通讯：手机
  phone: '<rect x="6" y="2" width="12" height="20" rx="2.5"/><path d="M11 18h2"/>',
  // 礼物：礼盒
  gift: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v8a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2v-8M12 8v14"/><path d="M12 8H8a2.5 2.5 0 0 1 0-5c3 0 4 5 4 5zM12 8h4a2.5 2.5 0 0 0 0-5c-3 0-4 5-4 5z"/>',
  // 宠物：爪印
  pet: '<path d="M12 12.5c2.6 0 5.2 2.1 5.2 4.6 0 1.9-1.4 3-2.9 3-.9 0-1.5-.4-2.3-.4s-1.4.4-2.3.4c-1.5 0-2.9-1.1-2.9-3 0-2.5 2.6-4.6 5.2-4.6z"/><circle cx="4.5" cy="8.6" r="1.7"/><circle cx="9.3" cy="4.8" r="1.8"/><circle cx="14.7" cy="4.8" r="1.8"/><circle cx="19.5" cy="8.6" r="1.7"/>',
  // 旅行：飞机
  travel: '<path d="M17.8 19.2 16 11l3.5-3.5C21 6 21.5 4 21 3c-1-.5-3 0-4.5 1.5L13 8 4.8 6.2c-.5-.1-.9.1-1.1.5l-.3.5c-.2.5-.1 1 .3 1.3L9 12l-2 3H4l-1 1 3 2 2 3 1-1v-3l3-2 3.5 5.3c.3.4.8.5 1.3.3l.5-.2c.4-.3.6-.7.5-1.2z"/>',
  // 数码：笔记本电脑
  digital: '<path d="M20 16V7a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v9"/><path d="M2 20a2 2 0 0 0 2 2h16a2 2 0 0 0 2-2v-1H2z"/>',
  // 穿着：T 恤
  clothes: '<path d="M20.38 3.46 16 2a4 4 0 0 1-8 0L3.62 3.46a2 2 0 0 0-1.34 2.23l.58 3.47a1 1 0 0 0 .99.84H6v10c0 1.1.9 2 2 2h8a2 2 0 0 0 2-2V10h2.15a1 1 0 0 0 .99-.84l.58-3.47a2 2 0 0 0-1.34-2.23z"/>',
  // 其他：箱子
  other: '<path d="M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="M3.3 7l8.7 5 8.7-5"/><path d="M12 22V12"/>',
  // 工资：钱袋 + ¥
  salary: '<circle cx="12" cy="14" r="7"/><path d="M9.5 8.5L8 4h8l-1.5 4.5M9.5 8.5h5"/><path d="M9.5 11.5l2.5 3 2.5-3M12 14.5v3.5M10 16h4"/>',
  // 奖金：奖杯
  bonus: '<path d="M7 3h10v6.5a5 5 0 0 1-10 0z"/><path d="M7 5H3.5a3.5 3.5 0 0 0 3.5 4.5M17 5h3.5a3.5 3.5 0 0 1-3.5 4.5"/><path d="M12 14.5v4M8 21h8"/>',
  // 理财：折线上升
  invest: '<path d="M3 3v18h18"/><path d="M7 15l4-4 3 2.5L20 8"/><path d="M16 8h4v4"/>',
  // 红包：信封 + 圆印
  redpacket: '<rect x="4" y="3" width="16" height="18" rx="2.5"/><path d="M4 9.5c2.7 2.3 5.3 3.5 8 3.5s5.3-1.2 8-3.5"/><circle cx="12" cy="11" r="2"/>',
  // 兼职：扳手
  parttime: '<path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/>',
  // 其他收入：加号圆
  'other-income': '<circle cx="12" cy="12" r="9"/><path d="M12 8v8M8 12h8"/>',

  // ---- 功能图标 ----
  backspace: '<path d="M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z"/><path d="M18 9l-6 6M12 9l6 6"/>',
  calendar: '<rect x="3" y="5" width="18" height="16" rx="2.5"/><path d="M3 10h18M8 3v4M16 3v4"/>',
  search: '<circle cx="11" cy="11" r="7"/><path d="M20.5 20.5l-4.5-4.5"/>',
  filter: '<path d="M3 4h18l-7 8.5V20l-4-2v-5.5z"/>',
  'chevron-left': '<path d="M15 5l-7 7 7 7"/>',
  'chevron-right': '<path d="M9 5l7 7-7 7"/>',
  'chevron-down': '<path d="M5 9l7 7 7-7"/>',
  close: '<path d="M6 6l12 12M18 6L6 18"/>',
  check: '<path d="M4.5 12.5l5 5 10-11"/>',
  trash: '<path d="M4 7h16M10 7V4h4v3"/><path d="M6 7l1 13a2 2 0 0 0 2 2h6a2 2 0 0 0 2-2l1-13M10 11v6M14 11v6"/>',
  pencil: '<path d="M17 3a2.83 2.83 0 1 1 4 4L7.5 20.5 2 22l1.5-5.5z"/><path d="M15 5l4 4"/>',
  download: '<path d="M12 3v12M7 10l5 5 5-5M4 20h16"/>',
  upload: '<path d="M12 15V3M7 8l5-5 5 5M4 20h16"/>',
  moon: '<path d="M12 3a6 6 0 0 0 9 9 9 9 0 1 1-9-9z"/>',
  sun: '<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/>',
  wallet: '<rect x="3" y="6" width="18" height="14" rx="2.5"/><path d="M21 12h-4a2 2 0 0 0 0 4h4"/><path d="M6 6V5a1 1 0 0 1 1-1h10.5a1 1 0 0 1 1 1v1"/>',
  cash: '<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.6"/><path d="M6.5 12h.01M17.5 12h.01"/>',
  // 微信：两个带眼睛的对话气泡
  wechat: '<path d="M9 2.5C5.1 2.5 2 5.1 2 8.3c0 1.8 1 3.4 2.6 4.5L3.8 16l3.2-1.5c.6.1 1.3.2 2 .2 3.9 0 7-2.6 7-5.9S12.9 2.5 9 2.5z"/><path d="M16.5 11c-3 0-5.5 2-5.5 4.5s2.5 4.5 5.5 4.5c.6 0 1.2-.1 1.8-.2l2.7 1.4-.7-2.4c1.1-.8 1.7-2 1.7-3.3 0-2.5-2.5-4.5-5.5-4.5z"/><path d="M6.5 8.5h.01M11.5 8.5h.01M14.5 15.5h.01M18.5 15.5h.01"/>',
  // 支付宝：“支”字抽象
  alipay: '<path d="M4.5 7h15"/><path d="M12 7v4.5c0 3.8-2.6 6.8-6.5 8.3"/><path d="M10.5 11.5c1.3 4 5 6.5 9.5 7"/>',
  card: '<rect x="2.5" y="5" width="19" height="14" rx="2.5"/><path d="M2.5 10h19M6.5 15h4"/>',
  plus: '<path d="M12 5v14M5 12h14"/>',
  minus: '<path d="M5 12h14"/>',
  info: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 8h.01"/>',
  budget: '<circle cx="12" cy="12" r="9"/><path d="M9 7.5l3 3 3-3M12 10.5V17M9.5 13h5M9.5 15.5h5"/>',
  category: '<path d="M4 10V6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM14 10V6a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2zM4 20v-4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2zM14 20v-4a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v4a2 2 0 0 1-2 2h-4a2 2 0 0 1-2-2z"/>',
  palette: '<path d="M12 22a1 1 0 0 1 0-20 10 9 0 0 1 10 9 5 5 0 0 1-5 5h-2.25a1.75 1.75 0 0 0-1.4 2.8l.3.4a1.75 1.75 0 0 1-1.4 2.8z"/><path d="M13.5 6.5h.01M17.5 10.5h.01M6.5 12h.01M8.5 7.5h.01"/>',
  database: '<ellipse cx="12" cy="5" rx="9" ry="3"/><path d="M3 5v14a9 3 0 0 0 18 0V5"/><path d="M3 12a9 3 0 0 0 18 0"/>',
  sparkles: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15v4M17 17h4"/>',
  receipt: '<path d="M5 3h14v18l-2.33-1.5L14.33 21 12 19.5 9.67 21 7.33 19.5 5 21z"/><path d="M9 8h6M9 12h6"/>',
  chart: '<path d="M21.21 15.89A10 10 0 1 1 8 2.83"/><path d="M22 12A10 10 0 0 0 12 2v10z"/>',
  sort: '<path d="M8 4v16M8 20l-3.5-3.5M8 20l3.5-3.5M16 20V4M16 4l-3.5 3.5M16 4l3.5 3.5"/>',
  exclamation: '<path d="M10.3 3.9L1.8 18a2 2 0 0 0 1.7 3h17a2 2 0 0 0 1.7-3L13.7 3.9a2 2 0 0 0-3.4 0z"/><path d="M12 9v4M12 17h.01"/>',
  'empty-box': '<path d="M3 12h18v7a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><path d="M3 12l3.5-8L12 11l5.5-7 3.5 8"/>',
  repeat: '<path d="M17 2l4 4-4 4M3 11V9a4 4 0 0 1 4-4h14"/><path d="M7 22l-4-4 4-4M21 13v2a4 4 0 0 1-4 4H3"/>',
  'arrow-up': '<path d="M12 20V4M5 11l7-7 7 7"/>',
  'arrow-down': '<path d="M12 4v16M19 13l-7 7-7-7"/>',
};

const FALLBACK_ICON = 'other';
const DEFAULT_SIZE = 24;

/** 全部图标名（只读数组）。 */
export const ICON_NAMES = Object.freeze(Object.keys(PATHS));

/** 是否存在该名字的图标。 */
export function hasIcon(name) {
  return typeof name === 'string' && Object.prototype.hasOwnProperty.call(PATHS, name);
}

/**
 * 生成图标的 SVG 字符串。
 * @param {string} name 图标名（未知名字回退到 other）
 * @param {{ size?: number | string, className?: string }} [options] size 默认 24；className 追加到 class="icon" 之后
 * @returns {string}
 */
export function icon(name, { size = DEFAULT_SIZE, className = '' } = {}) {
  const key = hasIcon(name) ? name : FALLBACK_ICON;
  const n = Number(size);
  const s = Number.isFinite(n) && n > 0 ? n : DEFAULT_SIZE;
  const extra = typeof className === 'string' ? className.trim() : '';
  return `<svg viewBox="0 0 24 24" width="${s}" height="${s}" class="icon${extra ? ` ${extra}` : ''}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" focusable="false">${PATHS[key]}</svg>`;
}

/**
 * 生成图标的 SVG DOM 节点（仅浏览器环境调用）。
 * @param {string} name
 * @param {{ size?: number | string, className?: string }} [options]
 * @returns {SVGSVGElement}
 */
export function iconEl(name, options) {
  const tpl = document.createElement('template');
  tpl.innerHTML = icon(name, options);
  return tpl.content.firstElementChild;
}

/**
 * 分类应使用的图标名：内置分类返回其 id；自定义分类的 icon 若是图标名则用它；
 * 否则支出 → other，收入 → other-income。
 * @param {{ id?: string, icon?: string, kind?: string }} [category]
 * @returns {string}
 */
export function categoryIconName(category) {
  const cat = category && typeof category === 'object' ? category : {};
  if (hasIcon(cat.id)) return cat.id;
  if (typeof cat.icon === 'string' && hasIcon(cat.icon.trim())) return cat.icon.trim();
  return cat.kind === 'income' ? 'other-income' : 'other';
}
