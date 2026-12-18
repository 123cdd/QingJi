# 轻记（qingji）· 安卓记账应用

一个为安卓手机设计的记账应用：**原生 HTML / CSS / ES modules，无运行时依赖**。**正式交付物是本地优先的安卓应用（APK）**：账目、预算与设置保存在手机本机（Capacitor Preferences），仅每日预算提示的天气文案会在开启后联网读取 Open-Meteo（需要 INTERNET 与 ACCESS_COARSE_LOCATION 权限）；通知使用 POST_NOTIFICATIONS，不申请精确或后台定位、不申请精确闹钟。浏览器模式（`localStorage`）与 PWA 能力保留用于开发、测试和“添加到主屏幕”使用。

- 五个页面：首页 `#/`、记一笔 `#/add`、明细 `#/list`、统计 `#/stats`、设置 `#/settings`，底部 Tab 栏切换，hash 路由；启动默认进首页。
- 功能：金额键盘记账、首页（本月概览 / 今日支出 / 快捷操作 / 最近记录 / 账户余额 / 本周小图 / 预算条 / 空态）、常用分类与最近记录、账户余额与初始余额、转账、模板记账、周期记账、标签、多账本、回收站与批量操作、日历视图、按日分组明细与搜索 / 筛选、编辑 / 删除（二次确认）、分类占比环图、每日支出柱状图、趋势图、净资产走势、月预算与分类预算、本月报告、分类管理（自定义 SVG 图标）、安全锁（PIN）、记账提醒、桌面快捷记账、外观（跟随系统 / 浅色 / 深色）、货币符号、JSON / CSV 导出与导入。
- 适配安卓：所有可点控件 ≥ 44×44 CSS px、输入框字号 ≥ 16px（防聚焦自动缩放）、安全区 `env(safe-area-inset-*)`、320px ～ 414px 多种视口均无横向溢出、深色模式全站适配、浏览器返回键先关闭对话框 / 弹层 / 展开面板再回退页面。
- 零 emoji：界面图标一律是 `js/icons.js` 里的线性 SVG（见「图标体系」），正文与 SVG 内都没有 emoji 字符。
- 多智能体协同：`tests/tNNN.mjs` 是每张任务卡的唯一验收契约（见文末对照表）。

## 2.0 改版要点

2.0 在原有四页的基础上重做了视觉与信息结构：统一的线性图标体系、渐变头卡（hero）、卡片分组与动效，并新增账户初始余额、常用分类、筛选、本月报告等功能。视觉规范与令牌见 [DESIGN.md](DESIGN.md)。

### 记一笔 `#/add`

- 头卡显示当前输入的金额大数字（字号 ≥ 32px，整数部分千分位），渐变随「支出 / 收入」切换。
- 分类网格 5 列，每个分类是 SVG 图标圆，选中项有可见的环。
- 「常用分类」：按最近记录的笔数排序的 chip，点一下即选中对应分类；没有记录时不显示。
- 「最近记录」：最多 3 条、最新在前，点一条把金额 / 分类 / 账户 / 备注回填到表单，再保存生成今天的新记录。
- 账户 chip 显示余额（余额 = 初始余额 + 收入 − 支出）。
- 「再记一笔」：保存后金额清零，分类 / 账户 / 备注保留，方便连续录入。

### 明细 `#/list`

- 渐变头卡汇总本月支出大数字、收入与结余；设置了月预算时显示预算进度、剩余金额与可用天数。
- 记录行带分类 SVG 图标圆，金额带正负号；今天的分组头带「今天」与星期。
- 筛选弹层（底部滑入的 sheet）：类型、分类、账户、金额区间、排序；筛选结果以摘要 + 角标显示，可一键清除；搜索与筛选可叠加。
- 空状态显示插画与「去记一笔」按钮；无记录的月份可直接跳回本月。
- 点行打开编辑对话框，可修改或删除（删除需确认）。

### 统计 `#/stats`

- **月模式**（默认）：环图中心显示合计与笔数，图例每行带占比条；每日支出柱状图整月天数、今天高亮、未来日期低柱，点按柱子显示当日金额；趋势图为支出 / 收入双系列折线。
- **本月报告**：日均支出、最大单笔、较上月变化、结余率、预计月末支出（按今天日期动态计算）。
- **年模式**：12 个月的分组柱状图 + 年度合计（支出 / 收入 / 结余）+ 月均支出；年模式下隐藏本月报告。
- 可切换月份与「支出 / 收入」。

