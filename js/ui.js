// js/ui.js — 界面工具库
// 导出：h, clear, mountView, setAmountText, toast, openModal, openHistoryLayer, confirmDialog, closeAllModals,
//       openPicker, pickerTrigger, setPickerTrigger, openDatePicker, openTimePicker, formatDateText, todayISO, formatMoney（转发自 money.js）
// 约定：模块顶层不访问 document / window（Node 可直接 import），所有 DOM 操作都在函数调用时进行。
//
// 模态框与安卓返回键：每个模态框打开时 pushState 一条 { modal: true } 历史记录，因此返回键只会关闭栈顶的模态框，
// 不会离开当前路由；按钮、遮罩、返回键三种关闭方式最终都走同一个清理函数 finishModal()（移除 DOM、恢复焦点、
// 调用 onClose(result)）。模态框可以嵌套（例如编辑框上再弹确认框），关闭下层模态框时会连同上层的一起关闭。
// 页面内的展开面板（如设置页的分类编辑器）用 openHistoryLayer() 走同一套机制：同样压入一条历史记录，
// 返回键 / 路由切换时的处理与模态框一致，只是没有遮罩和 DOM，收起与否由 onClose 回调决定。

export { formatMoney } from './money.js';
import { iconEl } from './icons.js';

// ---------- 元素构造 ----------

const SVG_NS = 'http://www.w3.org/2000/svg';
const SVG_TAGS = new Set([
  'svg', 'path', 'circle', 'rect', 'line', 'polyline', 'polygon', 'ellipse', 'g', 'text', 'tspan',
  'defs', 'use', 'title', 'desc', 'linearGradient', 'radialGradient', 'stop', 'mask', 'clipPath',
  'foreignObject', 'marker', 'pattern', 'image',
]);
// 必须通过 DOM 属性赋值才可靠的特性（布尔特性传 false 时要真正取消）
const PROP_ATTRS = new Set(['checked', 'selected', 'disabled', 'readOnly', 'multiple', 'indeterminate']);
// style 对象中允许无单位数字的属性
const UNITLESS_PROPS = new Set([
  'opacity', 'zIndex', 'flex', 'flexGrow', 'flexShrink', 'order', 'fontWeight', 'lineHeight', 'zoom', 'scale',
  'gridRow', 'gridColumn', 'gridRowStart', 'gridRowEnd', 'gridColumnStart', 'gridColumnEnd',
  'animationIterationCount', 'strokeWidth', 'strokeOpacity', 'fillOpacity', 'orphans', 'widows',
]);

function kebabCase(name) {
  return name.replace(/[A-Z]/g, (ch) => `-${ch.toLowerCase()}`);
}

function isNodeLike(value) {
  return !!value && typeof value === 'object' && typeof value.nodeType === 'number';
}

// 把 children（字符串 / 数字 / Node / 数组，忽略 null、undefined、布尔值）追加到 el
function appendChildren(el, children) {
  for (const child of children) {
    if (child === null || child === undefined || typeof child === 'boolean') continue;
    if (Array.isArray(child)) {
      appendChildren(el, child);
    } else if (typeof child === 'string' || typeof child === 'number') {
      el.appendChild(document.createTextNode(String(child)));
    } else if (isNodeLike(child)) {
      el.appendChild(child);
    }
  }
}

function applyStyle(el, style) {
  for (const [key, raw] of Object.entries(style)) {
    if (raw === null || raw === undefined) continue;
    const value = typeof raw === 'number' && raw !== 0 && !UNITLESS_PROPS.has(key) ? `${raw}px` : String(raw);
    el.style.setProperty(kebabCase(key), value);
  }
}

function applyAttrs(el, attrs, isSvg) {
  if (!attrs) return;
  for (const [key, raw] of Object.entries(attrs)) {
    if (raw === null || raw === undefined) continue;
    if (key === 'class' || key === 'className') {
      const names = Array.isArray(raw) ? raw.filter(Boolean).join(' ') : String(raw);
      if (isSvg) el.setAttribute('class', names);
      else el.className = names;
      continue;
    }
    if (key === 'style') {
      if (typeof raw === 'object') applyStyle(el, raw);
      continue;
    }
    if (key.startsWith('on') && typeof raw === 'function') {
      el.addEventListener(key.slice(2).toLowerCase(), raw);
      continue;
    }
    if (typeof raw === 'function' || typeof raw === 'object') continue;
    if (!isSvg && PROP_ATTRS.has(key)) {
      el[key] = raw;
      continue;
    }
    if (raw === false) {
      el.removeAttribute(kebabCase(key));
      continue;
    }
    el.setAttribute(kebabCase(key), raw === true ? '' : String(raw));
  }
}

