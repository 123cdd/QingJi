// icons/fetch-iconfont.mjs — 从 iconfont.cn（阿里巴巴矢量图标库）抓取线性图标，生成 js/icons.js 的图形表与 icons/SOURCES.md
//
// 为什么用浏览器：直接请求 https://www.iconfont.cn/api/icon/search.json 会被反爬拦截（返回 HTML），
// 所以用 playwright-core 驱动系统 Chrome / Edge 打开搜索页，拦截页面自己发出的 search.json 响应（POST，关键词在请求体里）。
// 注意：连续请求几十次后会被阿里安全（alisec.taobao.com/deny.html，“亲，访问受限了”）按 IP 临时拒绝，
// 所以 search 默认串行、每次请求之间随机等待；遇到拒绝页会自动冷却后重试。
//
// 用法（在项目根目录运行；无新增依赖，只用已有的 playwright-core 与系统浏览器）：
//   node icons/fetch-iconfont.mjs search <关键词...> [--t linear] [--limit 8] [--cache <dir>] [--delay 5000] [--cooldown 90]
//       抓取关键词的候选（单色、图形数 ≤ 3、show_svg.length < 4000、纯填充），写入缓存并打印候选表（含估算线宽 sw）
//   node icons/fetch-iconfont.mjs sheet <关键词...> [--cache <dir>] [--out <png>]
//       把候选渲染成“候选对照表”PNG（每列一个关键词，每行一个候选），供人工看图挑选
//   node icons/fetch-iconfont.mjs build [--cache <dir>]
//       按本文件底部的 SELECTION 表（图标名 → { q, id }）量取外框、等比缩放到 24 网格并居中，
//       重写 js/icons.js 里 PATHS-BEGIN/PATHS-END 之间的图形表，并重新生成 icons/SOURCES.md
//   node icons/fetch-iconfont.mjs pwa [--icon wallet]
//       用新图标 + 品牌渐变（--grad-primary）重新渲染 icons/icon-192.png、icon-512.png、icon-maskable-512.png
//
// 缓存目录默认在系统临时目录（不进仓库）：每个关键词一个 JSON（原始 search.json 的 icons 数组）。
import { chromium } from 'playwright-core';
import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = fileURLToPath(new URL('..', import.meta.url));
const CACHE = path.join(tmpdir(), 'qingji-iconfont');
const CHROME = [
  process.env.QINGJI_BROWSER,
  'C:/Program Files/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe',
  'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
].filter(Boolean).find((p) => existsSync(p));
const UA = 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';
const GRID = 24; // js/icons.js 的 viewBox 网格
const BOX = 20; // 图形外框的最长边落在这个尺寸内（四周留 2 单位）

const die = (msg) => { console.error('错误：' + msg); process.exit(1); };
const slug = (q) => q.replace(/[\\/:*?"<>|\s]+/g, '_');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------- 命令行参数 ----------
function parseArgs(argv) {
  const pos = [];
  const opt = { t: 'linear', limit: 8, cache: CACHE, delay: '5000', cooldown: '90', out: '', icon: 'wallet' };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith('--')) opt[a.slice(2)] = argv[++i]; else pos.push(a);
  }
  opt.limit = Number(opt.limit) || 8;
  return { pos, opt };
}

async function launch() {
  if (!CHROME) die('找不到 Chrome / Edge，可设置环境变量 QINGJI_BROWSER=<chrome.exe 路径>');
  return chromium.launch({ executablePath: CHROME, headless: true });
}

async function newContext(browser) {
  return browser.newContext({ userAgent: UA, locale: 'zh-CN', viewport: { width: 1280, height: 900 }, deviceScaleFactor: 1 });
}

// ---------- 抓取：关键词 → 原始图标数组 ----------
/** 打开搜索页并拦截 search.json 响应；被拒绝页拦截时返回 'denied' */
async function searchOnce(ctx, q, type) {
  const page = await ctx.newPage();
  try {
    const waiter = page.waitForResponse((r) => {
      if (!/api\/icon\/search\.json/.test(r.url())) return false;
      try {
        const qParam = new URLSearchParams(r.request().postData() || '').get('q');
        return !qParam || qParam === q;
      } catch { return false; }
    }, { timeout: 20000 }).catch(() => null);
    await page.goto(`https://www.iconfont.cn/search/index?q=${encodeURIComponent(q)}&t=${type}`, { waitUntil: 'domcontentloaded', timeout: 45000 });
    const res = await waiter;
    if (!res) return /deny\.html|alisec/.test(page.url()) ? 'denied' : null;
    const json = await res.json().catch(() => null);
    const icons = json?.data?.icons;
    return Array.isArray(icons) ? icons : null;
  } finally {
    await page.close();
  }
}

async function fetchIcons(ctx, q, type, cooldown) {
  for (let attempt = 1; attempt <= 6; attempt++) {
    const r = await searchOnce(ctx, q, type);
    if (Array.isArray(r)) return r;
    console.error(`!! ${q}: ${r === 'denied' ? '被拒绝（访问受限）' : '没有拿到 search.json'}，冷却 ${cooldown}s 后重试（第 ${attempt} 次）`);
    await sleep(cooldown * 1000);
  }
  throw new Error(`抓取失败：${q}`);
}

