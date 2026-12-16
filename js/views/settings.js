// js/views/settings.js — 设置页 2.0：品牌头卡（今日 / 本月概览、净资产）、分组卡片（账本 / 偏好 / 数据 / 关于）、
//      本月预算（摘要行 + 编辑面板：输入 / 保存 / 已花 / 剩余 / 进度条 / 日均可用）、账户管理（底部弹层：各账户余额，
//      点行弹出“初始余额”对话框）、分类管理（内联编辑器 + SVG 图标选择器 + 列表：按类型筛选 / 隐藏 / 删除）、
//      外观与货币、导入 / 导出 / 清空、关于卡片（版本 / 存储占用 / 品牌横幅 / 数据构成条）
// 契约：导出 mount(container, ctx)，可返回 { unmount() }。
// 测试契约：tests/t208.mjs（预算 / 分类 / 主题 / 货币 / 导入导出 / 清空）与 tests/t216.mjs（头卡 / 分组行 / 账户弹层 / 图标选择器 / 关于）。
//   - 每个 [data-testid="row"] 内恰好一个 <svg>（行首图标）；箭头、对勾一律用 CSS 画；功能面板放在行外的 .settings-row-block 里。
//   - cat-name / cat-kind / cat-add / budget-input / budget-save / theme-select / currency-select / 导入控件 挂载即可见可用。
//   - 分类图标只能点选：没有手填图标名的输入框，选中的图标名只保存在编辑器内部变量里（pickedIcon）。
//   - cat-add（“新增分类”）只负责展开编辑器；编辑器展开后唯一的提交按钮是 cat-add-save（“保存”）。
//     两者按展开状态互换：cat-add-save 只在展开时存在于 DOM，收起后不在 DOM 里（tests/t217.mjs）。
//   - 分类编辑器展开时压入一条历史记录（ui.openHistoryLayer）：安卓返回键只收起编辑器、不离开设置页，
//     与收起按钮走同一个 collapseEditor()。
//   - 账户弹层 [data-testid="accounts-sheet"] 关闭后约 120ms 内移出 DOM；每个 account-row 内恰好一个 <svg>。
import { h, clear, mountView, openModal, openHistoryLayer, closeAllModals, todayISO, formatMoney, setAmountText } from '../ui.js';
import { parseAmount, formatAmount } from '../money.js';
import { budgetProgress, monthLabel, accountBalances } from '../stats.js';
import { icon, iconEl, hasIcon, categoryIconName } from '../icons.js';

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

