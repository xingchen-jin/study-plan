# 技术文档 · Study Planner

本文档面向开发者与需要了解实现细节的用户。常规安装与使用请回到 [README](../README.md)。

---

## 一、技术栈与架构

- **React 18 + TypeScript + Vite 5**：纯前端单页应用，无后端服务与账号体系。
- **状态与存储**：全局状态集中在 `src/store.tsx`（Context + `commit` 统一入口）；持久化使用 IndexedDB（库名 `study-plan-db`，对象仓库 `kv`，主键 `app-data`）+ localStorage 镜像，写入防抖 200ms。
- **PWA**：`public/manifest.webmanifest` + `public/sw.js`。构建配置 `base: './'` 使用相对路径，可部署在任意子目录；Service Worker 仅缓存 `/assets/`、`/icons/` 与 manifest，导航请求网络优先，仅在 `import.meta.env.PROD` 时注册，开发模式会主动注销并清理旧缓存，避免缓存 Vite 模块导致重复 React 实例。
- **错误兜底**：`src/main.tsx` 外层包裹 `ErrorBoundary`；`migrate()` 对本地数据做全字段归一化并写回，防止旧数据或脏数据导致白屏。

### 项目结构

```text
study-plan/
├── index.html                 入口 HTML
├── seed.html                  演示数据注入页（开发 / 预览时写入一整套示例数据）
├── docs/TECHNICAL.md          本文档
├── docs/screenshots/          README 使用的界面截图（源文件）
├── public/
│   ├── manifest.webmanifest   PWA manifest
│   ├── sw.js                  Service Worker
│   └── icons/                 应用图标
├── src/
│   ├── main.tsx               入口、Service Worker 注册
│   ├── App.tsx                整体布局、导航、主题变量应用
│   ├── store.tsx              全局状态、数据迁移、连续番茄与持久化
│   ├── local.tsx              本地文件夹自动保存调度、背景图状态
│   ├── db.ts                  IndexedDB 通用键值封装
│   ├── types.ts               类型定义、默认设置、主题 / 模式元信息
│   ├── styles.css             全部样式（流体排版、外观变量、响应式布局）
│   ├── lib/
│   │   ├── date.ts            日期键与格式化工具
│   │   ├── progress.ts        进度、周期键、达标判定、集合汇总
│   │   ├── notify.ts          系统通知、提示音、标签页闪烁
│   │   ├── useNow.ts          当前时间 hook
│   │   ├── localfs.ts         本地文件夹读写引擎、备份轮转、冲突处理
│   │   └── background.ts      背景图压缩与 Blob 存取
│   ├── pages/                 今日 / 计划集 / 统计 / 设置
│   └── components/            编辑器、目标行、详情面板、计时层、提示音调度、图标、图表、通用 UI
└── scripts/                   自动化验证脚本（见第七节）
```

---

## 二、数据模型

### 1. 计划集（`PlanNode`）

只承载分类属性：`id / parentId / name / color / icon / createdAt / childKind / doneAt`。

- `childKind`：`node`（只含子集合）或 `item`（只含目标），空集合为 `null`，放入第一种内容后由 `migrate()` 锁定。
- `doneAt`：手动标记完成时间；`inDoneBranch()` 会沿祖先链检查，集合完成后其下目标不再进入今日提醒；`duplicateNode()` 不继承完成态。

### 2. 计划元 / 目标（`PlanItem`）

时间维度、完成方式与时长都挂在目标自身：

- `scope`：`daily`（周期键=当天日期）、`weekly`（周期键=该周周一）、`due`（周期键恒为 `ALL`，仅允许任务模式）、`general`（周期键=`G+轮次`，每完成一次进入下一轮）。
- `mode`：`timer`（累计专注 ≥ 目标时长）、`task`（任务全部勾选且至少一条）、`mixed`（时长与任务同时满足才达标，忽略并拒绝手动完成）；`due` 强制 `task`。
- `targetMinutes`：目标时长；`pomoMinutes`：单段番茄覆盖值（0 表示跟随全局 `focusMinutes`）。
- `tasks`：任务清单；`order / createdAt`：排序与创建时间。

### 3. 学习记录与派生完成

`StudyRecord` 的 `kind` 分为 `focus / task / manual / done`：