function cacheFile(dir, q, type) { return path.join(dir, `${type}-${slug(q)}.json`); }

async function loadCandidates(ctx, q, type, cache, cooldown) {
  mkdirSync(cache, { recursive: true });
  const file = cacheFile(cache, q, type);
  if (existsSync(file)) return JSON.parse(readFileSync(file, 'utf8'));
  const icons = await fetchIcons(ctx, q, type, cooldown);
  writeFileSync(file, JSON.stringify(icons), 'utf8');
  return icons;
}

// ---------- 候选筛选与清洗 ----------
/** 统计 show_svg 里的图形元素个数（path / rect / circle / ellipse / polygon / polyline / line） */
export function shapeCount(svg) { return (svg.match(/<(path|rect|circle|ellipse|polygon|polyline|line)\b/g) || []).length; }

/** 硬性条件：单色、图形数 ≤ 3、体积 < 4000、纯填充（iconfont 的线性图标是描边转填充后的轮廓；仍是描边画法的会与本套线宽不一致） */
export function isCandidate(it) {
  if (!it || it.fills !== 1 || typeof it.show_svg !== 'string') return false;
  if (shapeCount(it.show_svg) > 3 || it.show_svg.length >= 4000) return false;
  if (/stroke=|transform=|<defs|<use|url\(/.test(it.show_svg)) return false;
  return true;
}

const KEEP_ATTRS = new Set(['d', 'points', 'cx', 'cy', 'r', 'rx', 'ry', 'x', 'y', 'width', 'height', 'x1', 'y1', 'x2', 'y2', 'fill-rule', 'clip-rule']);

/**
 * 从 show_svg 提取图形元素：去掉 iconfont 的残留属性（class="icon"、style、p-id、fill="#xxx"、version、t 等），
 * 只保留几何属性与 fill-rule / clip-rule（轮廓有孔洞时必需）。坐标仍是 1024 网格。
 * @returns {{ tag: string, attrs: Record<string, string> }[]}
 */
export function parseShapes(svg) {
  const inner = svg.replace(/^[\s\S]*?<svg[^>]*>/, '').replace(/<\/svg>\s*$/, '');
  const shapes = [];
  for (const m of inner.matchAll(/<(path|rect|circle|ellipse|polygon|polyline|line)\b([^>]*?)\/?\s*>/g)) {
    const attrs = {};
    for (const a of m[2].matchAll(/([a-zA-Z-]+)\s*=\s*"([^"]*)"/g)) {
      const k = a[1].toLowerCase();
      if (KEEP_ATTRS.has(k)) attrs[k] = a[2].trim();
    }
    if (Object.keys(attrs).length) shapes.push({ tag: m[1].toLowerCase(), attrs });
  }
  return shapes;
}

// ---------- 1024 网格 → 24 网格（数值缩放 + 平移，不依赖 <g transform>） ----------
const NUM = /[-+]?(?:\d+\.?\d*|\.\d+)(?:[eE][-+]?\d+)?/g;
const fmt = (n) => String(Math.round(n * 1000) / 1000);

/**
 * 缩放并平移 path 的 d：绝对坐标 (x − ox)·k + px，相对位移与长度 d·k；
 * A/a 命令里只有 rx、ry（长度）与终点（坐标）参与，旋转角和两个标志位原样保留（标志位可能与后面的数字连写，单独取字符）。
 */
export function transformPathD(d, k, ox, oy, px, py) {
  const ax = (v) => (v - ox) * k + px;
  const ay = (v) => (v - oy) * k + py;
  const len = (v) => v * k;
  const out = [];
  let i = 0;
  let cmd = '';
  let hasPoint = false;
  const ws = () => { while (i < d.length && /[\s,]/.test(d[i])) i++; };
  const number = () => { ws(); NUM.lastIndex = i; const m = NUM.exec(d); if (!m || m.index !== i) throw new Error(`path d 解析失败于 ${i}: ${d.slice(i, i + 20)}`); i = NUM.lastIndex; return parseFloat(m[0]); };
  const flag = () => { ws(); const c = d[i]; if (c !== '0' && c !== '1') throw new Error(`path d 圆弧标志位解析失败于 ${i}`); i++; return c; };
  while (i < d.length) {
    if (/[\s,]/.test(d[i])) { i++; continue; }
    const c = d[i];
    if (/[MmLlHhVvCcSsQqTtAaZz]/.test(c)) { cmd = c; i++; }
    if (!cmd) throw new Error(`path d 出现未知内容于 ${i}: ${d.slice(i, i + 20)}`);
    const rel = cmd === cmd.toLowerCase();
    const push = (...v) => out.push(cmd, ...v);
    const X = () => fmt(rel ? len(number()) : ax(number()));
    const Y = () => fmt(rel ? len(number()) : ay(number()));
    if (cmd === 'Z' || cmd === 'z') { out.push(cmd); cmd = ''; continue; }
    if (cmd === 'M' || cmd === 'm') {
      // 子路径的起点：始终保留为 M / m（m 的第一对是相对位移，z 之后相对上一子路径起点，都不能改写成直线）；
      // 整条 path 的第一对坐标若是大写的 m，则相对 (0,0)，等价于绝对坐标
      const first = !hasPoint || !rel;
      const pair = first ? [fmt(ax(number())), fmt(ay(number()))] : [fmt(len(number())), fmt(len(number()))];
      out.push(cmd, ...pair);
      hasPoint = true;
      cmd = rel ? 'l' : 'L'; // 后续隐式的坐标对是直线
      continue;
    }
    if (cmd === 'H' || cmd === 'h') { push(X()); continue; }
    if (cmd === 'V' || cmd === 'v') { push(Y()); continue; }
    if (cmd === 'L' || cmd === 'l' || cmd === 'T' || cmd === 't') { push(X(), Y()); continue; }
    if (cmd === 'S' || cmd === 's' || cmd === 'Q' || cmd === 'q') { push(X(), Y(), X(), Y()); continue; }
    if (cmd === 'C' || cmd === 'c') { push(X(), Y(), X(), Y(), X(), Y()); continue; }
    if (cmd === 'A' || cmd === 'a') {
      const rx = fmt(len(number()));
      const ry = fmt(len(number()));
      const rot = fmt(number());
      const large = flag();
      const sweep = flag();
      push(rx, ry, rot, large, sweep, X(), Y());
      continue;
    }
    throw new Error(`未处理的 path 命令 ${cmd}`);
  }
  return out.join(' ').replace(/\s+(?=[A-Za-z-])/g, '').replace(/([A-Za-z])\s+(?=[\d.])/g, '$1');
}