/**
 * 创建 DOM 元素。
 * @param {string} tag 标签名（svg / path / rect 等自动使用 SVG 命名空间）
 * @param {object|null} [attrs] 特性：class / id / type / placeholder / value / disabled / title / data-* / style(对象) / aria-* / for，
 *   以及 onclick / oninput / onchange 等 on 开头的事件监听器
 * @param {...(string|number|Node|Array|null|undefined|boolean)} children 子节点：字符串、数字、Node、数组（递归展开）；
 *   null / undefined / false 被忽略
 * @returns {HTMLElement|SVGElement}
 */
export function h(tag, attrs, ...children) {
  if (typeof tag !== 'string' || !tag) throw new Error('h() 需要一个标签名');
  const name = tag.toLowerCase();
  const isSvg = SVG_TAGS.has(name);
  const el = isSvg ? document.createElementNS(SVG_NS, name) : document.createElement(name);
  // value（尤其是原生下拉控件的 value）必须在子节点追加之后再设置，这里先取出来
  let value;
  let rest = attrs;
  if (attrs && typeof attrs === 'object' && 'value' in attrs) {
    value = attrs.value === null ? '' : attrs.value;
    rest = { ...attrs, value: undefined };
  }
  applyAttrs(el, rest, isSvg);
  appendChildren(el, children);
  if (value !== undefined && value !== false) el.value = value;
  return el;
}

// ---------- 视图挂载 ----------

// 清空容器的所有子节点
export function clear(el) {
  while (el.firstChild) el.removeChild(el.firstChild);
  return el;
}

// 清空容器并挂载新的子节点（字符串 / 数字 / Node / 数组）
export function mountView(container, ...children) {
  clear(container);
  appendChildren(container, children);
  return container;
}

/**
 * 把金额文本写入元素，并在文本较长（如 ¥10000201.99）时加上 is-long / is-very-long 类，
 * 让 CSS 缩小字号，避免在三列汇总这类窄格子里把一串数字折成两行。
 * @param {HTMLElement} el 目标元素
 * @param {string} text 金额文本（已格式化）
 */
export function setAmountText(el, text) {
  const value = String(text);
  el.textContent = value;
  el.classList.toggle('is-long', value.length > 9);
  el.classList.toggle('is-very-long', value.length > 11);
  return el;
}

// ---------- 提示（Toast） ----------

let toastHost = null;

/**
 * 在页面底部（Tab 栏上方）显示一条提示，自动消失；多条提示会上下堆叠。
 * @param {string} message 提示文案
 * @param {number} [ms=2200] 显示时长（毫秒）
 * @returns {{ el: HTMLElement, dismiss: Function }}
 */
export function toast(message, ms = 2200) {
  if (!toastHost || !toastHost.isConnected) {
    toastHost = h('div', { class: 'toast-host', 'aria-live': 'polite' });
    document.body.appendChild(toastHost);
  }
  const node = h('div', { class: 'toast', role: 'status', 'data-testid': 'toast' }, message);
  toastHost.appendChild(node);
  let timer = setTimeout(dismiss, Math.max(0, Number(ms) || 0));
  function dismiss() {
    clearTimeout(timer);
    node.classList.add('is-leaving');
    setTimeout(() => node.remove(), 220);
  }
  return { el: node, dismiss };
}

// ---------- 模态框 ----------

// 打开中的模态框栈（栈顶为最上层）
const modals = [];
let popListenerReady = false;
let ignoredPops = 0;
let modalSeq = 0;
let titleSeq = 0;
// 底栏链接点击进行中的目标 hash：app.js 的底栏处理器会在链接默认导航之前提前调用 render()，
// closeAllModals() 据此区分“提前渲染”与“hashchange 后的正常路由切换”（见 closeAllModals 内注释）。
let tabNavClickHash = null;

// 唯一的清理函数：从栈中移除、删除 DOM、恢复焦点、调用 onClose(result)
function finishModal(entry, result) {
  const index = modals.indexOf(entry);
  if (index === -1) return;
  modals.splice(index, 1);
  entry.closed = true;
  if (entry.backdrop) entry.backdrop.remove();
  // 只有带遮罩的模态框才锁定页面滚动；openHistoryLayer 登记的面板不占遮罩
  document.documentElement.classList.toggle('has-modal', modals.some((item) => !item.virtual));
  const previous = entry.previousFocus;
  if (previous && previous !== document.body && previous.isConnected && typeof previous.focus === 'function') {
    try {
      previous.focus({ preventScroll: true });
    } catch {
      /* 忽略无法聚焦的元素 */
    }
  }
  if (typeof entry.onClose === 'function') entry.onClose(result);
}

