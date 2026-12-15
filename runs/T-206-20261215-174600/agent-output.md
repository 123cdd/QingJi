T-206 implementer 汇报（agent: impl-t206）
1. 改动文件：重写 js/views/list.js；css/app.css 末尾追加明细页样式（月份栏/月汇总/搜索/按日分组/记录行/编辑对话框/.btn-outline-danger）；js/ui.js 未改动。
2. verify：node tests/t206.mjs → 6/6，退出码 0；node tests/run-all.mjs t204 t205 → 2/2 PASS。
3. 无卡片/测试不一致。自主决定：①保存/删除成功后先 modal.close()（走 history.back()）再本页内重建列表，不调用 ctx.refresh()（避免 unmount→closeAllModals 抢在 popstate 前关闭、在历史里遗留 modal 条目，并保留搜索内容与滚动位置）；②编辑框 closeOnBackdrop:false；③删除按钮用 .btn-outline-danger。
4. 其他细节：加了收支类型切换 edit-kind-expense/edit-kind-income；组头“15日 今天/周二 + 支 ¥x（· 收 ¥y）”；收入绿色带 +；月汇总多“结余”与“共 N 笔”；空状态区分两种文案；行支持 Enter/空格打开。
5. 遗留疑问（lead 待处理）：对话框打开时点底部 Tab 切路由，app.js 的 closeAllModals() 不回退历史，会遗留一条 modal 历史条目，返回键需多按一次才离开 #/list。