### 设置 `#/settings`

- 概览头卡：品牌标识、今日 / 本月笔数、今日支出、本月支出、净资产。
- 分组卡片：账本（本月预算、账户管理、分类管理）/ 偏好（外观、货币单位）/ 数据（导入导出、清空）/ 关于（版本、存储占用、数据构成）。
- **账户初始余额**：账户管理弹层列出每个账户的余额（初始余额 + 收入 − 支出），点账户行可设置初始余额，保存后余额与净资产即时刷新。
- **分类自定义图标**：新增分类时从 SVG 图标选择器中点选图标（默认选中第一个，选中项高亮；选中工资 / 奖金 / 理财 / 红包等收入类图标时自动切换为收入类型）；自定义分类可隐藏、删除。
- 本月预算编辑面板：输入 / 保存、已花 / 剩余、进度条、日均可用。

### 返回键与历史记录

对话框、底部弹层、确认框以及设置页的分类编辑器在打开时都会压入一条浏览器历史记录（`js/ui.js` 的 `openModal()` / `openHistoryLayer()`），因此安卓返回键只关闭最上层的那个，不会离开当前页面；点「关闭」「取消」与按返回键走同一条路径（先回退历史记录，再由 `popstate` 统一清理），不会出现「点关闭后再按返回连退两页」。带着打开的对话框切换路由时，`js/app.js` 会先回退这些记录再导航，保持历史栈干净。

### 动效与质感

- 视图切换进入动画、头卡径向高光、按键 `:active` 缩放、保存后金额 pop、图表与预算进度条从 0 增长、弹层滑入 / 滑出。
- 全部动效通过 CSS 变量 `--ease` / `--dur` 统一节奏；系统开启「减少动态效果」（`prefers-reduced-motion: reduce`）时自动降级为无动画。

## 3.0 功能扩展（T-218 ~ T-231）

### 首页 `#/`

启动默认落在首页：问候与日期、本月概览（支出 / 收入 / 结余）、今日支出、快捷操作（记一笔 / 转账等）、最近记录、账户余额、本周支出小图、本月预算条，没有数据时显示引导空态。图标从 iconfont.cn（阿里矢量图标库）抓取的 60 个线性图标已全部替换（T-219，API 与名称不变，来源留证在 `runs/`）。

### 记账能力

- **转账**（T-220）：记一笔页新增「转账」类型，选择转出 → 转入账户，不计收支，列表 / 编辑 / 余额 / 统计都正确。
- **模板记账**（T-221）：把当前一笔存为命名模板，记一笔页模板区一键套用，可管理删除，随备份导出 / 导入。
- **周期记账**（T-222）：每日 / 每周 / 每月规则，启动时自动补记到期记录（带 `ruleId`、幂等），设置页可增删。
- **标签**（T-225）：记录可带多个标签（输入 / 建议 / 点 chip 移除），列表行显示，搜索可按标签找记录。
- **多账本**（T-224）：默认账本「日常」，可新建 / 改名 / 切换 / 删除；所有页面只看当前账本，备份含全部账本。
- **回收站 + 批量操作**（T-223）：删除先进回收站（可恢复 / 彻底删除 / 清空，30 天自动清理）；明细页编辑模式多选后批量改分类 / 删除。
- **分类图标只能点选**（T-218）：分类编辑器里图标从图标网格点选，不再手填图标名。
- **日历视图**（T-226）：明细页「明细 / 日历」切换，月历显示每天支出，点某天看当天明细。
- **资产走势 + 分类预算**（T-227）：统计页新增净资产卡片（近 12 个月月末折线）与分类预算卡片（可设置 / 清除）。
- **安全锁 + 记账提醒 + 桌面快捷记账**（T-228）：PIN 锁（盐 + SHA-256 校验）启动锁屏；每日提醒设置；manifest `shortcuts` 与 `?shortcut=` 直达。

### 本地优先 APK（T-230 / T-231）