/** 把 1024 网格的图形表缩放到 24 网格：以 (ox, oy) 为原点、比例 k，放到 (px, py) */
export function scaleShapes(shapes, k, ox, oy, px, py) {
  return shapes.map(({ tag, attrs }) => {
    const a = { ...attrs };
    const num = (v) => fmt(parseFloat(v) * k);
    const absX = (v) => fmt((parseFloat(v) - ox) * k + px);
    const absY = (v) => fmt((parseFloat(v) - oy) * k + py);
    if (a.d !== undefined) a.d = transformPathD(a.d, k, ox, oy, px, py);
    if (a.points !== undefined) a.points = (a.points.match(/[-+]?(?:\d+\.?\d*|\.\d+)/g) || []).map((v, idx) => fmt(idx % 2 ? (parseFloat(v) - oy) * k + py : (parseFloat(v) - ox) * k + px)).join(' ');
    if (a.x !== undefined) a.x = absX(a.x);
    if (a.y !== undefined) a.y = absY(a.y);
    if (a.width !== undefined) a.width = num(a.width);
    if (a.height !== undefined) a.height = num(a.height);
    if (a.cx !== undefined) a.cx = absX(a.cx);
    if (a.cy !== undefined) a.cy = absY(a.cy);
    for (const key of ['r', 'rx', 'ry']) if (a[key] !== undefined) a[key] = num(a[key]);
    for (const key of ['x1', 'x2']) if (a[key] !== undefined) a[key] = absX(a[key]);
    for (const key of ['y1', 'y2']) if (a[key] !== undefined) a[key] = absY(a[key]);
    return `<${tag} ${Object.entries(a).map(([key, v]) => `${key}="${v}"`).join(' ')}/>`;
  }).join('');
}

const shapesSvg = (shapes, extra = '') => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 1024 1024" width="256" height="256" fill="#000" style="display:block;position:absolute;left:0;top:0"${extra}>${shapes.map(({ tag, attrs }) => `<${tag} ${Object.entries(attrs).map(([k, v]) => `${k}="${v}"`).join(' ')}/>`).join('')}</svg>`;

/**
 * 在浏览器里量取每个图标的外框（1024 网格单位）与估算线宽（24 网格单位）。
 * 线宽估法：图形栅格化后做距离变换（每个着墨像素到最近透明像素的距离），
 * 笔画中线的距离 ≈ 线宽的一半，所以取着墨像素距离的高分位数 PCT 乘 2 当作线宽；参考值来自 `cal` 命令对描边 1.8 图标的标定。
 */
