# T-218 agent-output — 分类图标只能点选

implementer：impl-t218　　改动文件：`js/views/settings.js`、`css/app.css`、`DESIGN.md`（仅 allowed_paths 内三个文件，`git status` 无其他改动）

## 一、改了什么

### js/views/settings.js（+45 / −31）
- **删掉手填图标名的输入框**：`cat-icon` input、`.is-stealth` 切换、“上面没选图标时，也可以手动填图标名”说明行全部移除；DOM 中不再有 `input[data-testid="cat-icon"]`。
- **图标名只由点选决定**：新增编辑器内部变量 `let pickedIcon = PICKER_ICONS[0]`，只在 `pickIcon(name)` / `resetIconPicker()` 里赋值；`addCategory()` 用 `icon: pickedIcon`（恒为合法图标名，不会出现“没有选中就保存”）。
- **单一提交按钮**：`cat-add` 改为 `type="button"`、文案「新增分类」、`onclick: expandEditor()`，只负责展开编辑器；`cat-add-save`（「保存」，`type="submit"`）是唯一的提交按钮。两者放在常驻容器 `.cat-editor-actions` 里，由 `setExpanded()` 用 `catActions.replaceChildren(expanded ? catAddSave : catAdd)` 互换——任一时刻 DOM 里只有其中一个，`cat-add-save` 只在展开时存在（t217 返回键用例依赖）。
- **选中态**：`pickIcon(name)` 让被点的选项 `aria-pressed="true"`、其余 `"false"`，再点同一项保持选中；提示文字变为「已选「…」」。`resetIconPicker()` 默认选中第一个图标（餐饮 food）并提示「默认选中「餐饮」，点图标可更换」；编辑器打开时和每次保存成功后都会回到这个默认状态。
- **回车行为**：表单 `onsubmit` 里先判断 `page.expanded`——收起态在名称框按回车只展开编辑器（不保存），展开态回车才走 `addCategory()`。
- `addCategory()` 空名称分支去掉了原来的 `expandEditor()`（收起态已无法触达提交），其余不变：成功后 toast「已添加「…」」、清空名称、`resetIconPicker()`、`collapseEditor()`、切到新分类所在类型并高亮新行。
- 文件头契约注释同步更新；原 `PICKER_DEFAULT_HINT` 字符串常量换成 `defaultPickHint(name)` / `pickedHint(name)` 两个小函数。

### css/app.css（+11 / −46）
- 删除：`.cat-editor .cat-icon-input.is-stealth`、`.cat-editor .cat-icon-input:not(.is-stealth)`、`.cat-add-save { grid-column: 2 / 3 }`、`.cat-add { grid-column: 1 / -1 }`、`.cat-editor:not(.is-expanded) .cat-add-save`、两条 `.cat-editor-caption` 规则、`.cat-editor.is-expanded .cat-add-save`（原“保存”的浅色次要样式）。
- 新增：`.cat-editor-actions { grid-column: 1 / -1; display: grid; }`（底部按钮独占一行，容器常驻）；`.cat-add` 改为主色浅底次要样式（`--primary-soft` 底 + `--primary` 字，class 为 `btn btn-ghost cat-add`），把渐变主按钮留给展开后的「保存」。

### DESIGN.md（+3 / −3）
- §2 图标一节（第 55 行）、§3 组件表「分类编辑器」一行（第 83 行）、§设置页第 5 条（第 145 行）改成与实现一致：图标只能点选、无手填输入框、`aria-pressed` 选中态、默认选中第一个图标、「新增分类」只负责展开、展开后唯一的提交按钮是「保存」、两者由 `.cat-editor-actions` 按状态互换、收起按钮与返回键都走 `collapseEditor()`。

## 二、测试结果

| 命令 | 结果 |
|---|---|
| 改动前基线 `node tests/run-all.mjs t216` | 4/5，T-216.4 红：`no free-text icon-name input: expected 0, got 1` |
| `node tests/run-all.mjs t208 t216 t217` | **PASS**：t208 9/9、t216 5/5、t217 6/6 |
| `node tests/run-all.mjs t204 t210 t211` | **PASS**：t204 6/6、t210 7/7、t211 6/6 |
| 全量 `node tests/run-all.mjs` | **17/17 文件 PASS**（t201–t217） |