- **存储适配层**（`js/storage.js`，T-230）：启动时选择后端——默认浏览器 `localStorage`；`?storage=async` 为异步后端（测试用）；Android 壳内走原生 Preferences 桥（`native/bridge.js` → `www/js/native-bridge.js`）。`store` 保持同步 API，页面隐藏 / 关闭时 `flush` 落盘。
- **APK 打包**（T-231）：`npm run build:apk` 依次生成 `www/`、`npx cap sync android`、Gradle `assembleDebug`，产出 `dist/qingji.apk` 与 `dist/INSTALL.md`。APK 是本地优先应用：账目、预算与设置存手机原生 Preferences；仅天气文案联网 Open-Meteo，声明 `INTERNET` 与 `ACCESS_COARSE_LOCATION`，通知权限 `POST_NOTIFICATIONS`；不申请精确/后台定位与精确闹钟。
- **顶部安全区**（T-232）：`--safe-top: env(safe-area-inset-top)` 应用到首页头、各页页头、记一笔头卡与设置页头卡，全面屏状态栏不再遮挡问候语。
- **设置页分页**（T-233）：设置页改为「账本 / 偏好 / 安全 / 数据 / 关于」五个页签，一次只显示一组，缩短页面篇幅；切换页签不改变 hash。
- **自定义选择面板**（T-234）：全站 13 处原生 `<select>` 弹窗替换为应用内 `picker-sheet`（外观 / 货币 / 分类类型 / 账户 / 分类 / 周期 / 分类预算），支持取消、遮罩与安卓返回键关闭且不改值。
- **自定义日期 / 时间选择器**（T-235）：记一笔 / 明细编辑 / 周期规则截止日期 / 记账提醒时间改用应用内月历与时间面板，含今天标记、翻月、清空与 24×60 时间选择。
- **每日预算提示**（T-253 / T-254）：按当日预算与消费节奏给出建议金额；当天天气文案可选用大致定位读取 Open-Meteo（失败静默降级，当天缓存一条）。每日预算提示通知与每日记账提醒共用每日本地通知能力，仍遵守原来的文案、tag 与排期约定。
- **原生桥与权限**（T-255）：`native/geo.js` 用 @capacitor/geolocation（checkPermissions / requestPermissions / getCurrentPosition，enableHighAccuracy:false，只申请 coarseLocation）；`native/notifications.js` 用 @capacitor/local-notifications（isExactNotification:false 的非精确每日本地通知）。build-www 用 esbuild 把两者打包到 `www/js/geo.js` 与 `www/js/notifications.js`；原生壳里分别由 `js/weather.js` 与 `js/reminders.js` 动态 import，浏览器仍走 navigator.geolocation 与 Service Worker 路径。

## 图标体系

全部图标来自 `js/icons.js`，共 **60 个** 24×24 线性 SVG（`viewBox="0 0 24 24"`、`stroke="currentColor"`、`stroke-width 1.8`、圆角端点、`fill="none"`），颜色跟随文字颜色，可通过 CSS 变量与 `color` 调色。图标路径来自 iconfont.cn（阿里矢量图标库），来源与抓取留证见 `runs/`（T-219）：

| 类别 | 数量 | 图标名 |
|---|---|---|
| 底部 Tab | 5（`home` 用 `house`） | `add` `list` `stats` `settings` |
| 分类 | 20 | `food` `transport` `shopping` `house` `fun` `medical` `edu` `phone` `gift` `pet` `travel` `digital` `clothes` `other` `salary` `bonus` `invest` `redpacket` `parttime` `other-income` |
| 功能 | 36 | `backspace` `calendar` `search` `filter` `chevron-left` `chevron-right` `chevron-down` `close` `check` `trash` `pencil` `download` `upload` `moon` `sun` `wallet` `cash` `wechat` `alipay` `card` `plus` `minus` `info` `budget` `category` `palette` `database` `sparkles` `receipt` `chart` `sort` `exclamation` `empty-box` `repeat` `arrow-up` `arrow-down` |

API：

```js
import { icon, iconEl, ICON_NAMES, hasIcon, categoryIconName } from './icons.js';

icon('food', { size: 20 });          // 返回 <svg>…</svg> 字符串（用于 innerHTML）
iconEl('food', { size: 20 });        // 返回 SVGGVGElement（用于 appendChild）
categoryIconName(category);          // 分类该用哪个图标：内置分类用 id，自定义分类用其 icon 字段，缺省回退 other / other-income
```

- 未知的图标名回退为 `other`；`ICON_NAMES` 列出全部可用图标，`hasIcon(name)` 用于校验。
- 分类图标圆：40px 圆底（分类颜色的 14% 透明底色）+ 22px 图标；记一笔页选中项再加描边环与右上角对勾角标。