const PCT = 0.9; // 标定：描边 1.8 的参考图标在该分位上最一致
const REF_P90 = 8.5; // 标定值（像素，256 栅格）：描边 1.8（=19.2px）的参考图标 p90 ≈ 8～9，见 `cal` 命令输出
async function measure(page, items) {
  return page.evaluate(async ({ svgs, pct }) => {
    const S = 256;
    const res = [];
    for (const raw of svgs) {
      const img = new Image();
      const url = URL.createObjectURL(new Blob([raw], { type: 'image/svg+xml' }));
      await new Promise((ok, err) => { img.onload = ok; img.onerror = () => err(new Error('svg 无法渲染')); img.src = url; });
      const c = document.createElement('canvas'); c.width = c.height = S;
      const ctx = c.getContext('2d');
      ctx.drawImage(img, 0, 0, S, S);
      URL.revokeObjectURL(url);
      const data = ctx.getImageData(0, 0, S, S).data;
      const inkPx = new Uint8Array(S * S);
      let x0 = S, y0 = S, x1 = -1, y1 = -1;
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) {
        const on = data[(y * S + x) * 4 + 3] > 128;
        inkPx[y * S + x] = on ? 1 : 0;
        if (on) { if (x < x0) x0 = x; if (x > x1) x1 = x; if (y < y0) y0 = y; if (y > y1) y1 = y; }
      }
      const INF = 1e9;
      const dist = new Float64Array(S * S);
      for (let i = 0; i < S * S; i++) dist[i] = inkPx[i] ? INF : 0;
      const at = (x, y) => (x < 0 || y < 0 || x >= S || y >= S ? 0 : dist[y * S + x]);
      for (let y = 0; y < S; y++) for (let x = 0; x < S; x++) if (inkPx[y * S + x]) dist[y * S + x] = Math.min(at(x - 1, y) + 3, at(x, y - 1) + 3, at(x - 1, y - 1) + 4, at(x + 1, y - 1) + 4, INF);
      for (let y = S - 1; y >= 0; y--) for (let x = S - 1; x >= 0; x--) if (inkPx[y * S + x]) dist[y * S + x] = Math.min(dist[y * S + x], at(x + 1, y) + 3, at(x, y + 1) + 3, at(x - 1, y + 1) + 4, at(x + 1, y + 1) + 4);
      const ds = [];
      for (let i = 0; i < S * S; i++) if (inkPx[i]) ds.push(dist[i] / 3);
      ds.sort((a, b) => a - b);
      const q = (p) => ds[Math.min(ds.length - 1, Math.floor(ds.length * p))] || 0;
      res.push({ bbox: [x0, y0, x1, y1].map((v) => (v * 1024) / S), ink: ds.length, p50: q(0.5), p90: q(0.9), p95: q(0.95), p98: q(0.98) });
    }
    return res;
  }, { svgs: items, pct: PCT });
}

/** 估算线宽（24 网格单位）：距离变换高分位数 × 2，按 256 → 24 换算；ref 是 `cal` 得到的参考分位距离（对应线宽 1.8） */
const strokeWidth = (m, ref) => Math.round((1.8 * m.p90) / ref * 10) / 10;

// ---------- 候选对照表 ----------
function sheetHtml(groups) {
  const rows = Math.max(1, ...groups.map((g) => g.items.length));
  let body = '';
  for (let r = 0; r < rows; r++) {
    body += '<tr>' + groups.map(({ q, items }) => {
      const it = items[r];
      if (!it) return '<td class="empty">—</td>';
      return `<td><div class="art">${it.show_svg}</div><div class="cap b">${r + 1} · #${it.id}</div><div class="cap">u${it.user_id} · ${shapeCount(it.show_svg)}形 · sw≈${it.sw}</div><div class="cap">${it.name || ''}</div><div class="row"><span class="mini">${it.show_svg}</span><span class="mini">${it.show_svg}</span><span class="cap">${(it.show_svg.length / 1000).toFixed(1)}k</span></div></td>`;
    }).join('') + '</tr>';
  }
  return `<!doctype html><meta charset="utf-8"><style>
  body{margin:0;padding:10px;background:#fff;color:#333;font:12px/1.35 system-ui,"Microsoft YaHei",sans-serif}
  table{border-collapse:collapse}th{padding:5px 6px;font-weight:600;font-size:14px;background:#e8ecfb;border:1px solid #c5cdea}
  td{border:1px solid #d8dbe3;padding:5px 4px;text-align:center;vertical-align:top;width:150px}
  td.empty{color:#bbb}
  .art svg{width:86px !important;height:86px !important;display:block;margin:0 auto}
  .art svg *,.mini svg *{fill:#333 !important;stroke:none}
  .mini svg{width:24px !important;height:24px !important;display:inline-block;margin:0 4px}
  .row{display:flex;align-items:center;justify-content:center;gap:2px}
  .cap{font-size:11px;color:#667;max-width:140px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;margin:0 auto}
  .cap.b{color:#223;font-weight:600}
  </style><table><tr>${groups.map((g) => `<th>${g.q}</th>`).join('')}</tr>${body}</table>`;
}

async function renderSheet(browser, groups, out) {
  const ctx = await newContext(browser);
  const page = await ctx.newPage();
  await page.setContent(sheetHtml(groups));
  await page.waitForTimeout(150);
  mkdirSync(path.dirname(out), { recursive: true });
  await page.locator('table').screenshot({ path: out });
  await ctx.close();
  return out;
}

async function candidatesFor(browser, page, q, opt, { fetch }) {
  const file = cacheFile(opt.cache, q, opt.t);
  let icons;
  if (existsSync(file)) icons = JSON.parse(readFileSync(file, 'utf8'));
  else if (!fetch) return null;
  else {
    const ctx = await newContext(browser);
    try { icons = await loadCandidates(ctx, q, opt.t, opt.cache, Number(opt.cooldown)); } finally { await ctx.close(); }
  }
  const items = icons.filter(isCandidate).map((it) => ({ ...it, shapes: parseShapes(it.show_svg) }));
  const m = await measure(page, items.map((it) => shapesSvg(it.shapes)));
  // sw 换算成“归一化到 20 单位外框之后”的线宽（build 会把最长边缩放到 BOX）
  items.forEach((it, idx) => {
    const b = m[idx].bbox;
    const swN = strokeWidth(m[idx], REF_P90) * ((1024 * BOX) / (GRID * Math.max(b[2] - b[0], b[3] - b[1], 1)));
    Object.assign(it, { bbox: b, swNative: strokeWidth(m[idx], REF_P90), sw: Math.round(swN * 10) / 10 });
  });
  // --user <user_id>：同一作者的图标优先（稳定排序，保持站内相关度），整套尽量取自同一图标库
  if (opt.user) items.sort((a, b) => (String(b.user_id) === String(opt.user)) - (String(a.user_id) === String(opt.user)));
  return items;
}

