# 任务卡 T-219：图标优化 —— 从 iconfont.cn（阿里巴巴矢量图标库）抓取线性图标，替换全部 60 个图标

你是本项目的 implementer。先读：`AGENTS.md`、`tests/t219.mjs`（本卡契约）、`js/icons.js`（现有 60 个手绘线性图标与 `icon()/iconEl()/ICON_NAMES/hasIcon()/categoryIconName()` API）、`js/views/settings.js`（`PICKER_ICONS`、`ICON_LABELS`）、`css/app.css` 中与 `svg.icon` 相关的规则、`icons/` 目录、`DESIGN.md` §2 图标体系、`runs/probe-iconfont.mjs`（lead 已验证的抓取探针：headless Chrome 能通过反爬，搜索结果 API 返回 `show_svg`）。

用户原话：“优化图标，去阿里的素材库爬”。

## 已验证的抓取方法（lead 实测 2026-12-16）

- 直接请求 `https://www.iconfont.cn/api/icon/search.json?q=…` 会被阿里的反爬拦截（返回 HTML）；`web_fetch` 同样被拦。
- 用 `playwright-core` 驱动系统 Chrome（`C:/Program Files/Google/Chrome/Application/chrome.exe`，headless，UA 用桌面 Chrome，`locale: 'zh-CN'`）打开 `https://www.iconfont.cn/search/index?q=<关键词>&t=linear`（`t=linear` 线性 / `t=fill` 面性），并监听 `page.on('response')` 拦截 URL 含 `api/icon/search.json` 的响应，JSON 结构：
  `data.icons[] = { id, name, user_id, fills, path_attributes, show_svg, font_class, repositorie_id, ... }`，其中 `show_svg` 是完整 SVG 字符串（`viewBox="0 0 1024 1024"`，路径带 `p-id="..."`、`fill="#272636"` 等）。
- 关键词用中文，结果每页约 54 个；每页加载约需 5～6 秒。

## 允许修改的文件（仅这些）

- `js/icons.js`
- `css/app.css`
- `icons/fetch-iconfont.mjs`（抓取脚本，可重复运行）
- `icons/SOURCES.md`（来源留证）
- `icons/preview.html`（全部图标预览网格，开发用，不进应用路由）
- `icons/icon-192.png`、`icons/icon-512.png`、`icons/maskable-512.png`（PWA 应用图标，可用 Playwright 渲染 SVG 重新生成）
- `DESIGN.md`

**禁止**修改 `tests/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs`、`server.mjs`、`package.json`、`README.md`、`index.html`、`js/` 下其他文件、`manifest` 引用的文件名。可以读、可以跑测试。

## 必须做到（以 tests/t219.mjs 为准）