**如何新增图标**：在 `js/icons.js` 的 `PATHS` 表里加一行 `名字: '<path d="…"/><circle …/>'`（坐标基于 24×24 网格，四周留 2～3 单位边距，只用 `path` / `circle` / `rect` / `ellipse` 等基本形状，不写 emoji、不写 `fill` 颜色），`ICON_NAMES` 与 `hasIcon()` 会自动包含它；在页面里用 `iconEl('名字')` 使用。如果希望它出现在设置页的分类图标选择器里，把名字加进 `js/views/settings.js` 的 `PICKER_ICONS`，并在 `ICON_LABELS` 里补一个中文名。

## 启动方式

需要 Node.js ≥ 20（仅用于本地静态服务器、测试与 APK 打包，应用本身不需要 Node）。

```bash
npm install        # 安装测试与打包依赖；仅预览应用可跳过
npm start          # = node server.mjs，默认端口 5173（可用 npm start -- 8080 或环境变量 PORT 改端口）
```

启动后终端会打印：

```
  local : http://127.0.0.1:5173/
  phone : http://192.168.x.x:5173/   (WLAN, same Wi-Fi)
```

浏览器打开 `http://localhost:5173` 即可使用（以 `server.mjs` 实际打印的端口为准）。

## 打包与安装安卓应用（本地优先 APK，推荐）

正式交付物是 `dist/qingji.apk`（应用名「轻记」，包名 `com.qingji.app`，版本 0.1.0）。本机需要 Android SDK（`ANDROID_HOME` 或 `%LOCALAPPDATA%\Android\Sdk`）与 JDK 21。

```bash
npm run build:apk   # = node scripts/build-apk.mjs：生成 www/ → npx cap sync android → Gradle assembleDebug → 复制到 dist/qingji.apk
```

- 产物：`dist/qingji.apk`（调试签名，可直接侧载）；构建日志写入 `dist/build.log`。
- 安装：把 APK 传到手机后用文件管理器点开安装（需允许“安装未知应用”），或 `adb install -r dist/qingji.apk`。详细步骤见 `dist/INSTALL.md`。
- 权限与联网：APK 声明 `INTERNET`（仅每日预算提示的天气文案请求 Open-Meteo）与 `ACCESS_COARSE_LOCATION`（大致定位，不申请精确/后台定位）；每日记账提醒与每日预算提示用 `POST_NOTIFICATIONS` 通知权限；不申请精确闹钟。账目、预算与设置只存手机原生 Preferences（Capacitor Preferences 桥），与浏览器 `localStorage` 互不相干。
- 重新打包只需再跑一次 `npm run build:apk`；`www/` 与 `android/` 中间产物不入库（见 `.gitignore`）。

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

- 存储适配层 `js/storage.js` 在启动时选择后端：
  - **APK（原生）**：Capacitor Preferences（`Preferences` 桥，`native/bridge.js` → `www/js/native-bridge.js`），存手机应用数据目录，不经过网络。
  - **浏览器默认**：`localStorage`，键名 `qingji.v1`（`localStorage` 是浏览器模式的数据位置）。
  - **`?storage=async`**：测试用异步后端（内存 + 带前缀的 `localStorage` 键，不写 `qingji.v1`）。
- 全部数据（记录、分类、预算、账户初始余额、模板、周期规则、账本、标签、回收站、设置等）都在同一份数据里，不经过任何服务器。
- 换浏览器、换设备、清除站点/应用数据或卸载应用都会**丢失数据**，请定期在设置页备份（JSON 备份含全部账本）。
- 设置页「数据」分组支持：
  - **导出 JSON 备份**：完整备份，可用「导入」原样恢复（合并导入或整体覆盖两种方式）。
  - **导出 CSV 表格**：给 Excel 等工具用，只含记录，不能用于导入。
  - **导入**：选择 JSON 文件 → 选择「合并导入」或「整体覆盖」→ 点「开始导入」。
  - **清空所有数据**：需要二次确认，不可恢复。

## 运行测试

```bash
npm test                                   # = node tests/run-all.mjs，运行全部 31 张卡（t201 … t231）
npm test -- t231                           # 只运行一张卡：等价于 node tests/run-all.mjs t231
node tests/run-all.mjs t204 t208 t210      # 也可以一次指定多张卡
```