// 模态框 / 历史层共用的 close(result)：回退它占用的历史条目；真正的清理由 popstate 监听器调用 finishModal 完成，
// 这样按钮关闭与返回键关闭走的是同一条路，不会出现“点关闭后再按返回连退两页”。
function historyCloser(entry) {
  return (result) => {
    if (entry.closed) return;
    entry.pendingResult = result;
    const index = modals.indexOf(entry);
    if (index === -1) {
      finishModal(entry, result);
      return;
    }
    const depth = modals.length - index; // 本模态框及其上方模态框占用的历史条目数
    if (depth > 1) {
      // 关闭的不是栈顶：连同上层的一起关闭，并一次性回退对应数量的历史条目（随后的 popstate 由本模块消化）
      ignoredPops += 1;
      for (let i = modals.length - 1; i >= index; i -= 1) finishModal(modals[i], modals[i].pendingResult);
      history.go(-depth);
    } else {
      // 栈顶：history.back() 触发 popstate，由 popstate 监听器调用 finishModal，避免残留历史条目
      // 回退尚未完成前该条目仍留在栈中，标记 closing 让 closeAllModals 不要把它再算一遍
      entry.closing = true;
      history.back();
    }
  };
}

// 返回键（popstate）只关闭栈顶的模态框。
// 注意：新版 Chrome 在前进式导航（点链接、给 location.hash 赋值）时也会派发 popstate，这不是“返回”，
// 不能据此关闭对话框。区分方法：① 当前条目仍是本对话框自己的条目（history.state.id 相同，如刚 pushState
// 或“前进”回到它）；② 页面的 hash 与打开对话框时不同（导航去了别的路由）。两种情况都交给路由层（hashchange）处理。
// 不能用 history.length 判断“上方是否压入了新条目”：嵌套对话框连续关闭时，下层对话框回退到页面条目的那一刻，
// 上层对话框的“前进”条目还留在栈里，长度并没有变小。
function ensurePopListener() {
  if (popListenerReady) return;
  popListenerReady = true;
  // 捕获阶段记录“底栏链接正在被点击”：app.js 绑定在 .tabbar 冒泡阶段的 click 处理器会先于链接默认导航调用 render()。
  // 只活到本次点击事件派发结束（setTimeout 0），随后清空，不影响返回键 / 地址栏等其它导航。
  document.addEventListener(
    'click',
    (event) => {
      const target = event.target instanceof Element ? event.target : null;
      const link = target ? target.closest('.tabbar a[href]') : null;
      if (!link) return;
      tabNavClickHash = link.getAttribute('href');
      setTimeout(() => {
        tabNavClickHash = null;
      }, 0);
    },
    true,
  );
  window.addEventListener('popstate', (event) => {
    if (ignoredPops > 0) {
      ignoredPops -= 1;
      return;
    }
    const top = modals[modals.length - 1];
    if (!top) return;
    const state = event.state;
    if (state && typeof state === 'object' && state.id === top.id) return;
    if (location.hash !== top.hash) {
      // 正在回退中的条目可能被这次导航打断（回退被取消），恢复为“未回退”，让 closeAllModals() 重新计数
      for (const entry of modals) entry.closing = false;
      return;
    }
    finishModal(top, top.pendingResult);
  });
}

// 立即关闭所有模态框（路由切换时由 app.js 调用）。
// 返回它们占用、尚未回退的历史条目数：每个打开的模态框都 pushState 过一条 { modal: true }，
// 直接删掉 DOM 会让这些条目残留在历史栈里（用户得多按几次返回）。调用方应据此 history.go(-n)。
// 已经在 close() 回退中的条目不计入（其回退由 popstate 监听器配合 ignoredPops 完成）。
export function closeAllModals() {
  let staleEntries = 0;
  while (modals.length) {
    const entry = modals[modals.length - 1];
    // 底栏点击时 app.js 会在链接默认导航之前提前调用 render()：此时当前历史条目正是栈顶的 history layer
    // （如展开着的分类编辑器），并不存在 app.js 回退逻辑假设的 [页面, 面板, 目标路由] 中的“目标路由”条目。
    // 若仍按 (staleEntries + 1) 回退，会退到上一页并让这次 tab 点击落到错误路由（甚至不是目标页）。
    // 这里把这条面板记录直接替换成目标路由：随后的链接默认导航因 hash 相同不再新增条目，
    // 得到干净的「原页面 → 目标页面」历史，也避免留下一条无主的 { modal: true } 残留记录。
    const isCurrentEntry = (() => {
      const state = history.state;
      return !!(state && typeof state === 'object' && state.id === entry.id);
    })();
    if (tabNavClickHash && entry.virtual && isCurrentEntry) {
      try {
        history.replaceState(null, '', tabNavClickHash);
      } catch {
        /* 替换失败时退回为普通关闭：不影响页面内容，只可能多留一条同 hash 的历史记录 */
      }
      tabNavClickHash = null;
    } else if (!entry.closing) {
      staleEntries += 1;
    }
    finishModal(entry, undefined);
  }
  return staleEntries;
}

