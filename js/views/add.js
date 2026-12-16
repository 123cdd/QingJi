// js/views/add.js — 记一笔页 2.0：渐变头卡（金额 / 类型切换 / 摘要 / 今日小结）、常用分类、最近记录、分类网格、
//      转账的“从 → 到”账户选择、备注 / 日期、账户余额、吸底金额键盘 + “保存 / 再记一笔”
// 契约：导出 mount(container, ctx)，返回 { unmount() }：卸载时移除 body 上的 has-keydock（提示条位置 / #view 底部留白随之恢复）并清理定时器。
// 保存：金额 > 0 时 ctx.store.addRecord(...)，成功提示“已记一笔”，金额弹跳（.pop）一次；
//       “保存”：键盘、备注、账户复位，类型 / 分类 / 日期保持不变，留在本页方便连记；
//       “再记一笔”：只清零金额，分类 / 账户 / 备注保留，方便连续记同一类开销。
//       金额为 0 提示“请输入金额”；addRecord 抛错（如日期为空）时提示 err.message。不调用 ctx.refresh()。
// 转账（kind = 'transfer'）：头卡切换为第三段“转账”，不渲染分类网格 / 常用 / 最近 / 账户 chip，改为一行“从 [账户] → 到 [账户]”
//       （transfer-from / transfer-to，原生 select，选项来自账户表，默认 现金 → 微信）；保存的记录没有分类（categoryId = ''），
//       account 为转出账户、toAccount 为转入账户，两者必须不同，否则提示“转出账户与转入账户不能相同”。
import { h, mountView, clear, todayISO } from '../ui.js';
import { formatAmount } from '../money.js';
import { createAmountInput } from '../keypad.js';
import { icon, iconEl, categoryIconName } from '../icons.js';
import { frequentCategories, accountBalances } from '../stats.js';

// 键盘布局（4 列 × 3 行）：7 8 9 退格 / 4 5 6 . / 1 2 3 0
const KEYS = ['7', '8', '9', 'back', '4', '5', '6', '.', '1', '2', '3', '0'];
// 与 domain.js 的 NOTE_MAX_LENGTH 一致（未导出，这里单独声明）
const NOTE_MAX_LENGTH = 200;
const HEX_COLOR_RE = /^#[0-9a-f]{6}$/i;
const FALLBACK_COLOR = '#868e96';
// 常用分类：最多 8 个，至少 2 个才显示整个区块
const FREQUENT_LIMIT = 8;
const FREQUENT_MIN = 2;
// 最近记录：最多 3 条
const RECENT_LIMIT = 3;
// 保存后金额 .pop 类保留的时间（动画 0.5s，多留一会儿方便看清）
const POP_CLASS_MS = 900;
const WEEKDAYS = ['日', '一', '二', '三', '四', '五', '六'];
// 账户图标：按账户 id（默认账户的 id 与名称相同）
const ACCOUNT_ICONS = { 现金: 'cash', 微信: 'wechat', 支付宝: 'alipay', 银行卡: 'card' };
// 三种类型在头卡上的金额标签；转账没有分类，头卡水印固定用 repeat 图标
const KIND_LABELS = { expense: '支出金额', income: '收入金额', transfer: '转账金额' };
const TRANSFER_ICON = 'repeat';
// 转账的默认方向：现金 → 微信（账户表里没有这两个账户时退回表里的前两个账户）
const TRANSFER_DEFAULT = { from: '现金', to: '微信' };

// 分类图标底色：分类颜色 + 14% 不透明度（#rrggbbaa，0x24 ≈ 14%）
function tint(color) {
  return `${HEX_COLOR_RE.test(color || '') ? color : FALLBACK_COLOR}24`;
}

function categoryColor(category) {
  return HEX_COLOR_RE.test(category.color || '') ? category.color : FALLBACK_COLOR;
}

// 分类图标圆（DESIGN.md §2）：底色为分类颜色的 14% 透明，SVG 图标用分类颜色本身，尺寸由 className 决定；
// 图标名由 js/icons.js 的 categoryIconName 决定（内置分类 = id，自定义分类的 icon 若是图标名则用它，否则按收支类型回退），不渲染 emoji
function iconCircle(category, className, size) {
  const color = categoryColor(category);
  const wrap = h('span', { class: className, style: { background: tint(color), color }, 'aria-hidden': 'true' });
  wrap.innerHTML = icon(categoryIconName(category), { size });
  return wrap;
}

