# AGENTS.md — 轻记（qingji）· 安卓记账 PWA

本项目是“文件总线 + 串行循环”多智能体实验的子项目。上层目录的全局约定（三条铁律、记忆通道）在这里同样生效，本文件只写本项目特有的部分。

## 项目一句话

一个适配安卓手机的记账应用：原生 HTML/CSS/ES modules，界面层无运行时依赖，hash 路由。Android 壳通过 Capacitor Preferences 做原生存储、Geolocation 取大致位置、Local Notifications 发每日本地通知。产品名 **轻记**，存储键 `qingji.v1`。

**交付形态（用户 2026-12-18 更新）**：交付物是**本地优先的安卓应用（APK）**，不是浏览器页面。浏览器（`npm start` / Playwright）只用于开发与测试；测试里可以用浏览器 `localStorage` 存数据，但交付的 APK 必须走原生存储（Capacitor Preferences 桥，见 T-230 / T-231）。记账、预算、设置等数据只保存在本机；只有每日预算提示的天气文案会在用户开启天气提示时联网读取 Open-Meteo（需要 `INTERNET` 权限），并使用大致定位（`ACCESS_COARSE_LOCATION`，不申请精确/后台定位、不申请精确闹钟）；每日预算提示与现有每日记账提醒的通知权限为 `POST_NOTIFICATIONS`。APK 由 `npm run build:apk` 产出到 `dist/qingji.apk`（安装说明 `dist/INSTALL.md`）。

## 谁可以写什么

| 角色 | 由谁担任 | 可写路径 |
|---|---|---|
| lead（主控） | DSH 根 agent（名为 `lead`） | 一切：`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs`、`tests/`、`server.mjs`、`package.json` |
| implementer（实现者） | DSH 子 agent（`subagent`，全新上下文，只拿到一张卡） | 仅当前卡 `allowed_paths` 列出的文件 |
| verifier（验收） | 脚本 `node loop.mjs verify <cardId>`（确定性程序，不是模型） | 不写产品代码；只写 `runs/<card>-<ts>/verify.log`、`prd.json` 状态、`progress.txt` 一行，PASS 时 `git commit` |

**implementer 绝对禁止**：修改 `tests/`、`prd.json`、`progress.txt`、`AGENTS.md`、`loop.mjs`、`server.mjs`、`package.json`，以及任何不在 `allowed_paths` 里的文件。可以**读**测试、**运行**测试，但不能改。

## 三条铁律

1. **没有 `verify` 不许开工。** 每张卡的 `verify` 是一条可执行命令，退出码 0 才算过。
2. **`verify` 不过不 commit、不标 `passes: true`。** 完成与否由命令判定，不由模型自称。
3. **同一时刻只有一张卡处于工作状态。** 文件总线没有锁，靠单写者 + 单活跃任务避免覆盖。

## 两个已知漏洞与本项目的对策

1. **verify 是状态检查，不是变更检查。** `loop.mjs verify` 先看 `git status -- <allowed_paths>`，为空直接判 NOOP（退出码 3），不标记、不提交。
2. **卡里的文字与 verify 不一致时，agent 会去满足 verify。** 对策：契约只写一处 —— `tests/tNNN.mjs`。卡片 `acceptance` 是测试的摘要；两者冲突时以测试为准，并立刻上报 lead 修卡（而不是绕过）。

## 记忆通道

- `prd.json`：任务状态（唯一的调度事实）。
- `progress.txt`：append-only 经验，`loop.mjs` 每轮追加 `<时间> | <卡号> | PASS/FAIL/NOOP | <经验>`。
- `runs/<card>-<ts>/`：每次执行的 `prompt.md`、`agent-output.md`、`verify.log`，只读留证。
- `runs/screenshots/`：E2E 截图（不入库）。

三者之外，不靠对话记忆传递任何东西。新实例启动时只读这三个地方。

## 本项目约定

- 契约在测试里：`tests/e2e.mjs` 定义选择器与辅助函数，`tests/harness.mjs` 定义断言；`node tests/run-all.mjs [t205]` 可全量或单卡运行。
- 实现要求：纯 ES modules；交互一律用 `click`（可同时支持 `touchstart`，但不能只监听 touch）；所有可点控件 ≥ 44×44 CSS px（含 `select`、`input`）；`input` 字号 ≥ 16px；文件 UTF-8 无 BOM；界面文案与错误文案为中文。
- 测试环境：`playwright-core` 驱动系统 Chrome/Edge（Pixel 5 仿真，`locale=zh-CN`，`timezone=Asia/Shanghai`），不下载浏览器。
- verify 红灯先判是“测试错”还是“实现错”：测试错由 lead 修测试并记入 `progress.txt`；实现错交回 implementer 重做。