/**
 * 打开一个模态框（遮罩 + 居中面板）。
 * @param {Node|string|number|Array} content 面板内容
 * @param {object} [options]
 * @param {Function} [options.onClose] 关闭时回调，收到 close(result) 传入的 result；返回键 / 点遮罩关闭时为 undefined
 * @param {object} [options.attrs] 附加到面板上的特性（如 { 'data-testid': 'edit-dialog', 'aria-label': '编辑' }）
 * @param {string} [options.testId] 面板的 data-testid（attrs 的简写）
 * @param {boolean} [options.closeOnBackdrop=true] 点击遮罩是否关闭
 * @returns {{ el: HTMLElement, backdrop: HTMLElement, close: Function }} el 为面板元素；close(result) 关闭并传递结果
 */
export function openModal(content, { onClose, attrs, testId, closeOnBackdrop = true } = {}) {
  ensurePopListener();
  const doc = document;
  const entry = { closed: false, pendingResult: undefined, onClose, previousFocus: doc.activeElement, id: (modalSeq += 1) };
  const panel = h(
    'div',
    {
      class: 'dialog',
      role: 'dialog',
      'aria-modal': 'true',
      tabindex: '-1',
      ...(attrs || {}),
      ...(testId ? { 'data-testid': testId } : {}),
    },
    content,
  );
  const backdrop = h(
    'div',
    {
      class: 'dialog-backdrop',
      onclick: closeOnBackdrop
        ? (event) => {
            if (event.target === backdrop) entry.close(undefined);
          }
        : null,
    },
    panel,
  );
  backdrop.style.zIndex = String(100 + modals.length);
  entry.backdrop = backdrop;
  entry.panel = panel;
  entry.close = historyCloser(entry);
  modals.push(entry);
  history.pushState({ modal: true, id: entry.id }, '');
  entry.hash = location.hash; // 打开对话框时所在的路由：popstate 时 hash 不同即说明是导航而不是“返回”
  doc.body.appendChild(backdrop);
  doc.documentElement.classList.add('has-modal');
  requestAnimationFrame(() => {
    if (entry.closed) return;
    const target = panel.querySelector('[autofocus]') || panel;
    try {
      target.focus({ preventScroll: true });
    } catch {
      target.focus();
    }
  });
  return { el: panel, backdrop, close: entry.close };
}

/**
 * 登记一个占用历史记录的页面内面板（不是模态框：没有遮罩，也不锁定滚动）。
 * 与 openModal 一样 pushState 一条记录并进入同一个栈：安卓返回键只收起面板（popstate → onClose），
 * 路由切换时 app.js 通过 closeAllModals() 也能把它占用的记录一起回退。可在它之上再打开模态框。
 * @param {object} [options]
 * @param {Function} [options.onClose] 返回键、close()、路由切换时调用；应立即收起面板，且必须可重复调用
 * @returns {{ close: Function }} close()：面板自行收起后调用它，回退占用的历史记录
 */
export function openHistoryLayer({ onClose } = {}) {
  ensurePopListener();
  const entry = { closed: false, pendingResult: undefined, onClose, previousFocus: null, id: (modalSeq += 1), virtual: true };
  entry.close = historyCloser(entry);
  modals.push(entry);
  history.pushState({ modal: true, id: entry.id }, '');
  entry.hash = location.hash; // 与 openModal 相同：popstate 时 hash 不同即说明是导航而不是“返回”
  return { close: entry.close };
}

/**
 * 确认框（基于 openModal）。
 * @param {object} [options]
 * @param {string} [options.title='确认'] 标题
 * @param {string} [options.message=''] 说明文字
 * @param {string} [options.confirmText='确定'] 确认按钮文字（也接受 okText）
 * @param {string} [options.cancelText='取消'] 取消按钮文字
 * @param {boolean} [options.danger=false] 危险操作：确认按钮显示为红色
 * @returns {Promise<boolean>} 确定 → true；取消 / 点遮罩 / 系统返回键 → false
 */
export function confirmDialog({ title = '确认', message = '', confirmText, okText, cancelText = '取消', danger = false } = {}) {
  const okLabel = confirmText ?? okText ?? '确定';
  const titleId = `qingji-dialog-title-${(titleSeq += 1)}`;
  return new Promise((resolve) => {
    const modal = openModal(
      h(
        'div',
        { class: 'dialog-body' },
        h('h2', { class: 'dialog-title', id: titleId }, title),
        message ? h('p', { class: 'dialog-message' }, message) : null,
        h(
          'div',
          { class: 'dialog-actions' },
          h('button', { class: 'btn btn-ghost', type: 'button', 'data-testid': 'confirm-cancel', onclick: () => modal.close(false) }, cancelText),
          h(
            'button',
            { class: danger ? 'btn btn-danger' : 'btn btn-primary', type: 'button', 'data-testid': 'confirm-ok', onclick: () => modal.close(true) },
            okLabel,
          ),
        ),
      ),
      {
        attrs: { role: 'alertdialog', 'aria-labelledby': titleId, 'data-testid': 'confirm-dialog' },
        onClose: (result) => resolve(result === true),
      },
    );
  });
}

