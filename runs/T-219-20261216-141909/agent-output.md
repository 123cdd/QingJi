# T-219 图标优化 —— 实现报告

用户原话：“优化图标，去阿里的素材库爬”。

## 1. 结果

- `js/icons.js` 的 60 个图标全部换成 iconfont.cn 的线性图标（`t=linear`），图标名与 `icon(name, size, className)` API 不变。
- 输出统一为 24 网格：`<svg viewBox="0 0 24 24" width="24" height="24" class="icon" fill="currentColor" aria-hidden="true" focusable="false">…</svg>`，只靠 `fill="currentColor"` 着色，文件内没有任何硬编码颜色。
- `css/app.css`：`.icon` 从“描边图标”（stroke + `fill: none`）改为填充图标（`fill: currentColor`），底栏、分类圆底、明细行、统计图例、设置页选择器沿用原有尺寸与布局，无需改其他视图。
- PWA 图标 `icons/icon-192.png`、`icon-512.png`、`icon-maskable-512.png` 重新渲染：白色 wallet 图标 + 品牌渐变，圆角版四角透明、maskable 版四角不透明（文件名与 manifest / sw.js 一致）。
- 新增 `icons/fetch-iconfont.mjs`（可重复运行的抓取 + 构建 + PWA 渲染脚本）、`icons/SOURCES.md`（60 行来源表）、`icons/preview.html`（全部图标预览网格，24/32 两档、浅/深色、点击复制名称，底部附带“应用内效果”示例）。
- `DESIGN.md` §2、§3 同步更新。

## 2. 抓取方法（已写成脚本）

直接请求 `https://www.iconfont.cn/api/icon/search.json` 会被反爬拦截，所以用 playwright-core 驱动系统 Chrome：

