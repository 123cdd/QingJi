// js/app.js — 应用入口
// 职责：创建全局唯一的 store；hash 路由（#/ 首页、#/add #/list #/stats #/settings）；把 ctx 注入每个视图；按设置应用主题；
//      启动时与回到前台时补记到期的周期规则（store.applyDueRules，幂等）。
// 主页面（T-229）：启动落在 #/（首页，js/views/home.js；#/home 也可进入）。首页的快捷记账按钮跳到 #/add?kind=expense|income|transfer，
//      记一笔页挂载后由本文件点一下对应的类型按钮，并把 ?kind= 参数从地址栏去掉（地址栏里只剩 #/add）。
// 底栏切换：点击 Tab 的当下就按目标路由渲染（render(目标 hash)），不等 hashchange——浏览器要到下一帧才派发它，
//      那样切换页面会先空一帧。随后派发的 hashchange 发现该路由已经渲染过（renderedHash）就不再重复挂载。
// 应用锁（T-228）：设置了 PIN 时，启动 / 回到前台（距上次解锁 ≥ 1 分钟）先显示盖住整个视口的锁屏（.lock-screen，挂在 body 下），
//      锁定期间不挂载业务视图；冷启动解锁后进入首页（tests/t228.mjs 的要求：解锁即可看到记录——首页的「最近记录」同样是 record-row；
//      桌面快捷方式进入时仍是记一笔页），
//      回到前台重新上锁的解锁留在原页面。PIN 只以「盐 + SHA-256」的形式存在 store 里（见 store.js 的 setLock）。
// 忘记 PIN（T-243）：锁屏上的「忘记 PIN？」打开叠加在锁屏之上的恢复面板（role="alertdialog"、aria-modal="true"；
//      锁屏 z-index 300 压在通用对话框 100 之上，所以不在 js/ui.js 里复用 openModal，而是自建全屏遮罩 + 焦点限制）。
//      面板说明 PIN 无法找回、只能清除本机数据；清除需二次确认，确认后走 store.clearAll()（一并移除应用锁）并等待落盘
//      （原生 / 异步存储桥也要把清空后的数据写下去），再移除锁屏、落到首页空态（#/），刷新后不再上锁。
// 桌面快捷方式（T-228）：从 /?shortcut=expense|income 进入时直接落到记一笔页（不经过首页），记一笔页切到对应的收支类型，
//      随后把参数从地址栏去掉。
// 每日提醒（T-228）：启动时若提醒已开启，交给 js/reminders.js 恢复排期（调度细节见该文件）。
// 存储适配（T-230）：启动时用 js/storage.js 的 createAppStorage() 按运行环境选后端（原生壳 → 原生桥；?storage=async → 异步测试后端；
//      默认 → localStorage 包装），再交给 createStore(storage)。三种模式的数据落点与 flush 时机见 js/storage.js 文件头；
//      页面隐藏/卸载时（visibilitychange=hidden、pagehide）立即 flush，避免防抖窗口内的最后一次写入丢失。
// 原生打包（T-231）：安卓 APK 用 Capacitor 壳，网页资源由 scripts/build-www.mjs 打包到 www/（原生存储桥 native/bridge.js →
//      www/js/native-bridge.js）；系统返回键逻辑在 native/back-button.js，仅真正的 Android 壳里动态加载（见 installNativeBackButton）。
//
// 视图契约：每个视图模块导出 mount(container, ctx)，可返回 { unmount() }；切换路由前先调用上一个视图的 unmount()。
// ctx 字段：{ store, ui, navigate(hash), refresh(), toast(msg), confirm(opts), categories(), settings() }
//   - navigate(hash)：跳转到某个路由（会新增一条历史记录，返回键可回退）
//   - refresh()：重新挂载当前视图（页面修改数据后调用它刷新）
//   - categories() / settings()：store.getCategories() / store.getSettings() 的快捷方式
//   - confirm(opts)：ui.confirmDialog(opts) → Promise<boolean>
//   - ui：js/ui.js 的模块对象
// Tab 栏图标由 js/icons.js 的 icon() 生成（index.html 里只保留文字标签），视图切换时 #view 播放进入动画（css/app.css .view / @keyframes view-in）。
import { createStore } from './store.js';
import { createAppStorage } from './storage.js';
import * as ui from './ui.js';
import { icon, iconEl } from './icons.js';
import { scheduleDailyReminder, rememberNativeNotificationState, syncNativeDailyNotifications } from './reminders.js';
import * as homeView from './views/home.js';
import * as addView from './views/add.js';
import * as listView from './views/list.js';
import * as statsView from './views/stats.js';
import * as settingsView from './views/settings.js';

