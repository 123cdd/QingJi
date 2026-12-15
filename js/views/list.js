// js/views/list.js — 明细页：月份切换、月汇总、搜索、按日分组的记录列表、编辑对话框（保存 / 删除二次确认）
// 契约：导出 mount(container, ctx)，可返回 { unmount() }。
// 数据：ctx.store.listRecords({ year, month, keyword })（已按日期降序、同日按创建时间降序）、summarize / shiftMonth / monthLabel（stats.js）。
// 月份：默认当前月（本地时区）；切换月份只改本页状态并重建列表，不改 hash。
// 编辑：点行 → openModal 打开编辑框（data-testid="edit-dialog"）；保存 → store.updateRecord；
//       删除 → ctx.confirm 二次确认（编辑框保持打开）后 store.deleteRecord。
//       保存 / 删除成功后先关闭编辑框（走 history.back()），再在本页内重建列表并提示；不调用 ctx.refresh()，
//       这样搜索框内容与滚动位置都保留，也不会在历史里遗留模态框的条目。
// 安卓返回键：由 openModal 的历史栈负责（只关栈顶对话框，不离开 #/list）；unmount() 里 closeAllModals() 兜底。
import { h, clear, mountView, setAmountText, openModal, closeAllModals, todayISO, formatMoney } from '../ui.js';
import { formatAmount, parseAmount } from '../money.js';
import { monthLabel, shiftMonth, summarize } from '../stats.js';
import { ACCOUNTS, isValidDate } from '../domain.js';

const WEEKDAYS = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];
// 与 domain.js 的 NOTE_MAX_LENGTH 一致（未导出，这里单独声明）
const NOTE_MAX_LENGTH = 200;
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
const FALLBACK_COLOR = '#868e96';
// 编辑框内 label 的 id 序号：每次打开递增，避免页面上出现重复 id
let dialogSeq = 0;

// 分类图标底色：分类颜色 + 约 13% 不透明度（与 add.js 一致）
function tint(color) {
  return `${HEX_COLOR_RE.test(color || '') ? color : FALLBACK_COLOR}22`;
}

