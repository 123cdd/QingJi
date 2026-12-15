# 轻记（qingji）· 安卓记账 PWA

一个为安卓手机设计的记账应用：**原生 HTML / CSS / ES modules，无构建步骤、无运行时依赖**，数据保存在浏览器 `localStorage`，可“添加到主屏幕”作为 PWA 离线使用。

- 四个页面：记一笔 `#/add`、明细 `#/list`、统计 `#/stats`、设置 `#/settings`，底部 Tab 栏切换，hash 路由。
- 功能：金额键盘记账、按日分组明细与搜索、编辑 / 删除（二次确认）、分类占比环图、每日支出柱状图、近 6 个月趋势、月预算、分类管理、外观（跟随系统 / 浅色 / 深色）、货币符号、JSON / CSV 导出与导入。
- 适配安卓：所有可点控件 ≥ 44×44 CSS px、输入框字号 ≥ 16px（防聚焦自动缩放）、安全区 `env(safe-area-inset-*)`、横屏与 320px 窄屏均无横向溢出、深色模式跟随系统、浏览器返回键先关闭对话框再回退页面。
- 多智能体协同：`tests/tNNN.mjs` 是每张任务卡的唯一验收契约（见文末对照表）。

## 启动方式

需要 Node.js ≥ 20（仅用于本地静态服务器与测试，应用本身不需要 Node）。

```bash
npm install        # 只安装 playwright-core，供运行测试使用；仅预览应用可跳过
npm start          # = node server.mjs，默认端口 5173（可用 npm start -- 8080 或环境变量 PORT 改端口）
```

启动后终端会打印：

```
  local : http://127.0.0.1:5173/
  phone : http://192.168.x.x:5173/   (WLAN, same Wi-Fi)
```

浏览器打开 `http://localhost:5173` 即可使用（以 `server.mjs` 实际打印的端口为准）。

## 安装到安卓手机（PWA）

1. 让手机与电脑连接**同一个 Wi-Fi**。
2. 在电脑上运行 `npm start`，终端会打印一个 `phone : http://<局域网IP>:5173/` 地址。
3. 用手机 Chrome 打开该地址，点 Chrome 菜单 → **“添加到主屏幕”**（满足安装条件时显示为 **“安装应用”**），按提示确认。
4. 从主屏幕图标启动即可使用；Service Worker（`sw.js`）注册成功后会缓存全部文件，之后**断网也能离线使用**，联网打开时自动更新缓存。

> **重要：Service Worker 只能在“安全来源”下注册**（`https://` 或 `http://localhost`）。手机通过局域网 `http://192.168.x.x:5173` 访问时，Chrome 视其为不安全来源，`navigator.serviceWorker` 不可用：页面能正常使用，但**不会缓存、不能离线**，也只有“添加到主屏幕”而没有“安装应用”。要让手机获得完整的离线 PWA 体验，任选一种方式：
>
> - **USB 数据线（推荐）**：手机开启 USB 调试，在电脑上执行 `adb reverse tcp:5173 tcp:5173`，然后在手机 Chrome 打开 `http://localhost:5173/`（`localhost` 是安全来源，Service Worker 正常注册）。
> - **Chrome 标志位**：手机 Chrome 打开 `chrome://flags/#unsafely-treat-insecure-origin-as-secure`，填入 `http://<局域网IP>:5173` 并启用，重启浏览器后再打开该地址（仅供开发调试）。
> - **HTTPS**：用反向代理或内网穿透工具给应用套上 `https://` 域名后访问。

## 数据存储说明

- 全部数据（记录、分类、预算、设置）保存在**当前浏览器**的 `localStorage`，键名为 `qingji.v1`，不经过任何服务器。
- 换浏览器、换设备、清除站点数据或卸载 PWA 都会**丢失数据**，请定期在设置页备份。
- 设置页“数据”区域支持：
  - **导出 JSON 备份**：完整备份，可用“导入”原样恢复（合并或整体覆盖两种方式）。
  - **导出 CSV 表格**：给 Excel 等工具用，只含记录，不能用于导入。
  - **导入**：选择 JSON 文件 → 选择“合并导入”或“整体覆盖” → 点“导入”。
  - **清空所有数据**：需要二次确认，不可恢复。

## 运行测试

```bash
npm test                          # = node tests/run-all.mjs，运行全部 10 张卡（t201 … t210）
npm test -- t205                  # 只运行一张卡：等价于 node tests/run-all.mjs t205
```