- `computeProgress(item, records, periodKey?)` 按周期键汇总专注秒数、任务勾选与手动完成标记，输出 `ratio / done / timeDone / taskDone`。
- `syncDone(d)` 在每次提交后自动派生 `done` 记录：周期内达标则补一条 `done`，不达标则移除旧的 `done`，保证统计次数与进度一致。
- 删除集合会连带子集合、目标与历史记录；删除目标会移除其记录与进行中的计时器。

### 4. 迁移与归一化

`src/store.tsx` 的 `migrate()` 负责：

- 修复缺失 / 类型错误的字段、失效的父子指针与引用不存在目标的记录；
- 将 v1 挂在集合上的周期 / 截止信息下推到每个目标；`general` 旧的 `ALL` 周期键归入 `G1`；
- 计时器若指向已删除目标或属于 `due` 则丢弃；
- 数值设置全部钳制到合法范围并补齐默认值（包括 `cardOpacity / sidebarOpacity / glassBlur / borderStrength / autoNextPomodoro`）；`dataFolderPath` 为空时回填 `%USERPROFILE%\Documents\StudyPlan`。

初始化时若 IndexedDB 长时间无响应会回退读取 localStorage；迁移结果会写回 IndexedDB 与 localStorage，避免每次打开都重复迁移。

---

## 三、连续番茄与提示音

### 1. 连续番茄状态机

`TimerState` 字段：`itemId / setId / phase(focus|break) / durationSec / accumulated / startedAt / auto? / chained?`。

- **开始**：`startTimer(itemId)` 使用目标 `pomoMinutes` 或全局 `focusMinutes` 创建专注段，写入 `auto = settings.autoNextPomodoro !== false`、`chained: false`。
- **核心规则**：连续番茄开启时，**目标是否达标不再决定计时是否返回**——一直按「专注 → 休息 → 专注 …」循环，直到用户手动点「结束计时」（`abandonTimer()`）。目标达标只触发一次达成提示，不改变计时状态。
- **专注到点**：`completeTimer()` 写入一段 `focus` 记录（秒数取 `durationSec`）：
  - 关闭连续番茄（`auto === false`）→ `timer = null`，一段结束即停；
  - 连续番茄开启：`breakMinutes > 0` 进入休息段（`auto: true, chained: true`）；`breakMinutes = 0` 直接创建下一段专注（`nextAutoFocus()`，同样 `chained: true`）。
- **休息到点 / 跳过休息**：`afterBreak()` 在连续番茄开启时始终调用 `nextAutoFocus()` 创建下一段专注；关闭时返回 `timer = null`。跳过休息不写额外记录。
- **自动衔接的专注时长**：`nextAutoFocus()` 默认取单段番茄时长；仅当目标尚未达且剩余目标时长不足一整段时，缩短为剩余秒数让最后一段到点即达标；达标后按完整番茄时长继续循环。混合模式若时长达标但任务未勾完，`computeProgress().done` 为 false，继续按完整时长循环。
- **结束计时**：原「放弃本段」统一改名「结束计时」（`abandonTimer()`）：清除计时器；专注段已满 60 秒按实际秒数补记一条 `focus` 记录；不足 60 秒时，仅当它恰好能让目标从未达标变为达标才记录（避免「还差几十秒达标却因提前结束被丢弃」），否则不记。结束与切换都会 toast 说明本次专注秒数、计入的目标与累计进度 / 是否达标。
- **切换目标结算**：在另一个目标上点「开始」时，`startTimer()` 会先用同一规则结算上一个目标尚未写入记录的专注段（运行中或暂停中均按 `elapsedOf()` 计算），再启动新计时，不再静默丢弃已专注的时间。
- **刷新 / 离线恢复**：初始化若发现计时段已过期，先结算当前段；随后连续模式开启则按上述规则衔接休息或下一段（含达标后的继续循环），关闭则结束。新段从当前时间开始，不回填离线期间的多轮循环；暂停状态（`startedAt = null`）刷新后保持不动。
- **达标提示文案**：弹层与详情面板在 `progress.done` 时只显示徽标「目标已达标」+「计时仍在继续，可随时点『结束计时』」；不再出现「本段结束后自动返回 / 休息结束后返回」等旧文案。未达标时显示「达标前自动衔接 · 还差专注 X 分钟 / 任务 N 项」或「目标达成会单独提示，计时继续」。

### 2. 三类提示音与通知调度

