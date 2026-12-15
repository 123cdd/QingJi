T-208 implementer 汇报（agent: impl-t208）
1. 改动文件：js/views/settings.js（重写为完整设置页）、css/app.css（末尾追加 314 行设置页样式）；js/ui.js 未改。
2. verify：node tests/t208.mjs → 9/9，退出码 0；run-all t204 t205 t206 t207 → 4/4。只读试跑 t210：2/3/4 通过，仅 1 因 README 不存在失败（下一张卡）。
3. 不一致：prd.json T-208 acceptance 写 budget-input 为 number 类型，卡片/测试要求 type="text" inputmode="decimal"（按测试实现）；测试截图名 't207-settings' 为笔误。
4. 自主决定：预算按当前月保存、预填；留空/0 取消预算；非法提示「请输入正确的预算金额」；隐藏分类用 role=switch 按钮（aria-checked）；删除分类：被使用直接提示，否则二次确认；导入默认合并；导入/清空后 ctx.refresh()；CSV 导出前置 UTF-8 BOM；导入单选框为透明铺满整项的 chip；unmount 时 closeAllModals 兜底。
5. 未完成/疑问：无。
