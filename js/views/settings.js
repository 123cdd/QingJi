// js/views/settings.js — 设置页（T-204 占位版本，T-208 会重写）
// 契约：导出 mount(container, ctx)，可返回 { unmount() }
import { h, mountView } from '../ui.js';

export function mount(container) {
  mountView(
    container,
    h(
      'section',
      { class: 'page', 'data-testid': 'settings-view' },
      h('header', { class: 'header' }, h('h1', { class: 'header-title' }, '设置')),
      h('div', { class: 'card' }, h('h2', { class: 'card-title' }, '设置'), h('p', { class: 'muted' }, '开发中')),
    ),
  );
}
