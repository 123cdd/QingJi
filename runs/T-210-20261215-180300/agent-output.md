T-210 implementer 汇报（agent: impl-t210）
1. 改动文件：README.md（新建）、index.html、css/app.css、js/app.js、js/ui.js、js/views/list.js、js/views/stats.js。
2. verify：node tests/t210.mjs → 7/7，退出码 0；node tests/run-all.mjs → 10/10 文件通过。
3. 返回键修复：对话框打开时切换路由，closeAllModals() 返回残留历史条目数 n，app.js 先 history.go(-(n+1)) 再由 popstate 监听跳往目标路由。新版 Chrome 前进式导航也派发 popstate → ui.js 按“hash 是否与打开对话框时相同”区分返回与导航（曾用 history.length 导致 t206.6 变红，已改正；临时脚本验证单层/双层对话框、未知路由、返回只关对话框 5 个场景）。
4. 其他审计改动：.btn:active 去掉 scale(0.97)（<44px）；明细行备注最多两行 + title 全文；--on-danger 让深色模式危险按钮文字可读；index.html 加 color-scheme meta + 首屏主题脚本（手动深色不闪浅色）；月汇总 >9 字符金额自动缩小字号。
5. 与卡片不一致：① 卡片称局域网 http://<IP>:5173 可离线 —— 实际 SW 只在 https:// 或 http://localhost 注册；README 据实说明并给出 adb reverse / chrome 标志位 / HTTPS 三种办法；② 卡片写 run-all 9 个测试文件，实际 10 个（t201–t210）。
6. 未完成：320px 宽屏 12 字符金额（¥10000201.99）仍可能折行（不横向溢出）；未真机实测。
