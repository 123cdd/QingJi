// lead 一次性脚本：向 prd.json 追加 T-229 / T-230 / T-231 三张卡（已存在则跳过），并建 runs 目录
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
const prd = JSON.parse(readFileSync('prd.json', 'utf8'));
const TS = '20261217-100700';
const cards = [
  {
    id: 'T-229', title: '主页面（首页）：问候与日期、本月概览、今日支出、快捷操作、最近记录、账户余额、本周小图、预算条、空态', priority: 1,
    allowed_paths: ['index.html', 'js/app.js', 'js/views/home.js', 'js/icons.js', 'css/app.css', 'DESIGN.md'],
    verify: 'node tests/run-all.mjs t229',
    acceptance: ['启动进入 #/（home），底栏 5 个 tab，tab-home 为当前项，问候语与日期', '本月支出/收入/结余、今日支出、较上月对比', '快捷操作：记支出/记收入/转账进入记一笔页并选中对应类型', '最近记录复用 record-row，只列本月；查看全部进入明细', '账户余额、本周 7 根柱子（今天高亮）、预算条', '空数据空态；控件 ≥44px、无溢出、无 JS 错误'],
  },
  {
    id: 'T-230', title: '存储适配层：js/storage.js 在启动时选择后端（localStorage / 异步 / 原生桥），store 保持同步 API', priority: 1,
    allowed_paths: ['js/storage.js', 'js/store.js', 'js/app.js', 'css/app.css', 'DESIGN.md'],
    verify: 'node tests/run-all.mjs t230',
    acceptance: ['createStorageFacade({load,save,onError}) 提供同步 getItem/setItem/removeItem/flush，写合并，save 抛错走 onError', 'createAppStorage() 按环境选后端并暴露 __QINGJI_STORAGE_KIND__ 与 __qingjiStorage.flush', '?storage=async 与 Capacitor 原生两种模式下数据不经 qingji.v1 且跨刷新保留', '默认浏览器环境行为不变'],
  },
  {
    id: 'T-231', title: '离线 APK 打包：Capacitor 壳 + www 静态产物 + 原生 Preferences 存储桥，产出 dist/qingji.apk 与安装说明', priority: 1,
    allowed_paths: ['package.json', 'package-lock.json', 'capacitor.config.json', 'scripts/', 'native/', 'android/', 'www/', 'dist/', '.gitignore', 'js/app.js', 'js/storage.js'],
    verify: 'node scripts/build-apk.mjs && node tests/t231.mjs',
    acceptance: ['dist/qingji.apk 存在，包名 com.qingji.app，有应用名与启动 Activity，不申请网络权限', 'APK 内 assets/public 含 index.html、app.js、storage.js、native-bridge.js、css、manifest，不含 tests/runs/scripts', 'www/ 纯静态、相对路径、无外部域名；native-bridge.js 走 Capacitor Preferences', 'capacitor.config.json 正确；android 工程已生成；strings.xml 含「轻记」', 'package.json 有 build:apk；.gitignore 忽略依赖与中间产物但不忽略 dist；dist/INSTALL.md'],
  },
];
for (const c of cards) {
  if (prd.stories.some((s) => s.id === c.id)) { console.log('skip', c.id); continue; }
  prd.stories.push({ ...c, passes: false, attempted: 0 });
  mkdirSync(`runs/${c.id}-${TS}`, { recursive: true });
  console.log('added', c.id);
}
writeFileSync('prd.json', JSON.stringify(prd, null, 2) + '\n');
console.log('stories:', prd.stories.length, 'passes:', prd.stories.filter((s) => s.passes).length);
