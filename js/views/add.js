// js/views/add.js — 记一笔页：收支切换、金额显示、分类网格、备注、账户、日期、自定义金额键盘、保存
// 契约：导出 mount(container, ctx)，可返回 { unmount() }；本页不注册全局监听 / 定时器，无需清理。
// 保存：金额 > 0 时 ctx.store.addRecord(...)，成功提示“已记一笔”，键盘、备注、账户复位，类型 / 分类 / 日期保持不变，
//       留在本页方便连记；金额为 0 提示“请输入金额”；addRecord 抛错（如日期为空）时提示 err.message。不调用 ctx.refresh()。
import { h, mountView, clear, todayISO } from '../ui.js';
import { ACCOUNTS } from '../domain.js';
import { createAmountInput } from '../keypad.js';

// 键盘布局（4 列 × 3 行）：7 8 9 ⌫ / 4 5 6 . / 1 2 3 0
const KEYS = ['7', '8', '9', 'back', '4', '5', '6', '.', '1', '2', '3', '0'];
// 与 domain.js 的 NOTE_MAX_LENGTH 一致（未导出，这里单独声明）
const NOTE_MAX_LENGTH = 200;
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
const FALLBACK_COLOR = '#868e96';

// 分类图标底色：分类颜色 + 约 13% 不透明度（#rrggbbaa）
function tint(color) {
  return `${HEX_COLOR_RE.test(color || '') ? color : FALLBACK_COLOR}22`;
}

