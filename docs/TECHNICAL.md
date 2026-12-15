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
│   └── components/            编辑器、目标行、详情面板、计时层、图标、图表、通用 UI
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
- 数值设置全部钳制到合法范围并补齐默认值（包括 `cardOpacity / sidebarOpacity / glassBlur / borderStrength / autoNextPomodoro`）。

初始化时若 IndexedDB 长时间无响应会回退读取 localStorage；迁移结果会写回 IndexedDB 与 localStorage，避免每次打开都重复迁移。

---

## 三、连续番茄状态机

`TimerState` 字段：`itemId / setId / phase(focus|break) / durationSec / accumulated / startedAt / auto?`。

- **开始**：`startTimer(itemId)` 使用目标 `pomoMinutes` 或全局 `focusMinutes` 创建专注段，并写入 `auto = settings.autoNextPomodoro !== false`。
- **专注到点**：`completeTimer()` 写入一段 `focus` 记录（秒数取 `durationSec`）；随后用新记录计算进度：
  - 已达标（含混合模式双条件）或未开启连续番茄 → `timer = null`，结束返回；
  - 未达标且开启连续番茄：若 `breakMinutes > 0` 进入休息段（`auto: true`）；若 `breakMinutes = 0` 直接创建下一段专注。
- **休息到点 / 跳过休息**：`afterBreak()` 重新计算进度；未达标且仍处于连续模式则创建下一段专注，否则结束返回。跳过休息不会写入额外记录。
- **自动衔接的专注时长**：`nextAutoFocus()` 默认取单段番茄时长；若剩余目标时长不足一整段，则缩短为剩余秒数，保证最后一段到点即达标并返回。对于混合模式，若时长达标但任务未完成，则继续按完整番茄时长循环，直到任务也勾选完成。
- **放弃本段**：`abandonTimer()` 清除计时器；若专注段已满 60 秒，仍按实际秒数补记一条 `focus` 记录。
- **刷新 / 离线恢复**：初始化若发现计时段已过期，先结算当前段（专注写入按 `durationSec` 的记录）；若连续模式开启且未达标，则按上述规则衔接休息或下一段专注（新段从当前时间开始，不回填离线期间的多次循环）。暂停状态（`startedAt = null`）刷新后保持不动。
- **UI 表现**：`TimerLayer` 自动弹出大号环形计时弹层并显示「连续番茄」状态与当前还差时长 / 任务；底部悬浮条保留剩余时间与暂停 / 放弃；`ItemSheet` 的计时面板同步显示连续提示。`TimerLayer` 用 `suppressed` 避免在目标详情打开时抢焦点重复弹窗。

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

常态至少 3 份（主文件 + 上一版 + 当前快照），最多约 17 个 JSON 文件。

### 4. 冲突与损坏处理

- 启动时比较文件夹主文件与本机数据的 `updatedAt`：文件夹数据较新且本机无更新改动时自动载入；本机较新则覆盖主文件并保留上一版。
- 主文件解析失败时将其另存为 `study-plan-data.json.corrupt-时间.json`，再用本机数据重建主文件。
- 断开连接只清除授权句柄与保存状态，不删除磁盘文件，也不删除浏览器内数据。

### 5. 背景图

`background.ts` 将用户选择的 JPG / PNG / WebP 压缩为最长边 2560px 的 JPEG Blob，存入 IndexedDB 的 `bg-image` 键；连接数据文件夹后额外写入 `assets/background.jpg`。新设备连接同一文件夹且本机无背景图时，会自动读取并恢复。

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
node scripts/v5-auto-appearance.mjs  # 连续番茄、卡片外观、自适应缩放（38 项）
```

离线与 PWA 验证需先 `npm run build` 并启动 `npm run preview -- --port 4183 --host 127.0.0.1`：

```bash
node scripts/offline.mjs        # 生产构建离线刷新与缓存
node scripts/pwa-check.mjs      # CDP Page.getInstallabilityErrors 可安装性检查
```

`v4-local-bg.mjs` 用 OPFS 目录模拟用户授权文件夹，覆盖防抖 / 立即写入、`prev` 上一版、快照轮转清理、刷新重连、较新文件载入、主文件损坏恢复、背景图压缩与文件夹同步、降级提示等。`v5-auto-appearance.mjs` 覆盖外观滑块 / 预设 / 刷新持久化、四个视口宽度与移动端的字号和布局测量、连续番茄的自动循环 / 缩短末段 / 跳过休息 / 无休息衔接 / 刷新恢复 / 关闭开关等场景。

---

## 八、部署与兼容性说明

- `npm run build` 输出 `dist/`，可部署到任意静态托管或子目录（相对路径资源）。
- PWA 安装、Service Worker 与 File System Access API 需要安全上下文（HTTPS 或 localhost）。
- 桌面 Edge / Chrome 支持完整功能；Firefox / Safari 与移动端支持计划、计时、统计与离线，但不支持写入可见本地文件夹（降级为浏览器内保存 + JSON 导出）。
- 本项目为纯前端应用，无远程接口与用户数据上传。
