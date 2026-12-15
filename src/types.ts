export type NavKey = 'today' | 'plans' | 'stats' | 'settings';

/** 时间维度：挂在计划元上，四选一 */
export type TimeScope = 'daily' | 'weekly' | 'due' | 'general';
export type ItemMode = 'timer' | 'task' | 'mixed';

export interface Task {
  id: string;
  title: string;
}

/**
 * 树节点 = 学习计划集，只承载分类。
 * 一个节点下的内容类型一旦确定（放入子集或放入计划元）就锁定，不允许混放。
 */
export interface PlanNode {
  id: string;
  parentId: string | null;
  name: string;
  color: string;
  icon: string;
  createdAt: number;
  /** 子内容类型：node=只有子集，item=只有计划元，null=还没有内容 */
  childKind?: 'node' | 'item' | null;
  /**
   * 手动标记的完成时间。
   * 集合完成后，它下面的目标不再出现在「今日」提醒里，卡片置为已完成态；
   * 清空该字段即恢复提醒。与计划元的达标判定互不影响。
   */
  doneAt?: number | null;
}

/** 计划元（叶子目标）：时间维度、完成方式、时长与任务都挂在它自己身上 */
export interface PlanItem {
  id: string;
  /** 所属集合；null 表示直接挂在工作区根层 */
  setId: string | null;
  title: string;
  content: string;
  /** 每日 / 每周 / 截止日期 / 一般（无周期，可反复完成） */
  scope: TimeScope;
  /** 仅 scope=due 时有效 */
  dueDate?: string | null;
  mode: ItemMode;
  /** timer / mixed 模式的目标时长（分钟） */
  targetMinutes: number;
  /** 番茄段长度覆盖值，0 表示跟随全局 */
  pomoMinutes: number;
  tasks: Task[];
  order: number;
  createdAt: number;
}

export type RecordKind = 'focus' | 'task' | 'manual' | 'done';

export interface StudyRecord {
  id: string;
  /** 发生时间戳 */
  ts: number;
  /** 实际自然日 YYYY-MM-DD */
  date: string;
  /**
   * 周期键：
   * 每日=日期，每周=该周周一日期，截止=ALL，一般=G+轮次（每完成一次进入下一轮）
   */
  periodKey: string;
  /** 所属集合，根层为 '' */
  setId: string;
  itemId: string;
  kind: RecordKind;
  seconds?: number;
  taskId?: string;
}

export interface Settings {
  theme: 'office' | 'fresh' | 'elegant';
  mode: 'light' | 'dark' | 'system';
  focusMinutes: number;
  breakMinutes: number;
  sound: boolean;
  notify: boolean;
  showCreatedAt: boolean;
  /** 背景图不透明度（0-100）：数值越大背景图越明显 */
  bgOpacity: number;
  /** 背景图模糊半径（px） */
  bgBlur: number;
  /** 卡片 / 面板不透明度（20-100）：越小越通透 */
  cardOpacity: number;
  /** 侧边栏 / 底部导航不透明度（20-100） */
  sidebarOpacity: number;
  /** 卡片与侧边栏的毛玻璃模糊半径（px），0 关闭 */
  glassBlur: number;
  /** 卡片边框强度（0-100）：100 为默认边框，0 隐藏 */
  borderStrength: number;
  /** 连续番茄：休息结束（或跳过休息）后自动开始下一段，持续循环直到手动结束计时 */
  autoNextPomodoro: boolean;
  /** 「打开数据文件夹」按钮复制的本地路径（浏览器无法取得真实路径，默认建议路径，可手动改） */
  dataFolderPath: string;
}

export interface TimerState {
  itemId: string;
  setId: string;
  phase: 'focus' | 'break';
  /** 本段总时长（秒） */
  durationSec: number;
  /** 本段已累计秒数（不含当前运行区间） */
  accumulated: number;
  /** 当前运行区间起点，暂停时为 null */
  startedAt: number | null;
  /** 是否属于连续番茄循环（一直循环，需手动结束计时） */
  auto?: boolean;
  /** 是否由连续番茄自动衔接创建（用于延后开始提示音，避免与段结束音/达成音叠响） */
  chained?: boolean;
}

export interface AppData {
  version: number;
  /** 最后一次数据变更时间（用于与本地数据文件夹比较新旧） */
  updatedAt?: number;
  nodes: PlanNode[];
  items: PlanItem[];
  records: StudyRecord[];
  settings: Settings;
  timer: TimerState | null;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'office',
  mode: 'system',
  focusMinutes: 25,
  breakMinutes: 5,
  sound: true,
  notify: true,
  showCreatedAt: true,
  bgOpacity: 42,
  bgBlur: 0,
  cardOpacity: 91,
  sidebarOpacity: 84,
  glassBlur: 8,
  borderStrength: 100,
  autoNextPomodoro: true,
  dataFolderPath: '%USERPROFILE%\\Documents\\StudyPlan'
};

export const EMPTY_DATA: AppData = {
  version: 3,
  updatedAt: 0,
  nodes: [],
  items: [],
  records: [],
  settings: DEFAULT_SETTINGS,
  timer: null
};

export const PALETTE = [
  '#4a6fa5', '#5b8c85', '#9c6b8e', '#c08552', '#6b7f5b',
  '#8a7fb5', '#c26d6d', '#5f8fa8', '#a08a5f', '#7a7f86'
];

export const ICONS = [
  '📘', '🧮', '🧪', '🗣️', '📝', '💻', '🎯', '📐', '🕯️', '🎧',
  '📊', '🧠', '✍️', '🔬', '📚', '🌱', '☕', '⚡'
];

export const SCOPE_META: Record<TimeScope, { label: string; short: string; hint: string }> = {
  daily: { label: '每日', short: '每天', hint: '每天 0 点自动重置，当天完成即达标' },
  weekly: { label: '每周', short: '本周', hint: '每周一 0 点重置，一周内完成即达标' },
  due: { label: '截止日期', short: '截止', hint: '设定最后期限，完成一次即结束；只能用任务模式' },
  general: { label: '一般', short: '随时', hint: '没有周期，随时可做，完成一次后可以再来一次' }
};

export const MODE_META: Record<ItemMode, { label: string; hint: string }> = {
  timer: { label: '番茄钟', hint: '累计专注达到目标时长' },
  task: { label: '任务', hint: '勾选清单，全部完成即达标' },
  mixed: { label: '混合', hint: '时长达标且任务全勾选才算完成' }
};
