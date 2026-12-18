// js/views/add.js — 记一笔页 2.0：渐变头卡（金额 / 类型切换 / 摘要 / 今日小结）、模板 / 常用分类 / 最近记录、账户 chip、分类网格、
//      转账的“从 → 到”账户选择、备注 / 日期、标签、吸底金额键盘 + “保存 / 再记一笔”
// 契约：导出 mount(container, ctx)，返回 { unmount() }：卸载时移除 body 上的 has-keydock（提示条位置 / #view 底部留白随之恢复）并清理定时器。
// 账户（T-242）：支出 / 收入始终有且仅有一个有效账户被选中，首次进入默认选中账户表第一个账户；再点已选账户不会清空选择；
//       套用没有账户（或账户已不存在）的最近记录 / 模板时保留当前选中的有效账户；保存时把选中账户写入记录。
//       账户 chip 排在模板 / 常用 / 最近之后、分类网格之前，393×844 首屏（scrollTop = 0）即可见，不用滚过分类网格。
// 保存：金额 > 0 时 ctx.store.addRecord(...)，成功提示“已记一笔”，金额弹跳（.pop）一次；
//       “保存”：键盘、备注、标签复位，账户保留（下一次保存仍用同一账户），类型 / 分类 / 日期保持不变，留在本页方便连记；
//       “再记一笔”：只清零金额，分类 / 账户 / 备注 / 标签保留，方便连续记同一类开销。
//       金额为 0 提示“请输入金额”；addRecord 抛错（如日期为空）时提示 err.message。不调用 ctx.refresh()。
// 转账（kind = 'transfer'）：头卡切换为第三段“转账”，不渲染分类网格 / 常用 / 最近 / 账户 chip，改为一行“从 [账户] → 到 [账户]”
//       （transfer-from / transfer-to，原生 select，选项来自账户表，默认 现金 → 微信）；保存的记录没有分类（categoryId = ''），
//       account 为转出账户、toAccount 为转入账户，两者必须不同，否则提示“转出账户与转入账户不能相同”。
// 模板（T-221）：吸底操作区的“存为模板”把当前表单（类型 / 金额 / 分类 / 账户 / 备注）存成命名模板（ctx.store.addTemplate）；
//       有模板时页面顶部（“常用”之前）显示“模板”区，点 chip 把模板填入表单（不保存；金额为 0 的模板保留当前输入的金额）；
//       右上角的“管理”进入管理模式，此时点 chip 弹确认框删除，删空后整块消失并自动退出管理模式。
//       转账没有分类，不显示模板区，“存为模板”也不可用。
// 标签（T-225）：备注 / 日期下方有“标签”区：输入框里回车或点“添加”把标签加成 chip（点 chip 移除），再往下是历史标签的建议（点一下添加）。
//       最多 6 个、每个不超过 10 个字，超出时提示“标签最多 6 个 / 标签不能超过 10 个字”并且不加入；保存时随记录写入 tags。
//       “保存”同时清空标签，“再记一笔”保留标签（与备注一致）；点“最近”记录回填时也带回它的标签。
import { h, mountView, clear, todayISO, openModal, openPicker, openDatePicker, pickerTrigger, setPickerTrigger } from '../ui.js';
import { formatAmount } from '../money.js';
import { createAmountInput } from '../keypad.js';
import { icon, iconEl, categoryIconName } from '../icons.js';
import { frequentCategories, accountBalances } from '../stats.js';
import { parseTagInput, validateTags, TAG_MAX_COUNT, TAG_MAX_LENGTH } from '../domain.js';

// 键盘布局（4 列 × 3 行）：7 8 9 退格 / 4 5 6 . / 1 2 3 0
const KEYS = ['7', '8', '9', 'back', '4', '5', '6', '.', '1', '2', '3', '0'];
// 历史标签建议最多显示几个（已添加的标签不在建议里）
const TAG_SUGGEST_LIMIT = 8;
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
// 模板名称最多 12 个字（与 js/store.js 的校验一致；上限没有导出，这里单独声明，用于输入框的 maxlength 和名称预填的截断）
const TEMPLATE_NAME_MAX_LENGTH = 12;
// 对话框里标题 / 输入框的 id 序号（aria-labelledby / for 用）
let dialogSeq = 0;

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