`src/lib/notify.ts` 用 WebAudio 合成，不依赖音频文件（全部受 `settings.sound` 控制；系统通知受 `settings.notify` 控制）：

| 提示 | 函数 | 旋律 | 触发时机 |
| --- | --- | --- | --- |
| 开始计时 | `playStartCue()` | 两个短促上行音 A5→E6（880→1318Hz，sine，约 0.2s，轻） | 每次开始运行：手动开始、暂停后继续、连续番茄自动衔接的每一段（专注 / 休息开始都响） |
| 专注 / 休息结束 | `playChime()` | 原有三声柔和上行音（880 / 1108 / 1318Hz，间隔 0.18s） | 段到点结算且未触发达标时 |
| 目标达成 | `playGoalCue()` | 明亮上行四连音 C6-E6-G6-C7（1047 / 1319 / 1568 / 2093Hz，triangle，连响两遍，尾音更长） | 正在计时的目标从未达标变为达标（含番茄到点、勾完最后一项任务、手动标记完成） |

统一调度在 `src/components/TimerCues.tsx`（挂在 `App.tsx` 的 `Shell` 内），通过对比前后两份 `AppData` 快照触发，首次就绪与刷新恢复不补响：

- **开始音**：`timer` 从无到有、`startedAt` 由 null 变数字，或 `itemId / phase / durationSec` 变化且新段正在运行。若新段由自动衔接创建（`timer.chained === true`），延后约 0.8s 再响（刚触发过达成音则延后 1.5s），避免与段结束音 / 达成音叠在一起；手动开始与暂停后继续立即响（`pauseTimer()` 会把 `chained` 置为 false）。暂停或结束时取消尚未响起的延时开始音。
- **达成音**：`records` 中该计时目标新增了 `kind === 'done'` 的记录 → 播放达成音、`notify('目标已达成', …, 'study-goal')`（独立 tag，不覆盖计时通知）、`flashTitle('🎯 目标已达成')`。用「新增 done 记录」而非 `computeProgress().done` 判断，可兼容一般模式（达成后立刻进入下一轮，当前进度不再为 done）。
- **到点恰好达标**：`TimerLayer` 到点结算专注段前先用本段 `focus` 试算 `pBefore / pAfter`；若从未达标变为达标，则跳过 `playChime()` 与「专注结束」通知，交由 `TimerCues` 只播达成音，避免叠响。

---

## 四、本地数据文件夹自动保存

### 1. 能力与降级

- 使用 **File System Access API**（`showDirectoryPicker` + `FileSystemDirectoryHandle`）在桌面 Chromium（Edge / Chrome，HTTPS 或 localhost）下读写真实文件夹；目录句柄保存在 IndexedDB 中，下次会话可重新请求权限。
- 浏览器不支持该 API（移动端、Firefox、Safari 等）时，设置页显示降级说明，不提供无效按钮；数据仍保存在浏览器 IndexedDB，可手动导出 JSON。
- 权限被收回时页面顶部显示「恢复自动保存」提示条，点击一次恢复；文件夹不可用 / 出错时在设置页显示错误状态，可选择文件夹或断开连接，不阻塞其他功能。

### 2. 保存调度

`src/local.tsx` 监听数据变化：

- 停止编辑 1.5 秒（`SAVE_DEBOUNCE_MS`）后写入；
- 持续编辑最长 30 秒（`SAVE_MAX_WAIT_MS`）兜底写入；
- 结构性变化（节点 / 目标 / 记录数量变化、计时器有无或阶段 / 运行状态变化、集合完成状态变化）立即写入；
- `visibilitychange` 切后台与 `pagehide` 离开时强制写入。

### 3. 写入文件与轮转

`src/lib/localfs.ts` 以带信封的 JSON 保存：`{ savedAt, updatedAt, data }`（`savedAt` 由 `updatedAt` 派生，保证同一份数据生成的内容稳定，便于去重比较）。

| 文件 | 作用 | 保留策略 |
| --- | --- | --- |
| `study-plan-data.json` | 最新主数据 | 1 份 |
| `study-plan-data.prev.json` | 覆盖主文件前的上一版 | 1 份 |
| `backups/backup-YYYYMMDD-HHmmss.json` | 滚动快照（约 10 分钟最多一份） | 最近 8 份 |
| `backups/daily-YYYY-MM-DD.json` | 每日快照（每天首次保存时生成） | 最近 7 天 |
| `assets/background.jpg` | 背景图备份 | 1 份 |
| `打开数据文件夹.bat` | 双击在资源管理器中打开本文件夹（仅 Windows）：内容为 `@echo off` + `start "" "%~dp0"`（ASCII + CRLF） | 1 份 |