// ---------- 选型表 ----------
const BEGIN_MARK = '// PATHS-BEGIN（由 icons/fetch-iconfont.mjs build 生成，不要手改）';
const END_MARK = '// PATHS-END';
// 每项：[图标名, 搜索关键词, iconfont 图标 id, 选项?]
// 选项：pad = 描边加粗量（24 网格上的单位；给偏细的线性图标补到整套线宽，输出为 <g stroke="currentColor">），
//       zoom = 外框缩放倍数（视觉上偏小 / 偏大的图标微调），note = 备注。
const PICKS = [
  // --- 底栏 ---
  ['add', '记账', 14163799, { pad: 0.3 }],
  ['list', '列表', 5387879, { pad: 0.4 }],
  ['stats', '统计', 3282379],
  ['settings', '设置', 25964444],
  // --- 支出分类（优先同一套记账图标：user 132904）---
  ['food', '餐饮', 1079459, { pad: 0.5 }],
  ['transport', '交通', 1079475, { pad: 0.6 }],
  ['shopping', '购物', 1079466, { pad: 0.5 }],
  ['house', '房子', 1221421, { pad: 0.6 }],
  ['fun', '娱乐', 1079513, { pad: 0.6 }],
  ['medical', '医疗', 1079511],
  ['edu', '教育', 1841672, { pad: 0.5 }],
  ['phone', '手机', 11372702],
  ['gift', '礼物', 1079488, { pad: 0.3 }],
  ['pet', '宠物', 1079450, { pad: 0.6 }],
  ['travel', '行李箱', 12932728, { pad: 0.5 }],
  ['digital', '数码', 1079503, { pad: 0.6 }],
  ['clothes', '服饰', 1079464, { pad: 0.6 }],
  ['other', '更多', 24185834],
  // --- 收入分类 ---
  ['salary', '工资', 1079465, { pad: 0.3 }],
  ['bonus', '奖金', 43414654],
  ['invest', '理财', 1079489, { pad: 0.3 }],
  ['redpacket', '红包', 11372664],
  ['parttime', '兼职', 614773, { pad: 0.2 }],
  ['other-income', '收入', 1079495, { pad: 0.6 }],
  // --- 功能图标 ---
  ['backspace', '退格', 2967038],
  ['calendar', '日历', 11372686],
  ['search', '搜索', 17830630],
  ['filter', '筛选', 11372691],
  ['chevron-left', '左箭头', 42191306, { zoom: 0.85 }],
  ['chevron-right', 'arrow-right-wide-line', 42191246, { zoom: 0.85 }],
  ['chevron-down', '展开', 43452297, { zoom: 0.85 }],
  ['close', '关闭', 6616997, { zoom: 0.9 }],
  ['check', '对勾', 4611765, { pad: 0.2, zoom: 0.9 }],
  ['trash', '删除', 1167180],
  ['pencil', '编辑', 4880425],
  ['download', '下载', 4880421],
  ['upload', '上传', 4880416],
  ['moon', '月亮', 9371346],
  ['sun', '太阳', 5320519],
  ['wallet', '钱包', 5360123],
  ['cash', '现金', 25537599],
  ['wechat', '微信', 11372717],
  ['alipay', '支付宝', 2465639, { pad: 0.3 }],
  ['card', '银行卡', 11372727],
  ['plus', '加号', 577313, { zoom: 0.8 }],
  ['minus', '减号', 577315, { zoom: 0.8 }],
  ['info', '信息', 7947753, { pad: 0.4 }],
  ['budget', '预算', 11441223],
  ['category', '分类', 11494979, { pad: 0.6 }],
  ['palette', '调色板', 25607955],
  ['database', '数据', 10056256, { pad: 0.5 }],
  ['sparkles', '闪亮', 17866036],
  ['receipt', '小票', 28019357],
  ['chart', '柱状图', 4354252],
  ['sort', '排序', 4880430],
  ['exclamation', '警告', 5387535],
  ['empty-box', '空盒子', 12387130, { pad: 0.5 }],
  ['repeat', '循环', 7594076, { pad: 0.8 }],
  ['arrow-up', '上箭头', 42191259, { zoom: 0.75 }],
  ['arrow-down', 'arrow-down-line', 42191204, { zoom: 0.75 }],
];
const SELECTION = Object.fromEntries(PICKS.map(([name, q, id, o]) => [name, { q, id, ...(o || {}) }]));

// ---------- 主流程 ----------
const [cmd, ...rest] = process.argv.slice(2);
const { pos, opt } = parseArgs(rest);
const measurePage = async (browser) => {
  const ctx = await newContext(browser);
  const page = await ctx.newPage();
  await page.setContent('<!doctype html><meta charset="utf-8"><body></body>');
  return { ctx, page };
};
const printTable = (q, items, limit) => {
  console.log(`\n## ${q}（合格 ${items.length}）`);
  for (const [i, it] of items.slice(0, limit).entries()) console.log(`${i + 1}. id=${it.id}  user=${it.user_id}  shapes=${shapeCount(it.show_svg)}  len=${it.show_svg.length}  sw≈${it.sw}  bbox=${it.bbox.map(Math.round).join(',')}  name=${it.name}`);
};

