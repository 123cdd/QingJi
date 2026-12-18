// js/views/settings.js — 设置页 2.0：品牌头卡（今日 / 本月概览、净资产）、页签栏（账本 / 偏好 / 安全 / 数据 / 关于，
//      同一时刻只挂载当前页签的分组卡片）、
//      本月预算（摘要行 + 编辑面板：输入 / 保存 / 已花 / 剩余 / 进度条 / 日均可用）、账户管理（底部弹层：各账户余额，
//      点行弹出“初始余额”对话框）、分类管理（内联编辑器 + SVG 图标选择器 + 列表：按类型筛选 / 折叠 / 隐藏 / 删除）、
//      外观与货币、导入 / 导出 / 清空、关于卡片（版本 / 存储占用 / 品牌横幅 / 数据构成条）、
//      周期记账（底部弹层：规则列表 + 新增规则对话框；规则由 store.applyDueRules 在启动 / 回到前台时补记成普通记录）
//      回收站（数据组入口行「回收站 · N 笔」+ 底部弹层：逐条恢复 / 彻底删除、清空；删除的记录保留 30 天，过期由 store.applyDueRules 清理）
//      多账本（账本组入口行「账本 · 当前账本」+ 底部弹层：点行切换当前账本、每行改名 / 删除、新建账本对话框）
// 契约：导出 mount(container, ctx)，可返回 { unmount() }。
// 测试契约：tests/t208.mjs（预算 / 分类 / 主题 / 货币 / 导入导出 / 清空）、tests/t216.mjs（头卡 / 分组行 / 账户弹层 / 图标选择器 / 关于）、
//      tests/t222.mjs（周期记账：rules-open 行 / rules-sheet 弹层 / rule-add / rule-dialog 表单 / rule-row / rule-delete）、
//      tests/t223.mjs（回收站：trash-open 行 / trash-sheet 弹层 / trash-row / trash-restore / trash-delete / trash-empty）、
//      tests/t224.mjs（多账本：book-open 行 / book-sheet 弹层 / book-row（data-name）/ book-add / book-dialog 表单（book-name / book-save）/
//      book-rename / book-delete（拒绝时提示中文原因））。
//      tests/t249.mjs（分类列表折叠：默认只渲染当前筛选结果的前 6 个；超过 6 个时列表底部挂 cat-fold
//      “展开其余 N 个分类”/“收起分类列表”，aria-expanded 与 aria-controls="settings-cat-list" 同步；
//      切换筛选重置为折叠态，新增分类后切到所属类型并展开列表，隐藏 / 显示 / 删除保持当前折叠态）。
//      tests/t233.mjs（页签：settings-tabs 容器 / settings-tab[data-tab=ledger|prefs|security|data|about]、aria-selected 与 .is-active、
//      同一时刻 DOM 里只有一个 [data-testid="group"]；其余页签的行与控件不在 DOM 里；切页签不改 location.hash、不压 history，
//      路由重新挂载默认回到「账本」；「导入 / 清空」后 ctx.refresh() 重新挂载仍停在「数据」页签）。
//      安全与提醒（T-228：security 组 / lock-open 行「应用锁」/ lock-dialog 表单（lock-pin / lock-confirm / lock-save，
//      已开启时 lock-disable → lock-pin → lock-disable-confirm）/ reminder-toggle 开关 / reminder-time）；
//      PIN 的加盐哈希在 store.setLock 里，页面只负责收集输入；锁屏本身在 js/app.js）
//      tests/t241.mjs（导入安全：import-preview 状态区始终可见；未选 / 无效文件时 import-run 禁用；选文件后预览
//      当前 → 导入后与新增 / 更新 / 删除条数并随 merge / replace 实时更新；import-backup 下载导入前备份；
//      replace 经 confirm-dialog 二次确认（含不可恢复与计数）；成功后 toast 摘要并留在「数据」页签、恢复未选文件态）。
//   - 每个 [data-testid="row"] 内恰好一个 <svg>（行首图标）；箭头、对勾一律用 CSS 画；功能面板放在行外的 .settings-row-block 里。
//   - cat-name / cat-kind / cat-add / budget-input / budget-save / theme-select / currency-select / 导入控件 挂载即可见可用。
//   - 分类图标只能点选：没有手填图标名的输入框，选中的图标名只保存在编辑器内部变量里（pickedIcon）。
//   - cat-add（“新增分类”）只负责展开编辑器；编辑器展开后唯一的提交按钮是 cat-add-save（“保存”）。
//     两者按展开状态互换：cat-add-save 只在展开时存在于 DOM，收起后不在 DOM 里（tests/t217.mjs）。
//   - 分类编辑器展开时压入一条历史记录（ui.openHistoryLayer）：安卓返回键只收起编辑器、不离开设置页，
//     与收起按钮走同一个 collapseEditor()。
//   - 账户弹层 [data-testid="accounts-sheet"] 关闭后约 120ms 内移出 DOM；每个 account-row 内恰好一个 <svg>。
//   - 周期记账弹层 [data-testid="rules-sheet"] 与账户弹层同一个外壳（presentSheet）；空态文案「还没有周期规则」；
//     表单 [data-testid="rule-dialog"] 由 openModal 打开（closeOnBackdrop: false），校验失败在表单内显示中文错误（rule-error）。
//   - 页签（T-250 设置页视觉与信息架构重做）：紧凑页头 [data-testid="settings-head"] 之下是 [data-testid="settings-tabs"]（role="tablist"），
//     4 个按钮 settings-tab[data-tab] 顺序为 账本 / 偏好 / 数据 / 关于；缺省「账本」。偏好页同时挂载「偏好」与「安全与提醒」两组，
//     其余页签只显示自己的组；每个页签 aria-controls 列出它控制的全部组卡片 id（settings-group-<name>）。
//     5 组卡片在挂载时一次构建（闭包 / sync 继续更新同一批节点），切页签只把当前页签的组 replaceChildren 进 groupsHost（.settings-groups），
//     其余组留在内存里不进入 DOM；切换只改内部状态与 DOM（不写 hash、不 pushState），离开「账本」时收起展开着的分类编辑器。
//     页签可用 ←/→/Home/End 键盘切换（roving tabindex）；当前页签带 .is-active 与 aria-selected="true"；根节点 data-tab 表示当前页签，
//     驱动页签下方装饰性水彩墨晕 .settings-wash 与页签墨色标记。大 Hero（品牌 + 概览）只在关于页挂载。
import { h, clear, mountView, openModal, openHistoryLayer, openPicker, openDatePicker, openTimePicker, pickerTrigger, setPickerTrigger, formatDateText, closeAllModals, todayISO, formatMoney, setAmountText } from '../ui.js';
import { parseAmount, formatAmount } from '../money.js';
import { budgetProgress, monthLabel, accountBalances } from '../stats.js';
import { icon, iconEl, hasIcon, categoryIconName } from '../icons.js';
import { DEFAULT_BOOK_ID, createStore } from '../store.js';
import { requestReminderPermission, scheduleDailyReminder, unregisterDailyReminder, syncDailyTipNotification, unregisterDailyTip, rememberNativeNotificationState, syncNativeDailyNotifications } from '../reminders.js';
import { dailyBaseForBudget, monthCapForBudget } from '../tips.js';
import { clearWeatherFailure } from '../weather.js';

const KIND_TEXT = { expense: '支出', income: '收入' };
// 展示在“关于”里的版本号（与 manifest 一致，由实现者同步维护）
const APP_VERSION = '1.0.0';
const STORAGE_KEY = 'qingji.v1';
// 负数金额前的减号（U+2212，与明细页 / 统计页一致；账户行余额例外，用 ASCII 减号紧跟数字）
const MINUS = '\u2212';
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
const FALLBACK_COLOR = '#868e96';
// 自定义分类的颜色：按已有个数轮换
const CUSTOM_COLORS = ['#5c7cfa', '#20c997', '#fcc419', '#fa5252', '#e599f7', '#339af0', '#94d82d', '#ffa94d', '#f06595', '#38d9a9'];
// 分类列表折叠（T-249）：默认只渲染当前筛选结果的前 6 个分类，其余由列表底部的折叠按钮展开
const CAT_FOLD_LIMIT = 6;
// 账户图标 / 配色：按账户名（默认账户的 id 与名称相同）
const ACCOUNT_ICONS = { 现金: 'cash', 微信: 'wechat', 支付宝: 'alipay', 银行卡: 'card' };
const ACCOUNT_COLORS = { 现金: '#f59e0b', 微信: '#07c160', 支付宝: '#1677ff', 银行卡: '#6366f1' };
// 分组行左侧图标方块的配色
const TONES = { primary: '#4f46e5', sky: '#0ea5e9', amber: '#f59e0b', violet: '#8b5cf6', emerald: '#10b981', teal: '#14b8a6', indigo: '#6366f1', rose: '#f43f5e', slate: '#64748b' };
// 图标选择器：按常用程度排列（5 列 × 5 行）；收入类图标选中时类型自动切到“收入”
const PICKER_ICONS = ['food', 'transport', 'shopping', 'house', 'fun', 'medical', 'edu', 'phone', 'gift', 'pet', 'travel', 'digital', 'clothes', 'receipt', 'wallet', 'card', 'cash', 'budget', 'category', 'sparkles', 'chart', 'salary', 'bonus', 'invest', 'redpacket'].filter(hasIcon);
const INCOME_ICONS = new Set(['salary', 'bonus', 'invest', 'redpacket', 'parttime']);
const ICON_LABELS = {
  food: '餐饮', transport: '交通', shopping: '购物', house: '居住', fun: '娱乐', medical: '医疗', edu: '教育', phone: '通讯',
  gift: '礼物', pet: '宠物', travel: '旅行', digital: '数码', clothes: '穿着', receipt: '票据', wallet: '钱包', card: '银行卡',
  cash: '现金', budget: '预算', category: '分类', sparkles: '闪光', palette: '调色', chart: '图表', calendar: '日历',
  salary: '工资', bonus: '奖金', invest: '理财', redpacket: '红包', parttime: '兼职', info: '提示', repeat: '重复',
};
// 图标选择器的提示文字：始终有选中项（没点过时默认选中第一个图标），点选后换成“已选「…」”
const defaultPickHint = (name) => `默认选中「${ICON_LABELS[name] || name}」，点图标可更换`;
const pickedHint = (name) => `已选「${ICON_LABELS[name] || name}」`;
// 账户弹层滑出动画时长（css/app.css 的 .accounts-sheet.is-closing），到点后无论如何都完成关闭
const SHEET_OUT_MS = 120;
// 周期规则：类型分段（与记录类型一致）、重复频率的选项文案、周几（周日 = 0）
const RULE_KINDS = [['expense', '支出'], ['income', '收入'], ['transfer', '转账']];
const FREQ_OPTIONS = [['daily', '每日'], ['weekly', '每周'], ['monthly', '每月']];
const WEEKDAY_TEXT = ['日', '一', '二', '三', '四', '五', '六'];
// 规则行左侧色块的配色：按类型（与分类色一致：支出暖色、收入冷色、转账靛蓝）
const RULE_KIND_COLORS = { expense: '#e8590c', income: '#1971c2', transfer: '#6366f1' };
// 设置页页签（T-250）：[data-tab, 按钮文案, 该页签挂载的分组名]；缺省停在「账本」
const TABS = [
  ['ledger', '账本', ['ledger']],
  ['prefs', '偏好', ['prefs', 'security']],
  ['data', '数据', ['data']],
  ['about', '关于', ['about']],
];
// 同一路由内 ctx.refresh() 重新挂载前记下的当前页签（导入 / 清空后留在原页签）；路由切换或刷新页面不会设置它，
// 所以切走再回来、刷新后都回到缺省「账本」。mount() 读取后立刻清空。
let pendingSettingsTab = null;

function tint(color) {
  return `${HEX_COLOR_RE.test(color || '') ? color : FALLBACK_COLOR}24`;
}

function categoryColor(category) {
  return HEX_COLOR_RE.test(category.color || '') ? category.color : FALLBACK_COLOR;
}

function messageOf(error, fallback) {
  return error && error.message ? error.message : fallback;
}

function pad2(value) {
  return String(value).padStart(2, '0');
}

// 带货币符号的金额：负数时在符号前加减号（formatMoney 只接受非负整数）
function signedMoney(cents, symbol) {
  return cents < 0 ? `${MINUS}${formatMoney(-cents, symbol)}` : formatMoney(cents, symbol);
}

