// 探针 2：看搜索结果项的结构（SVG 在哪、名称/作者/图标 id）
import { chromium } from 'playwright-core';
import { existsSync } from 'node:fs';

const exe = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe'].find((p) => existsSync(p));
const browser = await chromium.launch({ executablePath: exe, headless: true });
const page = await browser.newPage({ userAgent: 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36', locale: 'zh-CN' });
const json = [];
page.on('response', async (res) => {
  const u = res.url();
  if (/api\/icon\/search\.json/.test(u)) { try { json.push((await res.text()).slice(0, 1200)); } catch {} }
});
await page.goto('https://www.iconfont.cn/search/index?q=' + encodeURIComponent('餐饮') + '&t=linear', { waitUntil: 'domcontentloaded', timeout: 45000 });
await page.waitForTimeout(6000);
const info = await page.evaluate(() => {
  const items = [...document.querySelectorAll('li')].filter((li) => li.querySelector('svg'));
  const first = items[0];
  return {
    count: items.length,
    firstClass: first?.className,
    firstHtml: first?.outerHTML.slice(0, 1500),
    anchors: items.slice(0, 3).map((li) => li.querySelector('a')?.getAttribute('href') || li.getAttribute('data-id') || li.id),
  };
});
console.log(JSON.stringify(info, null, 2));
console.log('API:', json.join('\n---\n').slice(0, 1500));
await browser.close();