if (cmd === 'search') {
  if (!pos.length) die('用法：search <关键词...>');
  const browser = await launch();
  const { ctx, page } = await measurePage(browser);
  const fetchCtx = await newContext(browser);
  try {
    const delay = Number(opt.delay);
    for (const q of pos) {
      const t0 = Date.now();
      try {
        const items = await candidatesFor(browser, page, q, opt, { fetch: true });
        printTable(q, items, opt.limit);
      } catch (e) { console.error(`!! ${q}: ${e.message}`); }
      console.error(`   （${((Date.now() - t0) / 1000).toFixed(1)}s）`);
      if (q !== pos[pos.length - 1]) await sleep(delay + Math.random() * delay * 0.6);
    }
  } finally { await fetchCtx.close(); await ctx.close(); await browser.close(); }
} else if (cmd === 'sheet') {
  if (!pos.length) die('用法：sheet <关键词...>');
  const browser = await launch();
  const { ctx, page } = await measurePage(browser);
  try {
    const groups = [];
    for (const q of pos) {
      const items = (await candidatesFor(browser, page, q, opt, { fetch: false })) || [];
      printTable(q, items, opt.limit);
      groups.push({ q, items: items.slice(0, opt.limit) });
    }
    const out = opt.out || path.join(opt.cache, `sheet-${pos.map(slug).join('+').slice(0, 80)}.png`);
    console.log('对照表：' + await renderSheet(browser, groups, out));
  } finally { await ctx.close(); await browser.close(); }
} else if (cmd === 'lib') {
  // 拉取整个公开图标库（页面 https://www.iconfont.cn/collections/detail?cid=<库id> 发出的 api/collection/detail.json），
  // 缓存成伪关键词 @lib<库id>：之后 sheet / build 里用 q: '@lib63307' 即可像普通关键词一样引用
  if (!pos.length) die('用法：lib <图标库 id...>');
  const browser = await launch();
  const ctx = await newContext(browser);
  const page = await ctx.newPage();
  try {
    const delay = Number(opt.delay);
    for (const id of pos) {
      const waiter = page.waitForResponse((r) => {
        if (!/api\/collection\/detail\.json/.test(r.url())) return false;
        try { return new URL(r.url()).searchParams.get('id') === id; } catch { return false; }
      }, { timeout: 30000 }).catch(() => null);
      await page.goto(`https://www.iconfont.cn/collections/detail?cid=${encodeURIComponent(id)}`, { waitUntil: 'domcontentloaded', timeout: 45000 });
      const res = await waiter;
      const json = res ? await res.json().catch(() => null) : null;
      const icons = json?.data?.icons;
      if (!Array.isArray(icons)) { console.error(`!! 图标库 ${id}：没有拿到 collection/detail.json${/deny\.html|alisec/.test(page.url()) ? '（被拒绝）' : ''}`); continue; }
      const q = `@lib${id}`;
      mkdirSync(opt.cache, { recursive: true });
      writeFileSync(cacheFile(opt.cache, q, opt.t), JSON.stringify(icons));
      console.log(`图标库 ${id} “${json.data.name || ''}” ${json.data.User?.nickname || json.data.user?.nickname || ''}：${icons.length} 个图标 → 关键词 ${q}`);
      if (id !== pos[pos.length - 1]) await sleep(delay + Math.random() * delay * 0.5);
    }
  } finally { await ctx.close(); await browser.close(); }
} else if (cmd === 'user') {
  // 调试：把缓存里某位作者的全部图标渲染成一张对照表（只读缓存，不联网）
  if (!pos.length) die('用法：user <user_id...>');
  const browser = await launch();
  const { ctx, page } = await measurePage(browser);
  try {
    const groups = [];
    for (const uid of pos) {
      const seen = new Map();
      for (const f of readdirSync(opt.cache)) {
        if (!f.startsWith('linear-')) continue;
        for (const it of JSON.parse(readFileSync(path.join(opt.cache, f), 'utf8'))) {
          if (String(it.user_id) === uid && !seen.has(it.id)) seen.set(it.id, { ...it, shapes: parseShapes(it.show_svg) });
        }
      }
      const items = [...seen.values()];
      const m = await measure(page, items.map((it) => shapesSvg(it.shapes)));
      items.forEach((it, idx) => Object.assign(it, { bbox: m[idx].bbox, sw: Math.round(strokeWidth(m[idx], REF_P90) * ((1024 * BOX) / (GRID * Math.max(m[idx].bbox[2] - m[idx].bbox[0], m[idx].bbox[3] - m[idx].bbox[1], 1))) * 10) / 10 }));
      printTable(`u${uid}`, items, 99);
      groups.push({ q: `u${uid}`, items: items.slice(0, 16) });
    }
    const out = opt.out || path.join(opt.cache, `user-${pos.join('+')}.png`);
    console.log('对照表：' + await renderSheet(browser, groups, out));
  } finally { await ctx.close(); await browser.close(); }
} else if (cmd === 'cal') {
  // 标定线宽估算：用当前 js/icons.js 的描边图标（stroke-width 1.8）得到参考 r
  const browser = await launch();
  const { ctx, page } = await measurePage(browser);
  try {
    const icons = await import(pathToFileURL(path.join(ROOT, 'js', 'icons.js')).href);
    const names = ['close', 'check', 'minus', 'plus', 'list', 'chevron-right'];
    const svgs = names.map((n) => icons.icon(n, { size: 256 }).replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"'));
    svgs.push(shapesSvg([{ tag: 'rect', attrs: { x: '112', y: '472', width: '800', height: '80' } }]), shapesSvg([{ tag: 'rect', attrs: { x: '200', y: '200', width: '624', height: '624' } }]));
    const cache = cacheFile(opt.cache, '列表', 'linear');
    if (existsSync(cache)) for (const it of JSON.parse(readFileSync(cache, 'utf8')).filter(isCandidate).slice(0, 3)) { svgs.push(shapesSvg(parseShapes(it.show_svg))); names.push(`候选 ${it.id}`); }
    const m = await measure(page, svgs);
    names.forEach((n, i) => console.log(n, JSON.stringify(m[i]), '  sw(p50/p90/p95/p98)=', ['p50', 'p90', 'p95', 'p98'].map((k) => (2 * m[i][k] * (GRID / 256)).toFixed(2)).join('/')));
  } finally { await ctx.close(); await browser.close(); }
} else if (cmd === 'peek') {
  // 调试：看搜索页当前到底是什么（被拦截时截图并打印正文）
  const browser = await launch();
  const ctx = await newContext(browser);
  try {
    const page = await ctx.newPage();
    page.on('response', (r) => { if (/iconfont\.cn\/(api|search)/.test(r.url())) console.error('[res]', r.status(), r.url().slice(0, 120)); });
    await page.goto(`https://www.iconfont.cn/search/index?q=${encodeURIComponent(pos[0] || '')}&t=${opt.t}`, { waitUntil: 'domcontentloaded', timeout: 45000 });
    await page.waitForTimeout(6000);
    console.log('title:', await page.title());
    console.log('url:', page.url());
    console.log((await page.evaluate(() => document.body.innerText)).slice(0, 300));
  } finally { await ctx.close(); await browser.close(); }
} else if (cmd === 'build') {
  // SELECTION → 量外框（getBBox，1024 网格）→ 等比缩放到 24 网格（最长边 BOX，居中）→ 重写 js/icons.js 的图形表与 icons/SOURCES.md
  const browser = await launch();
  const { ctx, page } = await measurePage(browser);
  try {
    const lines = [];
    const rows = [];
    const review = [];
    for (const [name, sel] of Object.entries(SELECTION)) {
      const items = await candidatesFor(browser, page, sel.q, { ...opt, t: sel.t || opt.t }, { fetch: true });
      const it = items.find((x) => String(x.id) === String(sel.id));
      if (!it) throw new Error(`SELECTION.${name}：在“${sel.q}”的合格候选里找不到 id=${sel.id}（用 sheet 命令查看候选）`);
      const [bx, by, bw, bh] = await page.evaluate((svg) => {
        document.body.innerHTML = svg;
        const b = document.body.querySelector('svg').getBBox();
        return [b.x, b.y, b.width, b.height];
      }, shapesSvg(it.shapes));
      const k = (BOX / Math.max(bw, bh)) * (sel.zoom || 1);
      const body = scaleShapes(it.shapes, k, bx, by, (GRID - bw * k) / 2, (GRID - bh * k) / 2);
      const pad = Number(sel.pad) || 0;
      const markup = pad > 0 ? `<g stroke="currentColor" stroke-width="${fmt(pad)}" stroke-linejoin="round">${body}</g>` : body;
      // 名字里带 “-” 的键（other-income）必须加引号，否则不是合法标识符
      const key = /^[A-Za-z_$][\w$]*$/.test(name) ? name : `'${name}'`;
      lines.push(`  ${key}: '${markup}',${sel.note ? ` // ${sel.note}` : ''}`);
      // 最终线宽：原始线宽 × 缩放 + 描边补线
      const sw = it.sw * (sel.zoom || 1) + pad;
      rows.push(`| ${name} | ${it.id} | ${it.user_id} | ${sel.q} | ${String(it.name || '').replace(/\|/g, '/')} | ${it.shapes.length} | ${sw.toFixed(1)} |`);
      review.push(`${name.padEnd(13)} #${String(it.id).padEnd(9)} u${String(it.user_id).padEnd(9)} sw ${it.sw.toFixed(1)}${sel.zoom ? `×${sel.zoom}` : ''}${pad ? `+${fmt(pad)}` : ''} -> ${sw.toFixed(1)}  ${String(markup.length).padStart(5)}B  ${sel.q}`);
    }
    const file = path.join(ROOT, 'js', 'icons.js');
    const src = readFileSync(file, 'utf8');
    const begin = src.indexOf(BEGIN_MARK);
    const end = src.indexOf(END_MARK);
    if (begin < 0 || end < 0 || end < begin) throw new Error(`js/icons.js 里找不到 ${BEGIN_MARK} / ${END_MARK} 标记`);
    const block = `${BEGIN_MARK}
// 每个图标一个条目：图形来自 iconfont.cn 的线性图标（来源见 icons/SOURCES.md），已等比缩放到 24 网格并居中（最长边 ${BOX}，四周留边）。
// iconfont 的线性图标是“描边转填充”的轮廓，靠 fill 着色；个别偏细的图标用 <g stroke="currentColor" stroke-width> 补到整套线宽。
// 只有几何属性与 fill-rule / clip-rule；颜色一律 currentColor，这里不写任何颜色。
const PATHS = {
${lines.join('\n')}
};

`;
    writeFileSync(file, src.slice(0, begin) + block + src.slice(end), 'utf8');
    const sources = `# 图标来源（iconfont.cn）

抓取自 iconfont.cn，版权归原作者所有，商用前请核对各图标授权。

- 抓取方式：\`icons/fetch-iconfont.mjs\`（playwright-core 驱动系统 Chrome 打开 \`https://www.iconfont.cn/search/index?q=<关键词>&t=linear\`，拦截页面发出的 \`api/icon/search.json\` 响应，取 \`show_svg\`）。
- 图形处理：只保留 \`show_svg\` 里的图形元素（path / rect / circle …）的几何属性与 \`fill-rule\` / \`clip-rule\`，去掉 \`class="icon"\`、\`style\`、\`p-id\`、\`fill="#…"\`、\`version\` 等残留；按外框等比缩放到 24 网格（最长边 ${BOX}，居中）；颜色统一由 \`icon()\` 写入的 \`fill="currentColor"\` 决定。
- 线宽：iconfont 的线性图标是“描边转填充”的轮廓（纯 fill），线宽因作者而异。“线宽”一列是归一化到 24 网格后的估算线宽（px）；偏细的图标在构建时用同色 \`stroke\` 补粗，使整套视觉线宽接近 1.8～2.2。
- 重新生成：\`node icons/fetch-iconfont.mjs build\`（选型表在脚本底部的 \`PICKS\`，每行 \`[图标名, 关键词, iconfont id, { pad, zoom }]\`；改选候选时改那里的 \`id\` 再运行）。
- 作者一栏是 iconfont 的 \`user_id\`（搜索接口不返回昵称）；同一作者的图标线宽、圆角一致，整套以少数几位作者的线性图标为主。

| 图标名 | iconfont id | 作者（user_id） | 关键词 | iconfont 上的名称 | 图形数 | 线宽 |
|---|---|---|---|---|---|---|
${rows.join('\n')}
`;
    writeFileSync(path.join(ROOT, 'icons', 'SOURCES.md'), sources, 'utf8');
    console.log(`已写入 js/icons.js（${lines.length} 个图标）与 icons/SOURCES.md`);
    console.log(review.join('\n'));
  } finally { await ctx.close(); await browser.close(); }
} else if (cmd === 'pwa') {
  // 新图标 + 品牌渐变 → PWA 应用图标；圆角版圆角外透明，maskable 版底色铺满、图形缩进安全区
  const icons = await import(pathToFileURL(path.join(ROOT, 'js', 'icons.js')).href);
  const art = icons.icon(opt.icon, { size: 256 }).replace('<svg', '<svg xmlns="http://www.w3.org/2000/svg"');
  const browser = await launch();
  try {
    const render = async (file, size, { rounded, artScale }) => {
      const ctx = await browser.newContext({ viewport: { width: size, height: size }, deviceScaleFactor: 1 });
      const page = await ctx.newPage();
      const r = Math.round(size * 0.22);
      const side = Math.round(size * artScale);
      await page.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>
        html,body{margin:0;width:${size}px;height:${size}px;background:transparent}
        .tile{position:relative;width:${size}px;height:${size}px;display:flex;align-items:center;justify-content:center;overflow:hidden;${rounded ? `border-radius:${r}px;` : ''}background:linear-gradient(135deg,#4f46e5 0%,#7c3aed 100%)}
        .tile::before{content:"";position:absolute;inset:0;background:radial-gradient(circle at 26% 20%,rgba(255,255,255,.3),rgba(255,255,255,0) 48%)}
        .tile::after{content:"";position:absolute;inset:0;background:linear-gradient(180deg,rgba(255,255,255,0) 62%,rgba(30,27,75,.14) 100%)}
        .tile svg{position:relative;width:${side}px;height:${side}px;color:#fff;filter:drop-shadow(0 ${Math.round(size * 0.012)}px ${Math.round(size * 0.03)}px rgba(30,27,75,.35))}
        </style></head><body><div class="tile">${art}</div></body></html>`);
      await page.waitForTimeout(100);
      const out = path.join(ROOT, 'icons', file);
      await page.locator('.tile').screenshot({ path: out, omitBackground: true });
      await ctx.close();
      console.log(`${file}  ${size}×${size}`);
    };
    await render('icon-512.png', 512, { rounded: true, artScale: 0.56 });
    await render('icon-192.png', 192, { rounded: true, artScale: 0.56 });
    await render('icon-maskable-512.png', 512, { rounded: false, artScale: 0.5 });
  } finally { await browser.close(); }
} else {
  console.log('用法见文件头注释：search / sheet / build / pwa');
}