const DEFAULT_HASH = '#/'; // 首页；没有 hash 启动时用 replace 切到这里（不新增历史记录）
// 应用锁：回到前台后，距上次解锁超过这个时长才重新上锁
const RELOCK_DELAY_MS = 60 * 1000;
// Tab 图标：路由名 → js/icons.js 的图标名
const TAB_ICONS = { home: 'house', add: 'add', list: 'list', stats: 'stats', settings: 'settings' };
const ROUTES = {
  home: { view: homeView, title: '首页', hash: '#/' },
  add: { view: addView, title: '记一笔' },
  list: { view: listView, title: '明细' },
  stats: { view: statsView, title: '统计' },
  settings: { view: settingsView, title: '设置' },
};
// 每个 Tab 的 href：首页是 '#/'，其余是 '#/<路由名>'
const tabHref = (name) => (Object.hasOwn(ROUTES, name) && ROUTES[name].hash) || `#/${name}`;
// theme-color meta 的颜色：与 css/app.css 中的 --bg 保持一致
const THEME_COLORS = { light: '#f3f5f9', dark: '#0f1115' };

// '#/list' → 'list'；'#/add/' → 'add'；'#/add?kind=income' → 'add'（查询串不参与路由，由 render 单独处理）；
// ''、'#'、'#/' → 'home'；其他形式 → null
function parseHash(hash) {
  const path = String(hash || '').split('?')[0];
  const match = /^#\/([A-Za-z0-9_-]*)\/?$/.exec(path);
  return match ? match[1] || 'home' : null;
}

// '#/add?kind=income' → { kind: 'income' }；没有查询串或不认识时 → null
function parseHashQuery(hash) {
  const query = String(hash || '').split('?')[1];
  if (!query) return null;
  try {
    const kind = new URLSearchParams(query).get('kind');
    return kind === 'expense' || kind === 'income' || kind === 'transfer' ? { kind } : null;
  } catch {
    return null;
  }
}

