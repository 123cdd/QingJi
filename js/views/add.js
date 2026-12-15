// js/views/add.js — 记一笔页（T-204 占位版本，T-205 会重写）
// 契约：导出 mount(container, ctx)，可返回 { unmount() }
import { h, mountView } from '../ui.js';

export function mount(container) {
  mountView(
    container,
    h(
      'section',
      { class: 'page', 'data-testid': 'add-view' },
      h('header', { class: 'header' }, h('h1', { class: 'header-title' }, '记一笔')),
      h('div', { class: 'card' }, h('h2', { class: 'card-title' }, '记一笔'), h('p', { class: 'muted' }, '开发中')),
    ),
  );
}