// 整数部分加千分位：'12345' → '12,345'
function thousands(text) {
  return text.replace(/\B(?=(\d{3})+(?!\d))/g, ',');
}

// 键盘当前值 → 展示文本：整数部分千分位，小数部分原样（'12.' / '12.5' / '12.55'）
function formatKeypadValue(value) {
  const dot = value.indexOf('.');
  return dot < 0 ? thousands(value) : `${thousands(value.slice(0, dot))}${value.slice(dot)}`;
}

// 分 → '26.90'（千分位，无符号）
function formatCents(cents) {
  const abs = Math.abs(cents);
  return `${thousands(String(Math.floor(abs / 100)))}.${String(abs % 100).padStart(2, '0')}`;
}

// 分 → '-17.00' / '+800.00' / '0.00'（账户余额：正负号来自余额本身）
function formatSigned(cents) {
  return (cents < 0 ? '-' : cents > 0 ? '+' : '') + formatCents(cents);
}

// 记录金额 → '-26.90' / '-89' / '+8,000' / '300'：支出去负号、收入加正号、转账不带符号，整数金额不带 .00
function formatRecordAmount(kind, cents) {
  const text = formatCents(Math.abs(cents));
  const sign = kind === 'expense' ? '-' : kind === 'income' ? '+' : '';
  return sign + (text.endsWith('.00') ? text.slice(0, -3) : text);
}

// 记录金额 → 键盘按键序列：2690 → ['2', '6', '.', '9']，2500 → ['2', '5']
function keypadKeysFor(cents) {
  const text = formatAmount(cents);
  return [...(text.includes('.') ? text.replace(/0+$/, '').replace(/\.$/, '') : text)];
}

// 日期 → 头卡摘要 / 日期胶囊上的文字：今天 / 12月3日 周三 / 2025年12月3日 周三
function dateLabel(iso) {
  if (!iso) return '未选日期';
  if (iso === todayISO()) return '今天';
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(iso);
  if (!match) return iso;
  const date = new Date(Number(match[1]), Number(match[2]) - 1, Number(match[3]));
  const monthDay = `${Number(match[2])}月${Number(match[3])}日 周${WEEKDAYS[date.getDay()]}`;
  return Number(match[1]) === new Date().getFullYear() ? monthDay : `${match[1]}年${monthDay}`;
}

/**
 * 挂载记一笔页。
 * @param {HTMLElement} container 视图容器（#view）
 * @param {{ store: object, toast: Function, categories: Function, settings: Function }} ctx app.js 注入的上下文
 * @returns {{ unmount(): void }}
 */