常态至少 3 份（主文件 + 上一版 + 当前快照），最多约 17 个 JSON 文件。

### 4. 首次连接的选择与冲突处理

- **交互式连接（`pick()`：首次选择 / 更换文件夹）且文件夹已有有效且与浏览器不同的数据时**：`reconcile(true, rollback)` 先通过 `LocalFsDeps.confirmUseFolder(FolderDataInfo)` 等待用户选择（`local.tsx` 渲染「数据文件夹里已有数据」弹窗，展示两边 `updatedAt`、集合 / 目标 / 记录数量）：
  - `'folder'`（是，使用文件夹数据）：`applyExternal(parsed.data)` 用文件夹 JSON 覆盖浏览器数据，`commit` 会刷新 `updatedAt`，随后自动保存以新时间戳写回主文件（旧主文件进入 `prev`），适合清浏览器缓存 / 换浏览器后恢复；
  - `'local'`（否，保留当前数据）：`applyExternal(local)` 只刷新本机数据 `updatedAt` 并触发自动保存覆盖文件夹主文件，旧文件夹主文件进入 `prev` 与快照；
  - `'cancel'`（取消连接 / 关闭弹窗）：`abortPick(rollback)` 恢复选择前的连接状态（之前已连接则回到原文件夹，否则回到未连接并删除句柄），不写入任何一方数据。
  - 弹窗等待期间 `pick()` 尚未 resolve，`ensureOpenHelper()` 可能已在新文件夹写 bat（不影响数据文件）；完全相同的文件（`updatedAt` 与数据一致）不弹窗。
- **非交互式对账（`init()` / `restorePermission()`）**：比较文件夹主文件与本机数据的 `updatedAt`，文件夹数据较新或本机无数据而文件夹有数据时静默载入；本机较新则覆盖主文件并保留上一版。
- 主文件解析失败时将其另存为 `study-plan-data.json.corrupt-时间.json`，再用本机数据重建主文件。
- 断开连接只清除授权句柄与保存状态，不删除磁盘文件，也不删除浏览器内数据。

### 5. 背景图

`background.ts` 将用户选择的 JPG / PNG / WebP 压缩为最长边 2560px 的 JPEG Blob，存入 IndexedDB 的 `bg-image` 键；连接数据文件夹后额外写入 `assets/background.jpg`。新设备连接同一文件夹且本机无背景图时，会自动读取并恢复。

### 6. 打开数据文件夹

- 纯网页无法直接拉起 Windows 资源管理器，`FileSystemDirectoryHandle` 也不暴露真实绝对路径，因此设置页的「打开数据文件夹」按钮（`local.tsx` 的 `openFolder()`）把 `settings.dataFolderPath` 写入剪贴板并 toast「粘贴到文件资源管理器地址栏回车即可打开」；剪贴板 API 不可用或被拒时弹出带可选中路径的降级弹窗（`#manual-folder-path`）。
- `dataFolderPath` 默认 `%USERPROFILE%\Documents\StudyPlan`，可在设置卡片内编辑（`#data-folder-path`，失焦为空时回填默认），随 JSON 导出 / 导入。
- `LocalFsEngine.ensureOpenHelper()` 在 `pick()` / `restorePermission()` 成功与 `init()` 恢复已连接时向数据文件夹根目录写入 `打开数据文件夹.bat`（`OPEN_HELPER_FILE` / `OPEN_HELPER_TEXT`）；写入失败静默忽略，不影响连接与自动保存。

---

## 五、外观系统

### 1. 背景层

`body::before` 为独立的固定背景层，使用 CSS 变量 `--bg-image / --bg-opacity / --bg-blur` 控制背景图、不透明度（0–100%）与模糊半径（0–12px），不影响文字与卡片层（`.app` 置于上层）。

### 2. 卡片与侧边栏

设置项与默认值（保持原有观感）：