/**
 * 应用内选择面板（picker-sheet）：替代原生下拉弹窗，统一走 openModal（安卓返回键 / 遮罩 / 取消按钮都能关，且自动 detach）。
 * 只有点选项才回调 onPick 并更新触发控件（由调用方在 onPick 里更新）；取消 / 遮罩 / 返回键不回调、不改当前值。
 * @param {object} [options]
 * @param {string} [options.title='请选择'] 面板标题
 * @param {Array<[string,string]|{value:string,label:string}>} [options.options=[]] 选项（顺序即显示顺序）
 * @param {string} [options.value] 当前值（对应选项 aria-selected="true"）
 * @param {Function} [options.onPick] 点选项时回调，参数为该选项的 value
 * @param {string} [options.cancelText='取消'] 取消按钮文字
 * @param {object} [options.attrs] 附加到面板上的特性（如 aria-label）
 * @returns {{ el: HTMLElement, backdrop: HTMLElement, close: Function }} openModal 的返回对象
 */
export function openPicker({ title = '请选择', options = [], value, onPick, cancelText = '取消', attrs = null } = {}) {
  const items = (Array.isArray(options) ? options : []).map((option) => {
    if (Array.isArray(option)) return { value: option[0], label: option[1] };
    if (option && typeof option === 'object') return { value: option.value, label: option.label ?? option.value };
    return { value: option, label: option };
  });
  const selected = value === null || value === undefined ? '' : String(value);
  const titleId = `qingji-picker-title-${(titleSeq += 1)}`;
  let modal = null;
  const rows = items.length
    ? items.map((item) => {
        const itemValue = item.value === null || item.value === undefined ? '' : String(item.value);
        return h(
          'button',
          {
            type: 'button',
            class: 'picker-option',
            role: 'option',
            'data-testid': 'picker-option',
            'data-value': itemValue,
            'aria-selected': itemValue === selected ? 'true' : 'false',
            onclick: () => {
              // 先回调（由调用方更新触发控件与状态），再关闭面板；取消 / 遮罩 / 返回键不经过这里
              if (typeof onPick === 'function') onPick(item.value);
              modal.close(item.value);
            },
          },
          h('span', { class: 'picker-option-label' }, item.label === null || item.label === undefined ? '' : String(item.label)),
          h('span', { class: 'picker-option-mark', 'aria-hidden': 'true' }, iconEl('check', { size: 18 })),
        );
      })
    : [h('p', { class: 'picker-empty' }, '没有可选项')];
  modal = openModal(
    h(
      'div',
      { class: 'picker-body' },
      h('div', { class: 'picker-head' }, h('h2', { class: 'dialog-title picker-title', id: titleId }, title)),
      h('div', { class: 'picker-options', role: 'listbox', 'aria-labelledby': titleId, 'data-testid': 'picker-options' }, ...rows),
      h(
        'div',
        { class: 'picker-actions' },
        h('button', { class: 'btn btn-ghost picker-cancel', type: 'button', 'data-testid': 'picker-cancel', onclick: () => modal.close() }, cancelText),
      ),
    ),
    {
      attrs: { class: 'dialog picker-sheet', 'aria-labelledby': titleId, ...(attrs || {}) },
      testId: 'picker-sheet',
    },
  );
  return modal;
}

/**
 * 生成一个选择面板的触发按钮（替代原来的原生下拉控件）：保留 data-testid，带 data-value / aria-haspopup="dialog" 与当前文案。
 * 结构固定为：<button class="picker-trigger …" data-testid data-value aria-haspopup="dialog">
 *   <span class="picker-trigger-label">当前文案</span><span class="picker-trigger-chevron" aria-hidden="true"></span></button>
 * 右侧箭头用 CSS 边框画（不放 <svg>）：设置页每行要求恰好一个 <svg>（行首图标，tests/t216、t233），
 * 触发按钮里再塞图标会破坏该约定。
 * @param {object} options
 * @param {string} options.testId 触发按钮的 data-testid（沿用旧下拉的 testid）
 * @param {string} [options.id] 元素 id（供 <label for> 指向）
 * @param {string} [options.value=''] 当前值 → data-value
 * @param {string} [options.label=''] 当前显示文案
 * @param {string} [options.ariaLabel] 无障碍名称
 * @param {string} [options.className='picker-trigger field-trigger'] 触发按钮的 class
 * @param {Function} [options.onClick] 点击触发按钮（通常打开 openPicker）
 * @param {object} [options.attrs] 附加特性（如 aria-describedby）
 * @returns {HTMLButtonElement}
 */
