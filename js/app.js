// js/app.js — 应用入口
// 职责：创建全局唯一的 store；hash 路由（#/add #/list #/stats #/settings）；把 ctx 注入每个视图；按设置应用主题；
//      启动时与回到前台时补记到期的周期规则（store.applyDueRules，幂等）。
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
import * as ui from './ui.js';
import { icon } from './icons.js';
import * as addView from './views/add.js';
import * as listView from './views/list.js';
import * as statsView from './views/stats.js';
import * as settingsView from './views/settings.js';

const DEFAULT_HASH = '#/add';
// Tab 图标：路由名 → js/icons.js 的图标名
const TAB_ICONS = { add: 'add', list: 'list', stats: 'stats', settings: 'settings' };
const ROUTES = {
  add: { view: addView, title: '记一笔' },
  list: { view: listView, title: '明细' },
  stats: { view: statsView, title: '统计' },
  settings: { view: settingsView, title: '设置' },
};
// theme-color meta 的颜色：与 css/app.css 中的 --bg 保持一致
const THEME_COLORS = { light: '#f3f5f9', dark: '#0f1115' };

// '#/list' → 'list'；'#/add/' → 'add'；其他形式 → null
function parseHash(hash) {
  const match = /^#\/([A-Za-z0-9_-]*)\/?$/.exec(hash || '');
  return match ? match[1] : null;
}

function createAppStore() {
  try {
    return createStore(window.localStorage);
  } catch {
    // 禁用存储、隐私模式等环境下访问 localStorage 会抛错：退回纯内存 store
    return createStore();
  }
}

function systemPrefersDark() {
  try {
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  } catch {
    return false;
  }
}

function boot() {
  const doc = document;
  const store = createAppStore();
  const view = doc.getElementById('view');
  const tabbar = doc.querySelector('[data-testid="tabbar"]');
  const themeMeta = doc.querySelector('meta[name="theme-color"]');
  let current = null; // { name, unmount }：当前已挂载的视图

  // 主题：light / dark 写入 <html data-theme>，auto 时删除该属性交给 CSS 媒体查询；同时更新 theme-color meta
  function applyTheme() {
    const theme = store.getSettings().theme;
    const root = doc.documentElement;
    if (theme === 'light' || theme === 'dark') root.dataset.theme = theme;
    else delete root.dataset.theme;
    const effective = theme === 'light' || theme === 'dark' ? theme : systemPrefersDark() ? 'dark' : 'light';
    if (themeMeta) themeMeta.setAttribute('content', THEME_COLORS[effective]);
  }

  // 给当前 Tab 加 active 类与 aria-current="page"
  function updateTabs(name) {
    if (!tabbar) return;
    for (const tab of tabbar.querySelectorAll('.tab')) {
      const active = tab.getAttribute('href') === `#/${name}`;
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
        ui.h('a', { class: 'btn btn-primary', href: DEFAULT_HASH }, '回到记一笔'),
      ),
    );
  }

  function errorPage() {
    return ui.h('section', { class: 'page' }, ui.h('div', { class: 'card empty' }, ui.h('p', { class: 'muted' }, '页面加载出错，请刷新重试')));
  }

  // 路由切换时若还有打开的对话框，先回退掉它占用的历史条目再继续：见下方 popstate 监听
  let pendingNav = null; // 等待回退完成后要继续前往的 hash；非 null 表示正在回退，render 暂不执行

  // 渲染当前 hash 对应的视图
  function render() {
    if (pendingNav !== null) return; // 正在回退残留的模态框条目，由 popstate 监听恢复导航
    const hash = location.hash;
    // 空 hash、'#'、'#/'：用 replace 进入默认页（不新增历史记录）
    if (hash === '' || hash === '#' || hash === '#/') {
      location.replace(DEFAULT_HASH);
      return;
    }
    const name = parseHash(hash);
    const route = name && Object.hasOwn(ROUTES, name) ? ROUTES[name] : null;
    const routeName = route ? name : null;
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

  window.addEventListener('hashchange', render);
  // 残留的模态框历史条目已回退完毕：现在站在对话框下面的那条记录上，继续跳往用户要去的路由。
  // location.hash 赋值会截断历史栈里的残留条目，得到「原页面 → 目标页面」的干净历史。
  window.addEventListener('popstate', () => {
    if (pendingNav === null) return;
    const target = pendingNav;
    pendingNav = null;
    if (location.hash === target) render();
    else location.hash = target;
  });
  render();
}

// 模块脚本在 body 末尾以 type="module" 加载，此时 DOM 已解析完成；不在模块顶层访问 document
if (typeof document !== 'undefined') {
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', boot, { once: true });
  else boot();
}