- 测试使用 `playwright-core` 驱动**本机已安装的 Chrome / Edge**（Pixel 5 仿真、`locale=zh-CN`、`timezone=Asia/Shanghai`），不会下载浏览器。
- 每个测试文件自行启动临时静态服务器，无需先运行 `npm start`。
- 测试会生成 E2E 截图到 `runs/screenshots/`（不入库，例如 `t217-dark-list.png`、`t217-light-settings.png`）；退出码 `0` 表示全部通过。
- 纯逻辑卡（T-201 ~ T-203）不依赖浏览器，可单独运行：`node tests/t201.mjs`。
- T-231（APK 打包）是唯一依赖 Android SDK / JDK / Gradle 的测试：先成功执行 `npm run build:apk`，再跑 `node tests/t231.mjs`。

## 目录结构

```
index.html                 应用外壳：meta、首屏主题脚本、#view 视图容器、底部 Tab 栏、Service Worker 注册
css/app.css                全部样式：设计令牌（浅色 / 深色）、布局、通用组件、各页面样式、动效
js/app.js                  入口：store、hash 路由、ctx 注入、主题应用、返回键与对话框历史
js/storage.js              存储适配层：local / async / native 三种后端，同步门面 + flush，选择 window.__QINGJI_STORAGE_KIND__
js/icons.js                线性 SVG 图标库（60 个）：icon / iconEl / ICON_NAMES / categoryIconName
js/ui.js                   通用 UI：h() 建元素、对话框 openModal / confirmDialog、历史层 openHistoryLayer、toast
js/keypad.js               金额键盘状态机（纯函数）
js/charts.js               SVG 图表：环图 donutChart、每日柱状图 barChart、趋势图 trendChart（年度分组柱状图在 views/stats.js 内绘制）
js/money.js                金额：以“分”为整数存储、格式化
js/categories.js           内置分类（14 个支出 + 6 个收入）
js/domain.js               记录的创建、校验、规范化
js/stats.js                统计纯函数：月汇总、分类占比、每日序列、趋势、预算进度、账户余额、本月报告
js/store.js                存储层：经存储门面持久化（localStorage / 异步 / 原生桥）、CRUD、预算、账户初始余额、设置、导入导出、订阅
js/views/home.js           首页（#/）：问候与日期、本月概览、今日支出、快捷操作、最近记录、账户余额、本周小图、预算条
js/views/add.js            记一笔页（头卡、分类网格、常用分类、最近记录、账户余额）
js/views/list.js           明细页（头卡、按日分组、月份切换、搜索、筛选弹层、编辑对话框、空状态）
js/views/stats.js          统计页（月 / 年模式、环图 / 柱状图 / 趋势图、本月报告）
js/views/settings.js       设置页（概览头卡、预算、账户管理、分类管理与图标选择器、主题、货币、导入导出、关于）
sw.js                      Service Worker：预缓存全部文件，离线可用
manifest.webmanifest       PWA 清单
icons/                     应用图标（192 / 512，含 maskable）
server.mjs                 零依赖本地静态服务器（npm start）
scripts/build-www.mjs      生成 APK 用的 www/ 静态产物（仅相对路径，含 native-bridge.js / back-button.js）
scripts/build-apk.mjs      一键打包 APK：build-www → cap sync → gradlew assembleDebug → dist/qingji.apk + INSTALL.md
native/bridge.js           原生存储桥（Capacitor Preferences）：keys / get / set / remove
capacitor.config.json      Capacitor 配置：appId com.qingji.app、webDir www
android/                   Capacitor Android 工程（Gradle；中间产物不入库）
tests/                     每张卡的验收测试（e2e.mjs / harness.mjs 为辅助，run-all.mjs 全量运行）
loop.mjs                   多智能体循环脚本（verify：<卡号> 运行测试并记录结果）
prd.json / progress.txt    任务卡状态 / 执行经验（append-only）
runs/                      每次执行的 prompt、输出、verify 日志与截图（只读留证）
```

## 五个页面

