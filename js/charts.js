// js/charts.js — 图表库：SVG 环图 / 每日柱状图 / 分组柱状图（月度趋势）
// 全部是纯函数：模块顶层不访问 document / window（Node 可直接 import）。创建元素统一走 doc.createElementNS，
// doc 由调用方通过 { doc } 传入；省略时在“调用那一刻”取全局 document，两者都没有则抛中文 Error。
// 几何一律按 viewBox 坐标计算，实际显示尺寸交给 CSS（宽度自适应容器；柱状图横向拉伸、其余按比例缩放）。
// 约定：金额为整数分；所有 data-total 都写成整数字符串，便于测试读取与调试。
// 本模块不依赖 ui.js：特性名原样写入，viewBox / preserveAspectRatio 等驼峰名称不会被转成 kebab-case。

const SVG_NS = 'http://www.w3.org/2000/svg';
const TAU = Math.PI * 2;
// 分段没有颜色时的占位色（与 stats.js 中找不到分类时的占位色一致）
const FALLBACK_COLOR = '#999999';

// ---------- 内部小工具 ----------

function resolveDoc(doc) {
  if (doc && typeof doc.createElementNS === 'function') return doc;
  if (typeof document !== 'undefined' && document && typeof document.createElementNS === 'function') return document;
  throw new Error('创建图表需要 document：请传入 { doc }，或在浏览器中调用');
}

// 创建 SVG 元素；attrs 原样设置为特性（null / undefined / false 跳过，数字转为字符串）；children 为字符串或节点
function svgEl(doc, tag, attrs, children) {
  const el = doc.createElementNS(SVG_NS, tag);
  if (attrs) {
    for (const [key, value] of Object.entries(attrs)) {
      if (value === null || value === undefined || value === false) continue;
      el.setAttribute(key, value === true ? '' : String(value));
    }
  }
  if (children) {
    for (const child of Array.isArray(children) ? children : [children]) {
      if (child === null || child === undefined || child === false) continue;
      el.appendChild(typeof child === 'string' || typeof child === 'number' ? doc.createTextNode(String(child)) : child);
    }
  }
  return el;
}

// 保留两位小数，缩短 path / 坐标字符串
function round(value) {
  return Math.round(value * 100) / 100;
}

// 金额（分）→ 非负有限数；非法值按 0
function amount(value) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : 0;
}

// data-total 用的整数字符串
function centsString(value) {
  return String(Math.round(amount(value)));
}

function colorOf(segment) {
  return typeof segment.color === 'string' && segment.color ? segment.color : FALLBACK_COLOR;
}

// 极坐标 → 直角坐标；angle 为 0 时指向 12 点钟方向，顺时针为正（SVG 的 y 轴向下）
function polar(cx, cy, r, angle) {
  const a = angle - Math.PI / 2;
  return [cx + r * Math.cos(a), cy + r * Math.sin(a)];
}

// 环形扇区：外弧顺时针从 a0 到 a1，再沿内弧返回
function sectorPath(cx, cy, rOuter, rInner, a0, a1) {
  const [x0, y0] = polar(cx, cy, rOuter, a0);
  const [x1, y1] = polar(cx, cy, rOuter, a1);
  const [x2, y2] = polar(cx, cy, rInner, a1);
  const [x3, y3] = polar(cx, cy, rInner, a0);
  const large = a1 - a0 > Math.PI ? 1 : 0;
  const n = (v) => String(round(v));
  return `M${n(x0)} ${n(y0)} A${rOuter} ${rOuter} 0 ${large} 1 ${n(x1)} ${n(y1)} L${n(x2)} ${n(y2)} A${rInner} ${rInner} 0 ${large} 0 ${n(x3)} ${n(y3)} Z`;
}

// 整圈圆环（外圆 + 内圆，需配合 fill-rule="evenodd" 挖出中间的洞）
function ringPath(cx, cy, rOuter, rInner) {
  return `M${cx - rOuter} ${cy} a${rOuter} ${rOuter} 0 1 0 ${2 * rOuter} 0 a${rOuter} ${rOuter} 0 1 0 ${-2 * rOuter} 0 Z`
    + `M${cx - rInner} ${cy} a${rInner} ${rInner} 0 1 0 ${2 * rInner} 0 a${rInner} ${rInner} 0 1 0 ${-2 * rInner} 0 Z`;
}

