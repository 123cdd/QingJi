# T-232 顶部安全区：首页/记一笔/设置页顶部避开状态栏与挖孔

你是「轻记（qingji）」安卓记账 PWA 项目的 implementer。工作目录：`C:\Users\29359\Desktop\多智能体协同\子智能体`

## 背景

用户截图反馈：在 Android APK（原生壳、状态栏透明/全面屏）里，首页顶部的问候语「下午好」被状态栏/挖孔遮住（见 `runs/screenshots` 相关反馈）。检查发现：

- `index.html` 的 meta viewport 已含 `viewport-fit=cover`。
- `css/app.css:573-585` 的 `.header` 已有 `padding-top: calc(8px + env(safe-area-inset-top));`，所以明细/统计页顶部没问题。
- 但首页 `.home-header`（`css/app.css:8017` 附近，`padding: 10px 16px 0;`）、记一笔 `.add-form`（`css/app.css:989-994`，`padding: 8px 16px 0;`）、设置页 `.settings-hero`（`css/app.css:5347-5365`，`margin: 12px 16px 0;`）没有考虑顶部安全区，因此被状态栏遮挡。

## 必读

- `tests/t232.mjs`（契约，以它为准）
- `css/app.css`（:root 令牌区约 15-56 行、`.header` 573-585 行、`.add-form` 989 行、`.settings-hero` 5347 行、`.home-header` 8017 行）
- `AGENTS.md`（实现要求）

## 允许修改的文件（allowed_paths）

- `css/app.css`

不要修改其他任何文件（tests/、js/、prd.json 等都不许动）。

## 必须做到

1. 在 `css/app.css` 的 `:root`（或 `:root, [data-theme="light"]` 令牌区）定义：
   `--safe-top: env(safe-area-inset-top, 0px);`
   （可加中文注释说明用于顶部安全区）。
2. `.header` 的顶部内边距改用该变量：`padding-top: calc(8px + var(--safe-top));`（替换原来的 env(...) 写法）。
3. `.home-header` 顶部内边距加入安全区：`padding: calc(10px + var(--safe-top)) 16px 0;`（原为 `padding: 10px 16px 0;`）。
4. `.add-form` 顶部内边距加入安全区：`padding: calc(8px + var(--safe-top)) 16px 0;`（原为 `padding: 8px 16px 0;`）。
5. `.settings-hero` 顶部外边距加入安全区：`margin: calc(12px + var(--safe-top)) 16px 0;`（原为 `margin: 12px 16px 0;`）。
6. 不改动其他布局/样式；不引入横向溢出；深色模式不受影响。设置页在 T-232 阶段还没有分页（T-233 随后做），当前结构不动。

注意：`padding` 简写里放 `calc(...)` 合法；确保不要破坏现有其它 padding 值（底部/左右）。

## 验证（必须全部通过）

```
node tests/run-all.mjs t232 t204 t210
```

（说明：lead 已把 t208/t216/t217/t223/t228 预改成 T-233 设置页分页的新契约，而 T-233 尚未实施，这些测试现在预期为红，不属于本卡范围，不要跑或不要据此改代码。）

## 交付

- 把报告写到 `runs/T-232-20261217-145200/agent-output.md`，内容包括：改动文件与行号、测试结果（每个文件 passed/failed 数量）、`git diff --check` 结果、任何契约问题。
- 不要 git commit。
- 最终回复给出摘要。