// 应用图标：白色圆角方块 + 渐变小票图形（渐变 id 在页面内唯一：设置页同一时刻只挂载一份）
function logoSvg() {
  const glyph = icon('add', { size: 24 })
    .replace(/^<svg[^>]*>/, '')
    .replace(/<\/svg>\s*$/, '');
  return (
    '<svg viewBox="0 0 48 48" width="52" height="52" aria-hidden="true" focusable="false">' +
    '<defs>' +
    '<linearGradient id="qingji-logo-glyph" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="#4f46e5"/><stop offset="1" stop-color="#9333ea"/></linearGradient>' +
    '<linearGradient id="qingji-logo-tile" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#ffffff"/><stop offset="1" stop-color="#e0e7ff"/></linearGradient>' +
    '</defs>' +
    '<rect x="2" y="2" width="44" height="44" rx="14" fill="url(#qingji-logo-tile)"/>' +
    '<rect x="2.5" y="2.5" width="43" height="43" rx="13.5" fill="none" stroke="#ffffff" stroke-opacity="0.75"/>' +
    `<g transform="translate(12 12)" fill="none" stroke="url(#qingji-logo-glyph)" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${glyph}</g>` +
    '</svg>'
  );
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
  // 本页状态：分类列表的类型筛选、编辑器是否展开、最近一次新增的分类（用于高亮）
  const page = { catFilter: 'all', expanded: false };
  // 展开中的分类编辑器占用的历史记录（openHistoryLayer）；null 表示编辑器没有占用记录
  let editorLayer = null;
  // 打开中的账户弹层（{ el, backdrop, close }），同一时刻最多一个
  let sheet = null;
  let sheetTimer = 0;
  // 对话框 / 弹层内标题的 id 序号：每次打开递增，避免页面上出现重复 id
  let dialogSeq = 0;

  // ---------- 头卡 ----------

  const heroMark = h('span', { class: 'settings-hero-mark', 'aria-hidden': 'true' });
  heroMark.innerHTML = icon('sparkles', { size: 160 });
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
  function row({ iconName, tone, title, subEl, sub, valueEl, value, end, block, testid, testidInner, onClick }) {
    const color = TONES[tone] || TONES.primary;
    const tile = h('span', { class: 'settings-row-icon', 'aria-hidden': 'true' }, iconEl(iconName, { size: 20 }));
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

  function group(name, title, index, ...body) {
    const el = h(
      'section',
      { class: 'card settings-group', 'data-testid': 'group', 'data-name': name },
      h('h2', { class: 'settings-group-title' }, title),
      h('div', { class: 'settings-group-body' }, ...body),
    );
    vars(el, { '--i': String(index) });
    return el;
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
  const spentEl = h('span', { class: 'budget-stat-value', 'data-testid': 'budget-spent' });
  const remainLabelEl = h('span', { class: 'budget-stat-label' }, '剩余');
  const remainEl = h('span', { class: 'budget-stat-value', 'data-testid': 'budget-remaining' });
  const budgetBarFill = h('span', { class: 'budget-bar-fill' });
  const budgetBar = h(
    'div',
    { class: 'budget-bar', 'data-testid': 'budget-bar', role: 'progressbar', 'aria-label': '预算使用进度', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-valuenow': '0' },
    budgetBarFill,
  );
  const budgetDailyEl = h('p', { class: 'budget-daily', 'aria-live': 'polite' });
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
      h('div', { class: 'budget-summary' }, h('div', { class: 'budget-stat' }, h('span', { class: 'budget-stat-label' }, '已花'), spentEl), h('div', { class: 'budget-stat' }, remainLabelEl, remainEl)),
      budgetBar,
      budgetDailyEl,
    ),
  });

  function saveBudget() {
    const text = budgetInput.value.trim();
    if (text === '') {
      store.setBudget(monthKeyText, 0);
      ctx.toast('已取消本月预算');
    } else {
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
    }
    sync();
  }

  function renderBudget(currency, animate) {
    const budgetCents = store.getBudget(monthKeyText) || 0;
    const progress = budgetProgress(store.listRecords(ym), { ...ym, budgetCents, today });
    const hasBudget = budgetCents > 0;
    const ratio = hasBudget ? progress.ratio : 0;
    const percent = Math.round(ratio * 100);
    const over = hasBudget && progress.spent > budgetCents;
    const label = monthLabel(ym.year, ym.month);
    budgetCurrencyEl.textContent = currency;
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
    else if (progress.remaining <= 0) budgetDailyEl.textContent = `本月已超支，接下来 ${progress.daysLeft} 天量入为出`;
    else budgetDailyEl.textContent = `本月还剩 ${progress.daysLeft} 天，日均可用 ${formatMoney(progress.dailyAllowance, currency)}`;
  }

  // ---------- 账户管理 ----------

  const accountsSubEl = h('span', { class: 'settings-row-sub' });
  const accountsRow = row({ iconName: 'wallet', tone: 'sky', title: '账户管理', subEl: accountsSubEl, testid: 'accounts-open', onClick: () => openAccountsSheet() });

  function openAccountsSheet() {
    if (sheet) return;
    const currency = ctx.settings().currency || '¥';
    const titleId = `qingji-accounts-title-${(dialogSeq += 1)}`;
    const listEl = h('div', { class: 'account-list' });
    const footEl = h('p', { class: 'sheet-foot' });
    let modal = null;
    let closing = false;
    let finished = false;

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

    // 关闭弹层：先播放 120ms 的滑出动画，再走 modal.close()（history.back() → popstate → 移除 DOM）
    function closeSheet() {
      if (closing) return;
      closing = true;
      const finish = () => {
        if (finished) return;
        finished = true;
        window.clearTimeout(sheetTimer);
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
      sheetTimer = window.setTimeout(finish, SHEET_OUT_MS);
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
        h('button', { class: 'icon-btn', type: 'button', 'data-testid': 'accounts-close', 'aria-label': '关闭账户管理', onclick: () => closeSheet() }, iconEl('close', { size: 22 })),
      ),
      h('div', { class: 'sheet-scroll' }, listEl),
      footEl,
    );

    // 复用 openModal：遮罩、历史条目（返回键只关弹层）、关闭后移除 DOM、路由切换时的历史清理都由它负责；
    // 面板换成底部滑入的 .sheet（与明细页筛选弹层同款：滑入 + 遮罩模糊），点遮罩的关闭改为带滑出动画的 closeSheet()
    modal = openModal(body, {
      attrs: { class: 'sheet accounts-sheet', 'data-testid': 'accounts-sheet', 'aria-labelledby': titleId },
      closeOnBackdrop: false,
      onClose: () => {
        sheet = null;
        window.clearTimeout(sheetTimer);
      },
    });
    sheet = modal;
    modal.backdrop.classList.add('sheet-backdrop');
    modal.backdrop.addEventListener('click', (event) => {
      if (event.target === modal.backdrop) closeSheet();
    });
    body.addEventListener('keydown', (event) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        closeSheet();
      }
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

  // ---------- 分类管理 ----------

  const catName = h('input', { type: 'text', id: 'settings-cat-name', 'data-testid': 'cat-name', maxlength: 8, placeholder: '分类名称', autocomplete: 'off', enterkeyhint: 'done', 'aria-label': '分类名称' });
  const catKind = h('select', { id: 'settings-cat-kind', 'data-testid': 'cat-kind', 'aria-label': '分类类型' }, h('option', { value: 'expense' }, '支出'), h('option', { value: 'income' }, '收入'));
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
    if (INCOME_ICONS.has(name)) catKind.value = 'income';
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
    const kind = catKind.value;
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
    // 切到新增分类所在的类型，保证它在列表里可见
    page.catFilter = kind;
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
  const catListEl = h('ul', { class: 'cat-list' });
  const catSubEl = h('span', { class: 'settings-row-sub' });

  function setFilter(value) {
    page.catFilter = value;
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
    clear(catListEl);
    if (!visible.length) {
      catListEl.appendChild(h('li', { class: 'cat-list-empty' }, '这一类还没有分类，在上方添加一个吧'));
      return;
    }
    for (const category of visible) catListEl.appendChild(categoryRow(category, category.id === highlightId));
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
  const catBlock = h('div', { class: 'cat-panel' }, catForm, h('div', { class: 'cat-toolbar' }, ...filterChips, catCountEl), h('div', { class: 'cat-list-panel' }, catListEl));

  // ---------- 外观 / 货币 ----------

  const themeSelect = h(
    'select',
    {
      id: 'settings-theme',
      class: 'settings-row-select',
      'data-testid': 'theme-select',
      'aria-label': '外观',
      onchange: () => {
        try {
          store.updateSettings({ theme: themeSelect.value });
        } catch (error) {
          themeSelect.value = store.getSettings().theme || 'auto';
          ctx.toast(messageOf(error, '设置失败，请重试'));
        }
      },
    },
    h('option', { value: 'auto' }, '跟随系统'),
    h('option', { value: 'light' }, '浅色模式'),
    h('option', { value: 'dark' }, '深色模式'),
  );
  const currencySymbols = ['¥', '$', '€', '£'];
  const currencyNames = { '¥': '人民币', $: '美元', '€': '欧元', '£': '英镑' };
  const currentCurrency = ctx.settings().currency || '¥';
  if (!currencySymbols.includes(currentCurrency)) currencySymbols.push(currentCurrency);
  const currencySelect = h(
    'select',
    {
      id: 'settings-currency',
      class: 'settings-row-select',
      'data-testid': 'currency-select',
      'aria-label': '货币单位',
      onchange: () => {
        try {
          store.updateSettings({ currency: currencySelect.value });
        } catch (error) {
          currencySelect.value = store.getSettings().currency || '¥';
          ctx.toast(messageOf(error, '设置失败，请重试'));
          return;
        }
        sync();
      },
    },
    ...currencySymbols.map((symbol) => h('option', { value: symbol }, `${symbol} ${currencyNames[symbol] || ''}`.trim())),
  );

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

  const fileNameEl = h('span', { class: 'import-file-name', 'data-testid': 'import-file-name' }, '未选择文件');
  const importFile = h('input', {
    type: 'file',
    class: 'visually-hidden',
    'data-testid': 'import-file',
    accept: '.json,application/json',
    onchange: () => {
      const file = importFile.files && importFile.files[0];
      fileNameEl.textContent = file ? `已选择：${file.name}` : '未选择文件';
      fileNameEl.classList.toggle('is-picked', !!file);
    },
  });
  const importPick = h('label', { class: 'btn btn-ghost import-pick' }, importFile, '选择文件');
  const importRow = row({ iconName: 'upload', tone: 'violet', title: '导入备份', subEl: fileNameEl, end: importPick });
  const mergeRadio = h('input', { type: 'radio', id: 'settings-import-merge', name: 'qingji-import-mode', value: 'merge', 'data-testid': 'import-mode-merge' });
  const replaceRadio = h('input', { type: 'radio', id: 'settings-import-replace', name: 'qingji-import-mode', value: 'replace', 'data-testid': 'import-mode-replace' });
  mergeRadio.checked = true;
  const importRun = h('button', { class: 'btn btn-primary import-run', type: 'button', 'data-testid': 'import-run', onclick: () => runImport() }, iconEl('repeat', { size: 18 }), '开始导入');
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
    importRun,
  );

  function runImport() {
    const file = importFile.files && importFile.files[0];
    if (!file) {
      ctx.toast('请先选择文件');
      return;
    }
    file
      .text()
      .then((text) => {
        let result = null;
        try {
          result = store.importJSON(text.replace(/^\uFEFF/, ''), replaceRadio.checked ? 'replace' : 'merge');
        } catch (error) {
          ctx.toast(messageOf(error, '导入失败，请检查文件'));
          return;
        }
        ctx.refresh();
        ctx.toast(`导入完成：新增 ${result.added} 条，更新 ${result.updated} 条`);
      })
      .catch(() => ctx.toast('读取文件失败，请重试'));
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
      ctx.refresh();
      ctx.toast('已清空');
    },
  });

  // ---------- 关于 ----------

  const versionValueEl = h('span', { class: 'settings-row-value', 'data-testid': 'about-version' });
  const storageValueEl = h('span', { class: 'settings-row-value', 'data-testid': 'about-storage' });
  const versionRow = row({ iconName: 'info', tone: 'slate', title: '版本', sub: '轻记 · 安卓记账 PWA', valueEl: versionValueEl });
  const storageRow = row({ iconName: 'database', tone: 'primary', title: '存储占用', sub: '数据只保存在本机浏览器', valueEl: storageValueEl });

  const aboutMark = h('span', { class: 'about-brand-mark', 'aria-hidden': 'true' });
  aboutMark.innerHTML = icon('sparkles', { size: 140 });
  const dataBarEl = h('div', { class: 'about-data-bar', 'aria-hidden': 'true' });
  const legendEl = h('div', { class: 'about-data-legend' });
  const aboutBlock = h(
    'div',
    { class: 'about-brand' },
    aboutMark,
    h('div', { class: 'about-brand-text' }, h('span', { class: 'about-brand-name' }, '轻记'), h('span', { class: 'about-brand-tag' }, '轻轻松松，记好每一笔')),
    h(
      'div',
      { class: 'about-badges' },
      ['可离线使用', '无需登录', '数据仅存本机'].map((text) => h('span', { class: 'about-badge' }, iconEl('check', { size: 14 }), text)),
    ),
    h('div', { class: 'about-data' }, h('div', { class: 'about-data-head' }, h('span', null, '本机数据构成'), h('span', { class: 'about-data-size', 'data-testid': 'about-data-size' })), dataBarEl, legendEl),
  );

  function readStorage() {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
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
    const { bytes, parts } = readStorage();
    versionValueEl.textContent = `v${APP_VERSION}`;
    storageValueEl.textContent = storageSizeText(bytes);
    clear(dataBarEl);
    clear(legendEl);
    const sizeEl = aboutBlock.querySelector('.about-data-size');
    sizeEl.textContent = storageSizeText(bytes);
    if (!parts) return;
    const total = Math.max(1, parts.records + parts.categories + parts.other);
    const segments = [
      ['records', '记录', '#ffffff'],
      ['categories', '分类', '#c4b5fd'],
      ['other', '其他', '#fde68a'],
    ];
    for (const [key, label, color] of segments) {
      const share = Math.max(1, Math.round((parts[key] / total) * 100));
      const segment = h('span', { class: 'about-data-seg' });
      segment.style.flexGrow = String(share);
      segment.style.background = color;
      dataBarEl.appendChild(segment);
      const dot = h('i', { class: 'about-legend-dot' });
      dot.style.background = color;
      legendEl.appendChild(h('span', { class: 'about-legend-item' }, dot, `${label} ${share}%`));
    }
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
    renderCategories();
    renderAbout();
  }

  // ---------- 挂载 ----------

  mountView(
    container,
    h(
      'section',
      { class: 'page settings-page', 'data-testid': 'settings-view' },
      h('h1', { class: 'visually-hidden' }, '设置'),
      heroEl,
      group('ledger', '账本', 0, budgetRow, accountsRow, catRow, catBlock),
      group(
        'prefs',
        '偏好',
        1,
        row({ iconName: 'moon', tone: 'violet', title: '外观', sub: '浅色 / 深色 / 跟随系统', end: themeSelect }),
        row({ iconName: 'cash', tone: 'emerald', title: '货币单位', sub: '金额前的符号，全站生效', end: currencySelect }),
      ),
      group('data', '数据', 2, exportJsonRow, exportCsvRow, importRow, h('div', { class: 'settings-row-block' }, importBlock), clearRow),
      group('about', '关于轻记', 3, versionRow, storageRow, h('div', { class: 'settings-row-block about-block' }, aboutBlock)),
    ),
  );
  themeSelect.value = store.getSettings().theme || 'auto';
  if (![...currencySelect.options].some((option) => option.value === currentCurrency)) currencySelect.value = currentCurrency;
  else currencySelect.value = currentCurrency;
  sync({ animate: false });
  // 进场后让进度条从 0 长到实际比例
  requestAnimationFrame(() => renderBudget(ctx.settings().currency || '¥', true));

  return {
    // 路由切换时 app.js 已先关闭所有模态框；这里是同一路由内重新挂载（ctx.refresh()）时的兜底：
    // 展开着的分类编辑器 / 打开着的弹层还占着历史记录，要一并回退，否则会留下“按返回键没反应”的脏记录
    unmount() {
      window.clearTimeout(sheetTimer);
      editorLayer = null;
      const staleEntries = closeAllModals();
      if (staleEntries > 0) history.go(-staleEntries);
    },
  };
}
