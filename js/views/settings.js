// js/views/settings.js — 设置页：本月预算、分类管理（新增 / 隐藏 / 删除）、外观（主题 / 货币符号）、数据（导出 JSON / CSV、导入、清空）
// 契约：导出 mount(container, ctx)，可返回 { unmount() }。
// 数据：预算 store.getBudget / setBudget + stats.budgetProgress（当前月，本地时区）；分类 store.addCategory / setCategoryHidden / deleteCategory；
//       设置 store.updateSettings（app.js 已订阅 store，主题会自动写入 <html data-theme>）；导入导出 store.exportJSON / exportCSV / importJSON；清空 store.clearAll。
// 刷新：预算、分类、外观的改动只重渲染本页对应区块（保留滚动位置与输入焦点）；导入与清空会改动整页数据（含主题、货币、分类），
//       按卡片约定调用 ctx.refresh() 重新挂载本页，所选文件与导入方式随之复位，避免误触重复导入。
// 安卓返回键：确认框由 ui.openModal 的历史栈负责（只关对话框，不离开 #/settings）；unmount() 里 closeAllModals() 兜底。
import { h, clear, mountView, closeAllModals, todayISO, formatMoney } from '../ui.js';
import { parseAmount, formatAmount } from '../money.js';
import { budgetProgress, monthKey, monthLabel } from '../stats.js';
import { icon, categoryIconName } from '../icons.js';

const KIND_TEXT = { expense: '支出', income: '收入' };
// 新增分类未填图标时写入数据的图标值（旧数据字段，页面不再把它渲染出来；记一笔页 / 设置页显示的是 js/icons.js 的 SVG 图标）
const DEFAULT_ICON = '🏷️';
// 自定义分类的颜色：按已有自定义分类的数量在这组颜色里轮换
const CUSTOM_COLORS = ['#5c7cfa', '#20c997', '#fcc419', '#fa5252', '#e599f7', '#339af0', '#94d82d', '#ffa94d', '#f06595', '#38d9a9'];
const THEMES = [['auto', '跟随系统'], ['light', '浅色'], ['dark', '深色']];
const CURRENCIES = [['¥', '人民币'], ['$', '美元'], ['€', '欧元'], ['£', '英镑']];
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
const FALLBACK_COLOR = '#868e96';
// 下载触发后延迟释放 Blob 地址，给浏览器留出开始读取文件的时间
const REVOKE_URL_DELAY = 10000;

// 分类图标底色：分类颜色 + 14% 不透明度（与 add.js 一致；list.js 仍是旧值）
function tint(color) {
  return `${HEX_COLOR_RE.test(color || '') ? color : FALLBACK_COLOR}24`;
}

// 分类图标圆：SVG 线性图标（js/icons.js），颜色为分类颜色本身，不再渲染 emoji
function categoryIconEl(category) {
  const color = HEX_COLOR_RE.test(category.color || '') ? category.color : FALLBACK_COLOR;
  const wrap = h('span', { class: 'category-icon cat-icon', style: { background: tint(category.color), color }, 'aria-hidden': 'true' });
  wrap.innerHTML = icon(categoryIconName(category));
  return wrap;
}

// store 抛出的中文错误文案；没有文案时用 fallback
function messageOf(error, fallback) {
  return error && typeof error.message === 'string' && error.message ? error.message : fallback;
}

/**
 * 挂载设置页。
 * @param {HTMLElement} container 视图容器（#view）
 * @param {{ store: object, toast: Function, confirm: Function, refresh: Function, categories: Function, settings: Function }} ctx app.js 注入的上下文
 * @returns {{ unmount: Function }}
 */