// 正数校验：非法时取默认值
function positive(value, fallback) {
  const n = Number(value);
  return Number.isFinite(n) && n > 0 ? n : fallback;
}

// 月份标签："2026-12" → "12月"；格式不对时原样返回
function monthText(month) {
  const m = typeof month === 'string' ? /^\d{4}-(\d{2})$/.exec(month) : null;
  return m ? `${Number(m[1])}月` : String(month ?? '');
}

// ---------- 环图 ----------

/**
 * 分类占比环图。
 * @param {Array<{categoryId: string, color?: string, ratio?: number, total?: number}>} segments 分段；ratio 为占比（所有分段之和不必精确为 1，内部会归一化）
 * @param {{size?: number, thickness?: number, doc?: Document}} [options]
 *   size：viewBox 边长（默认 160）；thickness：环宽（默认 22）；doc：创建元素用的 document
 * @returns {SVGSVGElement} `<svg data-testid="donut" role="img">`：每个 ratio > 0 的分段一个 `<path data-cat data-total fill=分类颜色>`，
 *   相邻分段之间留 2 个单位的间隙（只有一个分段时为完整圆环）；没有分段时画一圈灰色底环（class="donut-track"）
 */
export function donutChart(segments, { size = 160, thickness = 22, doc } = {}) {
  const d = resolveDoc(doc);
  const side = positive(size, 160);
  const center = side / 2;
  const rOuter = center - 1;
  const rInner = rOuter - Math.min(positive(thickness, 22), rOuter - 1);
  const list = (Array.isArray(segments) ? segments : []).filter((s) => s && s.categoryId != null && amount(s.ratio) > 0);
  const svg = svgEl(d, 'svg', { class: 'chart chart-donut', 'data-testid': 'donut', viewBox: `0 0 ${side} ${side}`, role: 'img' });

  if (!list.length) {
    svg.appendChild(svgEl(d, 'path', { class: 'donut-track', d: ringPath(center, center, rOuter, rInner), 'fill-rule': 'evenodd' }));
    return svg;
  }

  // 只有一个分段：整圈，不留缺口
  if (list.length === 1) {
    const [only] = list;
    svg.appendChild(svgEl(d, 'path', { 'data-cat': only.categoryId, 'data-total': centsString(only.total), fill: colorOf(only), d: ringPath(center, center, rOuter, rInner), 'fill-rule': 'evenodd' }));
    return svg;
  }

  const ratioSum = list.reduce((sum, s) => sum + amount(s.ratio), 0);
  // 每端沿中线弧长让出 1 个单位，相邻分段之间共 2 个单位；分段太窄时缩小缺口，保证扇区不会被挤没
  const halfGap = 1 / ((rOuter + rInner) / 2);
  let start = 0;
  for (const segment of list) {
    const a0 = (start / ratioSum) * TAU;
    start += amount(segment.ratio);
    const a1 = (start / ratioSum) * TAU;
    const gap = Math.min(halfGap, (a1 - a0) / 4);
    svg.appendChild(
      svgEl(d, 'path', { 'data-cat': segment.categoryId, 'data-total': centsString(segment.total), fill: colorOf(segment), d: sectorPath(center, center, rOuter, rInner, a0 + gap, a1 - gap) }),
    );
  }
  return svg;
}

// ---------- 每日柱状图 ----------

/**
 * 每日柱状图（横向拉伸铺满容器：viewBox 固定、preserveAspectRatio="none"，由 CSS 设定 width: 100% 与固定高度）。
 * @param {Array<{day: number, total: number}>} values 每天一项，旧 → 新；total 为整数分
 * @param {{width?: number, height?: number, doc?: Document}} [options]
 *   width：viewBox 宽度（默认每项 10 个单位）；height：viewBox 高度（默认 120）；doc：创建元素用的 document
 * @returns {SVGSVGElement} `<svg data-testid="daily-bars" role="img">`：每天一个 `<rect class="chart-bar" data-day data-total>`，
 *   total 为 0 时高度为 0，否则高度按占最大值的比例计算（最小 2 个单位）；最后是一条基线 `<line class="chart-axis-line">`
 */