// “存为模板”预填的名称：备注 → 分类名 → 空；超过 TEMPLATE_NAME_MAX_LENGTH 个字符时截断，不留半个代理对（emoji）
function suggestTemplateName(note, category) {
  const source = String(note || (category ? category.name : '')).trim();
  const cut = source.slice(0, TEMPLATE_NAME_MAX_LENGTH);
  const last = cut.charCodeAt(cut.length - 1);
  return cut !== source && last >= 0xd800 && last <= 0xdbff ? cut.slice(0, -1) : cut;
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
  // account：支出 / 收入的账户 chip 选中项，默认账户表第一个账户，之后始终是有效账户（T-242）；
  // from / to：转账的转出 / 转入账户（只在转账类型下有意义）
  // tags：当前表单已添加的标签（字符串数组，顺序即加入顺序）
  // date：当前表单的日期（ISO，默认今天），保存时写入记录的 date
  const state = { kind: 'expense', categoryId: '', account: firstAccountId(), from: '', to: '', tags: [], date: todayISO() };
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
  // 模板：标题“模板”+ 右侧管理按钮 + 一行横滑 chips，有模板时排在“常用”之前；没有模板时整个区块不渲染。
  // 管理模式：标题旁出现“点模板可删除”，管理按钮变成“完成”，此时点 chip 是删除
  let manageMode = false;
  const templateHint = h('span', { class: 'add-block-hint template-hint', hidden: true }, '点模板可删除');
  const templateManageButton = h(
    'button',
    {
      class: 'icon-btn template-manage',
      type: 'button',
      'data-testid': 'template-manage',
      'aria-pressed': 'false',
      'aria-label': '管理模板',
      title: '管理模板',
      onclick: () => setManageMode(!manageMode),
    },
    iconEl('settings', 18),
  );
  const templateRow = h('div', { class: 'template-row' });
  const templateBlock = h(
    'section',
    { class: 'add-block template-block', 'data-testid': 'templates', 'aria-label': '模板' },
    h('div', { class: 'add-block-head template-head' }, h('h2', { class: 'add-block-title' }, '模板'), templateHint, templateManageButton),
    templateRow,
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
  // 日期：胶囊上显示“今天 / 12月3日 周三”，整颗胶囊是按钮，点击打开应用内自绘的日期选择器（T-235）
  const dateText = h('span', { class: 'date-text' }, dateLabel(state.date));
  const dateEl = h(
    'button',
    {
      type: 'button',
      class: 'add-pill add-date add-date-trigger',
      'data-testid': 'date',
      'data-value': state.date,
      'aria-haspopup': 'dialog',
      'aria-label': '日期',
      onclick: openDatePickerForAdd,
    },
    iconEl('calendar'),
    dateText,
  );
  // 标签（T-225）：一行“输入胶囊 + 添加按钮”，下面是已添加的标签 chip（点一下移除）和历史标签建议（点一下添加）。
  // chip 本身就是按钮（整颗可点移除），所以 × 只是 chip 里的一个装饰，不另外嵌按钮
  const tagInputEl = h('input', {
    type: 'text',
    'data-testid': 'tag-input',
    placeholder: '添加标签，回车确认',
    maxlength: 40,
    autocomplete: 'off',
    enterkeyhint: 'done',
    'aria-label': '添加标签',
    onkeydown: (event) => {
      // 表单里按回车默认等于“保存”；在标签输入框里，回车的意思是“确认这个标签”
      if (event.key !== 'Enter') return;
      event.preventDefault();
      commitTagInput();
    },
  });
  const tagPill = h('label', { class: 'add-pill add-tag' }, h('span', { class: 'add-pill-mark', 'aria-hidden': 'true' }, '#'), tagInputEl);
  const tagAddButton = h('button', { class: 'tag-add', type: 'button', 'data-testid': 'tag-add', onclick: () => commitTagInput() }, '添加');
  const tagChipRow = h('div', { class: 'tag-chips', role: 'group', 'aria-label': '已添加的标签', hidden: true });
  const tagSuggestRow = h('div', { class: 'tag-suggest-row', role: 'group', 'aria-label': '常用标签，点一下添加', hidden: true });
  const tagBlock = h(
    'section',
    { class: 'add-block tag-block', 'data-testid': 'tags', 'aria-label': '标签' },
    h('div', { class: 'add-block-head' }, h('h2', { class: 'add-block-title' }, '标签'), h('span', { class: 'add-block-hint' }, `最多 ${TAG_MAX_COUNT} 个，每个不超过 ${TAG_MAX_LENGTH} 字`)),
    h('div', { class: 'add-fields tag-field' }, tagPill, tagAddButton),
    tagChipRow,
    tagSuggestRow,
  );
  const accountRow = h('div', { class: 'add-accounts', role: 'group', 'aria-label': '账户' });
  // 转账：从 → 到 两个账户选择（应用内选择面板，选项来自账户表）；只在转账类型下显示，位置紧接在头卡下方
  const transferFromEl = pickerTrigger({
    testId: 'transfer-from',
    value: '',
    label: '',
    ariaLabel: '转出账户',
    className: 'picker-trigger transfer-trigger',
    onClick: () => openTransferPicker('from'),
  });
  const transferToEl = pickerTrigger({
    testId: 'transfer-to',
    value: '',
    label: '',
    ariaLabel: '转入账户',
    className: 'picker-trigger transfer-trigger',
    onClick: () => openTransferPicker('to'),
  });
  // 每个 <label> 包住“从 / 到”小标题和触发按钮：点标题也能打开选择面板，整块高度 ≥ 46px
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
  // 存为模板：把当前填写的内容存成模板（弹窗里起名）；type = button，不会触发表单的“保存”。
  // 转账没有分类，不能存为模板（setKind 里同步 disabled）
  const saveTemplateButton = h(
    'button',
    { class: 'add-save-template', type: 'button', 'data-testid': 'template-save', onclick: () => openTemplateDialog() },
    '存为模板',
  );
  const dock = h('div', { class: 'keydock' }, keypadEl, h('div', { class: 'dock-actions' }, saveTemplateButton, saveAgainButton, saveButton));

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

  // 默认账户：账户表第一个有效账户（账户表为空时返回 ''）
  function firstAccountId() {
    const list = ctx.store.getAccounts();
    return list.length ? list[0].id : '';
  }

  // 保证 state.account 是有效账户：当前选中仍在账户表里就保留，否则回退到默认（第一个）账户；返回最终值
  function ensureAccount() {
    const list = accounts();
    if (!list.some((account) => account.id === state.account)) state.account = list.length ? list[0].id : '';
    return state.account;
  }

  function findCategory(id) {
    return ctx.categories().find((category) => category.id === id) || null;
  }

  // 当前类型下未隐藏的分类（ctx.categories() 已按 order 排序，自定义分类也在其中）
  function currentCategories() {
    return ctx.categories().filter((category) => category.kind === state.kind && !category.hidden);
  }

  // ---------- 转账账户 ----------

  // 两个选择器的选项：账户表顺序；value 用账户 id（默认账户的 id 与名称相同），显示账户名
  function accountPickerOptions() {
    return accounts().map((account) => ({ value: account.id, label: account.name }));
  }

  function accountNameOf(id) {
    const found = accounts().find((account) => account.id === id);
    return found ? found.name : '';
  }

  // 触发按钮的 data-value / 文案与当前状态同步（账户被删除时文案留空）
  function syncTransferTriggers() {
    setPickerTrigger(transferFromEl, state.from, accountNameOf(state.from));
    setPickerTrigger(transferToEl, state.to, accountNameOf(state.to));
  }

  // 打开“从 / 到”账户的选择面板；只有点选项才走 setTransferFrom / setTransferTo（取消 / 遮罩 / 返回键不改值）
  function openTransferPicker(which) {
    const isFrom = which === 'from';
    openPicker({
      title: isFrom ? '选择转出账户' : '选择转入账户',
      options: accountPickerOptions(),
      value: isFrom ? state.from : state.to,
      onPick: (id) => (isFrom ? setTransferFrom(id) : setTransferTo(id)),
    });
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
    syncTransferTriggers();
  }

  // 改转出账户：与转入账户相同时两者对调（原来的转出账户变成转入账户），改转入账户同理
  function setTransferFrom(id) {
    const previous = state.from;
    state.from = id;
    if (state.to === id) state.to = previous;
    syncTransferTriggers();
    renderSummary();
  }

  function setTransferTo(id) {
    const previous = state.to;
    state.to = id;
    if (state.from === id) state.from = previous;
    syncTransferTriggers();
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
    parts.push(dateLabel(state.date));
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

  // ---------- 模板 ----------

  // 模板 chip 的图标圆：分类还在就用分类图标（与“常用”chip 一致），分类已删除时用中性的小票图标
  function templateIcon(template) {
    const category = findCategory(template.categoryId);
    if (category) return iconCircle(category, 'template-icon', 14);
    const wrap = h('span', { class: 'template-icon template-icon-generic', 'aria-hidden': 'true' });
    wrap.innerHTML = icon('receipt', { size: 14 });
    return wrap;
  }

  // 模板内容的说明文字：“支出 · 交通 · 微信 · ¥25.00”（没有分类 / 账户 / 金额的项省略）
  function templateDetail(template) {
    const category = findCategory(template.categoryId);
    const parts = [template.kind === 'income' ? '收入' : '支出'];
    if (category) parts.push(category.name);
    else if (template.categoryId) parts.push('已删除分类');
    if (template.account) parts.push(template.account);
    if (template.amountCents > 0) parts.push(`${currency}${formatCents(template.amountCents)}`);
    return parts.join(' · ');
  }

  // 模板 chips：图标圆 + 名称 + 金额（金额为 0 的模板不显示金额）；返回 false 表示没有模板、整个区块不渲染
  function renderTemplates() {
    const list = ctx.store.listTemplates();
    clear(templateRow);
    // 最后一个模板删掉后整块消失，管理模式随之结束
    if (!list.length) {
      manageMode = false;
      return false;
    }
    templateHint.hidden = !manageMode;
    templateManageButton.setAttribute('aria-pressed', String(manageMode));
    templateManageButton.setAttribute('aria-label', manageMode ? '完成' : '管理模板');
    templateManageButton.title = manageMode ? '退出管理模式' : '管理模板';
    clear(templateManageButton);
    templateManageButton.append(manageMode ? '完成' : iconEl('settings', 18));
    for (const template of list) {
      const detail = templateDetail(template);
      const amountText = template.amountCents > 0 ? `${currency}${formatCents(template.amountCents)}` : '';
      templateRow.appendChild(
        h(
          'button',
          {
            class: 'chip template-chip',
            type: 'button',
            'data-testid': 'template-chip',
            'data-id': template.id,
            'data-name': template.name,
            // 悬停 / 长按时显示模板内容；读屏时读出名称和内容，管理模式下说明点击是删除
            title: `${template.name} ${detail}`,
            'aria-label': manageMode ? `删除模板 ${template.name}` : `套用模板 ${template.name}，${detail}`,
            onclick: (event) => {
              if (manageMode) confirmRemoveTemplate(template);
              else applyTemplate(template, event.currentTarget);
            },
          },
          templateIcon(template),
          h('span', { class: 'template-name' }, template.name),
          amountText ? h('span', { class: `template-amount ${template.kind}` }, amountText) : null,
          // 管理模式下的删除角标只是视觉提示，可点区域仍是整个 chip
          manageMode ? h('span', { class: 'template-delete-mark', 'aria-hidden': 'true' }, iconEl('close', 10)) : null,
        ),
      );
    }
    return true;
  }

  // 进入 / 退出管理模式：重建模板 chips（管理模式下带删除角标、点 chip 是删除）
  function setManageMode(on) {
    manageMode = on;
    renderBlocks();
  }

  // 点模板 chip：把类型 / 金额 / 分类 / 账户 / 备注填入当前表单，不保存（由用户再按“保存”）；
  // 金额为 0 的模板保留当前输入的金额；模板的分类已不在当前网格里（被删除或隐藏）时不选中任何分类；日期不变
  function applyTemplate(template, chip) {
    setKind(template.kind);
    if (template.amountCents > 0) {
      keypad.clear();
      for (const key of keypadKeysFor(template.amountCents)) keypad.press(key);
      renderAmount();
      popAmount();
    }
    const hasCategory = [...categoryGrid.children].some((button) => button.dataset.id === template.categoryId);
    selectCategory(hasCategory ? template.categoryId : '');
    // 模板没有账户（或账户已不存在）时保留当前选中的有效账户，不会回退成“未选”
    setAccount(accountExists(template.account) ? template.account : '');
    noteEl.value = template.note || '';
    if (chip) bounce(chip);
    ctx.toast('已套用模板');
  }

  // 管理模式下点 chip：确认后删除。外观与 ui.confirmDialog 相同，但没有直接用它：confirmDialog 要等对话框退场
  // （close → history.back() → popstate）之后才 resolve，点“删除”之后立刻读 store 会读到还没删除的旧值；
  // 这里把删除放在“删除”按钮的 click 处理器里同步完成，再关闭对话框
  function confirmRemoveTemplate(template) {
    const titleId = `qingji-template-title-${(dialogSeq += 1)}`;
    const modal = openModal(
      h(
        'div',
        { class: 'dialog-body' },
        h('h2', { class: 'dialog-title', id: titleId }, '删除模板'),
        h('p', { class: 'dialog-message' }, `确定删除模板「${template.name}」吗？删除后无法恢复。`),
        h(
          'div',
          { class: 'dialog-actions' },
          h('button', { class: 'btn btn-ghost', type: 'button', 'data-testid': 'confirm-cancel', onclick: () => modal.close(false) }, '取消'),
          h(
            'button',
            {
              class: 'btn btn-danger',
              type: 'button',
              'data-testid': 'confirm-ok',
              onclick: () => {
                modal.close(true);
                ctx.store.deleteTemplate(template.id);
                ctx.toast('已删除模板');
                renderBlocks();
              },
            },
            '删除',
          ),
        ),
      ),
      { attrs: { role: 'alertdialog', 'aria-labelledby': titleId, 'data-testid': 'confirm-dialog' } },
    );
    return modal;
  }

  // “存为模板”：记下当前表单（类型 / 金额 / 分类 / 账户 / 备注），在弹窗里起名后存为模板；
  // 表单本身不动，存完还可以接着按“保存”把这一笔记下来
  function openTemplateDialog() {
    const snapshot = { kind: state.kind, amountCents: keypad.cents(), categoryId: state.categoryId, account: state.account, note: noteEl.value.trim() };
    const category = findCategory(snapshot.categoryId);
    const seq = (dialogSeq += 1);
    const ids = { title: `qingji-template-title-${seq}`, name: `qingji-template-name-${seq}` };
    // 名称预填：备注 → 分类名 → 空；输入框聚焦后全选，直接输入就能替换
    const nameInput = h('input', {
      type: 'text',
      id: ids.name,
      'data-testid': 'template-name',
      maxlength: TEMPLATE_NAME_MAX_LENGTH,
      placeholder: '模板名称，如 打车',
      autocomplete: 'off',
      enterkeyhint: 'done',
      autofocus: true,
      'aria-label': '模板名称',
      value: suggestTemplateName(snapshot.note, category),
      oninput: () => showError(''),
    });
    const errorEl = h('p', { class: 'template-error', 'data-testid': 'template-error', role: 'alert', hidden: true });
    // 标题下预览将保存的内容：类型 · 分类 · 账户 · 金额
    const preview = [snapshot.kind === 'income' ? '收入' : '支出'];
    if (category) preview.push(category.name);
    else if (snapshot.categoryId) preview.push('已删除分类');
    if (snapshot.account) preview.push(snapshot.account);
    if (snapshot.amountCents > 0) preview.push(`${currency}${formatCents(snapshot.amountCents)}`);
    const showError = (message) => {
      errorEl.textContent = message;
      errorEl.hidden = !message;
      nameInput.setAttribute('aria-invalid', String(Boolean(message)));
    };
    const submit = () => {
      // 名称的校验（非空、不超过 12 个字）和错误文案都在 store 里，这里只负责显示
      try {
        ctx.store.addTemplate({ name: nameInput.value, ...snapshot });
      } catch (error) {
        showError(error && error.message ? error.message : '存为模板失败，请重试');
        return;
      }
      modal.close(true);
      ctx.toast('已存为模板');
      renderBlocks();
    };
    const modal = openModal(
      h(
        'form',
        {
          class: 'template-form',
          novalidate: true,
          onsubmit: (event) => {
            event.preventDefault();
            submit();
          },
        },
        h('h2', { class: 'dialog-title', id: ids.title }, '存为模板'),
        h(
          'p',
          { class: 'dialog-message template-preview' },
          h('span', { class: 'template-preview-label' }, '将保存'),
          preview.map((part, index) => [
            index ? h('span', { class: 'template-preview-sep', 'aria-hidden': 'true' }, '·') : null,
            h('b', {}, part),
          ]),
        ),
        h('div', { class: 'field' }, h('label', { class: 'field-label', for: ids.name }, '模板名称'), nameInput, errorEl),
        h(
          'div',
          { class: 'dialog-actions' },
          h('button', { class: 'btn btn-ghost', type: 'button', 'data-testid': 'template-cancel', onclick: () => modal.close() }, '取消'),
          h('button', { class: 'btn btn-primary', type: 'submit', 'data-testid': 'template-save-confirm' }, '保存'),
        ),
      ),
      { attrs: { 'data-testid': 'template-dialog', 'aria-labelledby': ids.title } },
    );
    // openModal 在 rAF 里聚焦 [autofocus]；这里的 rAF 登记得更晚，聚焦之后再全选预填的文字
    requestAnimationFrame(() => {
      if (document.activeElement === nameInput) nameInput.select();
    });
    return modal;
  }

  function renderBlocks() {
    // 转账不显示模板、常用分类与最近记录
    if (isTransfer()) {
      clear(blocks);
      blocks.hidden = true;
      return;
    }
    blocks.hidden = false;
    const records = allRecords();
    clear(blocks);
    if (renderTemplates()) blocks.appendChild(templateBlock);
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
    // 首次渲染 / 账户表变化 / 从转账切回收支时兜底：始终有且仅有一个有效账户被选中
    ensureAccount();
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
              // 再点已选账户保持选中（不清空选择）；点其他账户切换过去
              setAccount(account.id);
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

  // 切换类型：头卡渐变交叉过渡；支出 / 收入显示模板、分类网格、常用、最近与账户 chips（选中分类变为该类型的第一个分类），
  // 转账显示“从 → 到”账户下拉
  function setKind(kind) {
    if (kind === state.kind) return;
    crossfadeHero();
    state.kind = kind;
    heroEl.dataset.kind = kind;
    for (const name of ['expense', 'income', 'transfer']) kindButtons[name].setAttribute('aria-pressed', String(name === kind));
    heroLabel.textContent = KIND_LABELS[kind];
    transferRow.hidden = !isTransfer();
    // 转账没有分类，不能存为模板
    saveTemplateButton.disabled = isTransfer();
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

  // 账户 chip：选中有效账户；传空 / 无效值不会清空选择（保留当前有效账户或回退到默认账户），点已选账户保持不变
  function setAccount(id) {
    const list = accounts();
    if (list.some((account) => account.id === id)) state.account = id;
    else ensureAccount();
    for (const button of accountRow.children) button.setAttribute('aria-pressed', String(button.dataset.id === state.account));
    renderSummary();
  }

  function renderDateLabel() {
    dateText.textContent = dateLabel(state.date);
  }

  // 设置日期：同步 state、触发按钮的 data-value、胶囊文案与头卡摘要
  function setDate(iso) {
    state.date = iso || todayISO();
    dateEl.dataset.value = state.date;
    renderDateLabel();
    renderSummary();
  }

  // 打开应用内日期选择器：选中后回调 setDate；取消 / 遮罩 / 返回键不改值
  function openDatePickerForAdd() {
    openDatePicker({
      title: '选择日期',
      value: state.date,
      onPick: (iso) => {
        if (iso) setDate(iso);
      },
    });
  }

  // ---------- 标签 ----------

  // 画出已添加的标签 chip 和历史标签建议（建议 = 用过的标签里还没添加的，最多 TAG_SUGGEST_LIMIT 个；没有内容时整行隐藏）
  function renderTags() {
    clear(tagChipRow);
    for (const tag of state.tags) {
      tagChipRow.appendChild(
        h(
          'button',
          {
            class: 'chip tag-chip',
            type: 'button',
            'data-testid': 'tag-chip',
            'data-tag': tag,
            title: '点击移除',
            'aria-label': `移除标签 ${tag}`,
            onclick: () => removeTag(tag),
          },
          h('span', { class: 'tag-name' }, tag),
          h('span', { class: 'tag-x', 'aria-hidden': 'true' }, '×'),
        ),
      );
    }
    tagChipRow.hidden = state.tags.length === 0;

    const suggestions = ctx.store.listTags().filter((item) => !state.tags.includes(item.tag)).slice(0, TAG_SUGGEST_LIMIT);
    clear(tagSuggestRow);
    for (const { tag } of suggestions) {
      tagSuggestRow.appendChild(
        h('button', {
          class: 'chip tag-suggest',
          type: 'button',
          'data-testid': 'tag-suggest',
          'data-tag': tag,
          'aria-label': `添加标签 ${tag}`,
          onclick: () => addTags([tag]),
        }, tag),
      );
    }
    tagSuggestRow.hidden = suggestions.length === 0;
  }

  // 依次加入标签（已经添加过的直接跳过）。遇到不合法的（超过个数或字数上限）提示中文错误并停下，
  // 前面已经加入的保留。返回 false 表示有标签没能加入
  function addTags(names) {
    let failed = false;
    for (const name of names) {
      if (state.tags.includes(name)) continue;
      const error = validateTags([...state.tags, name]);
      if (error) {
        ctx.toast(error);
        failed = true;
        break;
      }
      state.tags.push(name);
    }
    renderTags();
    return !failed;
  }

  function removeTag(tag) {
    state.tags = state.tags.filter((item) => item !== tag);
    renderTags();
  }

  // 回车 / 点“添加” / 保存前：输入框里的文字按空格或逗号拆成标签加入。全部处理完（重复的也算处理过）后清空输入框；
  // 有标签不合法时保留输入的文字（提示已由 addTags 发出），返回 false，保存流程据此停下等用户修改
  function commitTagInput() {
    const names = parseTagInput(tagInputEl.value);
    if (names.length && !addTags(names)) return false;
    tagInputEl.value = '';
    return true;
  }

  // 点最近记录：把金额 / 分类 / 账户 / 备注 / 标签填入当前表单，日期重置为今天（保存后生成今天的新记录）；
  // 记录没有账户（或账户已不存在）时保留当前选中的有效账户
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
    // 最近记录的标签一并带回（拷贝一份，避免改到 store 里的记录）
    state.tags = Array.isArray(record.tags) ? [...record.tags] : [];
    tagInputEl.value = '';
    renderTags();
    setDate(todayISO());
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
    // 输入框里还没确认的标签先加入；不合法时 addTags 已经提示过，这次保存取消
    if (!commitTagInput()) return;
    try {
      ctx.store.addRecord({
        kind: state.kind,
        amountCents,
        // 转账没有分类，转出 / 转入账户分别写入 account / toAccount
        categoryId: transfer ? '' : state.categoryId,
        date: state.date,
        note: noteEl.value.trim(),
        // 支出 / 收入取当前选中的有效账户（T-242：保存始终写入一个有效账户）
        account: transfer ? state.from : ensureAccount(),
        toAccount: transfer ? state.to : '',
        tags: [...state.tags],
      });
    } catch (error) {
      ctx.toast(error && error.message ? error.message : '保存失败，请重试');
      return;
    }
    ctx.toast('已记一笔');
    keypad.clear();
    renderAmount();
    // “保存”复位备注 / 标签，账户保留（下一次保存仍用同一账户）；“再记一笔”保留分类 / 账户 / 备注 / 标签
    if (mode !== 'again') {
      noteEl.value = '';
      state.tags = [];
      // “保存”复位转账方向（回到默认的 现金 → 微信）；“再记一笔”保留转账方向
      if (transfer) {
        state.from = '';
        state.to = '';
        initTransferSelection();
      }
    }
    renderSummary();
    renderMark();
    popAmount();
    renderBlocks();
    renderAccounts();
    renderToday();
    renderTags();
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
        accountRow,
        categoryGrid,
        transferRow,
        h('div', { class: 'add-fields' }, notePill, dateEl),
        tagBlock,
        dock,
      ),
    ),
  );
  // 键盘区吸底：提示条抬到键盘之上，#view 不再额外留底部空白
  document.body.classList.add('has-keydock');
  renderAmount();
  syncTransferTriggers();
  renderCategories();
  renderBlocks();
  renderAccounts();
  renderToday();
  renderDateLabel();
  renderTags();

  return {
    unmount() {
      clearTimeout(popTimer);
      document.body.classList.remove('has-keydock');
    },
  };
}