export function mount(container, ctx) {
  const store = ctx.store;
  const doc = container.ownerDocument;
  const now = new Date();
  const ym = { year: now.getFullYear(), month: now.getMonth() + 1 };
  const month = monthKey(ym); // 预算按月保存，本页只针对当前月
  const today = todayISO(now);
  const currency = () => ctx.settings().currency || '¥';
  const field = (label, id, control) => h('div', { class: 'field' }, h('label', { class: 'field-label', for: id }, label), control);

  // ---------- 本月预算 ----------

  const budgetInput = h('input', {
    type: 'text',
    inputmode: 'decimal',
    placeholder: '如 1000',
    'data-testid': 'budget-input',
    'aria-label': '本月预算金额',
    autocomplete: 'off',
    enterkeyhint: 'done',
  });
  const spentValue = h('span', { class: 'budget-stat-value' });
  const remainingLabel = h('span', { class: 'budget-stat-label' }, '剩余');
  const remainingValue = h('span', { class: 'budget-stat-value' });
  const barFill = h('div', { class: 'budget-bar-fill' });
  const budgetBar = h('div', { class: 'budget-bar', role: 'progressbar', 'data-testid': 'budget-bar', 'aria-valuemin': '0', 'aria-valuemax': '100', 'aria-label': '本月预算使用进度' }, barFill);
  const dailyEl = h('p', { class: 'budget-daily', 'data-testid': 'budget-daily' });

  // 输入框显示当前预算（未设置时为空）
  function syncBudgetInput() {
    const budget = store.getBudget(month);
    budgetInput.value = budget > 0 ? formatAmount(budget) : '';
  }

  // 已花 / 剩余（超支）/ 进度条 / 日均可用
  function renderBudget() {
    const budget = store.getBudget(month);
    const progress = budgetProgress(store.listRecords(), { ...ym, budgetCents: budget, today });
    const symbol = currency();
    spentValue.textContent = formatMoney(progress.spent, symbol);
    remainingValue.classList.toggle('over', progress.remaining < 0);
    if (budget <= 0) {
      remainingLabel.textContent = '剩余';
      remainingValue.textContent = '未设置预算';
    } else if (progress.remaining >= 0) {
      remainingLabel.textContent = '剩余';
      remainingValue.textContent = formatMoney(progress.remaining, symbol);
    } else {
      remainingLabel.textContent = '超支';
      remainingValue.textContent = formatMoney(-progress.remaining, symbol);
    }
    // 进度条最宽 100%；超过 100% 时改为红色，真实比例写进 aria-valuetext
    const percent = Math.min(100, progress.ratio * 100);
    barFill.style.width = `${percent}%`;
    barFill.classList.toggle('over', progress.ratio > 1);
    budgetBar.setAttribute('aria-valuenow', String(Math.round(percent)));
    budgetBar.setAttribute('aria-valuetext', budget > 0 ? `已用 ${(progress.ratio * 100).toFixed(0)}%` : '未设置预算');
    const hasAllowance = budget > 0 && progress.remaining > 0 && progress.daysLeft > 0;
    dailyEl.hidden = !hasAllowance;
    if (hasAllowance) dailyEl.textContent = `本月还剩 ${progress.daysLeft} 天，日均可用 ${formatMoney(progress.dailyAllowance, symbol)}`;
  }

  // 保存预算：留空或 0 = 取消预算；不合法的输入提示且不保存
  function saveBudget() {
    const raw = budgetInput.value.trim();
    const cents = raw === '' ? 0 : parseAmount(raw);
    if (cents === null || cents < 0) {
      ctx.toast('请输入正确的预算金额');
      return;
    }
    try {
      store.setBudget(month, cents);
    } catch (error) {
      ctx.toast(messageOf(error, '预算保存失败，请重试'));
      return;
    }
    syncBudgetInput();
    renderBudget();
    ctx.toast(cents > 0 ? '预算已保存' : '已取消本月预算');
  }

  // ---------- 分类管理 ----------

  const catName = h('input', { type: 'text', 'data-testid': 'cat-name', placeholder: '分类名称', maxlength: '8', autocomplete: 'off', 'aria-label': '分类名称', enterkeyhint: 'done' });
  // 图标多为 emoji，有的由多个码点组成，上限放宽
  const catIcon = h('input', { type: 'text', 'data-testid': 'cat-icon', placeholder: '图标名，如 food', maxlength: '32', autocomplete: 'off', 'aria-label': '分类图标', enterkeyhint: 'done' });
  const catKind = h('select', { 'data-testid': 'cat-kind' }, h('option', { value: 'expense' }, '支出'), h('option', { value: 'income' }, '收入'));
  const catAdd = h('button', { class: 'btn btn-primary cat-add', type: 'submit', 'data-testid': 'cat-add' }, '添加');
  const catList = h('ul', { class: 'card cat-list', 'data-testid': 'cat-list' });

  // 下一个自定义分类的颜色：按已有自定义分类的数量轮换
  function nextColor() {
    const customCount = store.getCategories().filter((category) => !category.builtin).length;
    return CUSTOM_COLORS[customCount % CUSTOM_COLORS.length];
  }

  function addCategory() {
    try {
      store.addCategory({ name: catName.value.trim(), icon: catIcon.value.trim() || DEFAULT_ICON, kind: catKind.value, color: nextColor() });
    } catch (error) {
      ctx.toast(messageOf(error, '添加失败，请重试'));
      return;
    }
    catName.value = '';
    catIcon.value = '';
    renderCategories();
    ctx.toast('已添加');
  }

  function toggleCategory(category) {
    const hide = category.hidden !== true;
    try {
      store.setCategoryHidden(category.id, hide);
    } catch (error) {
      ctx.toast(messageOf(error, '操作失败，请重试'));
      return;
    }
    renderCategories();
    ctx.toast(hide ? `已隐藏「${category.name}」，记一笔页不再显示` : `已显示「${category.name}」`);
  }

  // 删除自定义分类：已被记录使用时直接提示；否则二次确认后删除
  async function deleteCategory(category) {
    if (store.listRecords().some((record) => record.categoryId === category.id)) {
      ctx.toast('该分类已被记录使用，无法删除');
      return;
    }
    const ok = await ctx.confirm({ title: `删除分类「${category.name}」？`, message: '删除后无法恢复', confirmText: '删除', danger: true });
    if (!ok) return;
    let deleted = false;
    try {
      deleted = store.deleteCategory(category.id);
    } catch (error) {
      ctx.toast(messageOf(error, '删除失败，请重试'));
      return;
    }
    if (!deleted) {
      ctx.toast('该分类已被记录使用，无法删除');
      return;
    }
    renderCategories();
    ctx.toast('已删除');
  }

  // 一行：图标 | 名称 / 类型 · 内置或自定义 | 隐藏开关 |（自定义分类）删除
  function categoryRow(category) {
    const hidden = category.hidden === true;
    const toggle = h(
      'button',
      {
        type: 'button',
        class: 'cat-toggle',
        role: 'switch',
        'data-testid': 'cat-toggle',
        'aria-checked': String(hidden),
        'aria-label': `隐藏分类「${category.name}」`,
        onclick: () => toggleCategory(category),
      },
      h('span', { class: 'cat-switch', 'aria-hidden': 'true' }, h('span', { class: 'cat-switch-thumb' })),
      h('span', { class: 'cat-toggle-text', 'aria-hidden': 'true' }, '隐藏'),
    );
    return h(
      'li',
      { class: hidden ? 'cat-row is-hidden' : 'cat-row', 'data-testid': 'cat-item', 'data-id': category.id },
      categoryIconEl(category),
      h(
        'div',
        { class: 'cat-main' },
        h('span', { class: 'cat-name' }, category.name),
        h('span', { class: 'cat-meta' }, `${KIND_TEXT[category.kind] || category.kind} · ${category.builtin ? '内置' : '自定义'}`),
      ),
      toggle,
      category.builtin ? null : h('button', { class: 'btn btn-outline-danger cat-delete', type: 'button', 'data-testid': 'cat-delete', onclick: () => deleteCategory(category) }, '删除'),
    );
  }

  // 与记一笔页的顺序一致：先支出后收入，同一类型内按分类的 order 排序
  function renderCategories() {
    const categories = ctx.categories();
    clear(catList);
    for (const kind of ['expense', 'income']) {
      for (const category of categories) {
        if (category.kind === kind) catList.appendChild(categoryRow(category));
      }
    }
  }

  // ---------- 外观 ----------

  const settings = ctx.settings();
  const themeSelect = h('select', { 'data-testid': 'theme-select', id: 'settings-theme', onchange: () => updateSetting({ theme: themeSelect.value }, themeSelect) },
    ...THEMES.map(([value, label]) => h('option', { value }, label)));
  const currencySelect = h('select', { 'data-testid': 'currency-select', id: 'settings-currency', onchange: () => updateSetting({ currency: currencySelect.value }, currencySelect) },
    ...currencyOptions(settings.currency));
  // select 的 value 必须在 option 追加后设置（h 的约定）
  themeSelect.value = settings.theme;
  currencySelect.value = settings.currency;

  // 导入的文件里可能是其他单字符货币符号：补一个选项，保证下拉框能显示当前值
  function currencyOptions(current) {
    const options = CURRENCIES.map(([symbol, label]) => h('option', { value: symbol }, `${symbol} ${label}`));
    if (!CURRENCIES.some(([symbol]) => symbol === current)) options.push(h('option', { value: current }, current));
    return options;
  }

  // 改变即保存；保存失败时把下拉框改回存储里的值
  function updateSetting(patch, select) {
    try {
      store.updateSettings(patch);
    } catch (error) {
      ctx.toast(messageOf(error, '设置失败，请重试'));
      select.value = patch.theme !== undefined ? ctx.settings().theme : ctx.settings().currency;
      return;
    }
    // 货币符号变了，本页的金额显示随之更新
    renderBudget();
  }

  // ---------- 数据：导出 / 导入 / 清空 ----------

  // 用 Blob + <a download> 触发浏览器下载
  function download(filename, content, type) {
    const url = URL.createObjectURL(new Blob([content], { type }));
    const link = h('a', { href: url, download: filename });
    doc.body.appendChild(link);
    link.click();
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), REVOKE_URL_DELAY);
  }

  function exportJSON() {
    download(`轻记-备份-${today}.json`, store.exportJSON(), 'application/json');
  }

  function exportCSV() {
    // 开头加 BOM，Excel 才能按 UTF-8 识别中文
    download(`轻记-备份-${today}.csv`, `\uFEFF${store.exportCSV()}`, 'text/csv;charset=utf-8');
  }

  const fileNameEl = h('span', { class: 'import-file-name', 'data-testid': 'import-file-name' }, '未选择文件');
  // 文件选择框视觉上隐藏但保留在 DOM 中（仍可聚焦）；点“选择文件”标签即可打开
  const importFile = h('input', {
    type: 'file',
    class: 'visually-hidden',
    'data-testid': 'import-file',
    accept: '.json,application/json',
    'aria-label': '选择要导入的 JSON 文件',
    onchange: () => {
      const file = importFile.files && importFile.files[0];
      fileNameEl.textContent = file ? `已选择：${file.name}` : '未选择文件';
    },
  });
  // 单选框铺满整个选项，点击文字即可切换；默认合并导入
  const importMerge = h('input', { type: 'radio', name: 'qingji-import-mode', value: 'merge', 'data-testid': 'import-mode-merge', checked: true });
  const importReplace = h('input', { type: 'radio', name: 'qingji-import-mode', value: 'replace', 'data-testid': 'import-mode-replace' });
  const radioChip = (input, label) => h('label', { class: 'radio-chip' }, input, h('span', { class: 'radio-chip-face' }, label));

  async function runImport() {
    const file = importFile.files && importFile.files[0];
    if (!file) {
      ctx.toast('请先选择文件');
      return;
    }
    const mode = importReplace.checked ? 'replace' : 'merge';
    let text;
    try {
      text = await file.text();
    } catch {
      ctx.toast('读取文件失败，请重试');
      return;
    }
    let result;
    try {
      // 记事本等工具保存的文件可能带 BOM，先去掉再交给 store
      result = store.importJSON(text.replace(/^\uFEFF/, ''), mode);
    } catch (error) {
      ctx.toast(messageOf(error, '导入失败，请重试'));
      return;
    }
    ctx.refresh();
    ctx.toast(`导入完成：新增 ${result.added} 条，更新 ${result.updated} 条`);
  }

  async function clearAll() {
    const ok = await ctx.confirm({
      title: '清空所有数据？',
      message: '记录、预算、设置都会被删除，且无法恢复。建议先导出备份。',
      confirmText: '清空',
      danger: true,
    });
    if (!ok) return;
    try {
      store.clearAll();
    } catch (error) {
      ctx.toast(messageOf(error, '清空失败，请重试'));
      return;
    }
    ctx.refresh();
    ctx.toast('已清空');
  }

  // ---------- 挂载 ----------

  const submit = (handler) => (event) => {
    event.preventDefault();
    handler();
  };

  mountView(
    container,
    h(
      'section',
      { class: 'page settings-page', 'data-testid': 'settings-view' },
      h('header', { class: 'header' }, h('h1', { class: 'header-title' }, '设置')),
      h(
        'div',
        { class: 'card', 'data-testid': 'budget-card' },
        h('h2', { class: 'card-title' }, '本月预算'),
        h('p', { class: 'settings-hint' }, `${monthLabel(ym.year, ym.month)}的支出预算，留空保存即取消`),
        h('form', { class: 'budget-form', novalidate: true, onsubmit: submit(saveBudget) }, budgetInput, h('button', { class: 'btn btn-primary', type: 'submit', 'data-testid': 'budget-save' }, '保存')),
        h(
          'div',
          { class: 'budget-summary' },
          h('div', { class: 'budget-stat', 'data-testid': 'budget-spent' }, h('span', { class: 'budget-stat-label' }, '已花'), spentValue),
          h('div', { class: 'budget-stat', 'data-testid': 'budget-remaining' }, remainingLabel, remainingValue),
        ),
        budgetBar,
        dailyEl,
      ),
      h(
        'div',
        { class: 'card' },
        h('h2', { class: 'card-title' }, '分类管理'),
        h(
          'form',
          { class: 'cat-form', novalidate: true, onsubmit: submit(addCategory) },
          field('名称', 'settings-cat-name', catName),
          field('图标', 'settings-cat-icon', catIcon),
          field('类型', 'settings-cat-kind', catKind),
          h('div', { class: 'cat-form-actions' }, catAdd),
        ),
      ),
      catList,
      h(
        'div',
        { class: 'card' },
        h('h2', { class: 'card-title' }, '外观'),
        field('主题', 'settings-theme', themeSelect),
        field('货币符号', 'settings-currency', currencySelect),
      ),
      h(
        'div',
        { class: 'card' },
        h('h2', { class: 'card-title' }, '数据'),
        h(
          'div',
          { class: 'settings-actions' },
          h('button', { class: 'btn btn-ghost', type: 'button', 'data-testid': 'export-json', onclick: exportJSON }, '导出 JSON 备份'),
          h('button', { class: 'btn btn-ghost', type: 'button', 'data-testid': 'export-csv', onclick: exportCSV }, '导出 CSV 表格'),
        ),
        h('h3', { class: 'settings-subtitle' }, '导入备份'),
        h(
          'div',
          { class: 'segmented import-mode', role: 'radiogroup', 'aria-label': '导入方式' },
          radioChip(importMerge, '合并导入'),
          radioChip(importReplace, '整体覆盖'),
        ),
        h('div', { class: 'import-file-row' }, h('label', { class: 'btn btn-ghost import-pick' }, '选择文件', importFile), fileNameEl),
        h('p', { class: 'settings-hint' }, '合并：保留现有数据，文件中的记录按编号新增或覆盖；整体覆盖：用文件替换本机的全部记录、分类、预算和设置。'),
        h('button', { class: 'btn btn-primary btn-block', type: 'button', 'data-testid': 'import-run', onclick: runImport }, '导入'),
        h('h3', { class: 'settings-subtitle' }, '危险操作'),
        h('p', { class: 'settings-hint' }, '清空后记录、预算、分类和设置都会恢复为初始状态，建议先导出备份。'),
        h('button', { class: 'btn btn-outline-danger btn-block', type: 'button', 'data-testid': 'clear-all', onclick: clearAll }, '清空所有数据'),
      ),
    ),
  );
  syncBudgetInput();
  renderBudget();
  renderCategories();

  return {
    // 路由切换时 app.js 已先关闭所有模态框；这里是兜底（例如 ctx.refresh() 重新挂载本页时）
    unmount() {
      closeAllModals();
    },
  };
}