export function pickerTrigger({ testId, id, value = '', label = '', ariaLabel = '', className = 'picker-trigger field-trigger', onClick, attrs = {} } = {}) {
  return h(
    'button',
    {
      type: 'button',
      class: className,
      ...(id ? { id } : {}),
      ...(testId ? { 'data-testid': testId } : {}),
      'data-value': value === null || value === undefined ? '' : String(value),
      'aria-haspopup': 'dialog',
      ...(ariaLabel ? { 'aria-label': ariaLabel } : {}),
      ...(attrs || {}),
      onclick: onClick,
    },
    h('span', { class: 'picker-trigger-label' }, label === null || label === undefined ? '' : String(label)),
    h('span', { class: 'picker-trigger-chevron', 'aria-hidden': 'true' }),
  );
}

/**
 * 更新选择面板触发按钮的当前值（data-value）与显示文案（只改 .picker-trigger-label，保留右侧箭头）。
 * @param {HTMLElement} trigger pickerTrigger 生成的按钮
 * @param {string} value 新值
 * @param {string} label 新显示文案
 */
export function setPickerTrigger(trigger, value, label) {
  if (!trigger) return;
  trigger.dataset.value = value === null || value === undefined ? '' : String(value);
  const labelEl = trigger.querySelector('.picker-trigger-label');
  const text = label === null || label === undefined ? '' : String(label);
  if (labelEl) labelEl.textContent = text;
  else trigger.textContent = text;
}

// ---------- 其他工具 ----------

// 本地时区的今天，格式 YYYY-MM-DD（用于日期选择器与「记一笔」的默认日期）
export function todayISO(date = new Date()) {
  const pad = (n) => String(n).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

// ---------- 自定义日期 / 时间选择器（T-235）----------
//
// 替代系统原生的日期 / 时间弹窗：全部用普通按钮自绘，沿用 openModal（picker-sheet 面板、返回键 / 遮罩关闭、
// 嵌套模态框栈）与 T-234 的 .picker-* 视觉体系。日期面板：月历 7 列网格（周一开头），点日期格即选中并关闭；
// 时间面板：小时（24 个）与分钟（60 个）两列可滚动网格，点「确定」才生效，取消 / 遮罩 / 返回键不改值。

const WEEKDAY_SHORT = ['日', '一', '二', '三', '四', '五', '六'];
// 月历表头（周一开头，与中文日历习惯一致）：一 二 三 四 五 六 日
const CALENDAR_WEEKDAYS = ['一', '二', '三', '四', '五', '六', '日'];

function pad2Number(value) {
  return String(value).padStart(2, '0');
}

function parseISODateValue(value) {
  const text = value === null || value === undefined ? '' : String(value).trim();
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(text);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  if (year < 1 || month < 1 || month > 12 || day < 1 || day > 31) return null;
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) return null;
  return { year, month, day, iso: `${match[1]}-${match[2]}-${match[3]}` };
}

function parseTimeValue(value) {
  const text = value === null || value === undefined ? '' : String(value).trim();
  const match = /^(\d{1,2}):(\d{2})$/.exec(text);
  if (!match) return null;
  const hour = Number(match[1]);
  const minute = Number(match[2]);
  if (hour < 0 || hour > 23 || minute < 0 || minute > 59) return null;
  return { hour, minute };
}

/**
 * 把 ISO 日期（YYYY-MM-DD）格式化成界面文案：今天 / M月D日 周X / YYYY年M月D日 周X。
 * 空值返回空串；非法输入原样返回。
 * @param {string} iso
 * @returns {string}
 */
export function formatDateText(iso) {
  if (!iso) return '';
  const parsed = parseISODateValue(iso);
  if (!parsed) return String(iso);
  if (parsed.iso === todayISO()) return '今天';
  const { year, month, day } = parsed;
  const date = new Date(year, month - 1, day);
  const monthDay = `${month}月${day}日 周${WEEKDAY_SHORT[date.getDay()]}`;
  return year === new Date().getFullYear() ? monthDay : `${year}年${monthDay}`;
}

/**
 * 应用内自绘的日期选择器（替代原生日期输入框）。
 * 面板带 data-testid="date-picker" 与 data-month="YYYY-MM"；标题 / 月份条显示 `${year}年${month}月`；
 * 上 / 下月按钮切换月份（跨年可用）；每页渲染该月全部日期格（data-testid="date-day"、data-date="YYYY-MM-DD"，
 * 今天那格带 aria-current="date"）。点日期格 → 回调 onPick(iso) 并关闭；取消 / 遮罩 / 返回键不改值。
 * clearable 为 true 时显示「清空」按钮（data-testid="date-clear"）：回调 onPick('') 并关闭。
 * @param {object} options
 * @param {string} [options.value=''] 当前值（YYYY-MM-DD，可为空）；决定打开时的初始月份与选中高亮
 * @param {Function} [options.onPick] 选中回调：日期格传 ISO 字符串，清空传 ''
 * @param {string} [options.title='选择日期'] 面板标题
 * @param {boolean} [options.clearable=false] 是否允许清空
 * @returns {{ el: HTMLElement, backdrop: HTMLElement, close: Function }} openModal 的返回对象
 */