function systemPrefersDark() {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

async function boot() {
  const doc = document;
  // 存储适配（T-230）：createAppStorage() 按环境选好后端（native / async / local），并把加载好的数据以 localStorage 门面形式返回；
  // 它是异步的（原生桥与 ?storage=async 需要等数据加载完），所以 boot 改为 async，其余启动流程保持不变。
  // 极端情况下（后端都不可用）退回纯内存 store，界面仍可用。
  let storage = null;
  let store;
  try {
    storage = await createAppStorage();
    store = createStore(storage);
  } catch {
    store = createStore();
  }
  const view = doc.getElementById('view');
  const tabbar = doc.querySelector('[data-testid="tabbar"]');
  const themeMeta = doc.querySelector('meta[name="theme-color"]');
  let current = null; // { name, unmount }：当前已挂载的视图
  let renderedHash = null; // 最近一次已经渲染出来的路由 hash；hashchange 发现 hash 与它相同就不再重复渲染（见底栏的 click 监听）

  // 主题：light / dark 写入 <html data-theme>，auto 时删除该属性交给 CSS 媒体查询；同时更新 theme-color meta
  function applyTheme() {
    const theme = store.getSettings().theme;
    const root = doc.documentElement;
    if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
    else delete root.dataset.theme;
    const effective = theme === 'light' || theme === 'dark' ? theme : systemPrefersDark() ? 'dark' : 'light';
    if (themeMeta) themeMeta.setAttribute('content', THEME_COLORS[effective]);
  }

  // 给当前 Tab 加 active 类与 aria-current="page"（首页 Tab 的 href 是 '#/'）
  function updateTabs(name) {
    if (!tabbar) return;
    for (const tab of tabbar.querySelectorAll('.tab')) {
      const active = name !== null && tab.getAttribute('href') === tabHref(name);
      tab.classList.toggle('active', active);
      if (active) tab.setAttribute('aria-current', 'page');
      else tab.removeAttribute('aria-current');
    }
  }

  // 给每个 Tab 的文字标签前插入图标（icon() 输出的 SVG 包在 .tab-icon 胶囊里）；重复调用不会重复插入
  function decorateTabs() {
    if (!tabbar) return;
    for (const tab of tabbar.querySelectorAll('.tab')) {
      if (tab.querySelector('.tab-icon')) continue;
      const routeName = parseHash(tab.getAttribute('href'));
      const label = tab.querySelector('.tab-label');
      const wrap = doc.createElement('span');
      wrap.className = 'tab-icon';
      wrap.innerHTML = icon(Object.hasOwn(TAB_ICONS, routeName) ? TAB_ICONS[routeName] : 'category', { className: 'tab-svg' });
      tab.insertBefore(wrap, label);
    }
  }

  // 底栏切换页面：点击当下就渲染目标路由，页面切换没有一帧空白（hashchange 要到下一帧才派发）。
  // 链接的默认行为照常进行（改写地址栏、新增历史记录）；随后的 hashchange 看到 renderedHash 已经是这个 hash，直接跳过。
  // 锁定中、或正在回退残留的对话框历史条目（pendingNav）时不抢跑，交给 hashchange 走原有流程。
  if (tabbar) {
    tabbar.addEventListener('click', (event) => {
      if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      const link = event.target instanceof Element ? event.target.closest('a[href]') : null;
      if (!link || !tabbar.contains(link)) return;
      const hash = link.getAttribute('href');
      if (typeof hash !== 'string' || hash === location.hash || lockScreenEl || pendingNav !== null) return;
      render(hash);
    });
  }

  // 路由切换后重播视图进入动画：#view 常驻且自带 .view 类，先移除再加回（中间强制回流）才会重新触发 keyframes
  function playViewIn() {
    if (!view) return;
    view.classList.remove('view');
    void view.offsetWidth;
    view.classList.add('view');
  }

  // 过渡桥接：list.js / stats.js（不在本卡可改范围）仍把分类数据的 emoji 字段直接渲染成文本。
  // 这里把 #view 里出现的 emoji 图标位换成 SVG（内置分类按 emoji 反查图标名，其余用 other），
  // 并去掉 <option> 文本里的 emoji 前缀。后续卡片重写这两个视图后本函数自动变为空操作。
  const EMOJI_RE = /\p{Extended_Pictographic}/u;
  const RGB_RE = /^rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)/i;
  function upgradeLegacyIcons() {
    if (!view) return;
    const byEmoji = new Map();
    for (const category of store.getCategories()) {
      if (category.icon && EMOJI_RE.test(category.icon)) byEmoji.set(category.icon.trim(), category.id);
    }
    for (const el of view.querySelectorAll('.category-icon')) {
      if (el.querySelector('svg')) continue;
      const text = el.textContent.trim();
      if (!text || !EMOJI_RE.test(text)) continue;
      // 底色是分类色的淡色（#rrggbbaa 或 rgba()），描边用分类色本身
      const bg = el.style.background || '';
      const hex = /^#([0-9a-f]{6})/i.exec(bg);
      const rgb = RGB_RE.exec(bg);
      const color = hex
        ? `#${hex[1]}`
        : rgb
          ? '#' + [rgb[1], rgb[2], rgb[3]].map((n) => Number(n).toString(16).padStart(2, '0')).join('')
          : '#868e96';
      el.style.color = color;
      el.innerHTML = icon(byEmoji.has(text) ? byEmoji.get(text) : 'other');
    }
    for (const option of view.querySelectorAll('select option')) {
      if (option.textContent && EMOJI_RE.test(option.textContent)) option.textContent = option.textContent.replace(EMOJI_RE, '').trim();
    }
  }

  // 列表/统计页会在视图内部自行重渲染（筛选、store 变更），所以用 MutationObserver 持续兜底
  function observeLegacyIcons() {
    if (!view || typeof MutationObserver !== 'function') return;
    new MutationObserver(() => upgradeLegacyIcons()).observe(view, { childList: true, subtree: true });
  }

  function unmountCurrent() {
    if (current && typeof current.unmount === 'function') {
      try {
        current.unmount();
      } catch (error) {
        console.error(error);
      }
    }
    current = null;
  }

  function notFoundPage() {
    return ui.h(
      'section',
      { class: 'page', 'data-testid': 'not-found' },
      ui.h('header', { class: 'header' }, ui.h('h1', { class: 'header-title' }, '轻记')),
      ui.h(
        'div',
        { class: 'card empty' },
        ui.h('p', null, '页面不存在'),
        ui.h('a', { class: 'btn btn-primary', href: DEFAULT_HASH }, '回到首页'),
      ),
    );
  }

  function errorPage() {
    return ui.h('section', { class: 'page' }, ui.h('div', { class: 'card empty' }, ui.h('p', { class: 'muted' }, '页面加载出错，请刷新重试')));
  }

  // 路由切换时若还有打开的对话框，先回退掉它占用的历史条目再继续：见下方 popstate 监听
  let pendingNav = null; // 等待回退完成后要继续前往的 hash；非 null 表示正在回退，render 暂不执行

  // 渲染某个 hash 对应的视图（默认是地址栏里当前的 hash；底栏点击时会提前传入目标 hash）
  function render(hash = location.hash) {
    if (pendingNav !== null) return; // 正在回退残留的模态框条目，由 popstate 监听恢复导航
    if (lockScreenEl) return; // 锁定中：不渲染业务视图；解锁时由 unlock() 重新调用
    if (typeof hash !== 'string') hash = location.hash; // 被当作事件监听器调用时收到的会是事件对象
    // 空 hash、'#'：用 replace 进入默认页（不新增历史记录）；'#/' 本身就是首页，直接渲染
    if (hash === '' || hash === '#') {
      location.replace(DEFAULT_HASH);
      return;
    }
    const name = parseHash(hash);
    const route = name && Object.hasOwn(ROUTES, name) ? ROUTES[name] : null;
    const routeName = route ? name : null;
    renderedHash = hash; // 从这里开始这个 hash 就算渲染过了（包括「页面不存在」「加载出错」两种结果）
    // 首页快捷按钮带来的 ?kind=：记一笔页挂载后点对应的类型按钮，再把参数从地址栏去掉
    const addKind = routeName === 'add' ? parseHashQuery(hash) : null;
    const routeChanged = !current || current.name !== routeName;
    if (routeChanged) {
      // 对话框打开时切换了路由：每层对话框都占用一条历史记录（openModal 的 pushState），
      // 只删 DOM 会留下残留条目，用户需要多按几次返回才能离开当前页。
      // 历史栈形如 [页面, 对话框×n, 目标路由]：这里回退 n+1 步站到对话框下面的页面上，
      // 再由 popstate 监听用 location.hash 跳往目标路由（同时截断残留的 n 条前向条目）。
      const staleEntries = ui.closeAllModals();
      if (staleEntries > 0) {
        pendingNav = hash;
        history.go(-(staleEntries + 1));
        return;
      }
      window.scrollTo(0, 0);
    }
    unmountCurrent();
    updateTabs(routeName);
    doc.title = route ? `轻记 · ${route.title}` : '轻记';
    // 旧视图已卸载，新视图挂载后开始进入动画（同一路由内的刷新不重播）
    if (routeChanged) playViewIn();
    if (!route) {
      // 未知路由：显示提示，不改变 hash、不报错
      ui.mountView(view, notFoundPage());
      return;
    }
    let result = null;
    try {
      result = route.view.mount(view, ctx);
    } catch (error) {
      console.error(error);
      ui.mountView(view, errorPage());
      return;
    }
    current = { name, unmount: result && typeof result.unmount === 'function' ? () => result.unmount() : null };
    // 桌面快捷方式进入：记一笔页挂载后切到指定的收支类型（kind-* 按钮的 click 处理是同步的），参数只生效一次
    if (pendingShortcut && routeName === 'add') {
      const kindButton = view.querySelector(`[data-testid="kind-${pendingShortcut}"]`);
      pendingShortcut = null;
      if (kindButton) kindButton.click();
    }
    if (addKind) {
      const kindButton = view.querySelector(`[data-testid="kind-${addKind.kind}"]`);
      if (kindButton) kindButton.click();
      // 参数只用一次：去掉 ?kind= 后地址栏里只剩 #/add（保留 history.state，不影响对话框占用的历史条目）
      history.replaceState(history.state, '', `${location.pathname}${location.search}#/add`);
    }
    upgradeLegacyIcons();
  }

  // 后续所有页面共享的上下文
  const ctx = {
    store,
    ui,
    navigate(hash) {
      const target = typeof hash === 'string' && hash.startsWith('#') ? hash : `#/${hash}`;
      if (location.hash === target) render();
      else location.hash = target;
    },
    refresh: render,
    toast: (message) => ui.toast(message),
    confirm: (opts) => ui.confirmDialog(opts),
    categories: () => store.getCategories(),
    settings: () => store.getSettings(),
  };

  // ---------- 应用锁（T-228）----------
  let lockScreenEl = null; // 锁屏节点；非 null 表示处于锁定状态
  let lockErrorEl = null; // 锁屏上的错误提示
  let lockDotsWrap = null; // 输入指示点的容器
  let enteredPin = ''; // 锁屏上已经输入的 PIN
  let verifyingPin = false; // 正在校验（校验是异步的，期间忽略按键）
  let unlockedAt = -Infinity; // 最近一次解锁的时间戳
  let pendingShortcut = null; // 桌面快捷方式指定的类型（expense / income），记一笔页挂载后消费
  // 忘记 PIN（T-243）：叠加在锁屏之上的恢复面板与二次确认（逻辑见下方「忘记 PIN」段）
  let lockForgotLayerEl = null; // 全屏遮罩层；非 null 表示恢复面板正开着
  let lockForgotPanelEl = null; // 第一步：恢复说明 + 「取消」/「清除数据并解锁」
  let lockForgotConfirmEl = null; // 第二步：清除确认（打开时临时 append 到遮罩层，取消即从 DOM 移除）
  let resettingAll = false; // 正在执行清除（防止重复点击）

  // 从 ?shortcut=expense|income 读出快捷方式；读到就把参数从地址栏去掉（刷新、分享链接时不再带着它）
  function readShortcut() {
    try {
      const value = new URLSearchParams(location.search).get('shortcut');
      if (value !== 'expense' && value !== 'income') return null;
      history.replaceState(history.state, '', `${location.pathname}${location.hash}`);
      return value;
    } catch {
      return null;
    }
  }

  // 锁定时让 body 下除锁屏以外的内容不可交互、不可聚焦（读屏也读不到业务数据）
  function setAppInert(flag) {
    for (const child of doc.body.children) {
      if (child === lockScreenEl) continue;
      if (flag) child.setAttribute('inert', '');
      else child.removeAttribute('inert');
    }
  }

  function renderLockDots() {
    if (!lockDotsWrap) return;
    lockDotsWrap.querySelectorAll('.lock-dot').forEach((dot, index) => dot.classList.toggle('is-filled', index < enteredPin.length));
  }

  function showLockError(message) {
    if (!lockErrorEl) return;
    lockErrorEl.textContent = message;
    lockErrorEl.hidden = false;
    if (lockDotsWrap) {
      // 重新触发抖动动画：先去掉类并强制回流，再加回来
      lockDotsWrap.classList.remove('is-shaking');
      void lockDotsWrap.offsetWidth;
      lockDotsWrap.classList.add('is-shaking');
    }
  }

  // 输满一位数：点亮指示点；输满 PIN 位数时自动校验
  function pressLockDigit(digit) {
    const lock = store.getLock();
    if (!lock || verifyingPin || enteredPin.length >= lock.length) return;
    enteredPin += digit;
    if (lockErrorEl) lockErrorEl.hidden = true; // 重新输入时收起上一次的错误
    renderLockDots();
    if (enteredPin.length === lock.length) verifyEnteredPin();
  }

  function pressLockDelete() {
    if (!enteredPin || verifyingPin) return;
    enteredPin = enteredPin.slice(0, -1);
    renderLockDots();
  }

  async function verifyEnteredPin() {
    const lock = store.getLock();
    if (!lock) return;
    verifyingPin = true;
    let ok = false;
    try {
      ok = await store.verifyPin(enteredPin);
    } catch (error) {
      console.error(error);
    }
    verifyingPin = false;
    if (!lockScreenEl) return; // 校验期间锁已经被解除
    if (ok) {
      unlock();
      return;
    }
    enteredPin = '';
    renderLockDots();
    showLockError('PIN 错误');
  }

  function buildLockScreen(lock) {
    const digitButton = (digit) =>
      ui.h('button', { type: 'button', class: 'lock-key', 'data-testid': `lock-digit-${digit}`, onclick: () => pressLockDigit(digit) }, String(digit));
    lockErrorEl = ui.h('p', { class: 'lock-error', 'data-testid': 'lock-error', role: 'alert', hidden: true });
    lockDotsWrap = ui.h(
      'div',
      { class: 'lock-dots', 'aria-hidden': 'true' },
      Array.from({ length: lock.length }, () => ui.h('span', { class: 'lock-dot' })),
    );
    const keypad = ui.h(
      'div',
      { class: 'lock-keypad', role: 'group', 'aria-label': '输入 PIN' },
      [1, 2, 3, 4, 5, 6, 7, 8, 9].map(digitButton),
      ui.h('span', { class: 'lock-key-spacer', 'aria-hidden': 'true' }),
      digitButton(0),
      ui.h(
        'button',
        { type: 'button', class: 'lock-key lock-key-icon', 'data-testid': 'lock-delete', 'aria-label': '删除一位', onclick: pressLockDelete },
        iconEl('backspace', { size: 24 }),
      ),
    );
    return ui.h(
      'section',
      { class: 'lock-screen', 'data-testid': 'lock-screen', 'aria-label': '应用锁' },
      ui.h('img', { class: 'lock-logo', src: 'icons/icon-192.png', alt: '', width: 64, height: 64 }),
      ui.h('h1', { class: 'lock-title' }, '轻记已锁定'),
      ui.h('p', { class: 'lock-hint' }, `请输入 ${lock.length} 位 PIN 码`),
      lockDotsWrap,
      lockErrorEl,
      keypad,
      ui.h(
        'button',
        { type: 'button', class: 'lock-forgot', 'data-testid': 'lock-forgot', 'aria-haspopup': 'dialog', onclick: openLockForgotPanel },
        '忘记 PIN？',
      ),
    );
  }

  // 上锁：卸载业务视图、关掉残留的对话框，显示锁屏。kind：'launch' = 冷启动时的第一道锁，'relock' = 回到前台时重新上锁
  let lockKind = null;
  function lock(kind = 'relock') {
    if (lockScreenEl || !store.getLock()) return;
    lockKind = kind;
    unmountCurrent();
    ui.clear(view);
    updateTabs(null);
    // 对话框每层占一条历史记录：关掉后回退相应层数，让返回键的行为保持正常
    const staleEntries = ui.closeAllModals();
    if (staleEntries > 0) history.go(-staleEntries);
    pendingNav = null;
    enteredPin = '';
    verifyingPin = false;
    lockScreenEl = buildLockScreen(store.getLock());
    doc.body.appendChild(lockScreenEl);
    setAppInert(true);
    doc.documentElement.classList.add('has-lock');
    doc.title = '轻记';
  }

  // 解锁：移除锁屏，重新渲染。冷启动解锁后进入首页（先看到本月概览与最近的记录；tests/t228.mjs 要求解锁后即可看到记录行，
  // 首页的「最近记录」同样是 record-row）；从桌面快捷方式进入时仍是记一笔页；
  // 回到前台时重新上锁的解锁留在原来的页面
  // targetHash：优先生效的目标路由（「忘记 PIN → 清除数据并解锁」固定落到首页空态 '#/'）
  function unlock({ targetHash = null } = {}) {
    if (lockForgotLayerEl) closeLockForgotPanel({ restoreFocus: false });
    if (lockScreenEl) {
      lockScreenEl.remove();
      lockScreenEl = null;
    }
    const kind = lockKind;
    lockKind = null;
    lockErrorEl = null;
    lockDotsWrap = null;
    enteredPin = '';
    setAppInert(false);
    doc.documentElement.classList.remove('has-lock');
    unlockedAt = Date.now();
    const target = targetHash ?? (kind === 'launch' ? (pendingShortcut ? '#/add' : DEFAULT_HASH) : null);
    if (target && location.hash !== target) {
      location.replace(target); // 同文档跳转：替换当前历史条目（解锁后按返回键 = 离开应用），hashchange 监听会调用 render()
      return;
    }
    render();
  }

  // ---------- 忘记 PIN：恢复面板与清除重置（T-243）----------
  // 锁屏（z-index 300）压在通用对话框（z-index 100）之上，且锁屏期间 body 下其余节点都被设为 inert，
  // 因此恢复面板不复用 ui.openModal：这里在 body 下自建一层全屏遮罩（z-index 320）与面板，叠在锁屏之上。
  // 两个面板都带 role="alertdialog" / aria-modal="true"；打开时锁屏设为 inert、焦点立即进入面板，
  // Tab / Shift+Tab 在面板内循环，Esc / 点遮罩关闭当前一层（确认层先关回恢复面板）。

  // 面板内可聚焦且可见的控件（供焦点循环使用；确认层打开时恢复面板是 hidden，不会混进来）
  function lockFocusable(root) {
    if (!root) return [];
    const selector = 'button:not([disabled]), a[href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
    return Array.from(root.querySelectorAll(selector)).filter((el) => {
      if (!el.getClientRects().length) return false;
      const style = window.getComputedStyle(el);
      return style.visibility !== 'hidden' && style.display !== 'none';
    });
  }

  function onLockForgotKeydown(event) {
    if (!lockForgotLayerEl) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      if (lockForgotConfirmEl) closeLockForgotConfirm();
      else closeLockForgotPanel();
      return;
    }
    if (event.key !== 'Tab') return;
    const dialog = lockForgotConfirmEl || lockForgotPanelEl;
    const items = lockFocusable(dialog);
    if (!items.length) {
      event.preventDefault();
      return;
    }
    const index = items.indexOf(doc.activeElement);
    if (event.shiftKey) {
      if (index <= 0) {
        event.preventDefault();
        items[items.length - 1].focus();
      }
    } else if (index === -1 || index === items.length - 1) {
      event.preventDefault();
      items[0].focus();
    }
  }

  // 打开恢复面板（第一步）：说明 PIN 无法找回、只能清除本机数据，以及清除前如何导出 / 导入备份
  function openLockForgotPanel() {
    if (!lockScreenEl || lockForgotLayerEl) return;
    const titleId = 'qingji-lock-forgot-title';
    const descId = 'qingji-lock-forgot-desc';
    const panel = ui.h(
      'div',
      {
        class: 'lock-recovery-panel',
        role: 'alertdialog',
        'aria-modal': 'true',
        'aria-labelledby': titleId,
        'aria-describedby': descId,
        'data-testid': 'lock-forgot-panel',
        tabindex: '-1',
      },
      ui.h('h2', { class: 'lock-recovery-title', id: titleId }, '忘记 PIN 码？'),
      ui.h('p', { class: 'lock-recovery-text', id: descId }, 'PIN 码只以加盐哈希的形式保存在本机，无法找回。'),
      ui.h('p', { class: 'lock-recovery-text' }, '如果忘记了 PIN，只能清除本机全部数据并重置应用锁；清除后数据无法恢复。'),
      ui.h(
        'p',
        { class: 'lock-recovery-tip' },
        '清除前建议先导出备份：如果还能进入应用，请在「设置 → 数据」里使用「导出备份」保存 JSON 备份；之后可在其他设备上导入备份恢复数据。',
      ),
      ui.h(
        'div',
        { class: 'lock-recovery-actions' },
        ui.h('button', { type: 'button', class: 'btn btn-ghost', 'data-testid': 'lock-forgot-cancel', onclick: () => closeLockForgotPanel() }, '取消'),
        ui.h('button', { type: 'button', class: 'btn btn-danger', 'data-testid': 'lock-forgot-reset', onclick: openLockForgotConfirm }, '清除数据并解锁'),
      ),
    );
    const layer = ui.h(
      'div',
      {
        class: 'lock-recovery-layer',
        'data-testid': 'lock-recovery-layer',
        onclick: (event) => {
          if (event.target !== layer) return; // 只处理点遮罩本身；点面板内部不关闭
          if (lockForgotConfirmEl) closeLockForgotConfirm();
          else closeLockForgotPanel();
        },
      },
      panel,
    );
    lockForgotLayerEl = layer;
    lockForgotPanelEl = panel;
    lockForgotConfirmEl = null;
    doc.body.appendChild(layer);
    lockScreenEl.setAttribute('inert', ''); // 面板打开期间锁屏不可交互、不可聚焦
    doc.addEventListener('keydown', onLockForgotKeydown);
    // 同步聚焦：tests/t243.mjs 在点击后立刻检查 activeElement 在面板内
    panel.focus({ preventScroll: true });
  }

  // 打开二次确认（第二步）：恢复面板收起，确认面板挂到遮罩层里；取消时确认节点从 DOM 移除（面板重新显示）
  function openLockForgotConfirm() {
    if (!lockForgotLayerEl || !lockForgotPanelEl || lockForgotConfirmEl) return;
    const titleId = 'qingji-lock-confirm-title';
    const descId = 'qingji-lock-confirm-desc';
    const confirm = ui.h(
      'div',
      {
        class: 'lock-recovery-panel lock-recovery-confirm',
        role: 'alertdialog',
        'aria-modal': 'true',
        'aria-labelledby': titleId,
        'aria-describedby': descId,
        'data-testid': 'lock-forgot-confirm',
        tabindex: '-1',
      },
      ui.h('h2', { class: 'lock-recovery-title', id: titleId }, '确认清除本机全部数据？'),
      ui.h(
        'p',
        { class: 'lock-recovery-text', id: descId },
        '清除后，本机上的所有账目、分类、预算、账本、模板、周期规则和设置都会被永久删除，无法恢复；应用锁也会一并移除。',
      ),
      ui.h('p', { class: 'lock-recovery-tip' }, '此操作不可撤销。如果还需要这些数据，请先取消并导出备份；之后可在其他设备上导入备份恢复数据。'),
      ui.h(
        'div',
        { class: 'lock-recovery-actions' },
        ui.h('button', { type: 'button', class: 'btn btn-ghost', 'data-testid': 'lock-forgot-confirm-cancel', onclick: () => closeLockForgotConfirm() }, '取消'),
        ui.h('button', { type: 'button', class: 'btn btn-danger', 'data-testid': 'lock-forgot-confirm-ok', onclick: confirmLockForgotReset }, '确认清除'),
      ),
    );
    lockForgotConfirmEl = confirm;
    lockForgotPanelEl.hidden = true;
    lockForgotLayerEl.appendChild(confirm);
    confirm.focus({ preventScroll: true });
  }

  // 关闭二次确认：移除确认节点、恢复面板重新显示，焦点回到「清除数据并解锁」（键盘用户不会误触确认）
  function closeLockForgotConfirm({ restoreFocus = true } = {}) {
    if (!lockForgotConfirmEl) return;
    lockForgotConfirmEl.remove();
    lockForgotConfirmEl = null;
    if (lockForgotPanelEl) {
      lockForgotPanelEl.hidden = false;
      if (restoreFocus) {
        const resetButton = lockForgotPanelEl.querySelector('[data-testid="lock-forgot-reset"]');
        (resetButton || lockForgotPanelEl).focus({ preventScroll: true });
      }
    }
  }

  // 关闭恢复面板（取消 / Esc / 点遮罩）：整层从 DOM 移除，解除锁屏的 inert 并把焦点还给「忘记 PIN？」按钮
  function closeLockForgotPanel({ restoreFocus = true } = {}) {
    if (lockForgotLayerEl) {
      lockForgotLayerEl.remove();
      lockForgotLayerEl = null;
    }
    lockForgotPanelEl = null;
    lockForgotConfirmEl = null;
    doc.removeEventListener('keydown', onLockForgotKeydown);
    if (lockScreenEl) {
      lockScreenEl.removeAttribute('inert');
      if (restoreFocus) {
        const forgot = lockScreenEl.querySelector('[data-testid="lock-forgot"]');
        if (forgot) forgot.focus({ preventScroll: true });
      }
    }
  }

  // 确认清除：复用 store.clearAll()（清空全部数据、分类、账户、预算、设置、模板、规则、回收站、账本，并删掉 settings.lock），
  // 再等一次 flushStorage()——原生桥 / 异步后端的落盘是防抖异步写，必须落盘后再解锁，刷新后才不会再要求 PIN。
  // 成功后移除面板与锁屏，强制落到首页空态（#/）；失败则保持锁屏不动。
  async function confirmLockForgotReset() {
    if (resettingAll) return;
    resettingAll = true;
    try {
      store.clearAll();
      await flushStorage();
    } catch (error) {
      console.error(error);
      resettingAll = false;
      return;
    }
    resettingAll = false;
    pendingShortcut = null; // 清除后总是进入首页空态，不因桌面快捷方式跳到记一笔页
    closeLockForgotPanel({ restoreFocus: false });
    unlock({ targetHash: DEFAULT_HASH });
  }

  // 回到前台：有锁、且距上次解锁已超过 RELOCK_DELAY_MS → 重新上锁（刚解锁就切出去再回来不用再输一遍）
  function lockWhenVisible() {
    if (typeof doc.visibilityState === 'string' && doc.visibilityState !== 'visible') return;
    if (store.getLock() && !lockScreenEl && Date.now() - unlockedAt >= RELOCK_DELAY_MS) lock();
  }
  doc.addEventListener('visibilitychange', lockWhenVisible);

  // 每日提醒：已开启就恢复排期（任何失败都不影响启动）
  function scheduleReminders() {
    try {
      const reminder = store.getReminder();
      const now = new Date();
      const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
      // T-255：原生壳启动时把完整设置交给 reminders，恢复每日记账提醒与每日预算提示的本地排期；
      // 浏览器里这两个调用不加载原生模块（syncNativeDailyNotifications 直接返回 'unsupported'）。
      rememberNativeNotificationState({
        reminder,
        tipSettings: store.getTipSettings(),
        budgetCents: store.getBudget(month) || 0,
      });
      if (reminder.enabled) scheduleDailyReminder(reminder.time);
      else syncNativeDailyNotifications({ requestPermission: false }).catch(() => {});
    } catch (error) {
      console.error(error);
    }
  }
  // 周期记账：把到期的规则补记成普通记录（幂等：同一天多次调用只在第一次生成，见 store.applyDueRules）。
  // 补记失败（理论上只在存储环境异常时发生）不应阻止应用启动，记入控制台即可
  function applyDueRules() {
    try {
      const created = store.applyDueRules();
      if (created > 0) ui.toast(`周期记账：已补记 ${created} 笔`);
      return created;
    } catch (error) {
      console.error(error);
      return 0;
    }
  }

  // 启动：store 建好之后、渲染视图之前先补记一次
  applyDueRules();
  // 回到前台（切换标签页 / 从其他应用返回 / PWA 从后台恢复）时再补记一次：跨天后不用重新打开应用也能把到期的账补上。
  // visibilitychange 在页面重新可见时触发；pageshow 兜底它不触发的情形（如从往返缓存恢复）。页面不可见时不处理
  function applyDueRulesWhenVisible() {
    if (typeof doc.visibilityState === 'string' && doc.visibilityState !== 'visible') return;
    applyDueRules();
  }
  doc.addEventListener('visibilitychange', applyDueRulesWhenVisible);
  window.addEventListener('pageshow', applyDueRulesWhenVisible);

  // 存储落盘（T-230）：页面被隐藏或卸载时立即 flush，把防抖窗口内尚未落盘的最后一次修改写下去（异步后端/原生桥尤其需要）。
  // 可见期间的连续修改由 storage 门面按 ≤30ms 防抖合并落盘；这里只负责「离开页面」这一时机。
  // 返回的 Promise 永不 reject，交给原生返回键在退出应用前等待（T-231）。
  function flushStorage() {
    if (!storage || typeof storage.flush !== 'function') return Promise.resolve();
    try {
      return storage.flush();
    } catch {
      // 同步异常也不应影响页面生命周期
      return Promise.resolve();
    }
  }

  // 安卓返回键（T-231）：原生壳里交给 native/back-button.js 处理（有弹层关弹层 → 非首页回退 → 首页退出应用）。
  // 只在真正的 Android WebView 里动态加载：Capacitor 判定为原生平台，且原生壳注入了 window.androidBridge。
  // 浏览器与测试环境（包括用假的 window.Capacitor 模拟原生存储的 t230）不会请求 js/back-button.js，也不影响主 bundle。
  function installNativeBackButton() {
    const cap = window.Capacitor;
    if (cap?.isNativePlatform?.() !== true || !window.androidBridge) return;
    import('./back-button.js')
      .then((mod) => {
        if (mod && typeof mod.installBackButton === 'function') return mod.installBackButton({ beforeExit: flushStorage });
        return undefined;
      })
      .catch((error) => console.error('返回键初始化失败', error));
  }
  doc.addEventListener('visibilitychange', () => {
    if (doc.visibilityState === 'hidden') flushStorage();
  });
  window.addEventListener('pagehide', flushStorage);
  window.addEventListener('beforeunload', flushStorage);

  applyTheme();
  store.subscribe(applyTheme);
  decorateTabs();
  observeLegacyIcons();
  try {
    const media = window.matchMedia('(prefers-color-scheme: dark)');
    if (typeof media.addEventListener === 'function') {
      media.addEventListener('change', () => {
        if (store.getSettings().theme === 'auto') applyTheme();
      });
    }
  } catch {
    /* 不支持 matchMedia 时忽略 */
  }

  // 底栏点击时已提前渲染过目标路由的话（renderedHash === 当前 hash），这次 hashchange 不再重复挂载
  window.addEventListener('hashchange', () => {
    if (location.hash === renderedHash) return;
    render();
  });
  // 残留的模态框历史条目已回退完毕：现在站在对话框下面的那条记录上，继续跳往用户要去的路由。
  // location.hash 赋值会截断历史栈里的残留条目，得到「原页面 → 目标页面」的干净历史。
  window.addEventListener('popstate', () => {
    if (pendingNav === null) return;
    const target = pendingNav;
    pendingNav = null;
    if (location.hash === target) render();
    else location.hash = target;
  });
  // 桌面快捷方式：参数只用一次，读完就从地址栏去掉
  pendingShortcut = readShortcut();
  // 有锁 → 先锁屏（锁定期间 render 直接返回，解锁后再渲染）
  if (store.getLock()) lock('launch');
  // 桌面快捷方式进入：地址栏没有指定其他页面（空 hash 或首页）时直接落到记一笔页，而不是首页
  //（有锁时由 unlock() 在解锁后跳转；同文档跳转不新增历史记录）
  if (pendingShortcut && !lockScreenEl && (location.hash === '' || location.hash === '#' || location.hash === DEFAULT_HASH)) {
    location.replace('#/add');
  }
  // 安卓返回键（T-231）：只在原生壳里动态加载 native/back-button.js；加载失败只记日志，不影响页面启动
  installNativeBackButton();
  scheduleReminders();
  render();
}

// 模块脚本在 body 末尾以 type="module" 加载，此时 DOM 已解析完成；不在模块顶层访问 document
if (typeof document !== 'undefined') {
  // boot 是 async（T-230）：启动期的异常（理论上不会发生）记录到控制台，避免变成未处理的 Promise 拒绝
  const start = () => {
    boot().catch((error) => console.error(error));
  };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start, { once: true });
  else start();
}