| 设置 | 字段 | 默认 | 说明 |
| --- | --- | --- | --- |
| 卡片不透明度 | `cardOpacity` | 91% | 卡片、目标行、面板底色 `color-mix(in srgb, var(--surface) alpha%, transparent)` |
| 侧边栏不透明度 | `sidebarOpacity` | 84% | 左侧导航与移动端底部导航 |
| 毛玻璃模糊 | `glassBlur` | 8px | 0 时 `--glass-filter: none`，完全关闭 `backdrop-filter` |
| 边框强度 | `borderStrength` | 100% | 卡片 / 侧边栏边框颜色与透明度的混合比例 |

- `App.tsx` 的 `useTheme()` 在设置变化时把上述值写入根元素 CSS 变量（`--card-alpha / --sidebar-alpha / --glass-blur / --glass-filter / --border-strength`），仅触发样式更新。
- 设置页提供「默认 / 通透 / 磨砂 / 纯色」四个预设，分别对应：
  - 默认：91 / 84 / 8px / 100%
  - 通透：72 / 62 / 4px / 70%
  - 磨砂：80 / 72 / 18px / 85%
  - 纯色：100 / 100 / 0px / 100%
- 性能提示：`backdrop-filter` 对大面积滚动列表有一定 GPU 开销；将毛玻璃模糊设为 0 会移除该滤镜，适合低性能设备。

### 3. 弹层与页面滚动锁

`Modal`（`src/components/ui.tsx`）通过模块级引用计数 `useBodyScrollLock()` 锁定 `document.body.style.overflow`：只在第一个弹层打开时保存原值并置 `hidden`，最后一个弹层关闭时恢复。弹层可嵌套/叠加（如目标详情 + 编辑弹层、目标详情 + 删除确认），无论谁先卸载或同批卸载，都不会把 `hidden` 残留到 `body` 上（此前逐实例保存/恢复会在此场景下导致页面无法滚动、必须刷新）。

---

## 六、自适应缩放与流体排版

实现方案参考主流设计系统（Utopia 流体排版、`clamp()`、rem 比例缩放、`auto-fit / minmax` 网格），全部由浏览器原生 CSS 完成，**不依赖 JS 逐帧换算，也没有 `transform: scale()` 的模糊与滚动条问题**；缩放时只发生一次常规重排，性能开销可忽略。

1. **流体根字号**：

   ```css
   html {
     font-size: clamp(16px, calc(10px + 0.47vw), 20px);
   }
   ```

   - 视口 ≤ 1280px：固定 16px，与原来完全一致；
   - 1600px ≈ 17.5px，1920px ≈ 19px，≥ 2128px 封顶 20px（约 +25%）。

2. **rem 化**：样式表中的字号、内边距、外边距、间距、圆角以及 TSX 内联 `fontSize` 统一由 px 转为 rem（`1rem = 16px`），随根字号等比缩放；图标与边框等细节保留 px 以保持清晰。浏览器的页面缩放（Ctrl + / −）也继续自然生效。

3. **布局伸展**：`--nav-w` 改为 `14.25rem`；`.main` 使用 `clamp()` 流体内边距；`.main-inner` 取消 1020px 上限，改为 `width: 100%; max-width: 88rem`，宽屏时内容区填满可用宽度，不再出现大片留白。

4. **网格自适应**：
   - 计划集卡片：`repeat(auto-fill, minmax(min(100%, 14.5rem), 1fr))`，宽屏自动增列；
   - 设置页：`repeat(auto-fit, minmax(min(100%, 30rem), 1fr))`，宽屏自动双列；
   - 窄屏（≤ 900px）仍切换为单列 + 底部导航，弹层（≤ 640px）转为底部抽屉。

5. **验证指标**：1280 / 1600 / 1920 / 2560 宽度下根字号分别为 16 / 17.52 / 19.02 / 20px，标题与行文字按同比例缩放，无横向溢出；移动端 390px 保持原布局。

---

## 七、自动化验证

测试使用 `puppeteer-core` 驱动本机 Chrome 无头模式；可用环境变量 `CHROME_PATH` 指定可执行文件。所有测试产物（浏览器配置、截图、临时 JSON）统一写入项目上一级的 `Temp/` 文件夹（可用 `STUDY_PLAN_TMP` 覆盖），不会在项目根目录生成点号临时目录。

先启动开发服务（端口 5183）：

```bash
npm run dev
```

再运行：