export function openDatePicker({ value = '', onPick, title = '选择日期', clearable = false } = {}) {
  const todayParsed = parseISODateValue(todayISO()) || { year: new Date().getFullYear(), month: new Date().getMonth() + 1, day: new Date().getDate() };
  const todayText = `${todayParsed.year}-${pad2Number(todayParsed.month)}-${pad2Number(todayParsed.day)}`;
  const initial = parseISODateValue(value);
  const selectedIso = initial ? initial.iso : '';
  let viewYear = initial ? initial.year : todayParsed.year;
  let viewMonth = initial ? initial.month : todayParsed.month;
  const titleId = `qingji-date-title-${(titleSeq += 1)}`;
  let modal = null;

  const monthLabel = h('span', { class: 'date-nav-label', 'aria-live': 'polite' });
  const grid = h('div', { class: 'date-grid', role: 'grid', 'aria-labelledby': titleId });
  const weekdays = h(
    'div',
    { class: 'date-weekdays', 'aria-hidden': 'true' },
    ...CALENDAR_WEEKDAYS.map((name) => h('span', { class: 'date-weekday' }, name)),
  );

  function pick(iso) {
    // 先回调（由调用方更新触发按钮与保存状态），再关闭面板；取消 / 遮罩 / 返回键不经过这里
    if (typeof onPick === 'function') onPick(iso);
    modal.close(iso);
  }

  function renderMonth() {
    monthLabel.textContent = `${viewYear}年${viewMonth}月`;
    if (modal && modal.el) modal.el.dataset.month = `${viewYear}-${pad2Number(viewMonth)}`;
    const firstWeekday = new Date(viewYear, viewMonth - 1, 1).getDay(); // 0=周日
    const leading = (firstWeekday + 6) % 7; // 周一开头需要的前置空格数
    const totalDays = new Date(viewYear, viewMonth, 0).getDate();
    const cells = [];
    for (let i = 0; i < leading; i += 1) cells.push(h('span', { class: 'date-cell-blank', 'aria-hidden': 'true' }));
    for (let day = 1; day <= totalDays; day += 1) {
      const iso = `${viewYear}-${pad2Number(viewMonth)}-${pad2Number(day)}`;
      const isToday = iso === todayText;
      const isSelected = iso === selectedIso;
      cells.push(
        h(
          'button',
          {
            type: 'button',
            class: `date-day${isToday ? ' is-today' : ''}${isSelected ? ' is-selected' : ''}`,
            'data-testid': 'date-day',
            'data-date': iso,
            'aria-label': `${viewYear}年${viewMonth}月${day}日`,
            ...(isToday ? { 'aria-current': 'date' } : {}),
            'aria-pressed': isSelected ? 'true' : 'false',
            onclick: () => pick(iso),
          },
          String(day),
        ),
      );
    }
    grid.replaceChildren(...cells);
  }

  function shiftMonth(delta) {
    const index = viewYear * 12 + (viewMonth - 1) + delta;
    viewYear = Math.floor(index / 12);
    viewMonth = (((index % 12) + 12) % 12) + 1;
    renderMonth();
  }

  const prevBtn = h(
    'button',
    { type: 'button', class: 'date-nav-btn', 'data-testid': 'date-prev-month', 'aria-label': '上一月', onclick: () => shiftMonth(-1) },
    '‹',
  );
  const nextBtn = h(
    'button',
    { type: 'button', class: 'date-nav-btn', 'data-testid': 'date-next-month', 'aria-label': '下一月', onclick: () => shiftMonth(1) },
    '›',
  );

  const actions = h(
    'div',
    { class: 'picker-actions date-actions' },
    clearable
      ? h('button', { type: 'button', class: 'btn btn-ghost date-clear', 'data-testid': 'date-clear', onclick: () => pick('') }, '清空')
      : null,
    h('button', { type: 'button', class: 'btn btn-ghost picker-cancel', 'data-testid': 'date-cancel', onclick: () => modal.close() }, '取消'),
  );

  const body = h(
    'div',
    { class: 'picker-body date-picker-body' },
    h('div', { class: 'picker-head' }, h('h2', { class: 'dialog-title picker-title', id: titleId }, title)),
    h('div', { class: 'date-nav' }, prevBtn, monthLabel, nextBtn),
    weekdays,
    grid,
    actions,
  );

  modal = openModal(body, {
    attrs: { class: 'dialog picker-sheet date-picker-sheet', 'aria-labelledby': titleId },
    testId: 'date-picker',
  });
  renderMonth();
  return modal;
}