function storageSizeText(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / 1024 / 1024).toFixed(2)} MB`;
}

function reducedMotion() {
  try {
    return typeof window.matchMedia === 'function' && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  } catch {
    return false;
  }
}

// 批量设置 CSS 自定义属性（h() 的 style 对象不一定支持 --xxx）
function vars(el, map) {
  for (const key of Object.keys(map)) el.style.setProperty(key, map[key]);
}

// 挂锁图标（icons.js 里没有 lock：行首需要一个且只需要一个 <svg>，这里直接画一个）
function lockIconNode(size = 20) {
  const NS = 'http://www.w3.org/2000/svg';
  const svg = document.createElementNS(NS, 'svg');
  svg.setAttribute('viewBox', '0 0 24 24');
  svg.setAttribute('width', String(size));
  svg.setAttribute('height', String(size));
  svg.setAttribute('class', 'icon');
  svg.setAttribute('fill', 'currentColor');
  svg.setAttribute('aria-hidden', 'true');
  svg.setAttribute('focusable', 'false');
  const shackle = document.createElementNS(NS, 'path');
  shackle.setAttribute('d', 'M7.5 10V7.5a4.5 4.5 0 0 1 9 0V10');
  shackle.setAttribute('fill', 'none');
  shackle.setAttribute('stroke', 'currentColor');
  shackle.setAttribute('stroke-width', '2.2');
  shackle.setAttribute('stroke-linecap', 'round');
  const body = document.createElementNS(NS, 'path');
  body.setAttribute('d', 'M6 9.5h12A2.5 2.5 0 0 1 20.5 12v8A2.5 2.5 0 0 1 18 22.5H6A2.5 2.5 0 0 1 3.5 20v-8A2.5 2.5 0 0 1 6 9.5Z');
  const keyhole = document.createElementNS(NS, 'path');
  keyhole.setAttribute('d', 'M12 13.2a1.7 1.7 0 0 0-.85 3.17V18a.85.85 0 0 0 1.7 0v-1.63A1.7 1.7 0 0 0 12 13.2Z');
  keyhole.setAttribute('fill', '#ffffff');
  svg.append(shackle, body, keyhole);
  return svg;
}

// 应用图标（T-250）：浅色纸感 tile + 深墨手账本标记。全部自绘、显式填色：
// 旧实现把 icon('add') 的白色描边塞进浅色 tile，图标被内层 stroke="currentColor" 覆盖成白字而看不见。
// 渐变 id 在页面内唯一：设置页同一时刻只挂载一份。
function logoSvg() {
  return (
    '<svg viewBox="0 0 48 48" width="52" height="52" aria-hidden="true" focusable="false">' +
    '<defs>' +
    '<linearGradient id="qingji-logo-tile" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fffdf8"/><stop offset="1" stop-color="#efe3cd"/></linearGradient>' +
    '<linearGradient id="qingji-logo-cover" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#342b21"/><stop offset="1" stop-color="#241c15"/></linearGradient>' +
    '</defs>' +
    '<rect x="1" y="1" width="46" height="46" rx="13" fill="url(#qingji-logo-tile)"/>' +
    '<rect x="1.75" y="1.75" width="44.5" height="44.5" rx="12.25" fill="none" stroke="#cbb894" stroke-width="1.1"/>' +
    '<rect x="11.2" y="8.4" width="25.6" height="31.2" rx="3.6" fill="url(#qingji-logo-cover)"/>' +
    '<path d="M11.2 12a3.6 3.6 0 0 1 3.6-3.6h1.8v31.2h-1.8a3.6 3.6 0 0 1-3.6-3.6z" fill="#1b140e"/>' +
    '<circle cx="14.7" cy="14.2" r="0.85" fill="#e8d8bb"/><circle cx="14.7" cy="20" r="0.85" fill="#e8d8bb"/><circle cx="14.7" cy="25.8" r="0.85" fill="#e8d8bb"/>' +
    '<rect x="18.6" y="14.6" width="12.6" height="9" rx="1.4" fill="#fbf3e3"/>' +
    '<path d="M21 17.6h7.8M21 20.2h5" fill="none" stroke="#2b2219" stroke-width="1.35" stroke-linecap="round"/>' +
    '<path d="M32.3 8.4h3v9.6l-1.5-1.35-1.5 1.35z" fill="#bf4638"/>' +
    '<path d="M17.6 32.6h14.4M17.6 35.2h10.2" fill="none" stroke="#e8d8bb" stroke-width="1.25" stroke-linecap="round" opacity="0.78"/>' +
    '</svg>'
  );
}

// 账本图标：icons.js 里没有账本图标（且不在本卡可改范围），这里内联一个 24 网格的线描笔记本。
// class 同时带 icon（沿用各处对 .icon 的尺寸规则）和 icon-stroke（css/app.css：描边、不填充）
function bookIconEl(size) {
  const tpl = document.createElement('template');
  tpl.innerHTML =
    `<svg viewBox="0 0 24 24" width="${size}" height="${size}" class="icon icon-stroke" aria-hidden="true" focusable="false">` +
    '<rect x="4.5" y="3" width="15" height="18" rx="2.5"/><path d="M8.5 3v18"/><path d="M12.5 8.5h4M12.5 12.5h4"/>' +
    '</svg>';
  return tpl.content.firstElementChild;
}

// 把文件保存为下载（JSON / CSV 导出）
function download(filename, content, type) {
  const blob = new Blob([content], { type });
  const url = URL.createObjectURL(blob);
  const link = h('a', { href: url, download: filename });
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

/**
 * 挂载设置页。
 * @param {HTMLElement} container 视图容器（#view）
 * @param {{ store: object, toast: Function, confirm: Function, categories: Function, settings: Function, refresh: Function }} ctx app.js 注入的上下文
 * @returns {{ unmount: Function }}
 */
export function mount(container, ctx) {
  const store = ctx.store;
  const today = todayISO();
  const now = new Date();
  const ym = { year: now.getFullYear(), month: now.getMonth() + 1 };
  const monthKeyText = `${ym.year}-${pad2(ym.month)}`;
  // 本页状态：分类列表的类型筛选、分类列表是否展开（T-249）、编辑器是否展开、最近一次新增的分类（用于高亮）
  const page = { catFilter: 'all', catListExpanded: false, expanded: false };
  // 展开中的分类编辑器占用的历史记录（openHistoryLayer）；null 表示编辑器没有占用记录
  let editorLayer = null;
  // 打开中的底部弹层（presentSheet 的返回值 { el, backdrop, close, dismiss }）：账户管理 / 周期记账各自同一时刻最多一个；
  // rulesListEl 是周期记账弹层里的列表容器（弹层关闭后置回 null，此时 renderRules 只更新入口行的“N 条”）
  let accountsSheet = null;
  let rulesSheet = null;
  let rulesListEl = null;
  // 回收站弹层（presentSheet 的返回值）及其中的列表 / 底部说明 / 「清空回收站」按钮；弹层关闭后 trashSheet 置回 null
  let trashSheet = null;
  let trashListEl = null;
  let trashFootEl = null;
  let trashEmptyBtn = null;
  // 对话框 / 弹层内标题的 id 序号：每次打开递增，避免页面上出现重复 id
  let dialogSeq = 0;
  // 账本弹层（presentSheet 的返回值）与其中的列表；弹层关闭后 bookSheet / bookListEl 置回 null
  let bookSheet = null;
  let bookListEl = null;
  // 当前页签（T-233）：ledger / prefs / security / data / about；页签栏、分组卡片与 activateTab 见文件末尾「页签与挂载」
  let activeTab = null;

  // ---------- 头卡（T-250：仅关于页；浅纸账页 + 深墨账本标记 + 朱红小印） ----------

  const heroMark = h('span', { class: 'settings-hero-mark', 'aria-hidden': 'true' });
  heroMark.innerHTML = icon('sparkles', { size: 160 });
  const sealEl = h('span', { class: 'settings-hero-seal', 'aria-hidden': 'true' });
  const logoEl = h('span', { class: 'settings-logo', 'aria-hidden': 'true' });
  logoEl.innerHTML = logoSvg();
  const todayChipEl = h('span', { class: 'settings-hero-chip' });
  const monthChipEl = h('span', { class: 'settings-hero-chip' });
  const todayExpenseEl = h('span', { class: 'settings-stat-value amount' });
  const monthExpenseEl = h('span', { class: 'settings-stat-value amount' });
  const netWorthEl = h('span', { class: 'settings-stat-value amount' });
  const heroStat = (label, valueEl) => h('div', { class: 'settings-stat' }, h('span', { class: 'settings-stat-label' }, label), valueEl);
  const heroDivider = () => h('span', { class: 'settings-divider', 'aria-hidden': 'true' });
  const heroEl = h(
    'section',
    { class: 'settings-hero', 'data-testid': 'profile', 'aria-label': '概览' },
    heroMark,
    sealEl,
    h(
      'div',
      { class: 'settings-brand' },
      logoEl,
      h('div', { class: 'settings-brand-text' }, h('span', { class: 'settings-brand-name' }, '轻记'), h('span', { class: 'settings-brand-tag' }, '记好每一笔，看清每一分')),
    ),
    h('div', { class: 'settings-hero-chips' }, todayChipEl, monthChipEl),
    h('div', { class: 'settings-hero-stats' }, heroStat('今日支出', todayExpenseEl), heroDivider(), heroStat('本月支出', monthExpenseEl), heroDivider(), heroStat('净资产', netWorthEl)),
  );

  // 写入数字并在数值变化时弹一下（.pop）
  function setStat(el, text, tone) {
    if (el.textContent !== text) {
      setAmountText(el, text);
      el.classList.remove('pop');
      void el.offsetWidth;
      el.classList.add('pop');
    }
    el.classList.toggle('is-negative', tone === 'negative');
    el.classList.toggle('is-positive', tone === 'positive');
  }

  // ---------- 通用：分组卡片与行 ----------

  // 一行：图标方块 | 标题 / 副标题 | 右侧值 / 控件 / 箭头。onClick 存在时整行是一个按钮（testid 放在按钮上），
  // 否则 testidInner 放在行内容上；block 是行下方的功能面板（不含在行内容的 svg 计数里也不会多出 svg）
  // iconNode：行首图标不是 icons.js 里的图标时，直接传入一个 <svg> 节点（账本行）
  function row({ iconName, iconNode, tone, title, subEl, sub, valueEl, value, end, block, testid, testidInner, onClick }) {
    const color = TONES[tone] || TONES.primary;
    const tile = h('span', { class: 'settings-row-icon', 'aria-hidden': 'true' }, iconNode || iconEl(iconName, { size: 20 }));
    vars(tile, { '--row-color': color });
    const main = h(
      'div',
      { class: 'settings-row-main' },
      h('span', { class: 'settings-row-title' }, title),
      subEl || (sub ? h('span', { class: 'settings-row-sub' }, sub) : null),
    );
    const endEl = h(
      'div',
      { class: 'settings-row-end' },
      valueEl || (value !== undefined ? h('span', { class: 'settings-row-value' }, value) : null),
      end || null,
      onClick ? h('span', { class: 'settings-chevron', 'aria-hidden': 'true' }) : null,
    );
    const inner = onClick
      ? h('button', { class: 'settings-row-inner settings-row-btn', type: 'button', 'data-testid': testid, onclick: onClick }, tile, main, endEl)
      : h('div', { class: 'settings-row-inner', 'data-testid': testidInner }, tile, main, endEl);
    return h('div', { class: 'settings-row', 'data-testid': 'row' }, inner, block ? h('div', { class: 'settings-row-block' }, block) : null);
  }

  // 分组卡片：标题 + 一句说明（.settings-group-desc，T-250）+ 行/面板；--i 控制首屏错峰上浮
  function group(name, title, desc, index, ...body) {
    const el = h(
      'section',
      { class: 'card settings-group', 'data-testid': 'group', 'data-name': name },
      h('header', { class: 'settings-group-head' }, h('h2', { class: 'settings-group-title' }, title), h('p', { class: 'settings-group-desc' }, desc)),
      h('div', { class: 'settings-group-body' }, ...body),
    );
    vars(el, { '--i': String(index) });
    return el;
  }

  // 底部弹层的外壳（账户管理 / 周期记账共用）：复用 openModal —— 遮罩、历史条目（返回键只关弹层）、关闭后移除 DOM、
  // 路由切换时的历史清理都由它负责；面板是底部滑入的 .sheet（与明细页筛选弹层同款：滑入 + 遮罩模糊）。
  // 这里补上“点遮罩 / Escape 关闭”，并统一走带 120ms 滑出动画的 dismiss()；onClose 在弹层移出 DOM 后调用（任何关闭方式都会调用）
  function presentSheet(body, { className, testid, titleId, onClose }) {
    let timer = 0;
    let closing = false;
    let finished = false;
    const modal = openModal(body, {
      attrs: { class: className, 'data-testid': testid, 'aria-labelledby': titleId },
      closeOnBackdrop: false,
      onClose: () => {
        window.clearTimeout(timer);
        onClose();
      },
    });
    // 关闭弹层：先播放 120ms 的滑出动画（.is-closing），动画结束或到点后走 modal.close()（history.back() → popstate → 移除 DOM）
    function dismiss() {
      if (closing) return;
      closing = true;
      const finish = () => {
        if (finished) return;
        finished = true;
        window.clearTimeout(timer);
        modal.close();
      };
      if (reducedMotion()) {
        finish();
        return;
      }
      modal.el.classList.add('is-closing');
      modal.backdrop.classList.add('is-closing');
      modal.el.addEventListener('animationend', (event) => {
        if (event.target === modal.el && event.animationName === 'sheet-out') finish();
      });
      timer = window.setTimeout(finish, SHEET_OUT_MS);
    }
    modal.backdrop.classList.add('sheet-backdrop');
    modal.backdrop.addEventListener('click', (event) => {
      if (event.target === modal.backdrop) dismiss();
    });
    body.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        dismiss();
      }
    });
    return { ...modal, dismiss };
  }

  // ---------- 账本 ----------

  // 多账本：「账本」组第一行打开底部弹层；弹层里点一行切换到这个账本，每行右侧「改名 / 删除」是独立的图标按钮。
  // 记录按 bookId 归属账本，明细 / 统计 / 记一笔都只看当前账本（store.listRecords() 默认只返回当前账本的记录），
  // 切换后各页面在进入时重新读取，这里只需刷新设置页自己的汇总
  const booksSubEl = h('span', { class: 'settings-row-sub' });
  const bookRow = row({ iconNode: bookIconEl(20), tone: 'indigo', title: '账本', subEl: booksSubEl, testid: 'book-open', onClick: () => openBooksSheet() });

  // 入口行副标题：当前账本名 · 账本数
  function booksSubText() {
    const books = store.listBooks();
    const activeId = store.getActiveBookId();
    const active = books.find((book) => book.id === activeId);
    return `当前「${active ? active.name : '日常'}」 · 共 ${books.length} 本`;
  }

  // 账本行：[点这一块切换] 图标 | 名称 / N 笔记录 · 当前账本 | 对勾 …… 改名 / 删除
  // 行本身不是按钮：切换区域与两个操作各占一个 ≥ 46px 的按钮（测试点行中央 = 切换）；默认账本不能删除，所以没有删除按钮
  function bookRowEl(book, count, index) {
    const active = book.id === store.getActiveBookId();
    const tile = h('span', { class: 'book-row-icon', 'aria-hidden': 'true' }, bookIconEl(20));
    vars(tile, { '--row-color': active ? TONES.primary : TONES.slate });
    const main = h(
      'button',
      { class: 'book-row-main', type: 'button', 'aria-pressed': active ? 'true' : 'false', onclick: () => switchBook(book.id) },
      tile,
      h('span', { class: 'book-row-text' }, h('span', { class: 'book-row-name' }, book.name), h('span', { class: 'book-row-sub' }, `${count} 笔记录${active ? ' · 当前账本' : ''}`)),
      h('span', { class: 'book-row-check', 'aria-hidden': 'true' }),
    );
    const rowEl = h(
      'li',
      { class: `book-row${active ? ' is-active' : ''}`, 'data-testid': 'book-row', 'data-id': book.id, 'data-name': book.name },
      main,
      h(
        'button',
        { class: 'icon-btn book-row-btn', type: 'button', 'data-testid': 'book-rename', 'aria-label': `修改账本「${book.name}」的名称`, title: '改名', onclick: () => openBookDialog(book) },
        iconEl('pencil', { size: 20 }),
      ),
      book.id === DEFAULT_BOOK_ID
        ? null
        : h('button', { class: 'icon-btn book-row-btn book-row-delete', type: 'button', 'data-testid': 'book-delete', 'aria-label': `删除账本「${book.name}」`, title: '删除', onclick: () => removeBook(book) }, iconEl('trash', { size: 20 })),
    );
    vars(rowEl, { '--n': String(index) });
    return rowEl;
  }

  // 刷新入口行副标题；弹层打开时同时重建列表（每行的记录数按全部账本统计）
  function renderBooks() {
    booksSubEl.textContent = booksSubText();
    if (!bookSheet) return;
    const counts = new Map();
    for (const record of store.listRecords({ book: 'all' })) counts.set(record.bookId, (counts.get(record.bookId) || 0) + 1);
    clear(bookListEl);
    store.listBooks().forEach((book, index) => bookListEl.appendChild(bookRowEl(book, counts.get(book.id) || 0, index)));
  }

  // 账本弹层：标题 / 关闭 | 账本列表 | 底部「新建账本」。外壳与账户管理共用 presentSheet（点遮罩 / 返回键 / 关闭按钮都带滑出动画）
  function openBooksSheet() {
    if (bookSheet) return;
    const titleId = `qingji-books-title-${(dialogSeq += 1)}`;
    bookListEl = h('ul', { class: 'book-list' });
    const body = h(
      'div',
      { class: 'books-body' },
      h('div', { class: 'sheet-handle', 'aria-hidden': 'true' }),
      h(
        'div',
        { class: 'sheet-head' },
        h('div', { class: 'sheet-heading' }, h('h2', { class: 'sheet-title', id: titleId }, '账本'), h('p', { class: 'sheet-sub' }, '点账本切换到它，各账本的记录分开记、分开统计')),
        h('button', { class: 'icon-btn', type: 'button', 'data-testid': 'book-close', 'aria-label': '关闭账本列表', onclick: () => bookSheet && bookSheet.dismiss() }, iconEl('close', { size: 22 })),
      ),
      h('div', { class: 'sheet-scroll' }, bookListEl),
      h('div', { class: 'sheet-actions' }, h('button', { class: 'btn btn-primary', type: 'button', 'data-testid': 'book-add', onclick: () => openBookDialog() }, bookIconEl(18), '新建账本')),
    );

    bookSheet = presentSheet(body, {
      className: 'sheet books-sheet',
      testid: 'book-sheet',
      titleId,
      onClose: () => {
        bookSheet = null;
        bookListEl = null;
      },
    });
    renderBooks();
  }

  // 切换当前账本：关掉弹层、提示、刷新本页汇总；明细 / 统计页在进入时按新的当前账本重新读取
  function switchBook(id) {
    if (bookSheet) bookSheet.dismiss();
    if (id === store.getActiveBookId()) return;
    try {
      store.setActiveBook(id);
    } catch (error) {
      ctx.toast(messageOf(error, '切换账本失败，请重试'));
      sync({ animate: false });
      return;
    }
    const book = store.getBook(id);
    ctx.toast(`已切换到「${book ? book.name : '日常'}」`);
    sync({ animate: false });
  }

  // 新建 / 改名共用的对话框（openModal，点遮罩不关闭）：传入 book 是改名，否则是新建。
  // 名称校验（非空、最多 12 个字、不重名）由 store 负责，失败时在表单内显示中文错误；成功后关闭对话框并刷新列表
  function openBookDialog(book) {
    const renaming = Boolean(book);
    const seq = (dialogSeq += 1);
    const ids = { title: `qingji-book-title-${seq}`, name: `qingji-book-name-${seq}`, error: `qingji-book-error-${seq}` };
    const inputEl = h('input', {
      type: 'text',
      id: ids.name,
      'data-testid': 'book-name',
      maxlength: '24',
      value: renaming ? book.name : '',
      autocomplete: 'off',
      enterkeyhint: 'done',
      // openModal 会在 rAF 里聚焦带 [autofocus] 的控件
      autofocus: true,
      placeholder: '例如：旅行、出差',
      'aria-describedby': ids.error,
    });
    const errorEl = h('p', { class: 'book-error', id: ids.error, 'data-testid': 'book-error', role: 'alert' });

    function save() {
      const name = inputEl.value.trim();
      try {
        if (renaming) store.renameBook(book.id, name);
        else store.addBook({ name });
      } catch (error) {
        errorEl.textContent = messageOf(error, '保存失败，请重试');
        inputEl.focus();
        return;
      }
      modal.close();
      renderBooks();
    }

    const tile = h('span', { class: 'account-dialog-icon', 'aria-hidden': 'true' }, bookIconEl(22));
    vars(tile, { '--row-color': TONES.indigo });
    const form = h(
      'form',
      {
        class: 'book-dialog',
        novalidate: true,
        onsubmit: (event) => {
          event.preventDefault();
          save();
        },
      },
      h('div', { class: 'account-dialog-head' }, tile, h('div', { class: 'account-dialog-text' }, h('h2', { class: 'dialog-title', id: ids.title }, renaming ? '修改账本名称' : '新建账本'), h('p', { class: 'dialog-message' }, renaming ? `账本「${book.name}」里的记录不受影响` : '新账本从空开始记，随时可以切换'))),
      h('div', { class: 'field' }, h('label', { class: 'field-label', for: ids.name }, '账本名称'), inputEl, errorEl),
      h(
        'div',
        { class: 'dialog-actions' },
        h('button', { class: 'btn btn-ghost', type: 'button', 'data-testid': 'book-cancel', onclick: () => modal.close() }, '取消'),
        h('button', { class: 'btn btn-primary', type: 'submit', 'data-testid': 'book-save' }, renaming ? '保存' : '新建'),
      ),
    );
    const modal = openModal(form, { attrs: { 'data-testid': 'book-dialog', 'aria-labelledby': ids.title }, closeOnBackdrop: false });
  }

  // 删除账本：先确认；账本里还有记录时 store 会拒绝（提示里带记录数），只有空账本能删
  async function removeBook(book) {
    const ok = await ctx.confirm({ title: `删除账本「${book.name}」？`, message: '只有空账本才能删除；账本里的周期规则会移到默认账本。', confirmText: '删除', danger: true });
    if (!ok) return;
    try {
      store.deleteBook(book.id);
    } catch (error) {
      ctx.toast(messageOf(error, '删除失败，请重试'));
      return;
    }
    ctx.toast(`已删除账本「${book.name}」`);
    renderBooks();
  }

  // ---------- 本月预算 ----------

  const budgetCurrencyEl = h('span', { class: 'budget-currency', 'aria-hidden': 'true' }, '¥');
  const budgetInput = h('input', {
    type: 'text',
    inputmode: 'decimal',
    id: 'settings-budget-input',
    'data-testid': 'budget-input',
    placeholder: '如 1000',
    'aria-label': '本月预算金额',
    autocomplete: 'off',
    enterkeyhint: 'done',
  });
  const budgetSave = h('button', { class: 'btn btn-primary budget-save', type: 'submit', 'data-testid': 'budget-save' }, '保存');
  // 显式清除：空值保存不再静默清空预算，只有点击这里并在确认框里确认后才会把本月预算归零
  const budgetClear = h('button', { class: 'btn btn-ghost budget-clear', type: 'button', 'data-testid': 'budget-clear', onclick: () => clearBudget() }, '清除预算');
  const budgetClearRow = h('div', { class: 'budget-clear-row', hidden: true }, budgetClear);
  const budgetForm = h(
    'form',
    {
      class: 'budget-form',
      novalidate: true,
      onsubmit: (event) => {
        event.preventDefault();
        saveBudget();
      },
    },
    h('label', { class: 'budget-input-wrap', for: 'settings-budget-input' }, budgetCurrencyEl, budgetInput),
    budgetSave,
  );
  // 月储蓄目标（T-251）：与预算输入同一行式；目标不能超过当月预算，0 表示清除
  const goalCurrencyEl = h('span', { class: 'budget-currency', 'aria-hidden': 'true' }, '¥');
  const goalInput = h('input', {
    type: 'text',
    inputmode: 'decimal',
    id: 'settings-goal-input',
    'data-testid': 'goal-input',
    placeholder: '如 200',
    'aria-label': '月储蓄目标金额',
    autocomplete: 'off',
    enterkeyhint: 'done',
  });
  const goalSave = h('button', { class: 'btn btn-primary budget-save goal-save', type: 'submit', 'data-testid': 'goal-save' }, '保存目标');
  const goalForm = h(
    'form',
    {
      class: 'budget-form goal-form',
      novalidate: true,
      onsubmit: (event) => {
        event.preventDefault();
        saveGoal();
      },
    },
    h('label', { class: 'budget-input-wrap', for: 'settings-goal-input' }, goalCurrencyEl, goalInput),
    goalSave,
  );
  const goalHintEl = h('p', { class: 'budget-goal-hint', 'data-testid': 'goal-hint' });
  const budgetStatusEl = h('span', { class: 'budget-status', 'data-testid': 'budget-status' });
  const budgetCapEl = h('span', { class: 'budget-cap', 'data-testid': 'budget-cap' });
  const spentEl = h('span', { class: 'budget-stat-value', 'data-testid': 'budget-spent' });
  const remainLabelEl = h('span', { class: 'budget-stat-label' }, '剩余');
  const remainEl = h('span', { class: 'budget-stat-value', 'data-testid': 'budget-remaining' });
  const budgetBarFill = h('span', { class: 'budget-bar-fill' });
  const budgetBar = h(
    'div',
    { class: 'budget-bar', 'data-testid': 'budget-bar', role: 'progressbar', 'aria-label': '预算使用进度', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' },
    budgetBarFill,
  );
  const budgetDailyEl = h('p', { class: 'budget-daily', 'data-testid': 'budget-daily', 'aria-live': 'polite' });
  const budgetValueEl = h('span', { class: 'settings-row-value is-strong', 'data-testid': 'budget-summary-value' });
  const budgetSubEl = h('span', { class: 'settings-row-sub' });
  const budgetRow = row({
    iconName: 'budget',
    tone: 'primary',
    title: '本月预算',
    subEl: budgetSubEl,
    valueEl: budgetValueEl,
    testidInner: 'budget-summary',
    block: h(
      'div',
      { class: 'budget-editor' },
      budgetForm,
      budgetClearRow,
      goalForm,
      goalHintEl,
      h('div', { class: 'budget-summary' }, h('div', { class: 'budget-stat' }, h('span', { class: 'budget-stat-label' }, '已花'), spentEl), h('div', { class: 'budget-stat' }, remainLabelEl, remainEl)),
      h('div', { class: 'budget-meta' }, budgetStatusEl, budgetCapEl),
      budgetBar,
      budgetDailyEl,
    ),
  });

  function saveBudget() {
    const text = budgetInput.value.trim();
    if (text === '') {
      // 空值不再静默清除预算：提示校验错误并保留原预算；要清除请点「清除预算」并确认
      ctx.toast('预算金额不能为空，请输入金额；如需取消预算，请点「清除预算」');
      return;
    }
    const cents = parseAmount(text);
    if (cents === null || cents < 0) {
      ctx.toast('请输入正确的预算金额');
      return;
    }
    try {
      store.setBudget(monthKeyText, cents);
    } catch (error) {
      ctx.toast(messageOf(error, '预算保存失败，请重试'));
      return;
    }
    ctx.toast('预算已保存');
    budgetInput.value = '';
    sync();
    reconcileTipNotification();
  }

  function saveGoal() {
    const text = goalInput.value.trim();
    if (text === '') {
      ctx.toast('请输入正确的储蓄目标金额');
      return;
    }
    const cents = parseAmount(text);
    if (cents === null || cents < 0) {
      ctx.toast('请输入正确的储蓄目标金额');
      return;
    }
    try {
      store.setMonthGoal(monthKeyText, cents);
    } catch (error) {
      ctx.toast(messageOf(error, '储蓄目标保存失败，请重试'));
      return;
    }
    goalInput.value = '';
    ctx.toast(cents === 0 ? '已清除本月储蓄目标' : '储蓄目标已保存');
    sync();
  }

  async function clearBudget() {
    const label = monthLabel(ym.year, ym.month);
    const ok = await ctx.confirm({
      title: `清除${label}的预算？`,
      message: '清除后本月预算将回到「未设置」，已记录的花销不受影响。之后仍可随时重新设置预算。',
      confirmText: '清除预算',
      danger: true,
    });
    if (!ok) return;
    try {
      store.setBudget(monthKeyText, 0);
    } catch (error) {
      ctx.toast(messageOf(error, '预算清除失败，请重试'));
      return;
    }
    budgetInput.value = '';
    ctx.toast('已清除本月预算');
    sync();
    reconcileTipNotification();
  }

  function renderBudget(currency, animate) {
    const budgetCents = store.getBudget(monthKeyText) || 0;
    const goalCents = store.getMonthGoal(monthKeyText) || 0;
    const progress = budgetProgress(store.listRecords(ym), { ...ym, budgetCents, today });
    const hasBudget = budgetCents > 0;
    const capCents = hasBudget ? monthCapForBudget(budgetCents) : 0;
    const goalOverBudget = hasBudget && goalCents > budgetCents;
    const dailyBase = hasBudget
      ? dailyBaseForBudget({ budgetCents, goalCents, spentCents: progress.spent, daysLeft: progress.daysLeft })
      : 0;
    budgetClearRow.hidden = !hasBudget;
    budgetClear.disabled = !hasBudget;
    const ratio = hasBudget ? progress.ratio : 0;
    const percent = Math.round(ratio * 100);
    const over = hasBudget && progress.spent > budgetCents;
    const label = monthLabel(ym.year, ym.month);
    budgetCurrencyEl.textContent = currency;
    goalCurrencyEl.textContent = currency;
    budgetValueEl.textContent = hasBudget ? formatMoney(budgetCents, currency) : '未设置';
    budgetValueEl.classList.toggle('is-muted', !hasBudget);
    budgetSubEl.textContent = hasBudget ? `已用 ${percent}% · ${label}` : `设置${label}的支出预算`;
    spentEl.textContent = formatMoney(progress.spent, currency);
    remainLabelEl.textContent = over ? '超支' : '剩余';
    // 没设预算时 budgetProgress 算出的 remaining 是负数，formatMoney 不接受负数：显示占位符
    remainEl.textContent = hasBudget ? formatMoney(over ? progress.spent - budgetCents : progress.remaining, currency) : '—';
    remainEl.classList.toggle('over', over);
    budgetBar.setAttribute('aria-valuenow', String(Math.min(100, Math.max(0, percent))));
    budgetBar.setAttribute('aria-valuetext', hasBudget ? `已用 ${percent}%` : '未设置预算');
    budgetBarFill.classList.toggle('over', over);
    budgetBarFill.classList.toggle('is-near', !over && ratio >= 0.8);
    // 月储蓄目标提示（T-251）：无预算 / 未设 / 已预留 / 高于预算
    if (!hasBudget) goalHintEl.textContent = '先设置本月预算，再设置月储蓄目标';
    else if (goalCents === 0) goalHintEl.textContent = '未设月储蓄目标，可设置每月想留下的钱';
    else if (goalOverBudget) goalHintEl.textContent = `已预留 ${formatMoney(goalCents, currency)}，高于月预算`;
    else goalHintEl.textContent = `已预留 ${formatMoney(goalCents, currency)}，按剩余天数安排每天可用`;
    goalHintEl.classList.toggle('is-warn', goalOverBudget);
    budgetStatusEl.textContent = !hasBudget ? '未设置预算' : goalOverBudget ? '月储蓄目标高于月预算' : progress.spent > capCents ? '已超月宽限上限' : '预算内';
    budgetStatusEl.classList.toggle('is-warn', goalOverBudget || (hasBudget && progress.spent > capCents));
    budgetCapEl.textContent = hasBudget ? `月宽限上限 ${formatMoney(capCents, currency)}` : '月宽限上限 —';
    const width = `${Math.min(100, Math.max(0, ratio * 100))}%`;
    if (!animate) {
      budgetBarFill.style.width = width;
    } else {
      // 进度条先停在 0，下一帧再设为实际比例，由 CSS 过渡画出增长动画
      budgetBarFill.style.width = '0%';
      requestAnimationFrame(() => {
        budgetBarFill.style.width = width;
      });
    }
    if (!hasBudget) budgetDailyEl.textContent = '设置预算后，这里会显示本月还剩几天、日均可用多少';
    else if (goalOverBudget) budgetDailyEl.textContent = `月储蓄目标高于月预算，日均按 ${formatMoney(dailyBase, currency)} 计算`;
    else if (progress.remaining <= 0) budgetDailyEl.textContent = `本月已超支，接下来 ${progress.daysLeft} 天量入为出`;
    else budgetDailyEl.textContent = `本月还剩 ${progress.daysLeft} 天，日均可用 ${formatMoney(dailyBase, currency)}`;
  }

  // ---------- 账户管理 ----------

  const accountsSubEl = h('span', { class: 'settings-row-sub' });
  const accountsRow = row({ iconName: 'wallet', tone: 'sky', title: '账户管理', subEl: accountsSubEl, testid: 'accounts-open', onClick: () => openAccountsSheet() });

  function openAccountsSheet() {
    if (accountsSheet) return;
    const currency = ctx.settings().currency || '¥';
    const titleId = `qingji-accounts-title-${(dialogSeq += 1)}`;
    const listEl = h('div', { class: 'account-list' });
    const footEl = h('p', { class: 'sheet-foot' });

    // 账户行：图标 | 名称 / 初始 · 收入 · 支出 | 余额（行内只有一个 <svg>；负数用 ASCII 减号紧跟数字）
    function accountRowEl(item, highlight, index) {
      const tile = h('span', { class: 'account-row-icon', 'aria-hidden': 'true' }, iconEl(ACCOUNT_ICONS[item.name] || 'wallet', { size: 20 }));
      vars(tile, { '--row-color': ACCOUNT_COLORS[item.name] || TONES.primary });
      const negative = item.balanceCents < 0;
      const number = `${negative ? '-' : ''}${formatAmount(Math.abs(item.balanceCents))}`;
      const balanceEl = h('span', { class: `account-row-balance${negative ? ' is-negative' : ' is-positive'}`, 'data-testid': 'account-row-balance' }, h('span', { class: 'account-row-currency', 'aria-hidden': 'true' }, currency), number);
      if (highlight) balanceEl.classList.add('pop');
      const rowEl = h(
        'button',
        {
          class: 'account-row',
          type: 'button',
          'data-testid': 'account-row',
          'data-id': item.id,
          'aria-label': `${item.name}，余额 ${currency}${number}，设置初始余额`,
          onclick: () => openInitialDialog(item, renderRows),
        },
        tile,
        h(
          'span',
          { class: 'account-row-main' },
          h('span', { class: 'account-row-name' }, item.name),
          h(
            'span',
            { class: 'account-row-sub' },
            // 三段各自不换行，段与段之间留一个空格作为换行点（分隔点跟着后一段走）：金额较长时不会被省略号截掉
            h('span', { class: 'account-sub-part' }, `初始 ${formatMoney(item.initialCents, currency)}`),
            ' ',
            h('span', { class: 'account-sub-part' }, `· 收入 ${formatMoney(item.incomeCents, currency)}`),
            ' ',
            h('span', { class: 'account-sub-part' }, `· 支出 ${formatMoney(item.expenseCents, currency)}`),
          ),
        ),
        balanceEl,
      );
      vars(rowEl, { '--n': String(index) });
      return rowEl;
    }

    function renderRows(highlightId = '') {
      const balances = accountBalances(store.listRecords(), store.getAccounts());
      clear(listEl);
      balances.forEach((item, index) => listEl.appendChild(accountRowEl(item, item.id === highlightId, index)));
      const net = balances.reduce((sum, item) => sum + item.balanceCents, 0);
      footEl.textContent = `共 ${balances.length} 个账户 · 净资产 ${signedMoney(net, currency)}`;
    }

    const body = h(
      'div',
      { class: 'accounts-body' },
      h('div', { class: 'sheet-handle', 'aria-hidden': 'true' }),
      h(
        'div',
        { class: 'sheet-head' },
        h(
          'div',
          { class: 'sheet-heading' },
          h('h2', { class: 'sheet-title', id: titleId }, '账户管理'),
          // 副标题分两行：操作说明 + 余额公式，避免在窄屏上被挤成孤字换行
          h('p', { class: 'sheet-sub' }, h('span', null, '点账户设置初始余额'), h('span', { class: 'sheet-sub-formula' }, '余额 = 初始余额 + 收入 − 支出')),
        ),
        h('button', { class: 'icon-btn', type: 'button', 'data-testid': 'accounts-close', 'aria-label': '关闭账户管理', onclick: () => accountsSheet && accountsSheet.dismiss() }, iconEl('close', { size: 22 })),
      ),
      h('div', { class: 'sheet-scroll' }, listEl),
      footEl,
    );

    accountsSheet = presentSheet(body, {
      className: 'sheet accounts-sheet',
      testid: 'accounts-sheet',
      titleId,
      onClose: () => {
        accountsSheet = null;
      },
    });
    renderRows();
  }

  // 初始余额对话框：输入 → 实时预览“保存后余额”；保存后关闭对话框、刷新弹层里的行（余额弹一下）与头卡
  function openInitialDialog(item, rerender) {
    const currency = ctx.settings().currency || '¥';
    const seq = (dialogSeq += 1);
    const ids = { title: `qingji-account-title-${seq}`, input: `qingji-initial-${seq}`, preview: `qingji-initial-preview-${seq}` };
    const inputEl = h('input', {
      type: 'text',
      inputmode: 'decimal',
      id: ids.input,
      'data-testid': 'account-initial',
      value: formatAmount(item.initialCents),
      autocomplete: 'off',
      enterkeyhint: 'done',
      'aria-describedby': ids.preview,
    });
    const previewEl = h('p', { class: 'account-preview', id: ids.preview, 'aria-live': 'polite' });
    const flow = item.incomeCents - item.expenseCents;
    const preview = () => {
      const cents = parseAmount(inputEl.value.trim());
      if (cents === null) {
        previewEl.textContent = '请输入 0 或正数，最多两位小数';
        previewEl.classList.add('is-error');
        return;
      }
      previewEl.classList.remove('is-error');
      previewEl.textContent = `保存后余额 ${signedMoney(cents + flow, currency)}`;
    };
    inputEl.addEventListener('input', preview);

    function save() {
      const cents = parseAmount(inputEl.value.trim());
      if (cents === null) {
        ctx.toast('请输入正确的初始余额');
        return;
      }
      try {
        store.setAccountInitial(item.id, cents);
      } catch (error) {
        ctx.toast(messageOf(error, '初始余额保存失败，请重试'));
        return;
      }
      modal.close();
      rerender(item.id);
      sync();
      ctx.toast('初始余额已保存');
    }

    const tile = h('span', { class: 'account-dialog-icon', 'aria-hidden': 'true' }, iconEl(ACCOUNT_ICONS[item.name] || 'wallet', { size: 22 }));
    vars(tile, { '--row-color': ACCOUNT_COLORS[item.name] || TONES.primary });
    const form = h(
      'form',
      {
        class: 'account-dialog',
        novalidate: true,
        onsubmit: (event) => {
          event.preventDefault();
          save();
        },
      },
      h(
        'div',
        { class: 'account-dialog-head' },
        tile,
        h('div', { class: 'account-dialog-text' }, h('h2', { class: 'dialog-title', id: ids.title }, '初始余额'), h('p', { class: 'dialog-message' }, `${item.name} · 当前余额 ${signedMoney(item.balanceCents, currency)}`)),
      ),
      h('div', { class: 'field' }, h('label', { class: 'field-label', for: ids.input }, '初始余额（元）'), h('div', { class: 'account-amount' }, h('span', { class: 'account-currency', 'aria-hidden': 'true' }, currency), inputEl)),
      previewEl,
      h(
        'div',
        { class: 'dialog-actions' },
        h('button', { class: 'btn btn-ghost', type: 'button', 'data-testid': 'account-cancel', onclick: () => modal.close() }, '取消'),
        h('button', { class: 'btn btn-primary', type: 'submit', 'data-testid': 'account-save' }, '保存'),
      ),
    );
    preview();
    const modal = openModal(form, { attrs: { 'data-testid': 'account-dialog', 'aria-labelledby': ids.title }, closeOnBackdrop: false });
    // 打开即聚焦并全选，方便直接输入新数值
    requestAnimationFrame(() => {
      inputEl.focus();
      inputEl.select();
    });
  }

  // ---------- 周期记账 ----------

  const rulesSubEl = h('span', { class: 'settings-row-sub' });
  const rulesRow = row({ iconName: 'repeat', tone: 'teal', title: '周期记账', subEl: rulesSubEl, testid: 'rules-open', onClick: () => openRulesSheet() });

  // 规则主文字里的“周期”部分：每月 1 日 / 每周一 / 每天
  function scheduleText(rule) {
    if (rule.freq === 'monthly') return `每月 ${rule.day} 日`;
    if (rule.freq === 'weekly') return `每周${WEEKDAY_TEXT[rule.day] || ''}`;
    return '每天';
  }

  // 规则行：类型色块 | 周期 · 名称 / 金额 · 账户 | 删除。名称取备注，没有备注时用分类名（转账没有分类，写“转账”）
  function ruleRowEl(rule, index) {
    const currency = ctx.settings().currency || '¥';
    const category = rule.categoryId ? ctx.categories().find((item) => item.id === rule.categoryId) : null;
    const subject = rule.note || (category ? category.name : '') || (rule.kind === 'transfer' ? '转账' : '未命名');
    const tile = h('span', { class: 'rule-row-icon', 'aria-hidden': 'true' }, iconEl(category ? categoryIconName(category) : 'repeat', { size: 20 }));
    vars(tile, { '--row-color': RULE_KIND_COLORS[rule.kind] || TONES.primary });
    const accountText = rule.kind === 'transfer' ? `${rule.account} → ${rule.toAccount}` : rule.account || '未选账户';
    const untilText = rule.until ? ` · 至 ${rule.until}` : '';
    const rowEl = h(
      'div',
      { class: 'rule-row', 'data-testid': 'rule-row', 'data-id': rule.id, 'data-kind': rule.kind },
      tile,
      h(
        'div',
        { class: 'rule-row-main' },
        h('span', { class: 'rule-row-title' }, `${scheduleText(rule)} · ${subject}`),
        h('span', { class: 'rule-row-sub' }, `${formatMoney(rule.amountCents, currency)} · ${accountText}${untilText}`),
      ),
      h(
        'button',
        { class: 'icon-btn rule-delete', type: 'button', 'data-testid': 'rule-delete', 'aria-label': `删除规则「${subject}」`, onclick: () => removeRule(rule) },
        iconEl('trash', { size: 20 }),
      ),
    );
    vars(rowEl, { '--n': String(index) });
    return rowEl;
  }

  // 规则列表 + 入口行副标题“N 条”（弹层没打开时只更新副标题）
  function renderRules() {
    const rules = store.listRules();
    rulesSubEl.textContent = `${rules.length} 条`;
    if (!rulesListEl) return;
    clear(rulesListEl);
    if (!rules.length) {
      rulesListEl.appendChild(h('p', { class: 'rule-empty', 'data-testid': 'rules-empty' }, '还没有周期规则'));
      return;
    }
    rules.forEach((rule, index) => rulesListEl.appendChild(ruleRowEl(rule, index)));
  }

  // 周期记账弹层：标题 / 关闭 | 规则列表 | 底部「新增规则」。外壳与账户管理共用 presentSheet（点遮罩 / 返回键 / 关闭按钮都带滑出动画）
  function openRulesSheet() {
    if (rulesSheet) return;
    const titleId = `qingji-rules-title-${(dialogSeq += 1)}`;
    rulesListEl = h('div', { class: 'rule-list' });
    const body = h(
      'div',
      { class: 'rules-body' },
      h('div', { class: 'sheet-handle', 'aria-hidden': 'true' }),
      h(
        'div',
        { class: 'sheet-head' },
        h('div', { class: 'sheet-heading' }, h('h2', { class: 'sheet-title', id: titleId }, '周期记账'), h('p', { class: 'sheet-sub' }, '到期的规则会自动记一笔，已生成的记录可在明细中修改或删除')),
        h('button', { class: 'icon-btn', type: 'button', 'data-testid': 'rules-close', 'aria-label': '关闭周期记账', onclick: () => rulesSheet && rulesSheet.dismiss() }, iconEl('close', { size: 22 })),
      ),
      h('div', { class: 'sheet-scroll' }, rulesListEl),
      h('div', { class: 'sheet-actions' }, h('button', { class: 'btn btn-primary', type: 'button', 'data-testid': 'rule-add', onclick: () => openRuleDialog() }, iconEl('plus', { size: 18 }), '新增规则')),
    );
    rulesSheet = presentSheet(body, {
      className: 'sheet rules-sheet',
      testid: 'rules-sheet',
      titleId,
      onClose: () => {
        rulesSheet = null;
        rulesListEl = null;
      },
    });
    renderRules();
  }

  // 删除规则：先确认；只删规则，已生成的记录保留
  async function removeRule(rule) {
    const ok = await ctx.confirm({ title: '删除这条周期规则？', message: '删除后不再自动记账，已经生成的记录会保留。', confirmText: '删除', danger: true });
    if (!ok) return;
    store.deleteRule(rule.id);
    ctx.toast('已删除规则');
    renderRules();
  }

  // 新增规则对话框（openModal，点遮罩不关闭）：类型分段 | 金额 | 分类 / 账户（转账时换成 转出 / 转入账户）| 备注 | 重复 + 几号 / 周几 | 截止日期 | 错误 | 取消 / 保存。
  // 校验失败在表单内显示中文错误并聚焦到出错的控件；保存成功后立即补记一次（本周 / 本月已过的日子当场生成），再刷新弹层与头卡
  function openRuleDialog() {
    if (!rulesSheet) return;
    const seq = (dialogSeq += 1);
    const ids = { title: `qingji-rule-title-${seq}`, amount: `qingji-rule-amount-${seq}`, category: `qingji-rule-category-${seq}`, account: `qingji-rule-account-${seq}`, to: `qingji-rule-to-${seq}`, note: `qingji-rule-note-${seq}`, freq: `qingji-rule-freq-${seq}`, day: `qingji-rule-day-${seq}`, until: `qingji-rule-until-${seq}`, error: `qingji-rule-error-${seq}` };
    const currency = ctx.settings().currency || '¥';
    let kind = 'expense';
    // 规则表单里四个“下拉”的状态：用应用内选择面板（openPicker）代替原生下拉，值的语义与原 option 完全一致
    const rule = { categoryId: '', account: '', toAccount: '', freq: FREQ_OPTIONS[0][0] };

    const kindButtons = RULE_KINDS.map(([value, label]) => h('button', { type: 'button', 'data-testid': `rule-kind-${value}`, 'aria-pressed': String(value === kind), onclick: () => setKind(value) }, label));
    const kindSeg = h('div', { class: 'segmented rule-kind', role: 'group', 'aria-label': '类型' }, ...kindButtons);
    const amountInput = h('input', { type: 'text', inputmode: 'decimal', id: ids.amount, 'data-testid': 'rule-amount', placeholder: '0.00', autocomplete: 'off', enterkeyhint: 'done', 'aria-label': '金额（元）' });
    const amountField = h('div', { class: 'field' }, h('label', { class: 'field-label', for: ids.amount }, '金额（元）'), h('div', { class: 'account-amount' }, h('span', { class: 'account-currency', 'aria-hidden': 'true' }, currency), amountInput));
    const categorySelect = pickerTrigger({
      id: ids.category,
      testId: 'rule-category',
      value: rule.categoryId,
      ariaLabel: '分类',
      onClick: () =>
        openPicker({
          title: '选择分类',
          options: ruleCategoryList().map((category) => ({ value: category.id, label: category.name })),
          value: rule.categoryId,
          onPick: (value) => {
            rule.categoryId = value;
            syncCategoryTrigger();
            clearError();
          },
        }),
    });
    const categoryField = h('div', { class: 'field' }, h('label', { class: 'field-label', for: ids.category }, '分类'), categorySelect);
    const accountSelect = pickerTrigger({
      id: ids.account,
      testId: 'rule-account',
      value: rule.account,
      ariaLabel: '账户',
      onClick: () =>
        openPicker({
          title: kind === 'transfer' ? '选择转出账户' : '选择账户',
          options: ruleAccountOptions(),
          value: rule.account,
          onPick: (value) => {
            rule.account = value;
            syncAccountTrigger();
            clearError();
          },
        }),
    });
    const accountLabelEl = h('label', { class: 'field-label', for: ids.account }, '账户');
    const accountField = h('div', { class: 'field' }, accountLabelEl, accountSelect);
    const toSelect = pickerTrigger({
      id: ids.to,
      testId: 'rule-to',
      value: rule.toAccount,
      ariaLabel: '转入账户',
      onClick: () =>
        openPicker({
          title: '选择转入账户',
          options: ruleAccountOptions(),
          value: rule.toAccount,
          onPick: (value) => {
            rule.toAccount = value;
            syncToTrigger();
            clearError();
          },
        }),
    });
    const toField = h('div', { class: 'field', hidden: true }, h('label', { class: 'field-label', for: ids.to }, '转入账户'), toSelect);
    const noteInput = h('input', { type: 'text', id: ids.note, 'data-testid': 'rule-note', maxlength: 200, placeholder: '选填，如 房租', autocomplete: 'off', enterkeyhint: 'done', 'aria-label': '备注' });
    const freqSelect = pickerTrigger({
      id: ids.freq,
      testId: 'rule-freq',
      value: rule.freq,
      label: freqLabelOf(rule.freq),
      ariaLabel: '重复频率',
      onClick: () =>
        openPicker({
          title: '重复频率',
          options: FREQ_OPTIONS.map(([value, label]) => ({ value, label })),
          value: rule.freq,
          onPick: (value) => {
            rule.freq = value;
            syncFreqTrigger();
            syncDayField();
          },
        }),
    });
    const freqField = h('div', { class: 'field' }, h('label', { class: 'field-label', for: ids.freq }, '重复'), freqSelect);
    const dayInput = h('input', { type: 'number', id: ids.day, 'data-testid': 'rule-day', min: 1, max: 28, step: 1, inputmode: 'numeric', enterkeyhint: 'done', 'aria-label': '每月几号' });
    const dayLabelEl = h('label', { class: 'field-label', for: ids.day }, '每月几号');
    const dayHintEl = h('span', { class: 'rule-hint' });
    const dayField = h('div', { class: 'field rule-field-day' }, dayLabelEl, dayInput, dayHintEl);
    const scheduleGrid = h('div', { class: 'rule-grid' }, freqField, dayField);
    // 截止日期：应用内日期选择器（T-235），可为空；空值文案显示“不限”，触发按钮的 data-value 为空字符串
    let untilValue = '';
    const untilTrigger = pickerTrigger({
      id: ids.until,
      testId: 'rule-until',
      value: '',
      label: '不限',
      ariaLabel: '截止日期（可空）',
      onClick: () =>
        openDatePicker({
          title: '选择截止日期',
          value: untilValue,
          clearable: true,
          onPick: (value) => {
            untilValue = value || '';
            syncUntilTrigger();
            clearError();
          },
        }),
    });
    const untilField = h('div', { class: 'field' }, h('label', { class: 'field-label', for: ids.until }, '截止日期（可空）'), untilTrigger);
    const errorEl = h('p', { class: 'rule-error', id: ids.error, 'data-testid': 'rule-error', role: 'alert' });

    function showError(message, focusEl) {
      errorEl.textContent = message;
      if (focusEl) focusEl.focus();
    }

    function clearError() {
      errorEl.textContent = '';
    }

    // 规则弹窗里“下拉”的选项与当前值：账户 / 分类 / 重复频率都用应用内选择面板，触发按钮的 data-value 与文案始终同步
    function freqLabelOf(value) {
      const found = FREQ_OPTIONS.find(([freq]) => freq === value);
      return found ? found[1] : '';
    }

    function accountNameOf(id) {
      const found = store.getAccounts().find((account) => account.id === id);
      return found ? found.name : '';
    }

    function ruleAccountOptions() {
      return store.getAccounts().map((account) => ({ value: account.id, label: account.name }));
    }

    function syncAccountTrigger() {
      setPickerTrigger(accountSelect, rule.account, accountNameOf(rule.account));
    }

    function syncToTrigger() {
      setPickerTrigger(toSelect, rule.toAccount, accountNameOf(rule.toAccount));
    }

    function syncFreqTrigger() {
      setPickerTrigger(freqSelect, rule.freq, freqLabelOf(rule.freq));
    }

    function syncUntilTrigger() {
      setPickerTrigger(untilTrigger, untilValue, untilValue ? formatDateText(untilValue) : '不限');
    }

    // 分类选项随类型过滤（隐藏的分类不出现在选项里；规则引用了被删除 / 隐藏的分类时仍然有效，由 store 校验）
    function ruleCategoryList() {
      return ctx.categories().filter((category) => category.kind === kind && !category.hidden);
    }

    function syncCategoryTrigger() {
      const found = ruleCategoryList().find((category) => category.id === rule.categoryId);
      setPickerTrigger(categorySelect, rule.categoryId, found ? found.name : '');
    }

    // 账户：尽量保留原来的选择（账户名即 id），没有就取账户表第一个
    function initAccountState() {
      const accountIds = store.getAccounts().map((account) => account.id);
      if (!accountIds.includes(rule.account)) rule.account = accountIds[0] || '';
      syncAccountTrigger();
    }

    // 分类：之前的选择仍然有效则保留，否则取该类型第一个分类
    function initCategoryState() {
      const list = ruleCategoryList();
      if (!list.some((category) => category.id === rule.categoryId)) rule.categoryId = list[0] ? list[0].id : '';
      syncCategoryTrigger();
    }

    // 转入账户：全部账户；与转出账户相同时换成第一个不同的账户
    function initToState() {
      const accountIds = store.getAccounts().map((account) => account.id);
      if (!accountIds.includes(rule.toAccount)) rule.toAccount = accountIds[0] || '';
      if (rule.toAccount === rule.account) {
        const other = accountIds.find((id) => id !== rule.account);
        if (other !== undefined) rule.toAccount = other;
      }
      syncToTrigger();
    }

    function setKind(value) {
      kind = value;
      for (const button of kindButtons) button.setAttribute('aria-pressed', String(button.getAttribute('data-testid') === `rule-kind-${value}`));
      const transfer = value === 'transfer';
      categoryField.hidden = transfer;
      toField.hidden = !transfer;
      accountLabelEl.textContent = transfer ? '转出账户' : '账户';
      accountSelect.setAttribute('aria-label', transfer ? '转出账户' : '账户');
      if (transfer) initToState();
      else initCategoryState();
      clearError();
    }

    // “几号 / 周几”随频率变化：每日隐藏；每月 1～28（每月几号）；每周 0～6（星期几，周日为 0）。超出范围的值夹到范围内
    function syncDayField() {
      const monthly = rule.freq === 'monthly';
      dayField.hidden = rule.freq === 'daily';
      // 每日没有“几号”：重复下拉占满整行
      scheduleGrid.classList.toggle('is-single', dayField.hidden);
      dayInput.min = monthly ? 1 : 0;
      dayInput.max = monthly ? 28 : 6;
      const label = monthly ? '每月几号' : '星期几';
      dayInput.setAttribute('aria-label', label);
      dayLabelEl.textContent = label;
      dayHintEl.textContent = monthly ? '1～28 日' : '0～6，周日为 0';
      const low = Number(dayInput.min);
      const high = Number(dayInput.max);
      const current = Number(dayInput.value);
      dayInput.value = String(Number.isInteger(current) && current !== 0 ? Math.min(Math.max(current, low), high) : low);
      clearError();
    }

    function save() {
      const amount = parseAmount(amountInput.value.trim());
      if (amount === null || amount <= 0) {
        showError('金额必须大于 0，且最多两位小数', amountInput);
        return;
      }
      const freq = rule.freq;
      try {
        store.addRule({
          kind,
          amountCents: amount,
          categoryId: kind === 'transfer' ? '' : rule.categoryId,
          note: noteInput.value.trim(),
          account: rule.account,
          toAccount: kind === 'transfer' ? rule.toAccount : '',
          freq,
          day: freq === 'daily' ? 0 : Number(dayInput.value),
          until: untilValue || '',
        });
      } catch (error) {
        showError(messageOf(error, '保存失败，请重试'));
        return;
      }
      // 新规则从本周 / 本月起算：已经过去的日子当场补记（与启动时的 applyDueRules 是同一个幂等函数）
      let created = 0;
      try {
        created = store.applyDueRules();
      } catch (error) {
        console.error(error);
      }
      modal.close();
      sync();
      ctx.toast(created > 0 ? `已添加规则，并补记 ${created} 笔` : '已添加规则');
    }

    const tile = h('span', { class: 'account-dialog-icon', 'aria-hidden': 'true' }, iconEl('repeat', { size: 22 }));
    vars(tile, { '--row-color': TONES.teal });
    const form = h(
      'form',
      {
        class: 'rule-dialog',
        novalidate: true,
        onsubmit: (event) => {
          event.preventDefault();
          save();
        },
      },
      h('div', { class: 'account-dialog-head' }, tile, h('div', { class: 'account-dialog-text' }, h('h2', { class: 'dialog-title', id: ids.title }, '新增规则'), h('p', { class: 'dialog-message' }, '到期的日子会自动记一笔'))),
      kindSeg,
      amountField,
      h('div', { class: 'rule-grid' }, categoryField, accountField, toField),
      h('div', { class: 'field' }, h('label', { class: 'field-label', for: ids.note }, '备注'), noteInput),
      scheduleGrid,
      untilField,
      errorEl,
      h(
        'div',
        { class: 'dialog-actions' },
        h('button', { class: 'btn btn-ghost', type: 'button', 'data-testid': 'rule-cancel', onclick: () => modal.close() }, '取消'),
        h('button', { class: 'btn btn-primary', type: 'submit', 'data-testid': 'rule-save' }, '保存'),
      ),
    );
    initAccountState();
    syncFreqTrigger();
    setKind('expense');
    syncDayField();
    const modal = openModal(form, { attrs: { 'data-testid': 'rule-dialog', 'aria-labelledby': ids.title }, closeOnBackdrop: false });
  }

  // ---------- 分类管理 ----------

  const catName = h('input', { type: 'text', id: 'settings-cat-name', 'data-testid': 'cat-name', maxlength: 8, placeholder: '分类名称', autocomplete: 'off', enterkeyhint: 'done', 'aria-label': '分类名称' });
  // 分类类型：应用内选择面板（picker-sheet）代替原生下拉；值仍是 'expense' / 'income'，默认支出
  let catKindValue = 'expense';
  const catKindLabelOf = (value) => (value === 'income' ? '收入' : '支出');
  const catKind = pickerTrigger({
    id: 'settings-cat-kind',
    testId: 'cat-kind',
    value: catKindValue,
    label: catKindLabelOf(catKindValue),
    ariaLabel: '分类类型',
    className: 'picker-trigger cat-kind-trigger',
    onClick: () =>
      openPicker({
        title: '分类类型',
        options: [
          { value: 'expense', label: '支出' },
          { value: 'income', label: '收入' },
        ],
        value: catKindValue,
        onPick: (value) => {
          catKindValue = value === 'income' ? 'income' : 'expense';
          setPickerTrigger(catKind, catKindValue, catKindLabelOf(catKindValue));
        },
      }),
  });
  const iconOptions = PICKER_ICONS.map((name, index) => {
    const option = h(
      'button',
      { type: 'button', class: 'icon-option', 'data-testid': 'icon-option', 'data-name': name, 'aria-pressed': 'false', 'aria-label': `图标：${ICON_LABELS[name] || name}`, onclick: () => pickIcon(name) },
      iconEl(name, { size: 24 }),
    );
    vars(option, { '--n': String(index) });
    return option;
  });
  const iconPicker = h('div', { class: 'icon-picker', 'data-testid': 'icon-picker', role: 'group', 'aria-label': '选择分类图标' }, ...iconOptions);
  const pickerHintEl = h('p', { class: 'cat-picker-hint', 'aria-live': 'polite' });
  // 收起按钮：与安卓返回键走同一条路（collapseEditor → 回退编辑器占用的历史记录）
  const catEditorClose = h(
    'button',
    { class: 'icon-btn cat-editor-close', type: 'button', 'data-testid': 'cat-editor-close', 'aria-label': '收起分类编辑器', onclick: () => collapseEditor() },
    iconEl('close', { size: 18 }),
  );
  // 编辑器底部始终只有一个按钮，按展开状态互换（见 setExpanded）：
  //   收起 → cat-add“新增分类”（type=button，只负责展开编辑器）；展开 → cat-add-save“保存”（唯一的提交按钮）
  const catAddSave = h('button', { class: 'btn btn-primary cat-add-save', type: 'submit', 'data-testid': 'cat-add-save' }, '保存');
  const catAdd = h('button', { class: 'btn btn-ghost cat-add', type: 'button', 'data-testid': 'cat-add', onclick: () => expandEditor() }, iconEl('plus', { size: 18 }), '新增分类');
  const catActions = h('div', { class: 'cat-editor-actions' }, catAdd);
  // 编辑器是一个表单：名称 | 类型 / 图标选择器（展开后显示，标题行右侧是收起按钮）/ 底部按钮。
  // 初始是收起态：表单里只有 cat-add，“保存”要到展开时才换进 DOM
  const catForm = h(
    'form',
    {
      class: 'cat-editor',
      id: 'settings-cat-editor',
      novalidate: true,
      onsubmit: (event) => {
        event.preventDefault();
        // 收起态没有提交按钮：在名称框里按回车只展开编辑器（先看到图标选择器），展开后再提交才保存
        if (!page.expanded) {
          expandEditor();
          return;
        }
        addCategory();
      },
    },
    catName,
    catKind,
    h('div', { class: 'cat-editor-more' }, h('div', { class: 'cat-editor-more-inner' }, h('div', { class: 'cat-picker-head' }, h('span', { class: 'cat-picker-title' }, '图标'), pickerHintEl, catEditorClose), iconPicker)),
    catActions,
  );

  // “分类管理”行按钮（由下方 catRow 创建后在这里绑定 aria 状态）
  let catOpenBtn = null;
  // 当前选中的图标名：只由图标选择器点选决定。编辑器打开时默认选中第一个图标（见 resetIconPicker），保存时一定有图标
  let pickedIcon = PICKER_ICONS[0];

  function setExpanded(expanded) {
    page.expanded = expanded;
    catForm.classList.toggle('is-expanded', expanded);
    // 底部按钮随状态互换：“保存”只在展开时存在于 DOM，收起后换回“新增分类”（测试契约用 cat-add-save 的有无判断编辑器是否打开）；
    // replaceChildren 不依赖“当前是哪一个按钮在 DOM 里”，收起后迟到的 popstate 再次调用也不会出错
    catActions.replaceChildren(expanded ? catAddSave : catAdd);
    if (catOpenBtn) catOpenBtn.setAttribute('aria-expanded', String(expanded));
  }

  // 展开编辑器：压入一条历史记录，安卓返回键（popstate → onClose）只收起编辑器，不离开设置页
  function expandEditor() {
    setExpanded(true);
    if (!editorLayer) {
      editorLayer = openHistoryLayer({
        onClose: () => {
          editorLayer = null;
          setExpanded(false);
        },
      });
    }
  }

  // 收起编辑器：DOM 立即收起，再回退它占用的历史记录；随后到达的 popstate 只会再做一次 setExpanded(false)（幂等）
  function collapseEditor() {
    setExpanded(false);
    if (!editorLayer) return;
    const layer = editorLayer;
    editorLayer = null;
    layer.close();
  }

  function pickIcon(name) {
    pickedIcon = name;
    // 再点同一个图标保持选中：被点的那个一定是 aria-pressed="true"，其余为 "false"
    for (const option of iconOptions) option.setAttribute('aria-pressed', String(option.getAttribute('data-name') === name));
    if (INCOME_ICONS.has(name)) {
      catKindValue = 'income';
      setPickerTrigger(catKind, catKindValue, catKindLabelOf(catKindValue));
    }
    pickerHintEl.textContent = pickedHint(name);
  }

  // 回到初始选择：默认选中第一个图标并在提示文字里说明，所以不会出现“没有选中任何图标就保存”
  function resetIconPicker() {
    const name = PICKER_ICONS[0];
    pickedIcon = name;
    for (const option of iconOptions) option.setAttribute('aria-pressed', String(option.getAttribute('data-name') === name));
    pickerHintEl.textContent = defaultPickHint(name);
  }

  // 初始状态：默认选中第一个图标
  resetIconPicker();

  function nextColor() {
    const custom = store.getCategories().filter((category) => !category.builtin).length;
    return CUSTOM_COLORS[custom % CUSTOM_COLORS.length];
  }

  // 添加分类（唯一的提交入口：展开后的“保存”按钮，或展开态下在名称框按回车）：名称为空 → 提示并聚焦；
  // 名称可用 → 用当前点选的图标新增，成功后清空名称、恢复默认图标、收起编辑器并高亮新行
  function addCategory() {
    const name = catName.value.trim();
    if (!name) {
      ctx.toast('请输入分类名称');
      catName.focus();
      return;
    }
    const kind = catKindValue;
    let added = null;
    try {
      added = store.addCategory({ name, icon: pickedIcon, kind, color: nextColor() });
    } catch (error) {
      ctx.toast(messageOf(error, '添加失败，请重试'));
      return;
    }
    ctx.toast(`已添加「${name}」`);
    catName.value = '';
    resetIconPicker();
    collapseEditor();
    // 切到新增分类所在的类型并展开列表（T-249）：新分类排在同类型末尾，折叠态下不展开会看不到它
    page.catFilter = kind;
    page.catListExpanded = true;
    renderCategories({ highlightId: added ? added.id : '' });
  }

  function categoryRow(category, highlight) {
    const color = categoryColor(category);
    const iconWrap = h('span', { class: 'category-icon cat-icon', style: { background: tint(color), color } });
    iconWrap.innerHTML = icon(categoryIconName(category), { size: 20 });
    return h(
      'li',
      { class: `cat-row${category.hidden ? ' is-hidden' : ''}${highlight ? ' is-new' : ''}`, 'data-testid': 'cat-item', 'data-id': category.id },
      iconWrap,
      h('div', { class: 'cat-main' }, h('span', { class: 'cat-name' }, category.name), h('span', { class: 'cat-meta' }, `${KIND_TEXT[category.kind] || '支出'} · ${category.builtin ? '内置' : '自定义'}`)),
      h(
        'button',
        {
          class: 'cat-toggle',
          type: 'button',
          role: 'switch',
          'data-testid': 'cat-toggle',
          'aria-checked': String(!!category.hidden),
          'aria-label': category.hidden ? `显示分类「${category.name}」` : `隐藏分类「${category.name}」`,
          onclick: () => toggleCategory(category),
        },
        h('span', { class: 'cat-switch', 'aria-hidden': 'true' }, h('span', { class: 'cat-switch-thumb' })),
        h('span', { class: 'cat-toggle-text' }, category.hidden ? '显示' : '隐藏'),
      ),
      category.builtin
        ? null
        : h('button', { class: 'btn btn-outline-danger cat-delete', type: 'button', 'data-testid': 'cat-delete', 'aria-label': `删除分类「${category.name}」`, onclick: () => removeCategory(category) }, '删除'),
    );
  }

  function toggleCategory(category) {
    try {
      store.setCategoryHidden(category.id, !category.hidden);
    } catch (error) {
      ctx.toast(messageOf(error, '操作失败，请重试'));
      return;
    }
    ctx.toast(category.hidden ? `已显示「${category.name}」` : `已隐藏「${category.name}」，记一笔页不再显示`);
    renderCategories();
  }

  async function removeCategory(category) {
    const ok = await ctx.confirm({ title: `删除分类「${category.name}」？`, message: '删除后无法恢复', confirmText: '删除', danger: true });
    if (!ok) return;
    let removed = false;
    try {
      removed = store.deleteCategory(category.id);
    } catch {
      removed = false;
    }
    if (!removed) {
      ctx.toast('该分类已被记录使用，无法删除');
      return;
    }
    ctx.toast('已删除');
    renderCategories();
  }

  const filterChips = ['all', 'expense', 'income'].map((value) =>
    h(
      'button',
      { class: 'chip cat-filter', type: 'button', 'data-testid': 'cat-filter', 'data-value': value, 'aria-pressed': String(value === 'all'), onclick: () => setFilter(value) },
      h('span', null, value === 'all' ? '全部' : KIND_TEXT[value]),
      h('span', { class: 'cat-filter-count' }, '0'),
    ),
  );
  const catCountEl = h('span', { class: 'cat-list-note' });
  const catListEl = h('ul', { class: 'cat-list', id: 'settings-cat-list' });
  // 折叠按钮（T-249）：只在当前筛选结果超过 CAT_FOLD_LIMIT 个时挂在列表底部；同一节点复用，展开 / 收起不丢焦点
  const catFoldLabelEl = h('span', { class: 'cat-fold-label' });
  const catFoldEl = h(
    'button',
    {
      class: 'cat-fold',
      type: 'button',
      'data-testid': 'cat-fold',
      'aria-controls': 'settings-cat-list',
      'aria-expanded': 'false',
      onclick: () => toggleCatFold(),
    },
    catFoldLabelEl,
    iconEl('chevron-down', { size: 18 }),
  );
  const catListPanelEl = h('div', { class: 'cat-list-panel' }, catListEl);
  const catSubEl = h('span', { class: 'settings-row-sub' });

  function setFilter(value) {
    page.catFilter = value;
    page.catListExpanded = false; // 切换筛选重置为折叠态
    renderCategories();
  }

  function toggleCatFold() {
    page.catListExpanded = !page.catListExpanded;
    renderCategories();
  }

  function renderCategories({ highlightId = '' } = {}) {
    const categories = ctx.categories();
    const counts = { all: categories.length, expense: 0, income: 0 };
    let custom = 0;
    let hidden = 0;
    for (const category of categories) {
      counts[category.kind] = (counts[category.kind] || 0) + 1;
      if (category.builtin === false) custom += 1;
      if (category.hidden) hidden += 1;
    }
    for (const chip of filterChips) {
      const value = chip.getAttribute('data-value');
      chip.setAttribute('aria-pressed', String(value === page.catFilter));
      chip.querySelector('.cat-filter-count').textContent = String(counts[value] || 0);
    }
    catSubEl.textContent = `支出 ${counts.expense} · 收入 ${counts.income}${custom ? ` · 自定义 ${custom}` : ''}`;
    catCountEl.textContent = hidden ? `共 ${categories.length} 个，已隐藏 ${hidden} 个` : `共 ${categories.length} 个`;
    const visible = categories.filter((category) => page.catFilter === 'all' || category.kind === page.catFilter);
    // 折叠态：筛选结果超过 6 个才需要折叠按钮；不足 / 等于 6 个时把状态归零（不留“隐形展开”状态）
    const canFold = visible.length > CAT_FOLD_LIMIT;
    if (!canFold) page.catListExpanded = false;
    const shown = canFold && !page.catListExpanded ? visible.slice(0, CAT_FOLD_LIMIT) : visible;
    clear(catListEl);
    if (!visible.length) {
      catFoldEl.remove();
      catListEl.appendChild(h('li', { class: 'cat-list-empty' }, '这一类还没有分类，在上方添加一个吧'));
      return;
    }
    for (const category of shown) catListEl.appendChild(categoryRow(category, category.id === highlightId));
    if (canFold) {
      // 列表底部的折叠按钮：文案与 aria-expanded 始终跟当前展开状态同步
      catFoldEl.setAttribute('aria-expanded', String(page.catListExpanded));
      catFoldLabelEl.textContent = page.catListExpanded ? '收起分类列表' : `展开其余 ${visible.length - CAT_FOLD_LIMIT} 个分类`;
      if (catFoldEl.parentNode !== catListPanelEl) catListPanelEl.appendChild(catFoldEl);
    } else {
      catFoldEl.remove();
    }
  }

  const catRow = row({
    iconName: 'category',
    tone: 'amber',
    title: '分类管理',
    subEl: catSubEl,
    testid: 'cat-open',
    onClick: () => {
      expandEditor();
      catName.focus();
    },
  });
  // 行按钮的 aria 状态随编辑器展开 / 收起同步（aria-controls 指向编辑器表单）
  catOpenBtn = catRow.querySelector('[data-testid="cat-open"]');
  catOpenBtn.setAttribute('aria-controls', 'settings-cat-editor');
  catOpenBtn.setAttribute('aria-expanded', 'false');
  const catBlock = h('div', { class: 'cat-panel' }, catForm, h('div', { class: 'cat-toolbar' }, ...filterChips, catCountEl), catListPanelEl);

  // ---------- 外观 / 货币 ----------

  // 外观 / 货币：触发按钮 + 应用内选择面板（openPicker）代替原生下拉；值语义与默认值保持不变
  const THEME_OPTIONS = [
    ['auto', '跟随系统'],
    ['light', '浅色模式'],
    ['dark', '深色模式'],
  ];
  const themeLabelOf = (value) => {
    const found = THEME_OPTIONS.find(([themeValue]) => themeValue === value);
    return found ? found[1] : '跟随系统';
  };
  let themeValue = store.getSettings().theme || 'auto';
  if (!THEME_OPTIONS.some(([themeValue2]) => themeValue2 === themeValue)) themeValue = 'auto';
  const themeSelect = pickerTrigger({
    id: 'settings-theme',
    testId: 'theme-select',
    value: themeValue,
    label: themeLabelOf(themeValue),
    ariaLabel: '外观',
    className: 'settings-row-select picker-trigger',
    onClick: () =>
      openPicker({
        title: '外观',
        options: THEME_OPTIONS.map(([value, label]) => ({ value, label })),
        value: themeValue,
        onPick: (value) => {
          try {
            store.updateSettings({ theme: value });
          } catch (error) {
            // 失败时保留原值（触发按钮不动），只提示
            ctx.toast(messageOf(error, '设置失败，请重试'));
            return;
          }
          themeValue = value;
          setPickerTrigger(themeSelect, value, themeLabelOf(value));
        },
      }),
  });
  const currencySymbols = ['¥', '$', '€', '£'];
  const currencyNames = { '¥': '人民币', $: '美元', '€': '欧元', '£': '英镑' };
  const currentCurrency = ctx.settings().currency || '¥';
  if (!currencySymbols.includes(currentCurrency)) currencySymbols.push(currentCurrency);
  const currencyLabelOf = (symbol) => `${symbol} ${currencyNames[symbol] || ''}`.trim();
  let currencyValue = currentCurrency;
  const currencySelect = pickerTrigger({
    id: 'settings-currency',
    testId: 'currency-select',
    value: currencyValue,
    label: currencyLabelOf(currencyValue),
    ariaLabel: '货币单位',
    className: 'settings-row-select picker-trigger',
    onClick: () =>
      openPicker({
        title: '货币单位',
        options: currencySymbols.map((symbol) => ({ value: symbol, label: currencyLabelOf(symbol) })),
        value: currencyValue,
        onPick: (value) => {
          try {
            store.updateSettings({ currency: value });
          } catch (error) {
            // 失败时保留原值（触发按钮不动），只提示
            ctx.toast(messageOf(error, '设置失败，请重试'));
            return;
          }
          currencyValue = value;
          setPickerTrigger(currencySelect, value, currencyLabelOf(value));
          sync();
        },
      }),
  });

  // ---------- 数据 ----------

  const todayText = today;
  const exportJsonRow = row({
    iconName: 'download',
    tone: 'teal',
    title: '导出备份',
    sub: 'JSON · 含全部记录、预算与设置',
    testid: 'export-json',
    // store.exportJSON() 已经是 JSON 字符串，不要再 stringify 一次（会把整个对象包成一个字符串）
    onClick: () => download(`轻记-备份-${todayText}.json`, store.exportJSON(), 'application/json'),
  });
  const exportCsvRow = row({
    iconName: 'chart',
    tone: 'indigo',
    title: '导出表格',
    sub: 'CSV · 可用 Excel 打开',
    testid: 'export-csv',
    onClick: () => download(`轻记-备份-${todayText}.csv`, `\uFEFF${store.exportCSV()}`, 'text/csv;charset=utf-8'),
  });

  // 导入安全（T-241）：未选文件 / 无效文件时禁用开始导入；选中后先预览当前 → 导入后与新增 / 更新 / 删除条数，
  // 整体覆盖需二次确认；覆盖前可先下载当前备份。预览用「当前数据的只读快照 + 临时 store」预演 store.importJSON，
  // 复用它的完整校验与中文报错，同时绝不改动真实数据。
  const importState = { seq: 0, status: 'idle', text: null, mode: null, stats: null, error: '', importing: false, disposed: false };
  const importPreview = h(
    'div',
    { class: 'import-preview', 'data-testid': 'import-preview', role: 'status', 'aria-live': 'polite' },
    h('p', { class: 'import-preview-hint' }, '选择 JSON 备份文件后，这里会显示导入预览。'),
  );
  const fileNameEl = h('span', { class: 'import-file-name', 'data-testid': 'import-file-name' }, '未选择文件');
  const importFile = h('input', {
    type: 'file',
    class: 'visually-hidden',
    'data-testid': 'import-file',
    accept: '.json,application/json',
    onchange: () => handleImportFileChange(),
  });
  const importPick = h('label', { class: 'btn btn-ghost import-pick' }, importFile, '选择文件');
  const importRow = row({ iconName: 'upload', tone: 'violet', title: '导入备份', subEl: fileNameEl, end: importPick });
  const mergeRadio = h('input', { type: 'radio', id: 'settings-import-merge', name: 'qingji-import-mode', value: 'merge', 'data-testid': 'import-mode-merge', onchange: () => handleImportModeChange() });
  const replaceRadio = h('input', { type: 'radio', id: 'settings-import-replace', name: 'qingji-import-mode', value: 'replace', 'data-testid': 'import-mode-replace', onchange: () => handleImportModeChange() });
  mergeRadio.checked = true;
  const importBackup = h(
    'button',
    {
      class: 'btn btn-ghost import-backup',
      type: 'button',
      'data-testid': 'import-backup',
      onclick: () => download(`轻记-导入前备份-${todayText}.json`, store.exportJSON(), 'application/json'),
    },
    iconEl('download', { size: 18 }),
    '下载备份',
  );
  const importRun = h('button', { class: 'btn btn-primary import-run', type: 'button', 'data-testid': 'import-run', onclick: () => runImport() }, iconEl('repeat', { size: 18 }), '开始导入');
  importRun.disabled = true;
  const importBlock = h(
    'div',
    { class: 'import-panel' },
    h('p', { class: 'settings-panel-title' }, '导入方式'),
    h(
      'div',
      { class: 'segmented import-mode', role: 'radiogroup', 'aria-label': '导入方式' },
      h('label', { class: 'radio-chip' }, mergeRadio, h('span', { class: 'radio-chip-face' }, '合并导入')),
      h('label', { class: 'radio-chip' }, replaceRadio, h('span', { class: 'radio-chip-face' }, '整体覆盖')),
    ),
    importPreview,
    h('div', { class: 'import-actions' }, importBackup, importRun),
  );

  function currentImportMode() {
    return replaceRadio.checked ? 'replace' : 'merge';
  }

  // 全部账本的记录：store.listRecords() 默认只返回当前账本，预览必须覆盖全部账本
  function readAllLedgerRecords() {
    try {
      const data = JSON.parse(store.exportJSON());
      return Array.isArray(data.records) ? data.records : [];
    } catch {
      return [];
    }
  }

  // 预演导入并返回预览计数：
  // merge：导入后 = 当前全部 + 新增，删除恒为 0；
  // replace：导入后 = 文件记录数，删除 = 当前有而文件没有的 id 数（store.importJSON 的返回值不含删除数）。
  function computeImportPreview(text, mode) {
    const snapshot = store.exportJSON();
    const sandbox = createStore({
      getItem: (key) => (key === STORAGE_KEY ? snapshot : null),
      setItem: () => {},
    });
    const result = sandbox.importJSON(text, mode);
    const currentRecords = readAllLedgerRecords();
    const fileRecords = JSON.parse(text).records;
    let deleted = 0;
    if (mode === 'replace') {
      const fileIds = new Set(fileRecords.map((record) => record.id));
      for (const record of currentRecords) if (!fileIds.has(record.id)) deleted += 1;
    }
    const added = Number(result.added) || 0;
    const updated = Number(result.updated) || 0;
    return {
      mode,
      current: currentRecords.length,
      after: mode === 'replace' ? fileRecords.length : currentRecords.length + added,
      added,
      updated,
      deleted,
    };
  }

  function renderImportIdle() {
    importPreview.className = 'import-preview';
    importPreview.replaceChildren(h('p', { class: 'import-preview-hint' }, '选择 JSON 备份文件后，这里会显示导入预览。'));
  }

  function renderImportLoading() {
    importPreview.className = 'import-preview is-loading';
    importPreview.replaceChildren(h('p', { class: 'import-preview-hint' }, '正在读取文件并生成预览…'));
  }

  function renderImportError(message) {
    const raw = String(message || '读取文件失败，请重试');
    const detail = raw.includes('导入失败') ? raw : `导入失败：${raw}`;
    importPreview.className = 'import-preview is-error';
    importPreview.replaceChildren(
      h('p', { class: 'import-preview-error' }, detail),
      h('p', { class: 'import-preview-hint' }, '当前数据没有被改动，请检查文件后重新选择。'),
    );
  }

  function renderImportReady(stats) {
    importPreview.className = 'import-preview is-ready';
    importPreview.replaceChildren(
      h(
        'div',
        { class: 'import-preview-head' },
        h('span', null, `当前 ${stats.current} 条`),
        h('span', { class: 'import-preview-arrow', 'aria-hidden': 'true' }, '→'),
        h('span', null, `导入后 ${stats.after} 条`),
      ),
      h(
        'div',
        { class: 'import-preview-stats' },
        h('span', { class: 'import-preview-stat is-add' }, `新增 ${stats.added} 条`),
        h('span', { class: 'import-preview-stat is-update' }, `更新 ${stats.updated} 条`),
        h('span', { class: 'import-preview-stat is-delete' }, `删除 ${stats.deleted} 条`),
      ),
      h(
        'p',
        { class: 'import-preview-hint' },
        stats.mode === 'replace' ? '整体覆盖：当前记录会被文件内容整体替换，导入前需二次确认。' : '合并导入：保留当前记录，按 id 合并文件里的记录。',
      ),
    );
  }

  function applyImportPreview() {
    if (importState.status === 'ready' && importState.stats) renderImportReady(importState.stats);
    else if (importState.status === 'error') renderImportError(importState.error);
    else if (importState.status === 'loading') renderImportLoading();
    else renderImportIdle();
    importRun.disabled = importState.importing || importState.status !== 'ready';
  }

  function evaluateImportText() {
    const mode = currentImportMode();
    try {
      importState.stats = computeImportPreview(importState.text, mode);
      importState.mode = mode;
      importState.error = '';
      importState.status = 'ready';
    } catch (error) {
      importState.stats = null;
      importState.mode = mode;
      importState.error = messageOf(error, '导入失败，请检查文件');
      importState.status = 'error';
    }
    applyImportPreview();
  }

  function handleImportFileChange() {
    const file = importFile.files && importFile.files[0];
    fileNameEl.textContent = file ? `已选择：${file.name}` : '未选择文件';
    fileNameEl.classList.toggle('is-picked', !!file);
    // 每次换文件都作废进行中的读取：只认最后一次选择的结果
    importState.seq += 1;
    const seq = importState.seq;
    importState.text = null;
    importState.mode = null;
    importState.stats = null;
    importState.error = '';
    if (!file) {
      importState.status = 'idle';
      applyImportPreview();
      return;
    }
    importState.status = 'loading';
    applyImportPreview();
    file
      .text()
      .then((raw) => {
        if (importState.disposed || seq !== importState.seq) return;
        // 去掉 UTF-8 BOM 再解析；格式 / 内容错误由 evaluateImportText 统一展示在预览里
        importState.text = raw.replace(/^\uFEFF/, '');
        evaluateImportText();
      })
      .catch(() => {
        if (importState.disposed || seq !== importState.seq) return;
        importState.text = null;
        importState.stats = null;
        importState.error = '读取文件失败，请重试';
        importState.status = 'error';
        applyImportPreview();
      });
  }

  function handleImportModeChange() {
    // 读取尚未完成：读完后会按当时选中的模式生成预览；读取失败（text 为 null）：保持错误态
    if (importState.status === 'loading' || importState.text == null) return;
    evaluateImportText();
  }

  async function runImport() {
    if (importState.importing || importState.status !== 'ready' || importState.text == null || !importState.stats) return;
    const mode = currentImportMode();
    let stats = importState.stats;
    if (importState.mode !== mode) {
      try {
        stats = computeImportPreview(importState.text, mode);
        importState.stats = stats;
        importState.mode = mode;
      } catch (error) {
        importState.status = 'error';
        importState.stats = null;
        importState.error = messageOf(error, '导入失败，请检查文件');
        applyImportPreview();
        return;
      }
    }
    if (mode === 'replace') {
      const ok = await ctx.confirm({
        title: '整体覆盖当前数据？',
        message: `整体覆盖会删除当前全部 ${stats.current} 条记录并用文件内容替换，操作不可恢复；建议先点「下载备份」保存当前数据。当前 ${stats.current} 条 → 导入后 ${stats.after} 条（新增 ${stats.added} 条，更新 ${stats.updated} 条，删除 ${stats.deleted} 条）。`,
        confirmText: '覆盖导入',
        cancelText: '取消',
        danger: true,
      });
      if (!ok || importState.disposed) return;
    }
    importState.importing = true;
    importRun.disabled = true;
    let result;
    let deleted = mode === 'replace' ? stats.deleted : 0;
    try {
      // 确认框打开期间数据可能变化：执行前按当前 ids 与文件 ids 重算 replace 的删除数；
      // store.importJSON 的返回值不含删除数，只能自己对比（merge 不删除，恒为 0）。
      if (mode === 'replace') {
        const fileRecords = JSON.parse(importState.text).records;
        const fileIds = new Set(fileRecords.map((record) => record.id));
        deleted = 0;
        for (const record of readAllLedgerRecords()) if (!fileIds.has(record.id)) deleted += 1;
      }
      result = store.importJSON(importState.text, mode);
    } catch (error) {
      importState.importing = false;
      importState.status = 'error';
      importState.stats = null;
      importState.error = messageOf(error, '导入失败，请检查文件');
      applyImportPreview();
      ctx.toast(importState.error.includes('导入失败') ? importState.error : `导入失败：${importState.error}`);
      return;
    }
    // 成功导入后重新挂载本页（ctx.refresh()）：记下当前页签，重新挂载时仍停在「数据」，不跳回「账本」；
    // 新挂载的导入区回到初始态：未选文件、预览空闲、import-run 禁用。
    pendingSettingsTab = activeTab;
    ctx.refresh();
    ctx.toast(`导入完成：新增 ${result.added} 条，更新 ${result.updated} 条，删除 ${deleted} 条`);
  }

  const clearRow = row({
    iconName: 'trash',
    tone: 'rose',
    title: '清空所有数据',
    sub: '记录、预算、设置一并删除',
    valueEl: h('span', { class: 'settings-row-value is-danger' }, '不可恢复'),
    testid: 'clear-all',
    onClick: async () => {
      const ok = await ctx.confirm({ title: '清空所有数据？', message: '记录、预算、设置都会被删除，且无法恢复。建议先导出备份。', confirmText: '清空', danger: true });
      if (!ok) return;
      store.clearAll();
      // 清空后同样重新挂载本页：留在「数据」页签（清空按钮就在这里），方便继续操作
      pendingSettingsTab = activeTab;
      ctx.refresh();
      ctx.toast('已清空');
    },
  });

  // ---------- 回收站 ----------

  // 删除的记录先进回收站（store.deleteRecord 为软删除），保留 30 天，过期条目由 store.applyDueRules 在启动 / 回到前台时清理。
  // 入口行的副标题是条数；弹层里逐条恢复 / 彻底删除，或一键清空。恢复会把记录放回明细，所以要重新汇总（头卡、账户、预算）
  const trashSubEl = h('span', { class: 'settings-row-sub' });
  const trashRow = row({ iconName: 'trash', tone: 'amber', title: '回收站', subEl: trashSubEl, testid: 'trash-open', onClick: () => openTrashSheet() });

  // 「删除于 M月D日」等日期文案：按本机时区显示；无效日期返回空串
  function monthDayText(value) {
    const date = new Date(value);
    if (Number.isNaN(date.getTime())) return '';
    return `${date.getMonth() + 1}月${date.getDate()}日`;
  }

  function openTrashSheet() {
    if (trashSheet) return;
    const titleId = `qingji-trash-title-${(dialogSeq += 1)}`;
    trashListEl = h('div', { class: 'trash-list' });
    trashFootEl = h('p', { class: 'sheet-foot' });
    trashEmptyBtn = h('button', { class: 'btn btn-danger trash-empty-btn', type: 'button', 'data-testid': 'trash-empty', onclick: () => emptyTrash() }, iconEl('trash', { size: 18 }), '清空回收站');

    const body = h(
      'div',
      { class: 'trash-body' },
      h('div', { class: 'sheet-handle', 'aria-hidden': 'true' }),
      h(
        'div',
        { class: 'sheet-head' },
        h('div', { class: 'sheet-heading' }, h('h2', { class: 'sheet-title', id: titleId }, '回收站'), h('p', { class: 'sheet-sub' }, '删除的记录保留 30 天，到期自动清除')),
        h('button', { class: 'icon-btn', type: 'button', 'data-testid': 'trash-close', 'aria-label': '关闭回收站', onclick: () => trashSheet && trashSheet.dismiss() }, iconEl('close', { size: 22 })),
      ),
      h('div', { class: 'sheet-scroll' }, trashListEl),
      trashFootEl,
      h('div', { class: 'sheet-actions' }, trashEmptyBtn),
    );

    trashSheet = presentSheet(body, {
      className: 'sheet trash-sheet',
      testid: 'trash-sheet',
      titleId,
      onClose: () => {
        trashSheet = null;
      },
    });
    renderTrash();
  }

  // 回收站条目：分类图标圆 | 标题（备注，无备注时为分类名）/ 金额 · 分类 · 删除于 M月D日 | 恢复 / 彻底删除
  // 行本身不是按钮：两个操作各占一个 ≥46px 的图标按钮（图标下带文字，避免与「彻底删除」点混）
  function trashRowEl(entry, index) {
    const record = entry.record;
    const currency = ctx.settings().currency || '¥';
    const isTransfer = record.kind === 'transfer';
    const isIncome = record.kind === 'income';
    const category = isTransfer ? null : store.getCategories().find((item) => item.id === record.categoryId) || { name: record.categoryId || '未分类', color: '' };
    const note = typeof record.note === 'string' ? record.note.trim() : '';
    const title = isTransfer ? note || '转账' : note || category.name;
    // 副标题 = 金额 · 分类 · 删除于 M月D日；每一段（连同它前面的「 · 」）都不折行（.trash-nowrap），窄屏时只在段与段之间换行
    const parts = [`${isIncome ? '+' : isTransfer ? '' : MINUS}${formatMoney(record.amountCents, currency)}`];
    if (note && !isTransfer) parts.push(category.name);
    if (isTransfer) parts.push(`${record.account || '未选账户'} → ${record.toAccount || '未选账户'}`);
    const deleted = monthDayText(entry.deletedAt);
    if (deleted) parts.push(`删除于 ${deleted}`);
    const subNodes = parts.map((part, index) => h('span', { class: 'trash-nowrap' }, (index ? ' · ' : '') + part));

    const tile = h('span', { class: 'trash-row-icon', 'aria-hidden': 'true' }, iconEl(isTransfer ? 'repeat' : categoryIconName(category), { size: 20 }));
    vars(tile, { '--row-color': isTransfer ? RULE_KIND_COLORS.transfer : categoryColor(category) });
    const restoreBtn = h(
      'button',
      { class: 'icon-btn trash-row-btn trash-restore', type: 'button', 'data-testid': 'trash-restore', 'aria-label': `恢复「${title}」`, title: '恢复', onclick: () => restoreFromTrash(record.id) },
      iconEl('repeat', { size: 20 }),
      h('span', { class: 'trash-row-btn-text' }, '恢复'),
    );
    const deleteBtn = h(
      'button',
      { class: 'icon-btn trash-row-btn trash-delete', type: 'button', 'data-testid': 'trash-delete', 'aria-label': `彻底删除「${title}」`, title: '彻底删除', onclick: () => purgeFromTrash(record.id, title) },
      iconEl('trash', { size: 20 }),
      h('span', { class: 'trash-row-btn-text' }, '彻底删除'),
    );
    const rowEl = h(
      'li',
      { class: 'trash-row', 'data-testid': 'trash-row', 'data-id': record.id },
      tile,
      h('div', { class: 'trash-row-main' }, h('span', { class: 'trash-row-title' }, title), h('span', { class: 'trash-row-sub' }, ...subNodes)),
      h('div', { class: 'trash-row-actions' }, restoreBtn, deleteBtn),
    );
    vars(rowEl, { '--n': String(index) });
    return rowEl;
  }

  // 刷新入口行的条数；弹层打开时同时重建列表、更新底部说明与「清空回收站」按钮（空回收站时按钮禁用）
  function renderTrash() {
    const entries = store.listTrash();
    trashSubEl.textContent = `${entries.length} 笔`;
    if (!trashSheet) return;
    clear(trashListEl);
    entries.forEach((entry, index) => trashListEl.appendChild(trashRowEl(entry, index)));
    if (!entries.length) trashListEl.appendChild(h('div', { class: 'trash-empty-state' }, iconEl('empty-box', { size: 44 }), h('span', null, '回收站是空的')));
    trashEmptyBtn.disabled = entries.length === 0;
    // listTrash() 按删除时间倒序，最后一条最早删除、最先到期：提示它将在哪天被自动清除
    const oldest = entries.length ? entries[entries.length - 1].deletedAt : '';
    const expires = oldest ? monthDayText(new Date(new Date(oldest).getTime() + 30 * 86400000)) : '';
    trashFootEl.textContent = !entries.length ? '' : expires ? `共 ${entries.length} 笔 · 最早删除的一笔将于 ${expires} 自动清除` : `共 ${entries.length} 笔`;
  }

  function restoreFromTrash(id) {
    try {
      store.restoreRecord(id);
    } catch (error) {
      ctx.toast(messageOf(error, '恢复失败，请重试'));
      return;
    }
    sync();
    ctx.toast('已恢复到明细');
  }

  async function purgeFromTrash(id, title) {
    const ok = await ctx.confirm({ title: '彻底删除这笔记录？', message: `「${title}」将从回收站删除，之后无法恢复。`, confirmText: '彻底删除', danger: true });
    if (!ok) return;
    store.purgeRecord(id);
    sync();
    ctx.toast('已彻底删除');
  }

  async function emptyTrash() {
    const count = store.listTrash().length;
    if (!count) return;
    const ok = await ctx.confirm({ title: '清空回收站？', message: `回收站里的 ${count} 笔记录将被彻底删除，之后无法恢复。`, confirmText: '清空', danger: true });
    if (!ok) return;
    store.emptyTrash();
    sync();
    ctx.toast('已清空回收站');
  }

  // ---------- 关于 ----------

  const versionValueEl = h('span', { class: 'settings-row-value', 'data-testid': 'about-version' });
  const storageValueEl = h('span', { class: 'settings-row-value', 'data-testid': 'about-storage' });
  // 副标题随运行环境切换：原生 APK 里不再自称 PWA / 浏览器；本地浏览器预览保留原有说明
  const versionSubEl = h('span', { class: 'settings-row-sub' });
  const storageSubEl = h('span', { class: 'settings-row-sub' });
  const versionRow = row({ iconName: 'info', tone: 'slate', title: '版本', subEl: versionSubEl, valueEl: versionValueEl });
  const storageRow = row({ iconName: 'database', tone: 'primary', title: '存储占用', subEl: storageSubEl, valueEl: storageValueEl });
  // 帮助与说明：关于页入口，打开底部说明弹层（帮助内容见 openHelpSheet）
  const helpRow = row({
    iconName: 'info',
    tone: 'sky',
    title: '帮助与说明',
    sub: '账户余额、笔数统计、数据导入与应用锁',
    testid: 'help-open',
    onClick: openHelpSheet,
  });
  let helpSheet = null;

  function storageKind() {
    try {
      return window.__QINGJI_STORAGE_KIND__ || (window.__qingjiStorage && window.__qingjiStorage.kind) || 'local';
    } catch {
      return 'local';
    }
  }

  // 读取完整的数据 JSON：优先走存储门面（localStorage / 异步后端 / 原生桥都在门面里提供同步读取），
  // 门面不可用时再回退到 localStorage（例如直接以 createStore(localStorage) 挂载的调试场景）。
  function readRawStorage() {
    try {
      const facade = window.__qingjiStorage;
      if (facade && typeof facade.getItem === 'function') {
        const value = facade.getItem(STORAGE_KEY);
        if (typeof value === 'string') return value;
      }
    } catch {
      // 忽略，回退到 localStorage
    }
    try {
      return window.localStorage.getItem(STORAGE_KEY);
    } catch {
      return null;
    }
  }

  function readStorage() {
    try {
      const raw = readRawStorage();
      const encoder = new TextEncoder();
      const bytes = raw ? encoder.encode(raw).length : 0;
      let parts = null;
      if (raw) {
        const data = JSON.parse(raw);
        const sizeOf = (value) => encoder.encode(JSON.stringify(value) || '').length;
        const records = sizeOf(data.records);
        const categories = sizeOf(data.categories);
        parts = { records, categories, other: Math.max(0, bytes - records - categories) };
      }
      return { bytes, parts };
    } catch {
      return { bytes: 0, parts: null };
    }
  }

  function renderAbout() {
    const nativeShell = storageKind() === 'native';
    versionSubEl.textContent = nativeShell ? '轻记 · 安卓应用' : '轻记 · 安卓记账 PWA';
    storageSubEl.textContent = nativeShell ? '数据仅保存在本机应用内' : '数据只保存在本机浏览器';
    const { bytes } = readStorage();
    versionValueEl.textContent = `v${APP_VERSION}`;
    storageValueEl.textContent = storageSizeText(bytes);
  }

  // 帮助与说明弹层：关于页的「帮助与说明」行打开；复用 presentSheet（返回键 / 遮罩 / Escape 均可关闭，关闭后节点移除）
  function openHelpSheet() {
    if (helpSheet) return;
    const titleId = `qingji-help-title-${(dialogSeq += 1)}`;
    const helpSection = (title, text) =>
      h('section', { class: 'sheet-section help-section' }, h('h3', { class: 'help-title' }, title), h('p', { class: 'help-text' }, text));
    const body = h(
      'div',
      { class: 'sheet help-sheet' },
      h('span', { class: 'sheet-handle', 'aria-hidden': 'true' }),
      h(
        'div',
        { class: 'sheet-head' },
        h('div', { class: 'sheet-heading' }, h('h2', { class: 'sheet-title', id: titleId }, '帮助与说明'), h('p', { class: 'sheet-sub' }, '关于余额、笔数、导入与应用锁的口径')),
        h('button', { class: 'icon-btn help-close', type: 'button', 'data-testid': 'help-close', 'aria-label': '关闭帮助', onclick: () => helpSheet && helpSheet.dismiss() }, iconEl('close', { size: 22 })),
      ),
      h(
        'div',
        { class: 'sheet-scroll' },
        helpSection(
          '账户余额怎么算',
          '「账户管理」里的余额按「初始余额 + 收入 − 支出」计算。账户之间转账只改变各账户的余额，不会改变净资产，也不计入收入或支出。',
        ),
        helpSection(
          '记账笔数怎么算',
          '首页的「本月已记」按记录条数统计：每笔支出、收入、转账各算 1 笔，有转账时会额外注明；明细和统计头卡的「共 N 笔」只统计支出，收入与转账不计入。移入回收站或彻底删除后，不再计入笔数。',
        ),
        helpSection(
          '数据导入：合并与替换',
          '导入支持轻记导出的 JSON 备份。合并模式会按记录 id 合并：新记录追加，同 id 的记录用备份中的版本更新；替换模式会先预览，再整体覆盖当前数据。替换前建议先在「数据」页导出一次备份。',
        ),
        helpSection(
          '应用锁 PIN 忘记怎么办',
          '应用锁 PIN 只保存加盐哈希，忘记后无法找回；轻记不保存明文，也不会上传到任何服务器。关闭应用锁需要在「偏好」页的「安全与提醒」里输入当前 PIN；如果彻底忘记了 PIN，只能清除轻记的应用数据（会同时删除全部账本记录）后重新开始。',
        ),
        helpSection(
          '每日预算提示、月储蓄目标与弹性额度',
          '设置当月预算后，轻记会按剩余天数先扣掉「月储蓄目标」，算出一个每日基准，再按日期锁定今天的「每日预算提示」金额与比较。月宽限上限是月预算 9% 宽限后的上限（预算 × 109%），给月内波动留一点余地。比基准多出来的「弹性额度」可以手动预留，也可以留到月结时自动存入（可在设置里关掉自动存入或设上限）。这些都只是参考，不是催你省钱。',
        ),
        helpSection(
          '天气、Open-Meteo 与大致定位',
          '只有你在设置里开启「天气与大致定位」后，首页才会申请大致定位（只在前台、附近城市级，不申请精确位置，也不申请后台定位），用它向 Open-Meteo 请求当天天气，让提示文案更贴合这一天。位置只用于本次天气请求，不保存位置历史；天气或定位失败会静默退回无天气版，不影响记账。关闭后不会请求定位或天气。',
        ),
        helpSection(
          '通知权限与精确闹钟',
          '每日记账提醒与每日预算提示通知都共用通知权限（Android 13 及以上的 POST_NOTIFICATIONS）；你可以在系统设置里重新授予或关闭。通知只在本机排期，不会上传任何内容；轻记不申请精确闹钟权限，使用的是非精确闹钟，到了时间可能稍晚一点响。拒绝通知权限时照常可以记账。',
        ),
        helpSection(
          '本机数据与联网范围',
          '账目、分类、预算、月储蓄目标、弹性额度和设置都只保存在本机（原生壳里是 Capacitor Preferences），没有账号，没有云同步，也不做在线统计。唯一会联网的是你开启天气提示时的 Open-Meteo 天气请求，以及对应的天气定位；其余时间全部离线可用。本机数据在卸载或清除应用数据时会一并删除，请先在「数据」页导出备份。',
        ),
      ),
    );
    helpSheet = presentSheet(body, {
      className: 'sheet help-sheet',
      testid: 'help-sheet',
      titleId,
      onClose: () => {
        helpSheet = null;
      },
    });
  }

  // ---------- 安全与提醒（T-228）----------

  // 应用锁行：副标题随状态变化（「安全锁 · 未开启」/「安全锁 · 已开启」），点击整行打开对话框
  const lockSubEl = h('span', { class: 'settings-row-sub' }, '安全锁 · 未开启');
  const lockRow = row({ iconNode: lockIconNode(20), tone: 'rose', title: '应用锁', subEl: lockSubEl, testid: 'lock-open', onClick: openLockDialog });

  // 每日提醒：原生 checkbox 自身就是 56×46 的点击区域，轨道与圆点用背景图画在中间（css：.switch-input）
  const reminderToggle = h('input', {
    type: 'checkbox',
    class: 'switch-input',
    id: 'settings-reminder-toggle',
    'data-testid': 'reminder-toggle',
    'aria-label': '每日提醒',
    onchange: () => onReminderToggle(),
  });
  // 提醒时间：应用内时间选择器（T-235）；当前值放在 reminderTimeValue，触发按钮的 data-value / 文案随状态同步
  let reminderTimeValue = store.getReminder().time || '21:30';
  const reminderTime = pickerTrigger({
    id: 'settings-reminder-time',
    testId: 'reminder-time',
    value: reminderTimeValue,
    label: reminderTimeValue,
    ariaLabel: '提醒时间',
    className: 'picker-trigger settings-row-select reminder-time-trigger',
    onClick: () =>
      openTimePicker({
        title: '提醒时间',
        value: reminderTimeValue,
        onPick: (value) => {
          reminderTimeValue = value;
          onReminderTimeChange();
        },
      }),
  });
  const reminderRow = row({ iconName: 'calendar', tone: 'primary', title: '每日提醒', sub: '到点提醒你记下今天的账', end: reminderToggle });
  const reminderTimeRow = row({ iconName: 'repeat', tone: 'violet', title: '提醒时间', sub: '提醒关闭时不可用', end: reminderTime });

  // 首页提示（T-253）：开关放在同一「安全与提醒」组里，不新增页签或分组
  const tipEnabledToggle = h('input', {
    type: 'checkbox',
    class: 'switch-input',
    id: 'settings-tip-enabled',
    'data-testid': 'tip-enabled',
    'aria-label': '每日预算提示',
    onchange: () => onTipEnabledToggle(),
  });
  const tipWeatherToggle = h('input', {
    type: 'checkbox',
    class: 'switch-input',
    id: 'settings-tip-weather',
    'data-testid': 'tip-weather',
    'aria-label': '天气与大致定位',
    onchange: () => onTipWeatherToggle(),
  });
  const tipEnabledRow = row({ iconName: 'sparkles', tone: 'primary', title: '每日预算提示', sub: '在首页显示今天可以花的金额与比较', end: tipEnabledToggle });
  const tipWeatherRow = row({ iconName: 'sun', tone: 'amber', title: '天气与大致定位', sub: '按天气调整提示文案，使用大致位置与 Open-Meteo', end: tipWeatherToggle });

  // 每日预算提示通知（T-254）：在同一个「安全与提醒」组里加两个控件，默认时间 08:30
  const tipNotifyToggle = h('input', {
    type: 'checkbox',
    class: 'switch-input',
    id: 'settings-tip-notify',
    'data-testid': 'tip-notify',
    'aria-label': '每日预算提示通知',
    onchange: () => onTipNotifyToggle(),
  });
  let tipNotifyTimeValue = store.getTipSettings().notifyTime || '08:30';
  const tipNotifyTime = pickerTrigger({
    id: 'settings-tip-notify-time',
    testId: 'tip-notify-time',
    value: tipNotifyTimeValue,
    label: tipNotifyTimeValue,
    ariaLabel: '每日预算提示通知时间',
    className: 'picker-trigger settings-row-select reminder-time-trigger tip-notify-time-trigger',
    onClick: () => openTimePicker({
      title: '每日预算提示通知时间',
      value: tipNotifyTimeValue,
      onPick: (value) => {
        tipNotifyTimeValue = value;
        onTipNotifyTimeChange();
      },
    }),
  });
  const tipNotifyRow = row({ iconName: 'receipt', tone: 'emerald', title: '每日预算提示通知', sub: '到点通知你今天可以花多少', end: tipNotifyToggle });
  const tipNotifyTimeRow = row({ iconName: 'repeat', tone: 'violet', title: '通知时间', sub: '通知关闭时不可用', end: tipNotifyTime });

  function renderSecurity() {
    const lock = store.getLock();
    lockSubEl.textContent = `安全锁 · ${lock ? '已开启' : '未开启'}`;
    const reminder = store.getReminder();
    const time = reminder.time || '21:30';
    reminderToggle.checked = reminder.enabled;
    reminderTimeValue = time;
    setPickerTrigger(reminderTime, time, time);
    reminderTime.disabled = !reminder.enabled;
    reminderTimeRow.classList.toggle('is-muted', !reminder.enabled);
    const tipSettings = store.getTipSettings();
    tipEnabledToggle.checked = tipSettings.enabled;
    tipWeatherToggle.checked = tipSettings.weather;
    tipNotifyToggle.checked = tipSettings.notify;
    tipNotifyTimeValue = tipSettings.notifyTime || '08:30';
    setPickerTrigger(tipNotifyTime, tipNotifyTimeValue, tipNotifyTimeValue);
    tipNotifyTime.disabled = !tipSettings.notify;
    tipNotifyTimeRow.classList.toggle('is-muted', !tipSettings.notify);
  }

  // 按当前设置同步每日预算提示通知（不主动申请权限，只做排期 / 取消）
  function reconcileTipNotification() {
    // T-255：原生壳里这两条每日本地通知共用一个排期入口，先记下最新设置再由 native/notifications.js 重排。
    rememberNativeNotificationState({
      reminder: store.getReminder(),
      tipSettings: store.getTipSettings(),
      budgetCents: store.getBudget(monthKeyText) || 0,
    });
    return syncDailyTipNotification({
      tipSettings: store.getTipSettings(),
      budgetCents: store.getBudget(monthKeyText) || 0,
      requestPermission: false,
    }).catch(() => {});
  }

  function onTipEnabledToggle() {
    store.setTipSettings({ enabled: tipEnabledToggle.checked });
    renderSecurity();
    reconcileTipNotification();
  }

  function onTipWeatherToggle() {
    const enabled = tipWeatherToggle.checked;
    store.setTipSettings({ weather: enabled });
    // 重新开启视为手动重试：只清掉当天的失败记录，已成功的当天天气缓存继续复用。
    if (enabled) clearWeatherFailure(todayISO());
    renderSecurity();
  }

  function onTipNotifyTimeChange() {
    try {
      store.setTipSettings({ notifyTime: tipNotifyTimeValue });
    } catch (error) {
      console.error(error);
      ctx.toast('通知时间保存失败，请重试');
    }
    renderSecurity();
    reconcileTipNotification();
  }

  // 手动开启通知 = 可重试：权限不是 granted 时重新申请；拒绝写回 tips.notify=false 并取消排期
  async function onTipNotifyToggle() {
    const enabled = tipNotifyToggle.checked;
    if (!enabled) {
      try {
        store.setTipSettings({ notify: false });
      } catch (error) {
        console.error(error);
      }
      await unregisterDailyTip();
      renderSecurity();
      ctx.toast('每日预算提示通知已关闭');
      return;
    }
    tipNotifyToggle.disabled = true;
    let permission = typeof Notification === 'undefined' ? 'unsupported' : Notification.permission;
    try {
      if (permission !== 'granted') permission = await requestReminderPermission();
    } catch (error) {
      console.error(error);
      permission = 'denied';
    }
    tipNotifyToggle.disabled = false;
    if (permission !== 'granted') {
      try {
        store.setTipSettings({ notify: false });
      } catch (error) {
        console.error(error);
      }
      await unregisterDailyTip();
      renderSecurity();
      ctx.toast(permission === 'unsupported' ? '当前环境不支持通知，无法开启每日预算提示' : '未获得通知权限，无法开启每日预算提示通知');
      return;
    }
    try {
      store.setTipSettings({ notify: true });
    } catch (error) {
      console.error(error);
      renderSecurity();
      ctx.toast('每日预算提示通知设置保存失败，请重试');
      return;
    }
    renderSecurity();
    await reconcileTipNotification();
    ctx.toast('每日预算提示通知已开启');
  }

  async function onReminderToggle() {
    const enabled = reminderToggle.checked;
    if (!enabled) {
      try {
        store.setReminder({ enabled: false });
        await unregisterDailyReminder();
      } catch (error) {
        console.error(error);
      }
      ctx.toast('每日提醒已关闭');
      renderSecurity();
      return;
    }
    // 开启：先要通知权限（拒绝时把开关拨回去）
    reminderToggle.disabled = true;
    let permission = 'unsupported';
    try {
      permission = await requestReminderPermission();
    } catch (error) {
      console.error(error);
    }
    reminderToggle.disabled = false;
    if (permission !== 'granted') {
      ctx.toast('未获得通知权限，无法开启每日提醒');
      renderSecurity();
      return;
    }
    const time = reminderTimeValue || store.getReminder().time || '21:30';
    try {
      store.setReminder({ enabled: true, time });
      scheduleDailyReminder(time);
    } catch (error) {
      console.error(error);
      ctx.toast(messageOf(error, '提醒设置失败，请重试'));
    }
    renderSecurity();
    ctx.toast(`每日提醒已开启 · ${time}`);
  }

  function onReminderTimeChange() {
    const time = reminderTimeValue;
    if (!time) return;
    try {
      store.setReminder({ time });
      if (store.getReminder().enabled) scheduleDailyReminder(time);
    } catch (error) {
      console.error(error);
      ctx.toast(messageOf(error, '提醒时间保存失败，请重试'));
    }
    renderSecurity();
  }

  // 应用锁对话框：没有锁 → 设置 PIN；有锁 → 状态 + 「关闭应用锁」/「修改 PIN」。
  // 同一时刻表单里只有一个 lock-pin（设置 / 修改 / 关闭三种模式切换时整块重建）
  function openLockDialog() {
    const seq = (dialogSeq += 1);
    const ids = { title: `qingji-lock-title-${seq}`, pin: `qingji-lock-pin-${seq}`, confirm: `qingji-lock-confirm-${seq}`, error: `qingji-lock-error-${seq}` };
    const tile = h('span', { class: 'account-dialog-icon', 'aria-hidden': 'true' }, lockIconNode(22));
    vars(tile, { '--row-color': TONES.rose });
    const titleEl = h('h2', { class: 'dialog-title', id: ids.title }, '设置应用锁');
    const messageEl = h('p', { class: 'dialog-message' }, '下次打开轻记时需要输入 PIN 码');
    const headEl = h('div', { class: 'account-dialog-head' }, tile, h('div', { class: 'account-dialog-text' }, titleEl, messageEl));
    const errorEl = h('p', { class: 'rule-error', id: ids.error, 'data-testid': 'lock-error', role: 'alert', 'aria-live': 'polite' });
    const bodyEl = h('div', { class: 'lock-dialog-body' });
    const actionsEl = h('div', { class: 'dialog-actions' });
    const modal = openModal(h('form', { class: 'rule-dialog lock-dialog', novalidate: true, onsubmit: (event) => event.preventDefault() }, headEl, bodyEl, errorEl, actionsEl), {
      attrs: { 'data-testid': 'lock-dialog', 'aria-labelledby': ids.title },
      closeOnBackdrop: false,
    });

    function showError(message, focusEl) {
      errorEl.textContent = message;
      if (focusEl) focusEl.focus();
    }

    function pinField(inputId, testid, label, placeholder) {
      const input = h('input', {
        type: 'password',
        inputmode: 'numeric',
        pattern: '[0-9]*',
        maxlength: 8,
        autocomplete: 'off',
        id: inputId,
        'data-testid': testid,
        placeholder,
        'aria-label': label,
        enterkeyhint: 'done',
        oninput: () => {
          errorEl.textContent = '';
          input.value = input.value.replace(/\D/g, '');
        },
      });
      return { input, field: h('div', { class: 'field' }, h('label', { class: 'field-label', for: inputId }, label), input) };
    }

    function cancelButton(text, onClick) {
      return h('button', { class: 'btn btn-ghost', type: 'button', onclick: onClick }, text);
    }

    // 设置 / 修改 PIN：两次输入一致且为 4～8 位数字
    function renderSetup({ changing = false } = {}) {
      clear(bodyEl);
      clear(actionsEl);
      errorEl.textContent = '';
      titleEl.textContent = changing ? '修改 PIN 码' : '设置应用锁';
      messageEl.textContent = changing ? '请输入新的 PIN 码（4～8 位数字）' : '请设置一个 4～8 位数字的 PIN 码';
      const first = pinField(ids.pin, 'lock-pin', 'PIN 码', '4～8 位数字');
      const second = pinField(ids.confirm, 'lock-confirm', '确认 PIN 码', '再输入一次');
      first.input.setAttribute('autofocus', '');
      first.input.setAttribute('autocapitalize', 'off');
      second.input.setAttribute('autocapitalize', 'off');
      const save = async () => {
        const pin = first.input.value.trim();
        const confirm = second.input.value.trim();
        if (!/^\d{4,8}$/.test(pin)) {
          showError('PIN 应为 4～8 位数字', first.input);
          return;
        }
        if (pin !== confirm) {
          showError('两次输入的 PIN 不一致', second.input);
          return;
        }
        try {
          await store.setLock(pin);
        } catch (error) {
          showError(messageOf(error, '设置失败，请重试'), first.input);
          return;
        }
        modal.close();
        renderSecurity();
        ctx.toast(changing ? 'PIN 码已更新' : '应用锁已开启');
      };
      bodyEl.append(
        first.field,
        second.field,
        h(
          'p',
          { class: 'rule-hint' },
          'PIN 只以加盐哈希的形式保存在本机，无法找回；忘记后只能清除本机全部数据并重置应用锁。建议先导出备份（设置 → 数据 → 导出备份），之后可在其他设备导入备份恢复数据。',
        ),
      );
      actionsEl.append(cancelButton(changing ? '返回' : '取消', () => (changing ? renderStatus() : modal.close())), h('button', { class: 'btn btn-primary', type: 'button', 'data-testid': 'lock-save', onclick: save }, '保存'));
      first.input.focus();
    }

    // 关闭应用锁：先验证当前 PIN
    function renderDisable() {
      clear(bodyEl);
      clear(actionsEl);
      errorEl.textContent = '';
      titleEl.textContent = '关闭应用锁';
      messageEl.textContent = '请输入当前 PIN 码以确认关闭';
      const current = pinField(ids.pin, 'lock-pin', '当前 PIN 码', '当前 PIN 码');
      current.input.setAttribute('autofocus', '');
      const confirm = async () => {
        const pin = current.input.value.trim();
        if (!pin) {
          showError('请输入当前 PIN 码', current.input);
          return;
        }
        let ok = false;
        try {
          ok = await store.verifyPin(pin);
        } catch (error) {
          console.error(error);
        }
        if (!ok) {
          showError('PIN 错误', current.input);
          return;
        }
        try {
          store.clearLock();
        } catch (error) {
          showError(messageOf(error, '关闭失败，请重试'), current.input);
          return;
        }
        modal.close();
        renderSecurity();
        ctx.toast('应用锁已关闭');
      };
      bodyEl.append(current.field);
      actionsEl.append(cancelButton('取消', () => renderStatus()), h('button', { class: 'btn btn-danger', type: 'button', 'data-testid': 'lock-disable-confirm', onclick: confirm }, '确认关闭'));
      current.input.focus();
    }

    // 已开启：状态 + 两个入口
    function renderStatus() {
      clear(bodyEl);
      clear(actionsEl);
      errorEl.textContent = '';
      const lock = store.getLock();
      if (!lock) {
        renderSetup();
        return;
      }
      titleEl.textContent = '应用锁已开启';
      messageEl.textContent = `打开轻记或回到前台时需要输入 ${lock.length} 位 PIN 码`;
      bodyEl.append(
        h(
          'div',
          { class: 'lock-status-actions' },
          h('button', { class: 'btn btn-outline-danger', type: 'button', 'data-testid': 'lock-disable', onclick: renderDisable }, '关闭应用锁'),
          h('button', { class: 'btn btn-ghost', type: 'button', 'data-testid': 'lock-change', onclick: () => renderSetup({ changing: true }) }, '修改 PIN 码'),
        ),
      );
    }

    renderStatus();
  }

  // ---------- 汇总刷新 ----------

  function sync({ animate = true } = {}) {
    const currency = ctx.settings().currency || '¥';
    const records = store.listRecords();
    let todayExpense = 0;
    let todayCount = 0;
    let monthExpense = 0;
    let monthCount = 0;
    for (const record of records) {
      const isExpense = record.kind === 'expense';
      if (record.date === today) {
        todayCount += 1;
        if (isExpense) todayExpense += record.amountCents;
      }
      if (record.date.slice(0, 7) === monthKeyText) {
        monthCount += 1;
        if (isExpense) monthExpense += record.amountCents;
      }
    }
    const balances = accountBalances(records, store.getAccounts());
    const netWorth = balances.reduce((sum, item) => sum + item.balanceCents, 0);
    todayChipEl.textContent = `今日 ${todayCount} 笔`;
    monthChipEl.textContent = `本月 ${monthCount} 笔`;
    setStat(todayExpenseEl, formatMoney(todayExpense, currency));
    setStat(monthExpenseEl, formatMoney(monthExpense, currency));
    setStat(netWorthEl, signedMoney(netWorth, currency), netWorth < 0 ? 'negative' : 'positive');
    accountsSubEl.textContent = `${balances.length} 个账户 · 净资产 ${signedMoney(netWorth, currency)}`;
    renderBudget(currency, animate);
    renderTrash();
    renderBooks();
    renderRules();
    renderCategories();
    renderAbout();
    renderSecurity();
  }

  // ---------- 页签与挂载（T-233） ----------

  // 外观预览（T-250）：纸张式小账本卡，两行示例金额真实使用支出/收入色；全部走主题 token，浅/深主题切换即时生效。
  // 行用 data-testid="preview-row"（不叫 row，避免混进 t233 的「每行一个 svg」计数）。
  const previewRow = ({ name, meta, amount, tone }) =>
    h(
      'div',
      { class: 'settings-preview-row', 'data-testid': 'preview-row' },
      h('span', { class: `settings-preview-dot is-${tone}`, 'aria-hidden': 'true' }),
      h('span', { class: 'settings-preview-main' }, h('span', { class: 'settings-preview-name' }, name), h('span', { class: 'settings-preview-meta' }, meta)),
      h('span', { class: `settings-preview-amount is-${tone}` }, amount),
    );
  const previewEl = h(
    'div',
    { class: 'settings-preview', 'data-testid': 'settings-preview' },
    h('div', { class: 'settings-preview-head' }, h('span', { class: 'settings-preview-title' }, '外观预览'), h('span', { class: 'settings-preview-note' }, '示例账页 · 随主题切换')),
    h(
      'div',
      { class: 'settings-preview-page' },
      previewRow({ name: '午餐', meta: '今天 12:10 · 餐饮', amount: '−¥28.50', tone: 'expense' }),
      previewRow({ name: '工资', meta: '本月 10 日 · 收入', amount: '+¥12,000.00', tone: 'income' }),
      h('div', { class: 'settings-preview-foot' }, h('span', { class: 'settings-preview-foot-label' }, '本月结余'), h('span', { class: 'settings-preview-foot-value' }, '+¥11,971.50')),
    ),
  );

  // 头卡之下的 5 组卡片在挂载时一次构建：闭包、sync() 与各 render* 继续更新同一批节点；
  // 同一时刻只挂载当前页签的分组（偏好页两组：prefs + security），其余组留在内存里、不在 DOM 中
  // （所以非当前页签的行与控件 count() === 0，而不是隐藏）。切页签只改内部状态与 DOM：不写 location.hash、不压 history，
  // 页面地址始终是 #/settings；路由重新挂载（切走再回来、刷新）时回到缺省页签「账本」。
  const groups = {
    ledger: group('ledger', '账本', '账户、分类、预算与周期规则', 0, bookRow, budgetRow, accountsRow, catRow, catBlock, rulesRow),
    prefs: group(
      'prefs',
      '偏好',
      '外观主题、货币单位与账页预览',
      1,
      row({ iconName: 'moon', tone: 'violet', title: '外观', sub: '浅色 / 深色 / 跟随系统', end: themeSelect }),
      row({ iconName: 'cash', tone: 'emerald', title: '货币单位', sub: '金额前的符号，全站生效', end: currencySelect }),
      h('div', { class: 'settings-row-block settings-preview-block' }, previewEl),
    ),
    security: group(
      'security',
      '安全与提醒',
      '应用锁、每日提醒与首页提示设置',
      2,
      lockRow,
      reminderRow,
      reminderTimeRow,
      tipEnabledRow,
      tipWeatherRow,
      tipNotifyRow,
      tipNotifyTimeRow,
    ),
    data: group('data', '数据', '导入导出、回收站与本机数据', 3, exportJsonRow, exportCsvRow, importRow, h('div', { class: 'settings-row-block' }, importBlock), trashRow, clearRow),
    about: group('about', '关于轻记', '不是催你省钱：版本信息、存储占用与使用帮助', 4, versionRow, storageRow, helpRow),
  };
  for (const [name, card] of Object.entries(groups)) card.id = `settings-group-${name}`;
  const groupsHost = h('div', { class: 'settings-groups' });
  const tabButtons = new Map();
  // 装饰性水彩墨晕：由根节点 data-tab 切换色相（CSS 变量），放在内容之后、z-index 0，pointer-events: none 不拦点击
  const washEl = h('div', { class: 'settings-wash', 'data-testid': 'settings-wash', 'aria-hidden': 'true' });

  // 紧凑页头（T-246）：所有页签共用，右侧显示当前页签名；大 Hero 只在「关于」页展开，其余页签任务区首屏靠上
  const headTabEl = h('span', { class: 'settings-head-tab' });
  const headEl = h('header', { class: 'settings-head', 'data-testid': 'settings-head' }, h('h1', { class: 'settings-head-title' }, '设置'), headTabEl);

  // 页签键盘操作：←/→ 循环、Home/End 跳到首尾；焦点跟着新页签走（roving tabindex：只有当前页签 Tab 可聚焦）
  function onTabKeydown(event, name) {
    const index = TABS.findIndex(([tabName]) => tabName === name);
    let next = -1;
    if (event.key === 'ArrowRight') next = (index + 1) % TABS.length;
    else if (event.key === 'ArrowLeft') next = (index - 1 + TABS.length) % TABS.length;
    else if (event.key === 'Home') next = 0;
    else if (event.key === 'End') next = TABS.length - 1;
    if (next < 0) return;
    event.preventDefault();
    const nextName = TABS[next][0];
    activateTab(nextName, { instant: true });
    tabButtons.get(nextName).focus();
  }

  const tabBar = h(
    'div',
    { class: 'settings-tabs', role: 'tablist', 'aria-label': '设置分区', 'data-testid': 'settings-tabs' },
    ...TABS.map(([name, label, groupNames]) => {
      const button = h(
        'button',
        {
          class: 'settings-tab',
          type: 'button',
          role: 'tab',
          'data-testid': 'settings-tab',
          'data-tab': name,
          'aria-selected': 'false',
          'aria-controls': groupNames.map((groupName) => `settings-group-${groupName}`).join(' '),
          tabindex: '-1',
          onclick: () => activateTab(name, { instant: true }),
          onkeydown: (event) => onTabKeydown(event, name),
        },
        label,
      );
      tabButtons.set(name, button);
      return button;
    }),
  );

  // 切到某个页签：把它的分组卡片挂进 groupsHost（replaceChildren 自动把上一张卡片移出 DOM），更新 .is-active / aria-selected。
  // instant 只影响进场动画：首屏进入保留卡片的错峰上浮（--i 的延迟），切页签与「导入 / 清空」后的重新挂载立即可见、不重播。
  function activateTab(name, { instant = false } = {}) {
    const tabDef = TABS.find(([tabName]) => tabName === name);
    const cards = tabDef ? tabDef[2].map((groupName) => groups[groupName]) : [];
    if (!tabDef || cards.length !== tabDef[2].length || cards.some((card) => !card)) return;
    if (name === activeTab && groupsHost.firstChild === cards[0]) return;
    // 离开「账本」时收起展开着的分类编辑器：它占着一条历史记录（openHistoryLayer），留在内存里的卡片里会变成“按返回键没反应”
    if (activeTab === 'ledger' && name !== 'ledger') collapseEditor();
    activeTab = name;
    viewEl.dataset.tab = name;
    headTabEl.textContent = tabDef[1];
    for (const [tabName, button] of tabButtons) {
      const selected = tabName === name;
      button.classList.toggle('is-active', selected);
      button.setAttribute('aria-selected', String(selected));
      button.tabIndex = selected ? 0 : -1;
    }
    // 大 Hero 只在关于页显示：插在页签栏与任务卡片之间；切到其他页签时从 DOM 移除
    if (name === 'about') groupsHost.before(heroEl);
    else heroEl.remove();
    for (const card of cards) card.classList.toggle('is-instant', instant);
    groupsHost.replaceChildren(...cards);
  }

  // ---------- 挂载 ----------

  // 根节点 data-tab 由 activateTab 维护；washEl 放在内容之后（z-index 0，内容 z-index 1），不参与点击命中
  const viewEl = h(
    'section',
    { class: 'page settings-page', 'data-testid': 'settings-view', 'data-tab': 'ledger' },
    headEl,
    tabBar,
    groupsHost,
    washEl,
  );
  mountView(container, viewEl);
  // 首屏与同一路由内重新挂载（ctx.refresh()，导入 / 清空后）时确定当前页签：刷新前记下的页签优先（pendingSettingsTab），
  // 否则回到缺省「账本」。路由切换不会设置 pendingSettingsTab，所以切走再回来、刷新页面都从「账本」开始。
  const restoredTab = pendingSettingsTab && TABS.some(([tabName]) => tabName === pendingSettingsTab) ? pendingSettingsTab : null;
  pendingSettingsTab = null;
  activateTab(restoredTab || 'ledger', { instant: restoredTab !== null });
  sync({ animate: false });
  reconcileTipNotification();
  // 进场后让进度条从 0 长到实际比例
  requestAnimationFrame(() => renderBudget(ctx.settings().currency || '¥', true));

  return {
    // 路由切换时 app.js 已先关闭所有模态框；这里是同一路由内重新挂载（ctx.refresh()）时的兜底：
    // 展开着的分类编辑器 / 打开着的弹层还占着历史记录，要一并回退，否则会留下“按返回键没反应”的脏记录
    unmount() {
      importState.disposed = true;
      editorLayer = null;
      bookSheet = null;
      bookListEl = null;
      helpSheet = null;
      const staleEntries = closeAllModals();
      if (staleEntries > 0) history.go(-staleEntries);
    },
  };
}
