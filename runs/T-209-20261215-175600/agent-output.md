T-209 implementer 汇报（agent: impl-t209）
1. 文件：新增 manifest.webmanifest、sw.js、icons/icon-192.png、icons/icon-512.png、icons/icon-maskable-512.png；修改 index.html（+8 行：mobile-web-app-capable、manifest 链接、apple-touch-icon、favicon 链接、内联经典脚本注册 sw.js）。临时图标脚本已删除，未 commit。
2. verify：node tests/t209.mjs → 6/6，退出码 0；run-all t204…t208 → 5/5。仓库外临时脚本实测离线打开 / 与 /index.html 均渲染 4 个 Tab，刷新后被 SW 接管，缓存 20 项，无错误。
3. 不一致：prd.json T-209 acceptance 写“js/app.js 注册 './sw.js'”，prompt 禁止改 js/ → 在 index.html 内联脚本注册（测试不检查位置）。
4. 自主决定：图标 = 蓝色渐变圆角方块 + 白“¥”（maskable 满底色、图形在安全区）；SW 安装时预缓存 20 个文件，导航网络优先/离线回退缓存，其他同源 GET 缓存优先 + 后台刷新；缓存名 qingji-v1。
5. 提醒：PRECACHE 是静态清单，新增 js 模块或改名需同步 sw.js；theme_color 固定浅色 #f6f7f9；未在真机验证“添加到主屏幕”。
6. 测试观察：改动前 t209 第 5 项会永久挂起（navigator.serviceWorker.ready 无超时），建议测试加超时。