/**
 * 应用内自绘的时间选择器（替代原生时间输入框）。
 * 面板带 data-testid="time-picker"；小时按钮 24 个（data-testid="time-hour"，data-value="0".."23"）、
 * 分钟按钮 60 个（data-testid="time-minute"，data-value="0".."59"）；「确定」（data-testid="time-ok"）后回调
 * onPick('HH:MM') 并关闭；「取消」（data-testid="time-cancel"）/ 遮罩 / 返回键不改值。
 * 打开时预选 value（非法或为空时预选 21:30，与提醒默认时间一致）并滚动到选中项。
 * @param {object} options
 * @param {string} [options.value=''] 当前值（HH:MM）
 * @param {Function} [options.onPick] 确认回调，参数为两位补零的 HH:MM
 * @param {string} [options.title='选择时间'] 面板标题
 * @returns {{ el: HTMLElement, backdrop: HTMLElement, close: Function }} openModal 的返回对象
 */
export function openTimePicker({ value = '', onPick, title = '选择时间' } = {}) {
  const initial = parseTimeValue(value) || { hour: 21, minute: 30 };
  let selectedHour = initial.hour;
  let selectedMinute = initial.minute;
  const titleId = `qingji-time-title-${(titleSeq += 1)}`;
  let modal = null;

  const preview = h('span', { class: 'time-preview', 'data-testid': 'time-preview', 'aria-live': 'polite' });
  const hourButtons = [];
  const minuteButtons = [];
  for (let hour = 0; hour < 24; hour += 1) {
    hourButtons.push(
      h(
        'button',
        {
          type: 'button',
          class: 'time-cell time-hour',
          'data-testid': 'time-hour',
          'data-value': String(hour),
          'aria-label': `${hour}时`,
          'aria-pressed': 'false',
          onclick: () => {
            selectedHour = hour;
            syncSelection();
          },
        },
        pad2Number(hour),
      ),
    );
  }
  for (let minute = 0; minute < 60; minute += 1) {
    minuteButtons.push(
      h(
        'button',
        {
          type: 'button',
          class: 'time-cell time-minute',
          'data-testid': 'time-minute',
          'data-value': String(minute),
          'aria-label': `${minute}分`,
          'aria-pressed': 'false',
          onclick: () => {
            selectedMinute = minute;
            syncSelection();
          },
        },
        pad2Number(minute),
      ),
    );
  }
  const hourScroll = h('div', { class: 'time-col-scroll', 'data-testid': 'time-hour-scroll' }, ...hourButtons);
  const minuteScroll = h('div', { class: 'time-col-scroll', 'data-testid': 'time-minute-scroll' }, ...minuteButtons);

  function syncSelection() {
    preview.textContent = `${pad2Number(selectedHour)}:${pad2Number(selectedMinute)}`;
    hourButtons.forEach((button, index) => {
      const active = index === selectedHour;
      button.classList.toggle('is-selected', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
    minuteButtons.forEach((button, index) => {
      const active = index === selectedMinute;
      button.classList.toggle('is-selected', active);
      button.setAttribute('aria-pressed', active ? 'true' : 'false');
    });
  }

  function scrollToSelected(scrollEl, button) {
    if (!scrollEl || !button) return;
    const offset = button.offsetTop - (scrollEl.clientHeight - button.offsetHeight) / 2;
    const max = Math.max(0, scrollEl.scrollHeight - scrollEl.clientHeight);
    scrollEl.scrollTop = Math.max(0, Math.min(offset, max));
  }

  const body = h(
    'div',
    { class: 'picker-body time-picker-body' },
    h('div', { class: 'picker-head time-picker-head' }, h('h2', { class: 'dialog-title picker-title', id: titleId }, title), preview),
    h(
      'div',
      { class: 'time-columns' },
      h(
        'div',
        { class: 'time-col' },
        h('div', { class: 'time-col-head', 'aria-hidden': 'true' }, '小时'),
        hourScroll,
      ),
      h(
        'div',
        { class: 'time-col' },
        h('div', { class: 'time-col-head', 'aria-hidden': 'true' }, '分钟'),
        minuteScroll,
      ),
    ),
    h(
      'div',
      { class: 'picker-actions time-actions' },
      h('button', { type: 'button', class: 'btn btn-ghost picker-cancel', 'data-testid': 'time-cancel', onclick: () => modal.close() }, '取消'),
      h(
        'button',
        {
          type: 'button',
          class: 'btn btn-primary time-ok',
          'data-testid': 'time-ok',
          onclick: () => {
            const result = `${pad2Number(selectedHour)}:${pad2Number(selectedMinute)}`;
            if (typeof onPick === 'function') onPick(result);
            modal.close(result);
          },
        },
        '确定',
      ),
    ),
  );

  modal = openModal(body, {
    attrs: { class: 'dialog picker-sheet time-picker-sheet', 'aria-labelledby': titleId },
    testId: 'time-picker',
  });
  syncSelection();
  // 打开后把选中的小时 / 分钟滚动到可视区中间（等一帧让布局生效）
  requestAnimationFrame(() => {
    scrollToSelected(hourScroll, hourButtons[selectedHour]);
    scrollToSelected(minuteScroll, minuteButtons[selectedMinute]);
  });
  return modal;
}