export function barChart(values, { width, height = 120, doc } = {}) {
  const d = resolveDoc(doc);
  const list = Array.isArray(values) ? values : [];
  const w = Math.max(1, positive(width, list.length * 10));
  const h = positive(height, 120);
  const svg = svgEl(d, 'svg', { class: 'chart chart-bars', 'data-testid': 'daily-bars', viewBox: `0 0 ${w} ${h}`, preserveAspectRatio: 'none', role: 'img' });
  const max = list.reduce((m, v) => Math.max(m, amount(v && v.total)), 0);
  const slot = list.length ? w / list.length : w;
  const barWidth = Math.max(1, slot - 2); // 相邻柱子之间留 2 个单位
  const plotHeight = h - 2; // 顶部留 2 个单位，最高的柱子不贴边
  list.forEach((value, index) => {
    const total = amount(value && value.total);
    const barHeight = total > 0 ? Math.max(2, (total / max) * plotHeight) : 0;
    svg.appendChild(
      svgEl(d, 'rect', {
        class: 'chart-bar',
        'data-day': value && value.day,
        'data-total': centsString(total),
        x: round(index * slot + 1),
        y: round(h - barHeight),
        width: round(barWidth),
        height: round(barHeight),
      }),
    );
  });
  svg.appendChild(svgEl(d, 'line', { class: 'chart-axis-line', x1: 0, x2: w, y1: h - 0.5, y2: h - 0.5, 'vector-effect': 'non-scaling-stroke' }));
  return svg;
}

// ---------- 分组柱状图（月度趋势） ----------

/**
 * 月度收支趋势：每月一组，支出 / 收入两根柱子并排，下方是月份标签。按比例缩放（宽度自适应容器）。
 * @param {Array<{month: string, expense: number, income: number}>} months 旧 → 新；month 为 'YYYY-MM'，金额为整数分
 * @param {{width?: number, height?: number, doc?: Document}} [options]
 *   width / height：viewBox 尺寸（默认 328×140，底部 24 个单位放月份标签）；doc：创建元素用的 document
 * @returns {SVGSVGElement} `<svg data-testid="trend" role="img">`：每月一个 `<g data-month>`，内含 `<rect class="expense" data-total>`、
 *   `<rect class="income" data-total>` 与 `<text class="chart-label">`（如“12月”）；金额为 0 时柱子高度为 0
 */
export function trendChart(months, { width = 328, height = 140, doc } = {}) {
  const d = resolveDoc(doc);
  const list = Array.isArray(months) ? months : [];
  const w = positive(width, 328);
  const h = positive(height, 140);
  const labelHeight = 24;
  const plotHeight = h - labelHeight - 2;
  const svg = svgEl(d, 'svg', { class: 'chart chart-trend', 'data-testid': 'trend', viewBox: `0 0 ${w} ${h}`, role: 'img' });
  svg.appendChild(svgEl(d, 'line', { class: 'chart-axis-line', x1: 0, x2: w, y1: round(plotHeight) + 0.5, y2: round(plotHeight) + 0.5 }));
  const max = list.reduce((m, v) => Math.max(m, amount(v && v.expense), amount(v && v.income)), 0);
  const slot = list.length ? w / list.length : w;
  const barWidth = Math.max(2, Math.min(14, (slot - 12) / 2)); // 每组两侧各留 4 个单位，两根柱子之间留 4 个单位
  list.forEach((value, index) => {
    const expense = amount(value && value.expense);
    const income = amount(value && value.income);
    const expenseHeight = expense > 0 ? Math.max(1.5, (expense / max) * plotHeight) : 0;
    const incomeHeight = income > 0 ? Math.max(1.5, (income / max) * plotHeight) : 0;
    const cx = index * slot + slot / 2;
    const group = svgEl(d, 'g', { 'data-month': value && value.month }, [
      svgEl(d, 'rect', { class: 'expense', 'data-total': centsString(expense), x: round(cx - 2 - barWidth), y: round(plotHeight - expenseHeight), width: round(barWidth), height: round(expenseHeight), rx: 2 }),
      svgEl(d, 'rect', { class: 'income', 'data-total': centsString(income), x: round(cx + 2), y: round(plotHeight - incomeHeight), width: round(barWidth), height: round(incomeHeight), rx: 2 }),
      svgEl(d, 'text', { class: 'chart-label', x: round(cx), y: h - 6, 'text-anchor': 'middle' }, monthText(value && value.month)),
    ]);
    svg.appendChild(group);
  });
  return svg;
}