1. **60 个既有图标名全部保留**，API 签名不变。新图标来自 iconfont 的**线性**（`t=linear`）图标，整套风格统一（线宽相近、同一作者/同一套优先）。
2. **每个图标的图形**：从 `show_svg` 提取内部 `<path>`（可含 `rect/circle` 等），去掉 `class="icon"`、`style=…`、`p-id=…`、`fill="#xxx"`、`version`、`t` 等残留属性；`icon()` 输出 `<svg viewBox="0 0 1024 1024" width=size height=size class="icon" fill="currentColor" aria-hidden="true" focusable="false">…</svg>`（或把坐标等比缩放到 24 网格，二选一，但要保证 `fill="currentColor"` 出现在输出里，且没有硬编码 `fill="#…"`）。单图标体积 < 6KB（超过就换一个更简洁的候选）。
3. **候选筛选**：`fills === 1`（单色）、路径数 ≤ 3、`show_svg.length` < 4000；每个关键词取前 8 个候选，自动选第一个满足条件的，但**必须人工看图**：用 `icons/preview.html` 网格 + `read_image` 看截图，明显不像（如选到“面性”色块、比例失调、太复杂）就换候选，直到 60 个都顺眼。
4. **关键词映射**（可微调，多试几个同义词）：
   `add→记账 / 添加`，`list→明细 / 列表`，`stats→统计 / 图表`，`settings→设置 / 齿轮`，`food→餐饮 / 食物`，`transport→交通 / 公交`，`shopping→购物 / 购物袋`，`house→居住 / 房子`，`fun→娱乐 / 游戏手柄`，`medical→医疗 / 药丸`，`edu→教育 / 书本`，`phone→通讯 / 手机`，`gift→礼物 / 礼盒`，`pet→宠物 / 爪印`，`travel→旅行 / 行李箱 / 飞机`，`digital→数码 / 电脑`，`clothes→服饰 / 衣服`，`other→其他 / 更多`，`salary→工资 / 薪水`，`bonus→奖金`，`invest→理财 / 投资`，`redpacket→红包`，`parttime→兼职 / 外快`，`other-income→收入 / 收款`，`backspace→退格 / 删除键`，`calendar→日历`，`search→搜索`，`filter→筛选 / 漏斗`，`chevron-left/right/down→箭头 左/右/下`，`close→关闭 / 叉`，`check→对勾 / 完成`，`trash→删除 / 垃圾桶`，`pencil→编辑 / 铅笔`，`download→下载`，`upload→上传`，`moon→月亮`，`sun→太阳`，`wallet→钱包`，`cash→现金 / 钞票`，`wechat→微信`，`alipay→支付宝`，`card→银行卡`，`plus→加号`，`minus→减号`，`info→信息 / 提示`，`budget→预算`，`category→分类`，`palette→主题 / 调色板`，`database→数据 / 存储`，`sparkles→闪亮 / 星光`，`receipt→小票 / 账单`，`chart→柱状图`，`sort→排序`，`exclamation→感叹号 / 警告`，`empty-box→空 / 空盒子`，`repeat→循环 / 转换`，`arrow-up/down→箭头 上/下`。
5. **来源留证** `icons/SOURCES.md`：表格，每行 `| <图标名> | <iconfont id> | <作者 user_id 或昵称> | <关键词> |`，60 行以上；文件开头注明“抓取自 iconfont.cn，版权归原作者所有，商用前请核对各图标授权”。
6. **`icons/fetch-iconfont.mjs`**：把关键词→候选→选中的流程写成可重复运行的脚本（参数化关键词与输出路径），不要把一次性命令散落在 shell 历史里。
7. **`icons/preview.html`**：静态页面（可直接被 `server.mjs` 服务），用 ES module 引入 `/js/icons.js`，把 `ICON_NAMES` 全部渲染成 `.icon-cell[data-name]` 网格（名称 + svg，24/32 两种尺寸），浅色/深色都要好看。
8. **应用内回归**：底栏四个 tab、记一笔页分类网格、设置页图标选择器、明细页分类圆图标、统计页图例都显示新图标；`css/app.css` 里如有针对旧 stroke 图标的规则（如 `stroke-width`）需要适配。
9. **PWA 图标**：用新图标（如 `wallet` 或 `receipt`）+ 品牌渐变背景重新渲染 `icon-192/512/maskable-512`（Playwright 截图即可）。
10. 完成后用 `read_image` 看 `runs/screenshots/t219-icons-light.png`、`t219-icons-dark.png`、`t219-add.png`、`t219-picker.png`，不好看就继续换候选。

## 完成标准

`node tests/run-all.mjs t219 t211 t216 t217` 全绿，且 `node tests/run-all.mjs t204 t210 t213 t214 t215` 不回归。红灯先判断是测试错还是实现错：测试错不要改测试，写进报告交回 lead；实现错自己修到绿。

## 约束

纯 ES modules；UTF-8 无 BOM；无新增依赖（只用已有的 `playwright-core`）；不改任何现有 `data-testid` 与文案；不渲染 emoji；图标文件内不出现硬编码颜色。

## 交付

写 `runs/T-219-20261216-141909/agent-output.md`：抓取方法、每个图标的来源、换了哪些候选及原因、测试结果、截图自评。最后回复一段简短总结。