```bash
node scripts/v2-core.mjs        # 迁移、集合/目标约束、复制删除等（28 项）
node scripts/v2-rules.mjs       # 周期键、达标判定、统计口径等（36 项）
node scripts/v2-flow.mjs        # 导入导出、主题、计时、响应式回归（30 项）
node scripts/v3-features.mjs    # 集合完成态、混合模式、计时面板等（42 项）
node scripts/v4-local-bg.mjs    # 本地文件夹自动保存、备份轮转、背景图等（47 项）
node scripts/v5-auto-appearance.mjs  # 连续番茄、卡片外观、自适应缩放（41 项）
node scripts/v6-checklist1.mjs  # 清单1：连续番茄不返回、三类提示音、打开数据文件夹、README/截图、移动端
node scripts/v7-checklist2.mjs  # 清单2：首次连接已有数据文件夹的覆盖选择与清缓存恢复
node scripts/v8-bugfixes.mjs   # 回归：嵌套弹层滚动锁、提前结束计时记账与切换结算
```

离线与 PWA 验证需先 `npm run build` 并启动 `npm run preview -- --port 4183 --host 127.0.0.1`：

```bash
node scripts/offline.mjs        # 生产构建离线刷新与缓存
node scripts/pwa-check.mjs      # CDP Page.getInstallabilityErrors 可安装性检查
```

`v4-local-bg.mjs` 用 OPFS 目录模拟用户授权文件夹，覆盖防抖 / 立即写入、`prev` 上一版、快照轮转清理、刷新重连、较新文件载入、主文件损坏恢复、背景图压缩与文件夹同步、降级提示等。`v5-auto-appearance.mjs` 覆盖外观滑块 / 预设 / 刷新持久化、四个视口宽度与移动端的字号和布局测量、连续番茄的自动循环 / 缩短末段 / 达标后不返回继续循环 / 跳过休息 / 无休息衔接 / 刷新恢复 / 关闭开关等场景。`v6-checklist1.mjs` 覆盖「计划书 · 清单1」：连续番茄达标后循环与「结束计时」、提示文案、通过包装 `AudioContext` 记录振荡器频率验证三类提示音与触发时机、打开数据文件夹按钮（剪贴板 / 路径持久化 / `打开数据文件夹.bat` 写入）、README 与截图文件检查、390×844 移动端布局与降级说明。`v7-checklist2.mjs` 覆盖「计划书 · 清单2」：首次连接已有数据文件夹的确认弹窗（两边时间与数量对比、三个按钮）、选「否」保留本机并写入主文件且旧数据进 `prev`、选「是」用文件夹数据覆盖浏览器并以新时间戳回写、取消连接不改动数据并回滚保留原连接、清空浏览器数据后连接文件夹用其数据恢复且刷新后仍保留。`v8-bugfixes.mjs` 覆盖：嵌套弹层（详情 + 编辑、详情 + 删除确认）关闭/同批卸载后 `body.style.overflow` 恢复与滚轮可滚动、提前结束计时（51m + 13m51s、不足 60 秒但补满目标、不足 60 秒未达标）的记录与 toast、切换目标时自动结算上一段暂停中的专注。

---

## 八、部署与兼容性说明

- `npm run build` 输出 `dist/`，可部署到任意静态托管或子目录（相对路径资源）。
- 官方 GitHub Pages 部署：`.github/workflows/deploy-pages.yml` 在 `main` 推送（或手动触发）时用 Node 22 `npm ci && npm run build`，将 `dist/` 作为 Pages artifact 发布（`actions/configure-pages@v5` + `upload-pages-artifact@v3` + `deploy-pages@v4`，权限 `contents: read / pages: write / id-token: write`）。仓库 Settings → Pages → Source 需为「GitHub Actions」（工作流中 `enablement: true` 会尝试自动开启）；`main` 仍只保留源码，不提交 `dist/`。站点地址：<https://xingchen-jin.github.io/study-plan/>。
- PWA 安装、Service Worker 与 File System Access API 需要安全上下文（HTTPS 或 localhost）。
- 桌面 Edge / Chrome 支持完整功能；Firefox / Safari 与移动端支持计划、计时、统计与离线，但不支持写入可见本地文件夹（降级为浏览器内保存 + JSON 导出，也没有 `打开数据文件夹.bat`）。
- 移动端安装（Android Chrome / Edge、iPhone Safari「添加到主屏幕」）必须先部署到 HTTPS 静态托管，步骤与能力差异见 [README 的「方式四」](../README.md#安装)。
- 本项目为纯前端应用，无远程接口与用户数据上传。