export function mount(container, ctx) {
  const keypad = createAmountInput();
  // account：支出 / 收入的账户 chip 选中项（可为空）；from / to：转账的转出 / 转入账户（只在转账类型下有意义）
  const state = { kind: 'expense', categoryId: '', account: '', from: '', to: '' };
  const currency = ctx.settings().currency || '¥';
  let popTimer = 0;
  // 两个保存键都是 submit：点“再记一笔”时先记下模式，提交时读取并复位
  let submitMode = 'save';

  // ---------- 元素 ----------
  // 金额：货币符号在旁边的 .hero-currency 里，amount 的文本只有数字；整数 / 小数分两个 span 以便小数字号略小
  const amountIntEl = h('span', { class: 'amt-int' }, '0');
  const amountFracEl = h('span', { class: 'amt-frac' });
  const amountEl = h('span', { class: 'amount add-amount', 'data-testid': 'amount', 'aria-live': 'polite' }, amountIntEl, amountFracEl);
  const heroLabel = h('span', { class: 'hero-label' }, '支出金额');
  const heroSummary = h('div', { class: 'hero-summary' });
  const heroToday = h('div', { class: 'hero-today' });
  const heroMark = h('span', { class: 'hero-mark', 'aria-hidden': 'true' });
  const kindButtons = {
    expense: h('button', { type: 'button', 'data-testid': 'kind-expense', 'aria-pressed': 'true', onclick: () => setKind('expense') }, '支出'),
    income: h('button', { type: 'button', 'data-testid': 'kind-income', 'aria-pressed': 'false', onclick: () => setKind('income') }, '收入'),
    transfer: h('button', { type: 'button', 'data-testid': 'kind-transfer', 'aria-pressed': 'false', onclick: () => setKind('transfer') }, '转账'),
  };
  const kindSwitch = h(
    'div',
    { class: 'segmented add-kind', role: 'group', 'aria-label': '记录类型' },
    kindButtons.expense,
    kindButtons.income,
    kindButtons.transfer,
  );
  const heroEl = h(
    'section',
    { class: 'add-hero', 'data-testid': 'hero', 'data-kind': 'expense', 'aria-label': '金额' },
    heroMark,
    h('div', { class: 'hero-top' }, kindSwitch, heroToday),
    h('div', { class: 'hero-body' }, heroLabel, h('div', { class: 'hero-amount-row' }, h('span', { class: 'hero-currency' }, currency), amountEl), heroSummary),
  );
  const categoryGrid = h('div', { class: 'add-categories', role: 'group', 'aria-label': '分类' });
  // 常用分类 / 最近记录：没有记录时整个区块不渲染（不留在 DOM 里）
  const freqRow = h('div', { class: 'freq-row' });
  const freqBlock = h(
    'section',
    // “常用”标签和 chips 排在同一行（见 renderFrequent），不单列标题，省出一行高度
    { class: 'add-block', 'data-testid': 'frequent', 'aria-label': '常用分类' },
    freqRow,
  );
  const recentRow = h('div', { class: 'recent-row' });
  const recentBlock = h(
    'section',
    { class: 'add-block', 'data-testid': 'recent', 'aria-label': '最近记录' },
    h('div', { class: 'add-block-head' }, h('h2', { class: 'add-block-title' }, '最近'), h('span', { class: 'add-block-hint' }, '点一下，快速再记')),
    recentRow,
  );
  const blocks = h('div', { class: 'add-blocks' });
  const noteEl = h('input', {
    type: 'text',
    'data-testid': 'note',
    placeholder: '备注（可选）',
    maxlength: NOTE_MAX_LENGTH,
    autocomplete: 'off',
    enterkeyhint: 'done',
    'aria-label': '备注',
  });
  const notePill = h('label', { class: 'add-pill add-note' }, iconEl('pencil'), noteEl);
  // 日期：胶囊上显示“今天 / 12月3日 周三”，原生 date 输入框透明地铺满胶囊（点击任意位置打开系统日期选择器）
  const dateEl = h('input', { type: 'date', 'data-testid': 'date', value: todayISO(), 'aria-label': '日期' });
  const dateText = h('span', { class: 'date-text' }, '今天');
  const datePill = h('label', { class: 'add-pill add-date' }, iconEl('calendar'), dateText, dateEl);
  const accountRow = h('div', { class: 'add-accounts', role: 'group', 'aria-label': '账户' });
  // 转账：从 → 到 两个账户下拉（选项来自账户表）；只在转账类型下显示，位置紧接在头卡下方
  const transferFromEl = h('select', {
    'data-testid': 'transfer-from',
    'aria-label': '转出账户',
    onchange: () => setTransferFrom(transferFromEl.value),
  });
  const transferToEl = h('select', {
    'data-testid': 'transfer-to',
    'aria-label': '转入账户',
    onchange: () => setTransferTo(transferToEl.value),
  });
  // 每个 <label> 包住“从 / 到”小标题和下拉：点标题也能展开下拉，整块高度 ≥ 46px
  const transferField = (label, control) => h('label', { class: 'transfer-field' }, h('span', { class: 'transfer-label' }, label), control);
  const transferRow = h(
    'div',
    { class: 'add-transfer', 'data-testid': 'transfer-fields', role: 'group', 'aria-label': '转账账户', hidden: true },
    transferField('从', transferFromEl),
    h('span', { class: 'transfer-arrow', 'aria-hidden': 'true' }, '→'),
    transferField('到', transferToEl),
  );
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
            renderAmount();
          },
        },
        key === 'back' ? iconEl('backspace') : key,
      ),
    ),
  );
  const saveButton = h('button', { class: 'btn btn-primary btn-block add-save', type: 'submit', 'data-testid': 'save' }, iconEl('check'), h('span', {}, '保存'));
  const saveAgainButton = h('button', { class: 'add-save-again', type: 'submit', 'data-testid': 'save-again', onclick: () => { submitMode = 'again'; } }, '再记一笔');
  const dock = h('div', { class: 'keydock' }, keypadEl, h('div', { class: 'dock-actions' }, saveAgainButton, saveButton));

  // ---------- 行为 ----------
  function allRecords() {
    return ctx.store.listRecords();
  }

  function isTransfer() {
    return state.kind === 'transfer';
  }

  function accounts() {
    return ctx.store.getAccounts();
  }

  function findCategory(id) {
    return ctx.categories().find((category) => category.id === id) || null;
  }

  // 当前类型下未隐藏的分类（ctx.categories() 已按 order 排序，自定义分类也在其中）
  function currentCategories() {
    return ctx.categories().filter((category) => category.kind === state.kind && !category.hidden);
  }

  // ---------- 转账账户 ----------

  // 两个下拉的选项：账户表顺序；value 用账户 id（默认账户的 id 与名称相同），显示账户名
  function renderTransferOptions() {
    const list = accounts();
    for (const select of [transferFromEl, transferToEl]) {
      clear(select);
      for (const account of list) select.appendChild(h('option', { value: account.id }, account.name));
    }
  }

  function accountExists(id) {
    return accounts().some((account) => account.id === id);
  }

  // 转账方向补全为“两个不同账户”：已有的选择仍然有效则保留，否则转出账户取默认（或账户 chip 的选中项），
  // 转入账户取默认的“微信”，与转出账户相同时取账户表里第一个不同的账户
  function initTransferSelection() {
    const ids = accounts().map((account) => account.id);
    const valid = (id) => (ids.includes(id) ? id : '');
    const from = valid(state.from) || valid(state.account) || valid(TRANSFER_DEFAULT.from) || ids[0] || '';
    const defaultTo = valid(TRANSFER_DEFAULT.to) !== from ? valid(TRANSFER_DEFAULT.to) : '';
    const existingTo = valid(state.to);
    const to = existingTo && existingTo !== from ? existingTo : defaultTo || ids.find((id) => id !== from) || '';
    state.from = from;
    state.to = to;
    transferFromEl.value = from;
    transferToEl.value = to;
  }

  // 改转出账户：与转入账户相同时两者对调（原来的转出账户变成转入账户），改转入账户同理
  function setTransferFrom(id) {
    const previous = state.from;
    state.from = id;
    if (state.to === id) state.to = previous;
    transferFromEl.value = state.from;
    transferToEl.value = state.to;
    renderSummary();
  }

  function setTransferTo(id) {
    const previous = state.to;
    state.to = id;
    if (state.from === id) state.from = previous;
    transferFromEl.value = state.from;
    transferToEl.value = state.to;
    renderSummary();
  }

  // 转账图标圆：repeat 图标，颜色由 CSS 的 .transfer-icon（--transfer）决定
  function transferCircle(className, size) {
    const wrap = h('span', { class: `${className} transfer-icon`, 'aria-hidden': 'true' });
    wrap.innerHTML = icon(TRANSFER_ICON, { size });
    return wrap;
  }

  function renderAmount() {
    const value = keypad.value;
    const dot = value.indexOf('.');
    amountIntEl.textContent = thousands(dot < 0 ? value : value.slice(0, dot));
    amountFracEl.textContent = dot < 0 ? '' : value.slice(dot);
    amountEl.classList.toggle('is-long', value.length > 9);
    amountEl.classList.toggle('is-very-long', value.length > 11);
  }

  // 保存成功后金额弹跳一次：重播 .pop，动画结束后再多保留一会儿类名
  function popAmount() {
    clearTimeout(popTimer);
    amountEl.classList.remove('pop');
    void amountEl.offsetWidth;
    amountEl.classList.add('pop');
    popTimer = setTimeout(() => amountEl.classList.remove('pop'), POP_CLASS_MS);
  }

  // chip / 分类 / 账户选中时的弹性（.is-bounce）；关闭动效时 animationend 不会触发，类名留着也无副作用
  function bounce(el) {
    el.classList.remove('is-bounce');
    void el.offsetWidth;
    el.classList.add('is-bounce');
    el.addEventListener('animationend', (event) => {
      if (event.target === el) el.classList.remove('is-bounce');
    });
  }

  // 头卡摘要：分类 · 账户 · 日期；转账时为“转出账户 → 转入账户 · 日期”
  function renderSummary() {
    const parts = [];
    if (isTransfer()) {
      parts.push(`${state.from} → ${state.to}`);
    } else {
      const category = findCategory(state.categoryId);
      if (category) parts.push(category.name);
      if (state.account) parts.push(state.account);
    }
    parts.push(dateLabel(dateEl.value));
    clear(heroSummary);
    parts.forEach((part, index) => {
      if (index) heroSummary.appendChild(h('span', { class: 'sep', 'aria-hidden': 'true' }, '·'));
      heroSummary.appendChild(h('span', {}, part));
    });
  }

  // 头卡水印：当前分类的大图标，换分类时重播淡入
  function renderMark() {
    const category = findCategory(state.categoryId);
    if (isTransfer()) heroMark.innerHTML = icon(TRANSFER_ICON, { size: 96 });
    else heroMark.innerHTML = category ? icon(categoryIconName(category), { size: 96 }) : '';
    heroMark.classList.remove('is-in');
    void heroMark.offsetWidth;
    heroMark.classList.add('is-in');
  }

  // 头卡右侧：今日当前类型的笔数与合计
  function renderToday() {
    const today = todayISO();
    const list = allRecords().filter((record) => record.date === today && record.kind === state.kind);
    const total = list.reduce((sum, record) => sum + record.amountCents, 0);
    clear(heroToday);
    heroToday.append(
      h('span', { class: 'hero-today-label' }, `今日 ${list.length} 笔 ·`),
      h('span', { class: 'hero-today-value' }, `${currency}${formatCents(total)}`),
    );
  }

  // 选中分类：同步分类网格、常用 chip、头卡摘要与水印
  function selectCategory(id) {
    state.categoryId = id;
    for (const button of categoryGrid.children) button.setAttribute('aria-pressed', String(button.dataset.id === id));
    for (const chip of freqRow.children) chip.setAttribute('aria-pressed', String(chip.dataset.id === id));
    renderSummary();
    renderMark();
  }

  // 重建分类网格：当前选中分类仍可见则保持，否则默认选中第一个
  function renderCategories() {
    // 转账没有分类：整个分类区不渲染
    if (isTransfer()) {
      clear(categoryGrid);
      categoryGrid.hidden = true;
      state.categoryId = '';
      return;
    }
    categoryGrid.hidden = false;
    const list = currentCategories();
    const keep = list.some((category) => category.id === state.categoryId);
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
            'aria-pressed': 'false',
            onclick: (event) => {
              selectCategory(category.id);
              bounce(event.currentTarget);
            },
          },
          iconCircle(category, 'category-icon', 22),
          h('span', { class: 'category-name' }, category.name),
        ),
      );
    }
    selectCategory(keep ? state.categoryId : list.length ? list[0].id : '');
  }

  // 常用分类：当前类型下按笔数排序的分类 chips；不足 FREQUENT_MIN 个时不显示
  function renderFrequent(records) {
    const list = frequentCategories(records, currentCategories(), { limit: FREQUENT_LIMIT });
    clear(freqRow);
    if (list.length < FREQUENT_MIN) return false;
    freqRow.appendChild(h('span', { class: 'freq-label', 'aria-hidden': 'true' }, iconEl('sparkles', 14), '常用'));
    for (const category of list) {
      freqRow.appendChild(
        h(
          'button',
          {
            class: 'chip freq-chip',
            type: 'button',
            'data-testid': 'freq-item',
            'data-id': category.id,
            'aria-pressed': String(category.id === state.categoryId),
            onclick: (event) => {
              selectCategory(category.id);
              bounce(event.currentTarget);
            },
          },
          iconCircle(category, 'freq-icon', 14),
          h('span', { class: 'freq-name' }, category.name),
        ),
      );
    }
    return true;
  }

  // 最近记录：最多 RECENT_LIMIT 条，新 → 旧；每条显示分类图标、备注（无备注则分类名）、账户、金额
  function renderRecent(records) {
    const list = records.slice(0, RECENT_LIMIT);
    clear(recentRow);
    if (!list.length) return false;
    for (const record of list) {
      // 转账：标题为备注（无备注则“转账”），副标题为“转出账户 → 转入账户”，金额不带符号
      const transfer = record.kind === 'transfer';
      const category = transfer ? null : findCategory(record.categoryId) || { id: '', kind: record.kind, color: '' };
      const title = transfer ? record.note || '转账' : record.note || category.name || '已删除分类';
      const accountText = transfer
        ? `${record.account || '未选账户'} → ${record.toAccount || '未选账户'}`
        : record.account || '未选账户';
      recentRow.appendChild(
        h(
          'button',
          {
            class: 'recent-item',
            type: 'button',
            'data-testid': 'recent-item',
            'data-id': record.id,
            'data-kind': record.kind,
            title: `${title} ${accountText}`.trim(),
            onclick: () => applyRecord(record),
          },
          // 两行紧凑卡片：图标 + 标题 / 账户 + 金额
          h(
            'span',
            { class: 'recent-top' },
            transfer ? transferCircle('recent-icon', 16) : iconCircle(category, 'recent-icon', 16),
            h('span', { class: 'recent-title' }, title),
          ),
          h(
            'span',
            { class: 'recent-meta' },
            h('span', { class: 'recent-account' }, accountText),
            h('span', { class: `recent-amount ${record.kind}` }, formatRecordAmount(record.kind, record.amountCents)),
          ),
        ),
      );
    }
    return true;
  }

  function renderBlocks() {
    // 转账不显示常用分类与最近记录
    if (isTransfer()) {
      clear(blocks);
      blocks.hidden = true;
      return;
    }
    blocks.hidden = false;
    const records = allRecords();
    clear(blocks);
    if (renderFrequent(records)) blocks.appendChild(freqBlock);
    if (renderRecent(records)) blocks.appendChild(recentBlock);
  }

  // 账户 chips：图标 / 名称 / 余额（初始余额 + 收入 − 支出）
  function renderAccounts() {
    // 转账的转出账户由“从”下拉选择，不再显示账户 chips
    if (isTransfer()) {
      clear(accountRow);
      accountRow.hidden = true;
      return;
    }
    accountRow.hidden = false;
    const accounts = ctx.store.getAccounts();
    const balances = accountBalances(allRecords(), accounts);
    clear(accountRow);
    for (const account of accounts) {
      const balance = (balances.find((row) => row.id === account.id) || { balanceCents: account.initialCents || 0 }).balanceCents;
      const tone = balance < 0 ? 'negative' : balance > 0 ? 'positive' : 'zero';
      accountRow.appendChild(
        h(
          'button',
          {
            class: 'add-account',
            type: 'button',
            'data-testid': 'account',
            'data-id': account.id,
            'aria-pressed': String(state.account === account.id),
            onclick: (event) => {
              setAccount(state.account === account.id ? '' : account.id);
              bounce(event.currentTarget);
            },
          },
          iconEl(Object.hasOwn(ACCOUNT_ICONS, account.id) ? ACCOUNT_ICONS[account.id] : 'wallet'),
          h('span', { class: 'account-name' }, account.name),
          h('span', { class: `account-balance ${tone}`, 'data-testid': 'account-balance' }, formatSigned(balance)),
        ),
      );
    }
  }

  // 切换类型：头卡渐变交叉过渡；支出 / 收入显示分类网格、常用、最近与账户 chips（选中分类变为该类型的第一个分类），
  // 转账显示“从 → 到”账户下拉
  function setKind(kind) {
    if (kind === state.kind) return;
    crossfadeHero();
    state.kind = kind;
    heroEl.dataset.kind = kind;
    for (const name of ['expense', 'income', 'transfer']) kindButtons[name].setAttribute('aria-pressed', String(name === kind));
    heroLabel.textContent = KIND_LABELS[kind];
    transferRow.hidden = !isTransfer();
    if (isTransfer()) initTransferSelection();
    renderCategories();
    renderBlocks();
    renderAccounts();
    renderToday();
    renderSummary();
    // 分类网格会顺带刷新水印；转账没有分类网格，水印在这里换成转账图标
    if (isTransfer()) renderMark();
  }

  // 渐变之间无法直接过渡：把切换前的背景图复制到一层 .hero-fade 上淡出，动画结束后移除
  function crossfadeHero() {
    const layer = h('div', { class: 'hero-fade' });
    layer.style.backgroundImage = getComputedStyle(heroEl).backgroundImage;
    heroEl.appendChild(layer);
    layer.addEventListener('animationend', () => layer.remove(), { once: true });
  }

  // 账户 chip：传空字符串表示全部取消选中（账户可为空）
  function setAccount(id) {
    state.account = id;
    for (const button of accountRow.children) button.setAttribute('aria-pressed', String(button.dataset.id === id));
    renderSummary();
  }

  function renderDateLabel() {
    dateText.textContent = dateLabel(dateEl.value);
  }

  // 点最近记录：把金额 / 分类 / 账户 / 备注填入当前表单，日期重置为今天（保存后生成今天的新记录）
  function applyRecord(record) {
    setKind(record.kind);
    keypad.clear();
    for (const key of keypadKeysFor(record.amountCents)) keypad.press(key);
    renderAmount();
    if (isTransfer()) {
      // 转账记录：回填转出 / 转入账户（账户已不在账户表里时按默认规则补全）
      state.from = accountExists(record.account) ? record.account : '';
      state.to = accountExists(record.toAccount) ? record.toAccount : '';
      initTransferSelection();
    } else {
      if ([...categoryGrid.children].some((button) => button.dataset.id === record.categoryId)) selectCategory(record.categoryId);
      setAccount(record.account || '');
    }
    noteEl.value = record.note || '';
    dateEl.value = todayISO();
    renderDateLabel();
    popAmount();
  }

  function save(mode) {
    const amountCents = keypad.cents();
    if (amountCents <= 0) {
      ctx.toast('请输入金额');
      return;
    }
    const transfer = isTransfer();
    if (transfer && state.from === state.to) {
      ctx.toast('转出账户与转入账户不能相同');
      return;
    }
    try {
      ctx.store.addRecord({
        kind: state.kind,
        amountCents,
        // 转账没有分类，转出 / 转入账户分别写入 account / toAccount
        categoryId: transfer ? '' : state.categoryId,
        date: dateEl.value,
        note: noteEl.value.trim(),
        account: transfer ? state.from : state.account,
        toAccount: transfer ? state.to : '',
      });
    } catch (error) {
      ctx.toast(error && error.message ? error.message : '保存失败，请重试');
      return;
    }
    ctx.toast('已记一笔');
    keypad.clear();
    renderAmount();
    // “保存”复位备注与账户；“再记一笔”保留分类 / 账户 / 备注
    if (mode !== 'again') {
      noteEl.value = '';
      // “保存”复位账户：转账回到默认的 现金 → 微信；“再记一笔”保留转账方向
      if (transfer) {
        state.from = '';
        state.to = '';
        initTransferSelection();
      } else {
        setAccount('');
      }
    }
    renderSummary();
    renderMark();
    popAmount();
    renderBlocks();
    renderAccounts();
    renderToday();
  }

  dateEl.addEventListener('input', () => {
    renderDateLabel();
    renderSummary();
  });
  dateEl.addEventListener('change', () => {
    renderDateLabel();
    renderSummary();
  });

  // ---------- 挂载 ----------
  mountView(
    container,
    h(
      'section',
      { class: 'page', 'data-testid': 'add-view' },
      h('h1', { class: 'visually-hidden' }, '记一笔'),
      h(
        'form',
        {
          class: 'add-form',
          novalidate: true,
          onsubmit: (event) => {
            event.preventDefault();
            const mode = submitMode;
            submitMode = 'save';
            save(mode);
          },
        },
        heroEl,
        blocks,
        categoryGrid,
        transferRow,
        h('div', { class: 'add-fields' }, notePill, datePill),
        accountRow,
        dock,
      ),
    ),
  );
  // 键盘区吸底：提示条抬到键盘之上，#view 不再额外留底部空白
  document.body.classList.add('has-keydock');
  renderAmount();
  renderTransferOptions();
  renderCategories();
  renderBlocks();
  renderAccounts();
  renderToday();
  renderDateLabel();

  return {
    unmount() {
      clearTimeout(popTimer);
      document.body.classList.remove('has-keydock');
    },
  };
}