// 月份切换按钮里的箭头（内联 SVG，避免依赖字体里的 ‹ › 字形）
function chevron(direction) {
  const svg = h(
    'svg',
    { width: 24, height: 24, fill: 'none', stroke: 'currentColor', 'stroke-width': 2, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false' },
    h('path', { d: direction === 'prev' ? 'M15 18l-6-6 6-6' : 'M9 18l6-6-6-6' }),
  );
  // h() 把特性名转成 kebab-case，而 SVG 只认驼峰的 viewBox，这里单独设置
  svg.setAttribute('viewBox', '0 0 24 24');
  return svg;
}

// 带符号的金额：负数时在货币符号前加 "-"（formatMoney 只接受非负整数）
function signedMoney(cents, symbol) {
  return cents < 0 ? `-${formatMoney(-cents, symbol)}` : formatMoney(cents, symbol);
}

// 组头日期：{ day: '15日', sub: '今天' | '周二' | '' }
function dayParts(date, today) {
  if (!isValidDate(date)) return { day: date || '—', sub: '' };
  const day = Number(date.slice(8, 10));
  if (date === today) return { day: `${day}日`, sub: '今天' };
  const weekday = WEEKDAYS[new Date(Number(date.slice(0, 4)), Number(date.slice(5, 7)) - 1, day).getDay()];
  return { day: `${day}日`, sub: weekday || '' };
}

// 把已按日期降序排好的记录按日期分组
function groupByDate(records) {
  const groups = [];
  for (const record of records) {
    const last = groups[groups.length - 1];
    if (last && last.date === record.date) last.records.push(record);
    else groups.push({ date: record.date, records: [record] });
  }
  return groups;
}

/**
 * 挂载明细页。
 * @param {HTMLElement} container 视图容器（#view）
 * @param {{ store: object, toast: Function, confirm: Function, categories: Function, settings: Function }} ctx app.js 注入的上下文
 * @returns {{ unmount: Function }}
 */
export function mount(container, ctx) {
  const store = ctx.store;
  const now = new Date();
  const state = { year: now.getFullYear(), month: now.getMonth() + 1, keyword: '' };
  const today = todayISO();

  // ---------- 元素 ----------
  const labelEl = h('span', { class: 'month-label', 'data-testid': 'month-label', 'aria-live': 'polite', 'aria-atomic': 'true' });
  const prevButton = h('button', { class: 'icon-btn', type: 'button', 'data-testid': 'month-prev', 'aria-label': '上一个月', onclick: () => shift(-1) }, chevron('prev'));
  const nextButton = h('button', { class: 'icon-btn', type: 'button', 'data-testid': 'month-next', 'aria-label': '下一个月', onclick: () => shift(1) }, chevron('next'));
  const expenseEl = h('span', { class: 'summary-value' });
  const incomeEl = h('span', { class: 'summary-value' });
  const balanceEl = h('span', { class: 'summary-value' });
  const countEl = h('span', { class: 'summary-count' });
  const searchEl = h('input', {
    type: 'search',
    'data-testid': 'search',
    placeholder: '搜索备注或分类',
    'aria-label': '搜索备注或分类',
    autocomplete: 'off',
    enterkeyhint: 'search',
    oninput: () => {
      state.keyword = searchEl.value;
      render();
    },
  });
  const listEl = h('div', { class: 'record-list', 'data-testid': 'record-list' });

  // ---------- 列表 ----------

  // 切换月份：只改本页状态，不改 hash
  function shift(delta) {
    const next = shiftMonth({ year: state.year, month: state.month }, delta);
    state.year = next.year;
    state.month = next.month;
    render();
  }

  // 重建月份标签、月汇总与记录列表（月汇总是整月的合计，不受搜索关键字影响）
  function render() {
    const ym = { year: state.year, month: state.month };
    const records = store.listRecords({ ...ym, keyword: state.keyword });
    const currency = ctx.settings().currency || '¥';
    const summary = summarize(records, ym);
    labelEl.textContent = monthLabel(ym.year, ym.month);
    // 金额很长（如 ¥10000201.99）时由 setAmountText 缩小字号，避免在窄格子里折行
    setAmountText(expenseEl, formatMoney(summary.expense, currency));
    setAmountText(incomeEl, formatMoney(summary.income, currency));
    setAmountText(balanceEl, signedMoney(summary.balance, currency));
    countEl.textContent = `共 ${summary.count} 笔`;

    clear(listEl);
    if (!records.length) {
      const searching = state.keyword.trim() !== '';
      listEl.appendChild(
        h(
          'div',
          { class: 'card empty', 'data-testid': 'empty' },
          h('p', null, searching ? '没有找到相关记录' : '这个月还没有记账'),
          searching ? null : h('a', { class: 'btn btn-primary', href: '#/add' }, '去记一笔'),
        ),
      );
      return;
    }
    const categories = new Map(ctx.categories().map((category) => [category.id, category]));
    for (const group of groupByDate(records)) listEl.appendChild(dayGroup(group, categories, currency));
  }

  // 某一天的分组：组头（日期 + 当日支出 / 收入合计）+ 该日的记录行
  function dayGroup(group, categories, currency) {
    const { day, sub } = dayParts(group.date, today);
    let expense = 0;
    let income = 0;
    for (const record of group.records) {
      if (record.kind === 'expense') expense += record.amountCents;
      else income += record.amountCents;
    }
    const totals = [];
    if (expense > 0) totals.push(`支 ${formatMoney(expense, currency)}`);
    if (income > 0) totals.push(`收 ${formatMoney(income, currency)}`);
    return h(
      'section',
      { class: 'day-group', 'data-testid': 'day-group' },
      h(
        'h2',
        { class: 'day-header' },
        h('span', { class: 'day-date' }, day, sub ? h('span', { class: 'day-sub' }, sub) : null),
        totals.length ? h('span', { class: 'day-total' }, totals.join(' · ')) : null,
      ),
      h('div', { class: 'card list-card' }, ...group.records.map((record) => recordRow(record, categories))),
    );
  }

  // 一条记录：图标 | 备注（无备注时为分类名）/ 分类 · 账户 | 金额（收入带 + 号并用收入色）
  function recordRow(record, categories) {
    const category = categories.get(record.categoryId) || { name: record.categoryId || '未分类', icon: '', color: '' };
    const isIncome = record.kind === 'income';
    const note = typeof record.note === 'string' ? record.note.trim() : '';
    const meta = [note ? category.name : '', record.account].filter(Boolean).join(' · ');
    const amountText = `${isIncome ? '+' : ''}${formatAmount(record.amountCents)}`;
    return h(
      'div',
      {
        class: 'record-row',
        'data-testid': 'record-row',
        'data-kind': record.kind,
        'data-id': record.id,
        role: 'button',
        tabindex: '0',
        'aria-label': `${isIncome ? '收入' : '支出'}：${note || category.name}${meta ? `，${meta}` : ''}，${amountText}`,
        // 备注最多两行（见 .record-title），超长部分用 title 展示完整内容
        title: note || category.name,
        onclick: () => openEditor(record.id),
        // 键盘可达：Enter / 空格 等同于点击
        onkeydown: (event) => {
          if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            openEditor(record.id);
          }
        },
      },
      h('span', { class: 'category-icon record-icon', style: { background: tint(category.color) }, 'aria-hidden': 'true' }, category.icon || '🏷️'),
      h(
        'div',
        { class: 'record-main' },
        h('div', { class: 'record-title' }, note || category.name),
        meta ? h('div', { class: 'record-meta' }, meta) : null,
      ),
      h('span', { class: `record-amount${isIncome ? ' income' : ''}` }, amountText),
    );
  }

  // ---------- 编辑对话框 ----------

  const field = (label, id, control) => h('div', { class: 'field' }, h('label', { class: 'field-label', for: id }, label), control);

  function openEditor(id) {
    const record = store.getRecord(id);
    // 记录已不存在（例如刚被删除）：刷新列表即可
    if (!record) {
      render();
      return;
    }
    const categories = ctx.categories();
    const currency = ctx.settings().currency || '¥';
    const seq = (dialogSeq += 1);
    const ids = { title: `qingji-edit-title-${seq}`, amount: `qingji-edit-amount-${seq}`, category: `qingji-edit-category-${seq}`, note: `qingji-edit-note-${seq}`, account: `qingji-edit-account-${seq}`, date: `qingji-edit-date-${seq}` };
    // 对话框内的编辑状态；picked 记住每种收支类型下选中的分类，来回切换类型时不丢失
    const edit = { kind: record.kind, categoryId: record.categoryId };
    const picked = { expense: record.kind === 'expense' ? record.categoryId : '', income: record.kind === 'income' ? record.categoryId : '' };

    const kindButtons = {
      expense: h('button', { type: 'button', 'data-testid': 'edit-kind-expense', 'aria-pressed': String(record.kind === 'expense'), onclick: () => setKind('expense') }, '支出'),
      income: h('button', { type: 'button', 'data-testid': 'edit-kind-income', 'aria-pressed': String(record.kind === 'income'), onclick: () => setKind('income') }, '收入'),
    };
    const amountEl = h('input', { type: 'text', inputmode: 'decimal', 'data-testid': 'edit-amount', id: ids.amount, value: formatAmount(record.amountCents), autocomplete: 'off', enterkeyhint: 'done' });
    const categoryEl = h('select', {
      'data-testid': 'edit-category',
      id: ids.category,
      onchange: () => {
        edit.categoryId = categoryEl.value;
        picked[edit.kind] = categoryEl.value;
      },
    });
    const noteEl = h('input', { type: 'text', 'data-testid': 'edit-note', id: ids.note, value: record.note || '', maxlength: NOTE_MAX_LENGTH, placeholder: '备注（可选）', autocomplete: 'off', enterkeyhint: 'done' });
    const accountEl = h(
      'select',
      { 'data-testid': 'edit-account', id: ids.account, value: ACCOUNTS.includes(record.account) ? record.account : '' },
      h('option', { value: '' }, '不选'),
      ...ACCOUNTS.map((name) => h('option', { value: name }, name)),
    );
    const dateEl = h('input', { type: 'date', 'data-testid': 'edit-date', id: ids.date, value: record.date });

    // 某种收支类型下的可选分类：同类型且未隐藏；记录自己的分类若已隐藏也要保留为选项
    function categoryOptions(kind, preferredId) {
      const list = categories.filter((category) => category.kind === kind && !category.hidden);
      if (preferredId === record.categoryId && !list.some((category) => category.id === preferredId)) {
        const own = categories.find((category) => category.id === preferredId && category.kind === kind);
        if (own) list.push(own);
      }
      return list;
    }

    function renderCategoryOptions() {
      const options = categoryOptions(edit.kind, edit.categoryId);
      clear(categoryEl);
      for (const category of options) categoryEl.appendChild(h('option', { value: category.id }, `${category.icon ? `${category.icon} ` : ''}${category.name}`));
      if (!options.length) categoryEl.appendChild(h('option', { value: '' }, '没有可选分类'));
      if (!options.some((category) => category.id === edit.categoryId)) edit.categoryId = options.length ? options[0].id : '';
      categoryEl.value = edit.categoryId;
      picked[edit.kind] = edit.categoryId;
    }

    // 切换收支类型：分类下拉随之切换
    function setKind(kind) {
      if (kind === edit.kind) return;
      edit.kind = kind;
      for (const name of ['expense', 'income']) kindButtons[name].setAttribute('aria-pressed', String(name === kind));
      edit.categoryId = picked[kind];
      renderCategoryOptions();
    }

    // 保存：金额不合法或 updateRecord 抛错时提示并保持对话框打开
    function save() {
      const amountCents = parseAmount(amountEl.value.trim());
      if (amountCents === null || amountCents <= 0) {
        ctx.toast('请输入正确的金额');
        return;
      }
      try {
        store.updateRecord(record.id, { kind: edit.kind, amountCents, categoryId: edit.categoryId, note: noteEl.value.trim(), account: accountEl.value, date: dateEl.value });
      } catch (error) {
        ctx.toast(error && error.message ? error.message : '保存失败，请重试');
        return;
      }
      modal.close();
      render();
      ctx.toast('已保存');
    }

    // 删除：先在编辑框之上弹确认框；取消时编辑框保持打开，确认后才删除并关闭编辑框
    async function remove() {
      const ok = await ctx.confirm({ title: '删除这笔记录？', message: '删除后无法恢复', confirmText: '删除', danger: true });
      if (!ok) return;
      try {
        store.deleteRecord(record.id);
      } catch (error) {
        ctx.toast(error && error.message ? error.message : '删除失败，请重试');
        return;
      }
      modal.close();
      render();
      ctx.toast('已删除');
    }

    const form = h(
      'form',
      {
        class: 'edit-form',
        novalidate: true,
        onsubmit: (event) => {
          event.preventDefault();
          save();
        },
      },
      h(
        'div',
        { class: 'dialog-body' },
        h('h2', { class: 'dialog-title', id: ids.title }, '编辑记录'),
        h('div', { class: 'segmented edit-kind', role: 'group', 'aria-label': '收支类型' }, kindButtons.expense, kindButtons.income),
        field('金额', ids.amount, h('div', { class: 'edit-amount' }, h('span', { class: 'edit-currency', 'aria-hidden': 'true' }, currency), amountEl)),
        field('分类', ids.category, categoryEl),
        field('备注', ids.note, noteEl),
        field('账户', ids.account, accountEl),
        field('日期', ids.date, dateEl),
        h(
          'div',
          { class: 'dialog-actions' },
          h('button', { class: 'btn btn-outline-danger', type: 'button', 'data-testid': 'edit-delete', onclick: () => remove() }, '删除'),
          h('button', { class: 'btn btn-ghost', type: 'button', 'data-testid': 'edit-cancel', onclick: () => modal.close() }, '取消'),
          h('button', { class: 'btn btn-primary', type: 'submit', 'data-testid': 'edit-save' }, '保存'),
        ),
      ),
    );
    renderCategoryOptions();
    // 点遮罩不关闭：编辑到一半误触遮罩不应丢失输入
    const modal = openModal(form, { attrs: { 'data-testid': 'edit-dialog', 'aria-labelledby': ids.title }, closeOnBackdrop: false });
  }

  // ---------- 挂载 ----------
  mountView(
    container,
    h(
      'section',
      { class: 'page list-page', 'data-testid': 'list-view' },
      h('header', { class: 'header list-header' }, h('h1', { class: 'visually-hidden' }, '明细'), prevButton, labelEl, nextButton),
      h(
        'div',
        { class: 'card month-summary', 'data-testid': 'month-summary' },
        h('div', { class: 'summary-item' }, h('span', { class: 'summary-label' }, '支出'), expenseEl),
        h('div', { class: 'summary-item income' }, h('span', { class: 'summary-label' }, '收入'), incomeEl),
        h('div', { class: 'summary-item' }, h('span', { class: 'summary-label' }, '结余'), balanceEl),
        countEl,
      ),
      h('div', { class: 'list-search' }, searchEl),
      listEl,
    ),
  );
  render();

  return {
    // 路由切换时 app.js 已先关闭所有模态框；这里是兜底（例如 ctx.refresh() 重新挂载本页时）
    unmount() {
      closeAllModals();
    },
  };
}
