# 任务卡 T-228：安全锁、记账提醒、桌面快捷记账 —— PIN 锁（启动/回前台需解锁）、每日定时提醒、PWA 快捷方式直达支出/收入

你是本项目的 implementer。先读：`AGENTS.md`、`tests/t228.mjs`（本卡契约，以它为准）、`js/store.js`（settings 的读写；`hashPin` 需要存 salt+hash：用 Web Crypto `crypto.subtle.digest('SHA-256', salt + pin)`，hex 输出 64 字符；**绝不能存明文 PIN**）、`js/app.js`（启动流程、`visibilitychange`、路由；锁屏要盖在一切之上，解锁前不渲染业务视图或渲染但被遮住均可，但 `lock-screen` 必须在 DOM 中且可见）、`js/views/settings.js`（「安全」分组与行、`openModal` 表单）、`sw.js`、`manifest.webmanifest`、`index.html`、`css/app.css`、`DESIGN.md`。

## 允许修改的文件（仅这些）

- `js/store.js`、`js/app.js`、`js/views/settings.js`、`js/reminders.js`（新建）、`sw.js`、`manifest.webmanifest`、`index.html`、`css/app.css`、`DESIGN.md`

**禁止**修改其他任何文件。可以读测试、运行 `node tests/run-all.mjs t228`。

## 数据契约

- `settings.lock = { salt: string(16 hex), hash: string(64 hex) }` 或 `null`；`settings.reminder = { enabled: boolean, time: 'HH:MM' }`，缺省 `{ enabled: false, time: '21:30' }`。
- store API：`setLock(pin)`（4～8 位数字，生成随机 salt）、`verifyPin(pin)` → boolean、`clearLock()`、`getLock()`（不返回明文）、`getReminder()`/`setReminder({enabled,time})`。
- `js/reminders.js`：`requestReminderPermission()`、`scheduleDailyReminder(time)`：用 `Notification.requestPermission()` + Service Worker `registration.showNotification` 周期触发（浏览器没有可靠的本地定时通知；在 `sw.js` 里注册 `periodicsync`（周期至少 12h，manifest 加 `periodic_background_sync` 权限可选）并在触发时根据 `time` 判断是否弹通知；页面可见时用 `setInterval` 每分钟检查是否到点补发一次，作为兜底）。关闭提醒时 `unregister` periodicsync。

## 必须做到（以 tests/t228.mjs 为准）

1. 设置页新增「安全与提醒」组（`data-name="security"`）：行 `[data-testid="lock-open"]`（图标 `lock`，标题「应用锁」，副标题「未开启」/「已开启」）；行 `[data-testid="reminder-toggle"]`（checkbox 角色，标题「每日提醒」）；行/控件 `[data-testid="reminder-time"]`（`input type="time"`，提醒关闭时隐藏或禁用）。
2. 点 `lock-open` → `[data-testid="lock-dialog"]`（openModal，`closeOnBackdrop:false`）：`[data-testid="lock-pin"]`、`[data-testid="lock-confirm"]`（均 inputmode numeric / type=password，maxlength 8），中文错误（两次不一致、非 4～8 位数字），`[data-testid="lock-save"]`。开启后 toast「应用锁已开启」。
3. 有锁时：启动 → 显示全屏 `[data-testid="lock-screen"]`（盖住整个视口，z-index 最高）：数字键盘 `[data-testid="lock-digit-0"]`…`lock-digit-9`（每键 ≥44px）、删除键、输入指示点；输错 → `[data-testid="lock-error"]` 显示「PIN 错误」；输对 → 锁屏消失。`page.reload()` 后同样先锁屏。`visibilitychange` 回到前台且距上次解锁 ≥ 1 分钟时重新上锁（可选，测试不强制）。
4. 已开启时 `lock-open` 打开的对话框里有 `[data-testid="lock-disable"]` → 要求输入当前 PIN（`lock-pin`）→ `[data-testid="lock-disable-confirm"]` → 清除锁。
5. 提醒开关切换 → 请求通知权限（测试已预先授予）→ 保存 `{enabled:true, time}`；`reminder-time` 变更即时保存。
6. `manifest.webmanifest` 增加 `shortcuts`：两项，`url` 分别为 `/?shortcut=expense`、`/?shortcut=income`（或带 hash，但必须含 `shortcut=expense|income`），`name` 含「支出」/「收入」，`icons` 复用现有 192 图标。`sw.js` 文件内包含字符串 `periodicsync` 与 `showNotification`。
7. `js/app.js` 启动时读取 `location.search` 中的 `shortcut`：`expense` → 记一笔页支出模式；`income` → 记一笔页收入模式（`kind-income` 的 `aria-pressed="true"`）；进入后清理 URL 参数（history.replaceState）。无参数时行为不变。
8. 全部控件 ≥44px、`noOverflow` 通过、深色可读。

## 交付

完成后运行 `node tests/run-all.mjs t228 t209 t216 t217`，全绿后在最终回复里给出：改动文件清单、测试结果摘要、截图路径（`runs/screenshots/t228-*.png`，锁屏与设置各一张）、契约不合理之处。不要自己 commit。