| 页面 | 路由 | 功能 |
|---|---|---|
| 首页 | `#/` | 问候与日期、本月概览（支出 / 收入 / 结余）、今日支出、快捷操作、最近记录、账户余额、本周支出小图、预算条、空态；启动默认进入 |
| 记一笔 | `#/add` | 金额大数字头卡、金额键盘（最多 9 位整数 + 2 位小数）、支出 / 收入切换、常用分类、最近记录回填、分类网格、备注、账户（显示余额）、日期，保存后提示“已记一笔” |
| 明细 | `#/list` | 头卡汇总、月份切换、按日分组列表、搜索备注或分类、筛选弹层（类型 / 分类 / 账户 / 金额区间 / 排序）；点行打开编辑对话框，可修改或删除（删除需确认） |
| 统计 | `#/stats` | 月模式：环图 + 图例占比条、每日支出柱状图、支出 / 收入趋势、本月报告；年模式：12 个月分组柱状图与年度合计 |
| 设置 | `#/settings` | 概览头卡、本月预算与进度、账户管理（初始余额）、分类管理（SVG 图标选择器、隐藏、删除自定义）、外观（跟随系统 / 浅色 / 深色）、货币符号、导出 JSON / CSV、导入、清空数据、关于 |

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
| T-211 | 设计系统 + 图标库：js/icons.js 60 个线性 SVG、设计令牌、分类图标圆、应用图标 | `tests/t211.mjs` |
| T-212 | 账户余额 / 常用分类 / 月度报告（store 与 stats 的数据能力） | `tests/t212.mjs` |
| T-213 | 记一笔页 2.0：头卡金额、常用分类、最近记录、再记一笔、账户 chip 余额、动效 | `tests/t213.mjs` |
| T-214 | 明细页 2.0：头卡汇总、图标行、筛选弹层、筛选摘要、空状态 | `tests/t214.mjs` |
| T-215 | 统计页 2.0：月模式环图 / 柱状 / 趋势、本月报告、年模式 | `tests/t215.mjs` |
| T-216 | 设置页 2.0：概览头卡、分组列表、账户初始余额、分类图标选择器 | `tests/t216.mjs` |
| T-217 | 收尾审计 2.0：五种视口 × 四页、深色模式截图、返回键、零 emoji、导入导出回归、README / DESIGN.md | `tests/t217.mjs` |
| T-218 | 分类图标只能点选：去掉手填图标名输入框与重复按钮 | `tests/t218.mjs` |
| T-219 | 图标优化：从 iconfont.cn 抓取线性图标替换全部 60 个图标，API 与名称不变，来源留证 | `tests/t219.mjs` |
| T-220 | 转账：记一笔页新增转账类型（从→到两个账户），不计收支，列表 / 编辑 / 余额 / 统计正确 | `tests/t220.mjs` |
| T-221 | 模板记账：当前一笔存为命名模板，一键套用，可管理删除，随备份导出 / 导入 | `tests/t221.mjs` |
| T-222 | 周期记账：每日 / 每周 / 每月规则，启动时自动补记到期记录（幂等） | `tests/t222.mjs` |
| T-223 | 回收站 + 批量操作：删除先进回收站可恢复，明细页编辑模式多选批量改分类 / 删除 | `tests/t223.mjs` |
| T-224 | 多账本：默认账本「日常」，可新建 / 改名 / 切换 / 删除，所有页面只看当前账本 | `tests/t224.mjs` |
| T-225 | 标签：记录可带多个标签，列表行显示，搜索可按标签找记录 | `tests/t225.mjs` |
| T-226 | 日历视图：明细页「明细 / 日历」切换，月历显示每天支出，点某天看当天明细 | `tests/t226.mjs` |
| T-227 | 资产走势 + 分类预算：统计页净资产卡片（近 12 个月折线）与分类预算卡片 | `tests/t227.mjs` |
| T-228 | 安全锁 + 记账提醒 + 桌面快捷记账：PIN 锁屏、每日提醒、manifest shortcuts 与 `?shortcut=` 直达 | `tests/t228.mjs` |
| T-229 | 主页（首页）：问候与日期、本月概览、今日支出、快捷操作、最近记录、账户余额、本周小图、预算条、空态 | `tests/t229.mjs` |
| T-230 | 存储适配层：`js/storage.js` 启动时选择后端（localStorage / 异步 / 原生桥），store 保持同步 API | `tests/t230.mjs` |
| T-231 | 安卓 APK 打包：Capacitor 壳 + www 静态产物 + 原生 Preferences 桥，产出 `dist/qingji.apk` 与安装说明 | `tests/t231.mjs`（依赖 `npm run build:apk`） |

约定：卡片文字与测试不一致时以测试为准；实现者不修改 `tests/`、`prd.json`、`progress.txt`。