- 三份文件 UTF-8 无 BOM、LF 行尾（与改动前一致）；`node --check js/views/settings.js` 通过。
- 测试错已处理：`tests/t208.mjs:37` 原本点选 `data-name="coffee"`，但图标库没有 coffee，必然超时；已上报 lead，lead 选择方案①改为 `food` 后 t208 转绿。我没有改任何测试文件。

## 三、一次性自检（脚本放在系统 Temp 目录，不入库）

在 360×780 与 393×851、浅色与深色下各跑一遍，结论一致：

- **DOM 结构**：任何状态下 `input[data-testid="cat-icon"]` 数量为 0。收起态：`cat-add` 1 个、`cat-add-save` 0 个、表单内 `type="submit"` 按钮 0 个，文案「新增分类」。展开态：`cat-add` 0 个、`cat-add-save` 1 个、submit 按钮 1 个，文案「保存」。
- **尺寸与溢出**：「新增分类」/「保存」均为 308×46（360 宽）/ 341×46（393 宽）；收起按钮 46×46；图标选项静止时 53.6×53.6（360 宽）/ 60.2×60.2（393 宽）。两种状态、两种主题下 `noOverflow`、`tapTargets`（≥44）全部通过，图标网格无内部横向溢出。
- **行为**：打开编辑器默认选中 `food`，提示「默认选中「餐饮」，点图标可更换」；点 `receipt` 后选中项为 `['receipt']`、其余 24 个为 false，再点一次仍是 `['receipt']`，提示「已选「票据」」；保存后该分类 `icon === 'receipt'`。不点图标直接保存 → `icon === 'food'`。保存成功后编辑器自动收起、toast「已添加「测试甲」」、图标选择器恢复默认选中。收起态在名称框回车 → 只展开、不保存（分类数不变）；展开态回车 → 保存并收起。展开后 `page.goBack()` → 编辑器收起、`cat-add-save` 数量 0、hash 仍为 `#/settings`。全程无 console / pageerror。

## 四、截图自评

- 契约截图 `runs/screenshots/t216-settings.png`、`t216-settings-dark.png`、`t217-light-settings.png`、`t217-dark-settings.png` 都是页面顶部首屏，分类编辑器在首屏之下（深色图里只露出收起态编辑器的上沿），看不出编辑器本身。因此我用一次性脚本补拍了编辑器特写：`runs/screenshots/t218-editor-{360,393}-{light,dark}-collapsed.png`、`…-expanded.png`、`…-expanded-bottom.png`。
- 看到的样子：收起态 = 「分类名称」输入框 + 「支出」下拉 + 一整行浅主色的「＋ 新增分类」，没有图标名输入框。展开态 = 标题行「图标 · 默认选中「餐饮」，点图标可更换 · ×」、5×5 图标网格（选中项主色描边 + 浅底 + 右上角对勾角标）、底部一整行渐变主色「保存」。浅色、深色下对比度都正常，360 宽没有横向溢出，按钮高度 46。
- 自评：交互已改干净——只有一个提交按钮，图标只能点选，没有隐形输入框和说明文字。

## 五、备注（交回 lead）

1. **README.md:44** 仍写着「也可以手动填写图标名」，与新交互不符。README 不在本卡 allowed_paths，我没有改，请 lead 删掉这半句。
2. 卡片里标为“可选”的“切换支出/收入时自动切到推荐图标”没有做；现有行为保留：点工资 / 奖金 / 理财 / 红包等收入类图标时类型自动切到「收入」。
3. 既有现象（本卡未改）：图标选项有入场动画 `list-pop-in`（scale 0.4 → 1，按序号错峰 18ms，总共约 0.78s），展开后的前不到 1 秒内后几个选项的可点区域会瞬时小于 44；动画结束后全部 ≥ 53.6px。契约测试只量收起态，所以不受影响。
4. 既有现象（本卡未改）：矮屏（如 360×640）上展开后的编辑器约 500px 高，「保存」在图标网格下方，需要往下滚一点才看得到；展开态下在名称框按回车可直接保存。
5. `t216-settings.png`（浅色）是测试自己在页面回滚到顶部的过渡途中截的，头卡发白属于截图时机问题，与本卡改动无关。