// 退格键图标（内联 SVG，避免依赖字体里的 ⌫ 字形）
function backspaceIcon() {
  const svg = h(
    'svg',
    { width: 24, height: 24, fill: 'none', stroke: 'currentColor', 'stroke-width': 1.8, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', 'aria-hidden': 'true', focusable: 'false' },
    h('path', { d: 'M21 4H8l-7 8 7 8h13a2 2 0 0 0 2-2V6a2 2 0 0 0-2-2z' }),
    h('line', { x1: 18, y1: 9, x2: 12, y2: 15 }),
    h('line', { x1: 12, y1: 9, x2: 18, y2: 15 }),
  );
  // h() 把特性名转成 kebab-case，而 SVG 只认驼峰的 viewBox，这里单独设置
  svg.setAttribute('viewBox', '0 0 24 24');
  return svg;
}

/**
 * 挂载记一笔页。
 * @param {HTMLElement} container 视图容器（#view）
 * @param {{ store: object, toast: Function, categories: Function, settings: Function }} ctx app.js 注入的上下文
 */
export function mount(container, ctx) {
  const keypad = createAmountInput();
  const state = { kind: 'expense', categoryId: '', account: '' };
  const currency = ctx.settings().currency || '¥';

  // ---------- 元素 ----------
  const amountEl = h('span', { class: 'amount expense add-amount', 'data-testid': 'amount', 'aria-live': 'polite' }, keypad.value);
  const categoryGrid = h('div', { class: 'add-categories', role: 'group', 'aria-label': '分类' });
  const noteEl = h('input', {
    type: 'text',
    'data-testid': 'note',
    placeholder: '备注（可选）',
    maxlength: NOTE_MAX_LENGTH,
    autocomplete: 'off',
    enterkeyhint: 'done',
    'aria-label': '备注',
  });
  const dateEl = h('input', { type: 'date', 'data-testid': 'date', value: todayISO(), 'aria-label': '日期' });
  const accountRow = h(
    'div',
    { class: 'add-accounts', role: 'group', 'aria-label': '账户' },
    ...ACCOUNTS.map((name) =>
      h(
        'button',
        { class: 'pill', type: 'button', 'data-testid': 'account', 'data-id': name, 'aria-pressed': 'false', onclick: () => setAccount(state.account === name ? '' : name) },
        name,
      ),
    ),
  );
  const kindButtons = {
    expense: h('button', { type: 'button', 'data-testid': 'kind-expense', 'aria-pressed': 'true', onclick: () => setKind('expense') }, '支出'),
    income: h('button', { type: 'button', 'data-testid': 'kind-income', 'aria-pressed': 'false', onclick: () => setKind('income') }, '收入'),
  };
  const keypadEl = h(
    'div',
    { class: 'keypad', 'data-testid': 'keypad', role: 'group', 'aria-label': '金额键盘' },
    ...KEYS.map((key) =>
      h(
        'button',
        {
          class: 'key',
          type: 'button',
          'data-key': key,
          'aria-label': key === '.' ? '小数点' : key === 'back' ? '删除' : undefined,
          onclick: () => {
            keypad.press(key);
            amountEl.textContent = keypad.value;
          },
        },
        key === 'back' ? backspaceIcon() : key,
      ),
    ),
  );
  const saveButton = h('button', { class: 'btn btn-primary btn-block add-save', type: 'submit', 'data-testid': 'save' }, '保存');

  // ---------- 行为 ----------
  // 当前类型下未隐藏的分类（ctx.categories() 已按 order 排序，自定义分类也在其中）
  function visibleCategories() {
    return ctx.categories().filter((category) => category.kind === state.kind && !category.hidden);
  }

  // 重建分类网格，并默认选中第一个分类
  function renderCategories() {
    const list = visibleCategories();
    state.categoryId = list.length ? list[0].id : '';
    clear(categoryGrid);
    for (const category of list) {
      categoryGrid.appendChild(
        h(
          'button',
          {
            class: 'category-btn',
            type: 'button',
            'data-testid': 'category',
            'data-id': category.id,
            'data-name': category.name,
            'aria-pressed': String(category.id === state.categoryId),
            onclick: () => selectCategory(category.id),
          },
          h('span', { class: 'category-icon', style: { background: tint(category.color) }, 'aria-hidden': 'true' }, category.icon || '🏷️'),
          h('span', { class: 'category-name' }, category.name),
        ),
      );
    }
  }

  // 单选：点击即选中
  function selectCategory(id) {
    state.categoryId = id;
    for (const button of categoryGrid.children) button.setAttribute('aria-pressed', String(button.dataset.id === id));
  }

  // 切换收支类型：分类网格随之切换，选中分类重置为该类型的第一个分类
  function setKind(kind) {
    if (kind === state.kind) return;
    state.kind = kind;
    for (const name of ['expense', 'income']) kindButtons[name].setAttribute('aria-pressed', String(name === kind));
    amountEl.classList.toggle('expense', kind === 'expense');
    amountEl.classList.toggle('income', kind === 'income');
    renderCategories();
  }

  // 账户 chip：传空字符串表示全部取消选中（账户可为空）
  function setAccount(name) {
    state.account = name;
    for (const button of accountRow.children) button.setAttribute('aria-pressed', String(button.dataset.id === name));
  }

  function save() {
    const amountCents = keypad.cents();
    if (amountCents <= 0) {
      ctx.toast('请输入金额');
      return;
    }
    try {
      ctx.store.addRecord({
        kind: state.kind,
        amountCents,
        categoryId: state.categoryId,
        date: dateEl.value,
        note: noteEl.value.trim(),
        account: state.account,
      });
    } catch (error) {
      ctx.toast(error && error.message ? error.message : '保存失败，请重试');
      return;
    }
    ctx.toast('已记一笔');
    keypad.clear();
    amountEl.textContent = keypad.value;
    noteEl.value = '';
    setAccount('');
  }

  // ---------- 挂载 ----------
  mountView(
    container,
    h(
      'section',
      { class: 'page', 'data-testid': 'add-view' },
      h('h1', { class: 'visually-hidden' }, '记一笔'),
      h(
        'form',
        { class: 'card add-form', novalidate: true, onsubmit: (event) => { event.preventDefault(); save(); } },
        h('div', { class: 'segmented', role: 'group', 'aria-label': '收支类型' }, kindButtons.expense, kindButtons.income),
        h('div', { class: 'add-amount-row' }, h('span', { class: 'add-currency' }, currency), amountEl),
        categoryGrid,
        noteEl,
        accountRow,
        dateEl,
        keypadEl,
        saveButton,
      ),
    ),
  );
  renderCategories();
}
