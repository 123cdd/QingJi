T-205 implementer 汇报（agent: impl-t205）
改动文件（仅 allowed_paths，未 commit）：新建 js/keypad.js；重写 js/views/add.js；css/app.css 末尾追加记一笔页样式（`.tab {}` 与 `input, select, textarea {}` 保持原位，t204 仍 6/6）。分类按钮已带 data-name（lead 补充要求）。
T-205.5 失败点 "toast for zero amount" 的实测证据：第一次保存后 toast = ["已记一笔"]，store 1 条，金额复位 "0"；金额为 0 再点保存：toast = ["已记一笔", "请输入金额"]，store 仍 1 条 —— 行为正确；但 tests/e2e.mjs 的 text() 取 [data-testid="toast"] 的 .first()，而 ui.toast() 往共享 toast-host 追加、每条存活 2200ms，所以读到的是尚未消失的 “已记一笔”。
结论：测试错（lead 修测试：t205.5 改读最后一条 toast），实现无需改动。
