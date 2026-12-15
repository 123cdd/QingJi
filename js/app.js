// js/app.js — 应用入口
// 职责：创建全局唯一的 store；hash 路由（#/add #/list #/stats #/settings）；把 ctx 注入每个视图；按设置应用主题。
//
// 视图契约：每个视图模块导出 mount(container, ctx)，可返回 { unmount() }；切换路由前先调用上一个视图的 unmount()。
// ctx 字段：{ store, ui, navigate(hash), refresh(), toast(msg), confirm(opts), categories(), settings() }
//   - navigate(hash)：跳转到某个路由（会新增一条历史记录，返回键可回退）
//   - refresh()：重新挂载当前视图（页面修改数据后调用它刷新）
//   - categories() / settings()：store.getCategories() / store.getSettings() 的快捷方式
//   - confirm(opts)：ui.confirmDialog(opts) → Promise<boolean>
//   - ui：js/ui.js 的模块对象
import { createStore } from './store.js';
import * as ui from './ui.js';
import * as addView from './views/add.js';
import * as listView from './views/list.js';
import * as statsView from './views/stats.js';
import * as settingsView from './views/settings.js';

const DEFAULT_HASH = '#/add';
const ROUTES = {
  add: { view: addView, title: '记一笔' },
  list: { view: listView, title: '明细' },
  stats: { view: statsView, title: '统计' },
  settings: { view: settingsView, title: '设置' },
};
// theme-color meta 的颜色：与 css/app.css 中的 --bg 保持一致
const THEME_COLORS = { light: '#f6f7f9', dark: '#0f1115' };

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

  applyTheme();
  store.subscribe(applyTheme);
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