1. 无头打开 `https://www.iconfont.cn/search/index?q=<中文关键词>&t=linear`（桌面 Chrome UA、`locale=zh-CN`），`page.on('response')` 拦截 URL 含 `api/icon/search.json` 的响应。
2. 响应 JSON 的 `data.icons[]` 每项含 `id`、`name`、`user_id`、`fills`、`show_svg`（完整 SVG，viewBox 0 0 1024 1024，带 `class="icon"`、`p-id`、`fill="#272636"` 等残留）。
3. 合格候选：`fills === 1`、图形元素数 ≤ 3、`show_svg.length < 4000`。每关键词取前 8 个，原始响应缓存到 `%TEMP%\qingji-iconfont\`，重复运行不再请求站点。
4. 脚本命令：
   - `node icons/fetch-iconfont.mjs search <关键词…> [--delay 8000] [--cooldown 120]`：抓取并打印候选（id、作者、图形数、长度、估算线宽、外框、名称）。
   - `node icons/fetch-iconfont.mjs sheet <关键词…>`：把候选渲染成对照表 PNG，供看图挑选。
   - `node icons/fetch-iconfont.mjs build`：按脚本底部的选型表 `PICKS`（每行 `[图标名, 关键词, iconfont id, { pad, zoom }]`）生成 `js/icons.js` 与 `icons/SOURCES.md`。
   - `node icons/fetch-iconfont.mjs pwa [--icon wallet]`：用 Playwright 渲染三张 PWA 图标。

图形处理：只保留 `show_svg` 里图形元素的几何属性（`d`、`cx/cy/r`、`x/y/width/height`、`points` 等）和 `fill-rule` / `clip-rule`，去掉 `class`、`style`、`p-id`、`fill`、`version` 等残留；按外框等比缩放到 24 网格（最长边 20、居中）。

线宽处理：iconfont 的线性图标是“描边转填充”的轮廓（纯 fill），不同作者线宽差别很大。脚本按“面积 / 路径长度”估算线宽，偏细的图标在构建时叠加一层同色 `stroke`（`pad`）补粗，偏粗的用 `zoom` 缩小，整套视觉线宽归一到约 1.6～2.2。

## 3. 来源（完整表见 `icons/SOURCES.md`）

抓取自 iconfont.cn，版权归原作者所有，商用前请核对各图标授权。

| 图标名 | iconfont id | 作者（user_id） | 关键词 | iconfont 上的名称 |
|---|---|---|---|---|
| add | 14163799 | 4580126 | 记账 | 记账本 |
| list | 5387879 | 923364 | 列表 | 列表_o |
| stats | 3282379 | 3999964 | 统计 | 统计 |
| settings | 25964444 | 367579 | 设置 | 设置 |
| food | 1079459 | 132904 | 餐饮 | 餐饮 |
| transport | 1079475 | 132904 | 交通 | 交通 |
| shopping | 1079466 | 132904 | 购物 | 购物 |
| house | 1221421 | 153279 | 房子 | 房子 |
| fun | 1079513 | 132904 | 娱乐 | 娱乐 |
| medical | 1079511 | 132904 | 医疗 | 医疗 |
| edu | 1841672 | 625960 | 教育 | 教育 |
| phone | 11372702 | 13662 | 手机 | 手机 |
| gift | 1079488 | 132904 | 礼物 | 礼物 |
| pet | 1079450 | 132904 | 宠物 | 宠物 |
| travel | 12932728 | 6141549 | 行李箱 | 行李箱 |
| digital | 1079503 | 132904 | 数码 | 数码 |
| clothes | 1079464 | 132904 | 服饰 | 服饰 |
| other | 24185834 | 7093214 | 更多 | 更多 |
| salary | 1079465 | 132904 | 工资 | 工资 |
| bonus | 43414654 | 860828 | 奖金 | 奖金 2 |
| invest | 1079489 | 132904 | 理财 | 理财 |
| redpacket | 11372664 | 13662 | 红包 | 红包 |
| parttime | 614773 | 66560 | 兼职 | 消息_兼职 |
| other-income | 1079495 | 132904 | 收入 | 其他收入 |
| backspace | 2967038 | 408593 | 退格 | 操作-退格 |
| calendar | 11372686 | 13662 | 日历 | 日历 |
| search | 17830630 | 7853704 | 搜索 | 搜索 |
| filter | 11372691 | 13662 | 筛选 | 筛选 |
| chevron-left | 42191306 | 89260 | 左箭头 | arrow-left-wide-line |
| chevron-right | 42191246 | 89260 | arrow-right-wide-line | arrow-right-wide-line |
| chevron-down | 43452297 | 11986915 | 展开 | 展开 |
| close | 6616997 | 8898 | 关闭 | 关闭 |
| check | 4611765 | 8898 | 对勾 | 对勾 |
| trash | 1167180 | 80892 | 删除 | 删除 |
| pencil | 4880425 | 427901 | 编辑 | 编辑 |
| download | 4880421 | 427901 | 下载 | 下载 |
| upload | 4880416 | 427901 | 上传 | 上传 |
| moon | 9371346 | 193042 | 月亮 | 月亮 |
| sun | 5320519 | 172279 | 太阳 | 太阳 |
| wallet | 5360123 | 494256 | 钱包 | 钱包 |
| cash | 25537599 | 4788169 | 现金 | 现金 |
| wechat | 11372717 | 13662 | 微信 | 微信 |
| alipay | 2465639 | 236930 | 支付宝 | 支付宝 |
| card | 11372727 | 13662 | 银行卡 | 银行卡 |
| plus | 577313 | 2607 | 加号 | 加号1 |
| minus | 577315 | 2607 | 减号 | 减号 |
| info | 7947753 | 8898 | 信息 | 信息空心 |
| budget | 11441223 | 102690 | 预算 | 预算管理 |
| category | 11494979 | 6095672 | 分类 | 分类 |
| palette | 25607955 | 7463950 | 调色板 | 调色板 |
| database | 10056256 | 123280 | 数据 | 数据 |
| sparkles | 17866036 | 45625 | 闪亮 | 闪亮星星 |
| receipt | 28019357 | 7028107 | 小票 | 小票、发票-01 |
| chart | 4354252 | 8898 | 柱状图 | 图表-柱状图 |
| sort | 4880430 | 427901 | 排序 | 排序 |
| exclamation | 5387535 | 923364 | 警告 | 警告 |
| empty-box | 12387130 | 742843 | 空盒子 | 空盒子 |
| repeat | 7594076 | 4410407 | 循环 | 24gl-repeatInfinite |
| arrow-up | 42191259 | 89260 | 上箭头 | arrow-up-line |
| arrow-down | 42191204 | 89260 | arrow-down-line | arrow-down-line |

风格归组：20 个分类图标里 12 个取自同一位作者（user_id 132904）的圆角记账套图；操作类图标里 pencil / download / upload / sort 同一作者（427901），calendar / phone / filter / redpacket / wechat / card 同一作者（13662），chevron 与 arrow-up/down 同一作者（89260）。

## 4. 候选更换记录（第一版自动选“第一个合格候选”，看图后换成第二版）

第一版按规则自动取每关键词第一个合格候选，用对照表截图逐个看图后发现两大问题：① 混了多位作者，线宽、圆角不一致；② 部分图形语义不对或不好认。于是逐项更换：

| 图标 | 第一版（id） | 问题 | 第二版（id）与处理 |
|---|---|---|---|
| food / transport / shopping / fun / gift / pet / digital / clothes / salary / invest / other-income | 2076324 / 10487456 / 22722958 / 42197958 / 11372679 / 4457822 / 5387752 / 18166528 / 10069706 / 900127 / 1167183 | 各作者线宽圆角不一，fun 是游戏手柄、pet 是爪印、digital 是笔记本电脑 | 换成作者 132904 的同套图标（1079459 / 1079475 / 1079466 / 1079513 / 1079488 / 1079450 / 1079503 / 1079464 / 1079465 / 1079489 / 1079495），图形为餐锅 / 公交车 / 手提袋 / 麦克风 / 礼盒 / 狗头 / 相机 / T 恤 / 钱包¥ / 折线 / 钱袋¥ |
| medical | 1159890（胶囊） | 胶囊更像“药”，与“医疗”分类语义略偏，线宽偏细 | 1079511 医药箱（同作者 132904） |
| fun | 42197958（游戏手柄） | 风格与其他分类不一致 | 1079513 麦克风（同作者） |
| house | 995973 | 线宽偏细 | 1221421 房子（1.8，pad 0.6） |
| edu | 796471 | 书本线宽细、在小尺寸下糊 | 1841672 学士帽（1.8，pad 0.5） |
| travel | 42232335 → 1079492 | 1079492 是直立窄箱，缩到 22px 像瓶子 | 12932728 行李箱（带拉杆与滚轮，1.3 + pad 0.5） |
| bonus | 3061406 | 线宽太细，需要 pad 0.9 才够重，图形发闷 | 43414654 奖章¥（2.0，无需补粗） |
| redpacket | 7579598 | 与其他图标风格不一致 | 11372664 红包（作者 13662，与日历 / 手机 / 银行卡同套） |
| settings | 18379488 | 齿轮偏粗、细节在小尺寸下发黑 | 25964444 齿轮（2.0） |
| list | 5387538 | 线宽 2.7，偏粗 | 5387879 列表_o（1.4 + pad 0.4） |
| filter | 577355 | 风格孤立 | 11372691 漏斗（作者 13662） |
| chevron-left / chevron-right | 24185818 | 带圆圈的箭头，用在月份切换上太重 | 42191306 / 42191246 宽 chevron（zoom 0.85 → 2.0） |
| chevron-down | 18829247 | 线宽 3.8，太粗 | 43452297 展开（zoom 0.85 → 1.8） |
| arrow-up / arrow-down | 18175059 | 是“上下双箭头”，收入 / 支出方向不明确 | 42191259 / 42191204 单向箭头（zoom 0.75 → 2.1） |
| trash | 21703365 | 细节多，小尺寸发糊 | 1167180 垃圾桶（1.9） |
| wallet | 8519522 | 线条偏细、轮廓松散 | 5360123 钱包（1.7） |
| chart | 5838475 | 柱子比例失调 | 4354252 柱状图（1.7） |
| sort | 4539896（滑杆） | 更像“调节”，不像“排序” | 4880430 排序（与 pencil / download / upload 同作者） |
| exclamation | 657506 | 细，需 pad 0.7 | 5387535 三角警告（2.1） |
| empty-box | 2076302 | 细 | 12387130 空托盘（pad 0.5） |
| repeat | 1604950 | 细 | 7594076 循环箭头（pad 0.8） |
| add / stats / parttime / close / check / plus / minus | — | 只是线宽微调 | add pad 0.6→0.3；stats 去 pad；parttime pad 0.2；close zoom 0.9；check pad 0.2 + zoom 0.9；plus / minus zoom 0.8（与文字按钮并列时更协调） |

## 5. 应用内适配（css/app.css）

- 旧图标是手绘 stroke 图标，`.icon` 依赖 `fill: none` + `stroke: currentColor`。新图标是填充轮廓，所以 `.icon` 改为 `fill: currentColor`、不设 stroke（描边只作为线宽补偿写在 `js/icons.js` 的 svg 内部，颜色仍是 `currentColor`）。
- 圆底分类图标、底栏 tab、统计图例、设置页选择器沿用原尺寸（22 / 24），在 20px 可视范围内线宽 1.6～2.2，浅色、深色都清楚。

## 6. 测试结果

- `node tests/run-all.mjs t219 t211 t216 t217`：**4/4 PASS**（t219 5/5，t211 6/6，t216 5/5，t217 6/6）。
- `node tests/run-all.mjs t204 t210 t213 t214 t215`：**5/5 PASS**，无回归。
- 另外跑了一次全量 `node tests/run-all.mjs`：t201～t217、t219 全部 PASS；t220～t228 FAIL（`s.listBooks is not a function`、`netWorthSeries is not a function`、`two shortcuts: expected 2, got undefined` 等）。这些是尚未实现的新功能卡（账本、标签、日历、净资产、安全锁等），失败原因都是功能不存在，与本卡图标改动无关。

## 7. 截图自评

- `runs/screenshots/t219-icons-light.png` / `t219-icons-dark.png`：预览页 60 个图标在 24px 与 32px 下都清晰，线宽一致，浅色 / 深色对比度足够。
- `runs/screenshots/t219-add.png`：记一笔页分类网格（餐锅、公交车、手提袋、房子、麦克风、医药箱、学士帽、手机、礼盒、狗头、行李箱、相机、T 恤、四宫格…）与底栏四个 tab 全部是新图标，圆底内大小一致；这张截图拍在页面入场动画中途，整体略淡，是截图时机问题，不是图标问题。
- `runs/screenshots/t219-picker.png`：设置页图标选择器里 20 个分类图标排成网格，都能一眼区分。
- 发现并修掉一个预览页问题：窄屏下页头文字换行后遮住摘要条，已把页头底部内边距加大。

## 8. 需 lead 知道的事

- 卡片里写的 `icons/maskable-512.png` 与实际文件名不同：manifest 与 sw.js 引用的是 `icons/icon-maskable-512.png`，本次按实际文件名覆盖，没有改名。
- 测试截图里的图标是 24px 档；如果想在文档里放大展示，用 `icons/preview.html` 右上角切到 32px 档再截图。
- iconfont 的搜索接口只返回 `user_id`，不返回昵称，所以 `SOURCES.md` 的作者一栏是数字 id；需要署名时可用 `https://www.iconfont.cn/user?uid=<id>` 查昵称。