- 测试使用 `playwright-core` 驱动**本机已安装的 Chrome / Edge**（Pixel 5 仿真、`locale=zh-CN`、`timezone=Asia/Shanghai`），不会下载浏览器。
- 每个测试文件自行启动临时静态服务器，无需先运行 `npm start`。
- 测试会生成 E2E 截图到 `runs/screenshots/`（不入库）；退出码 `0` 表示全部通过。
- 纯逻辑卡（T-201 ~ T-203）不依赖浏览器，可单独运行：`node tests/t201.mjs`。

## 目录结构

```
index.html                 应用外壳：meta、#view 视图容器、底部 Tab 栏、Service Worker 注册
css/app.css                全部样式：主题变量（浅色 / 深色）、布局、通用组件、各页面样式
js/app.js                  入口：store、hash 路由、ctx 注入、主题应用、返回键与对话框历史
js/ui.js                   通用 UI：h() 建元素、对话框 openModal / confirmDialog、toast
js/keypad.js               金额键盘状态机（纯函数）
js/charts.js               SVG 图表：环图、每日柱状图、趋势图
js/money.js                金额：以“分”为整数存储、格式化
js/categories.js           内置分类（14 个支出 + 6 个收入）
js/domain.js               记录的创建、校验、规范化
js/stats.js                统计纯函数：月汇总、分类占比、每日序列、趋势、预算进度
js/store.js                存储层：localStorage 持久化、CRUD、预算、设置、导入导出、订阅
js/views/add.js            记一笔页
js/views/list.js           明细页（按日分组、月份切换、搜索、编辑对话框）
js/views/stats.js          统计页（环图 / 柱状图 / 趋势）
js/views/settings.js       设置页（预算、分类管理、主题、货币、导入导出、清空）
sw.js                      Service Worker：预缓存全部文件，离线可用
manifest.webmanifest       PWA 清单
icons/                     应用图标（192 / 512）
server.mjs                 零依赖本地静态服务器（npm start）
tests/                     每张卡的验收测试（e2e.mjs / harness.mjs 为辅助，run-all.mjs 全量运行）
loop.mjs                   多智能体循环脚本（verify：<卡号> 运行测试并记录结果）
prd.json / progress.txt    任务卡状态 / 执行经验（append-only）
runs/                      每次执行的 prompt、输出、verify 日志与截图（只读留证）
```

## 四个页面

| 页面 | 路由 | 功能 |
|---|---|---|
| 记一笔 | `#/add` | 金额键盘（最多 9 位整数 + 2 位小数）、支出 / 收入切换、分类网格、备注、账户、日期，保存后提示“已记一笔” |
| 明细 | `#/list` | 月份切换、本月支出 / 收入 / 结余汇总、按日分组列表、搜索备注或分类；点行打开编辑对话框，可修改或删除（删除需确认） |
| 统计 | `#/stats` | 本月汇总、分类占比环图 + 图例、每日支出柱状图、近 6 个月支出 / 收入趋势；可切换月份与支出 / 收入 |
| 设置 | `#/settings` | 本月预算与进度、分类管理（新增 / 隐藏 / 删除自定义）、外观（跟随系统 / 浅色 / 深色）、货币符号、导出 JSON / CSV、导入、清空数据 |

## 卡片 / 测试对照

| 卡片 | 一句话 | 测试 |
|---|---|---|
| T-201 | 领域模型：金额、分类、记录 | `tests/t201.mjs` |
| T-202 | 存储层：localStorage 持久化、CRUD、分类、预算、设置、导入导出、订阅 | `tests/t202.mjs` |
| T-203 | 统计层：月汇总、分类占比、每日序列、趋势、预算进度 | `tests/t203.mjs` |
| T-204 | 应用外壳：index.html、css/app.css、hash 路由、ui.js、视图占位 | `tests/t204.mjs` |
| T-205 | 记一笔页：金额键盘 + 记一笔表单 | `tests/t205.mjs` |
| T-206 | 明细页：按日分组、月份切换、搜索、编辑对话框、删除确认 | `tests/t206.mjs` |
| T-207 | 统计页：SVG 环图 / 每日柱状 / 6 个月趋势 | `tests/t207.mjs` |
| T-208 | 设置页：预算、分类管理、主题、货币符号、导出 / 导入、清空 | `tests/t208.mjs` |
| T-209 | PWA：manifest、图标、Service Worker 离线缓存、元信息 | `tests/t209.mjs` |
| T-210 | 安卓适配总审计：多视口无溢出、点击目标 ≥44px、深色模式、返回键、极端数据、完整回归 | `tests/t210.mjs`（verify 为 `node tests/run-all.mjs` 全量） |

约定：卡片文字与测试不一致时以测试为准；实现者不修改 `tests/`、`prd.json`、`progress.txt`。
