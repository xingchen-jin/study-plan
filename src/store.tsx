import React, {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState
} from 'react';
import type {
  AppData,
  ItemMode,
  PlanItem,
  PlanNode,
  Settings,
  StudyRecord,
  Task,
  TimeScope,
  TimerState
} from './types';
import { DEFAULT_SETTINGS, EMPTY_DATA, PALETTE } from './types';
import { idbGet, idbSet, lsGet, lsSet } from './db';
import { computeProgress, contentKindOf, periodKeyOf } from './lib/progress';
import { dayKey, fmtMinutes, nowStamp } from './lib/date';

const uid = () =>
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'id-' + Math.random().toString(36).slice(2) + Date.now().toString(36);

export function elapsedOf(t: TimerState, now = Date.now()): number {
  return t.accumulated + (t.startedAt ? (now - t.startedAt) / 1000 : 0);
}

export function remainingOf(t: TimerState, now = Date.now()): number {
  const left = t.durationSec - elapsedOf(t, now);
  return Math.max(0, Math.min(t.durationSec, left));
}

/** 完成标记（kind=done）由记录自动派生，保证统计次数与进度一致 */
function syncDone(d: AppData): AppData {
  const itemMap = new Map(d.items.map((i) => [i.id, i]));
  const keysByItem = new Map<string, Set<string>>();
  for (const r of d.records) {
    if (r.kind === 'done') continue;
    if (!keysByItem.has(r.itemId)) keysByItem.set(r.itemId, new Set());
    keysByItem.get(r.itemId)!.add(r.periodKey);
  }
  const expected = new Set<string>();
  for (const [itemId, keys] of keysByItem) {
    const item = itemMap.get(itemId);
    if (!item) continue;
    for (const key of keys) {
      const p = computeProgress(item, d.records, key);
      if (p.done) expected.add(itemId + '|' + key);
    }
  }
  const existing = new Map<string, StudyRecord>();
  for (const r of d.records) if (r.kind === 'done') existing.set(r.itemId + '|' + r.periodKey, r);

  let changed = false;
  const records = d.records.filter((r) => {
    if (r.kind !== 'done') return true;
    const keep = expected.has(r.itemId + '|' + r.periodKey);
    if (!keep) changed = true;
    return keep;
  });
  for (const key of expected) {
    if (existing.has(key)) continue;
    const [itemId, periodKey] = key.split('|');
    const item = itemMap.get(itemId);
    if (!item) continue;
    let ts = 0;
    for (const r of records) {
      if (r.itemId === itemId && r.periodKey === periodKey && r.ts > ts) ts = r.ts;
    }
    if (!ts) ts = nowStamp();
    records.push({
      id: uid(),
      ts,
      date: dayKey(ts),
      periodKey,
      setId: item.setId || '',
      itemId,
      kind: 'done'
    });
    changed = true;
  }
  return changed ? { ...d, records } : d;
}

const str = (v: any, fallback = '') => (typeof v === 'string' ? v : fallback);
const num = (v: any, fallback = 0) => (typeof v === 'number' && Number.isFinite(v) ? v : fallback);

const SCOPES: TimeScope[] = ['daily', 'weekly', 'due', 'general'];

/**
 * 归一化本地数据：字段缺失、类型错乱、父子指针失效都在这里修正。
 * 同时负责 v1 → v2 迁移：把原本挂在集合上的周期/截止下推到它下面的每个计划元。
 */
function migrate(raw: any): AppData {
  if (!raw || typeof raw !== 'object') return { ...EMPTY_DATA };

  // ---- 1) 节点：只保留分类属性，记录旧版 period/dueDate 供下推使用
  const rawNodes = Array.isArray(raw.nodes) ? raw.nodes : [];
  const legacyInfo = new Map<string, { period?: string; dueDate?: string | null; wasSet: boolean }>();
  const nodes: PlanNode[] = rawNodes
    .filter((n: any) => n && typeof n === 'object')
    .map((n: any, idx: number) => {
      const id = str(n.id) || 'n-' + idx;
      legacyInfo.set(id, {
        period: n.period === 'daily' || n.period === 'weekly' ? n.period : undefined,
        dueDate: typeof n.dueDate === 'string' && n.dueDate ? n.dueDate : null,
        wasSet: n.kind === 'set'
      });
      return {
        id,
        parentId: typeof n.parentId === 'string' ? n.parentId : null,
        name: str(n.name, '未命名'),
        color: str(n.color) || PALETTE[0],
        icon: str(n.icon) || '📘',
        createdAt: num(n.createdAt, nowStamp()),
        doneAt: typeof n.doneAt === 'number' ? n.doneAt : null,
        childKind: null
      } as PlanNode;
    })
    .reverse()
    .reverse();

  const nodeIds = new Set(nodes.map((n) => n.id));
  for (const n of nodes) if (n.parentId && !nodeIds.has(n.parentId)) n.parentId = null;

  // ---- 2) 计划元：时间维度落在自己身上；旧数据从父集合继承
  const rawItems = Array.isArray(raw.items) ? raw.items : [];
  const items: PlanItem[] = rawItems
    .filter((i: any) => i && typeof i === 'object')
    .map((i: any, idx: number) => {
      const rawSetId = typeof i.setId === 'string' && i.setId ? i.setId : null;
      const setId = rawSetId && nodeIds.has(rawSetId) ? rawSetId : null;
      const legacy = setId ? legacyInfo.get(setId) : undefined;

      let scope: TimeScope;
      let dueDate: string | null = null;
      if (SCOPES.includes(i.scope)) {
        scope = i.scope;
        dueDate = scope === 'due' ? (typeof i.dueDate === 'string' && i.dueDate ? i.dueDate : null) : null;
      } else if (legacy?.dueDate) {
        scope = 'due';
        dueDate = legacy.dueDate;
      } else if (legacy?.period === 'daily' || legacy?.period === 'weekly') {
        scope = legacy.period;
      } else {
        scope = 'general';
      }
      // 截止类只允许任务模式
      const rawMode: ItemMode = i.mode === 'task' || i.mode === 'mixed' ? i.mode : 'timer';
      const mode: ItemMode = scope === 'due' ? 'task' : rawMode;

      const tasks: Task[] = Array.isArray(i.tasks)
        ? i.tasks
            .filter((t: any) => t && typeof t === 'object')
            .map((t: any, ti: number) => ({
              id: str(t.id) || 't-' + idx + '-' + ti,
              title: str(t.title, '未命名任务')
            }))
        : [];
      return {
        id: str(i.id) || 'i-' + idx,
        setId,
        title: str(i.title, '未命名目标'),
        content: str(i.content),
        scope,
        dueDate,
        mode,
        targetMinutes: Math.max(1, num(i.targetMinutes, DEFAULT_SETTINGS.focusMinutes)),
        pomoMinutes: Math.max(0, num(i.pomoMinutes, 0)),
        tasks,
        order: num(i.order, idx),
        createdAt: num(i.createdAt, nowStamp())
      } as PlanItem;
    });

  // ---- 3) 记录：剥离指向已删除目标的脏数据；一般模式的旧 'ALL' 归入第一轮
  const itemMap = new Map(items.map((i) => [i.id, i]));
  const records: StudyRecord[] = (Array.isArray(raw.records) ? raw.records : [])
    .filter((r: any) => r && typeof r === 'object' && itemMap.has(str(r.itemId)))
    .map((r: any, idx: number) => {
      const ts = num(r.ts, nowStamp());
      const item = itemMap.get(str(r.itemId))!;
      let periodKey = str(r.periodKey, 'ALL');
      if (item.scope === 'general' && periodKey === 'ALL') periodKey = 'G1';
      return {
        id: str(r.id) || 'r-' + idx,
        ts,
        date: str(r.date) || dayKey(ts),
        periodKey,
        setId: item.setId || '',
        itemId: str(r.itemId),
        kind: r.kind === 'task' || r.kind === 'manual' || r.kind === 'done' ? r.kind : 'focus',
        seconds: typeof r.seconds === 'number' ? r.seconds : undefined,
        taskId: typeof r.taskId === 'string' ? r.taskId : undefined
      } as StudyRecord;
    });

  // ---- 4) 锁定每个节点承载的内容类型
  const childNodeCount = new Map<string, number>();
  for (const n of nodes) {
    if (n.parentId) childNodeCount.set(n.parentId, (childNodeCount.get(n.parentId) || 0) + 1);
  }
  const itemCount = new Map<string, number>();
  for (const i of items) {
    if (i.setId) itemCount.set(i.setId, (itemCount.get(i.setId) || 0) + 1);
  }
  for (const n of nodes) {
    if (childNodeCount.get(n.id)) n.childKind = 'node';
    else if (itemCount.get(n.id)) n.childKind = 'item';
    else n.childKind = null;
  }

  // ---- 5) 计时器：目标已不存在或属于截止类则丢弃
  let timer: TimerState | null = null;
  const t = raw.timer;
  if (t && typeof t === 'object' && itemMap.has(str(t.itemId))) {
    const item = itemMap.get(str(t.itemId))!;
    if (item.scope !== 'due') {
      timer = {
        itemId: item.id,
        setId: item.setId || '',
        phase: t.phase === 'break' ? 'break' : 'focus',
        durationSec: Math.max(1, num(t.durationSec, DEFAULT_SETTINGS.focusMinutes * 60)),
        accumulated: Math.max(0, num(t.accumulated, 0)),
        startedAt: typeof t.startedAt === 'number' ? t.startedAt : null,
        auto: t.auto !== false,
        chained: t.chained === true
      };
    }
  }

  const settings: Settings = { ...DEFAULT_SETTINGS, ...(raw.settings || {}) };
  if (!['office', 'fresh', 'elegant'].includes(settings.theme)) settings.theme = 'office';
  if (!['light', 'dark', 'system'].includes(settings.mode)) settings.mode = 'system';
  settings.bgOpacity = Math.max(0, Math.min(100, num(settings.bgOpacity, DEFAULT_SETTINGS.bgOpacity)));
  settings.bgBlur = Math.max(0, Math.min(20, num(settings.bgBlur, DEFAULT_SETTINGS.bgBlur)));
  settings.cardOpacity = Math.max(20, Math.min(100, num(settings.cardOpacity, DEFAULT_SETTINGS.cardOpacity)));
  settings.sidebarOpacity = Math.max(20, Math.min(100, num(settings.sidebarOpacity, DEFAULT_SETTINGS.sidebarOpacity)));
  settings.glassBlur = Math.max(0, Math.min(24, num(settings.glassBlur, DEFAULT_SETTINGS.glassBlur)));
  settings.borderStrength = Math.max(0, Math.min(100, num(settings.borderStrength, DEFAULT_SETTINGS.borderStrength)));
  settings.autoNextPomodoro = settings.autoNextPomodoro !== false;
  settings.dataFolderPath =
    typeof settings.dataFolderPath === 'string' && settings.dataFolderPath.trim()
      ? settings.dataFolderPath.trim()
      : DEFAULT_SETTINGS.dataFolderPath;

  return {
    version: 3,
    updatedAt: Math.max(0, num(raw.updatedAt, 0)),
    nodes,
    items,
    records,
    settings,
    timer
  };
}

/** 连续番茄是否生效：当前段属于连续循环，且设置里没有关闭 */
function autoEnabled(t: TimerState, d: AppData): boolean {
  return t.auto !== false && d.settings.autoNextPomodoro !== false;
}

/**
 * 休息结束（或跳过休息）后的去向：
 * 连续番茄开启 → 始终自动开始下一段专注，直到用户手动「结束计时」；
 * 目标是否达标不再决定是否返回（达标时只播放达成提示）。
 * 连续番茄关闭 → 结束计时返回。
 */
function afterBreak(d: AppData, t: TimerState): AppData {
  const clean: AppData = { ...d, timer: null };
  const item = d.items.find((i) => i.id === t.itemId);
  if (!item || !autoEnabled(t, d)) return clean;
  return { ...clean, timer: nextAutoFocus(item, clean) };
}

/**
 * 自动衔接的下一段专注：
 * 默认用目标自己的番茄时长或全局专注时长；若目标尚未达标且剩余时长不足一整段，
 * 就把这一段缩短到刚好补足；达标后按完整番茄时长继续循环。
 */
function nextAutoFocus(item: PlanItem, d: AppData, startedAt = nowStamp()): TimerState {
  const minutes = item.pomoMinutes > 0 ? item.pomoMinutes : d.settings.focusMinutes;
  let durationSec = Math.max(1, Math.round(minutes * 60));
  const p = computeProgress(item, d.records);
  if (!p.timeDone) {
    const remain = Math.ceil(p.targetSec - p.focusSec);
    if (remain > 0) durationSec = Math.max(1, Math.min(durationSec, remain));
  }
  return {
    itemId: item.id,
    setId: item.setId || '',
    phase: 'focus',
    durationSec,
    accumulated: 0,
    startedAt,
    auto: true,
    chained: true
  };
}

export interface NodeDraft {
  parentId: string | null;
  name: string;
  color?: string;
  icon?: string;
}

export interface ItemDraft {
  title: string;
  content: string;
  scope: TimeScope;
  dueDate?: string | null;
  mode: ItemMode;
  targetMinutes: number;
  pomoMinutes: number;
  tasks: Task[];
}

interface StoreApi {
  data: AppData;
  ready: boolean;
  toastMsg: { id: number; text: string } | null;
  toast: (text: string) => void;
  createNode: (draft: NodeDraft) => string;
  updateNode: (id: string, patch: Partial<PlanNode>) => void;
  deleteNode: (id: string) => void;
  toggleNodeDone: (id: string) => void;
  duplicateNode: (id: string) => void;
  createItem: (setId: string | null, draft: ItemDraft) => string;
  updateItem: (id: string, draft: ItemDraft) => void;
  deleteItem: (id: string) => void;
  duplicateItem: (id: string) => void;
  setItemOrder: (orderedIds: string[]) => void;
  toggleTask: (itemId: string, taskId: string) => void;
  toggleManualDone: (itemId: string) => void;
  deleteRecord: (id: string) => void;
  deleteRecordsInRange: (startKey: string, endKey: string) => number;
  clearRecords: () => void;
  startTimer: (itemId: string) => void;
  pauseTimer: () => void;
  resumeTimer: () => void;
  abandonTimer: () => void;
  completeTimer: () => void;
  skipBreak: () => void;
  updateSettings: (patch: Partial<Settings>) => void;
  /** 用外部数据（本地文件夹里的 JSON）整体替换当前数据 */
  applyExternalData: (raw: unknown) => { ok: boolean; message: string };
  exportJSON: () => void;
  importJSON: (text: string) => { ok: boolean; message: string };
  clearAll: () => void;
}

const StoreCtx = createContext<StoreApi | null>(null);

/** 专注秒数的简短描述：45 秒 / 13 分 51 秒 / 25 分钟 */
function fmtSpent(seconds: number): string {
  const m = Math.floor(seconds / 60);
  const s = seconds % 60;
  if (m <= 0) return `${s} 秒`;
  return s ? `${m} 分 ${s} 秒` : `${m} 分钟`;
}

export function StoreProvider({ children }: { children: React.ReactNode }) {
  const [data, setData] = useState<AppData>(EMPTY_DATA);
  const [ready, setReady] = useState(false);
  const [toastMsg, setToastMsg] = useState<{ id: number; text: string } | null>(null);
  const dataRef = useRef<AppData>(data);
  const saveTimer = useRef<number | null>(null);

  const toast = useCallback((text: string) => {
    setToastMsg({ id: Date.now(), text });
  }, []);

  useEffect(() => {
    if (!toastMsg) return;
    const t = window.setTimeout(() => setToastMsg(null), 2200);
    return () => window.clearTimeout(t);
  }, [toastMsg]);

  const persist = useCallback((next: AppData) => {
    if (saveTimer.current) window.clearTimeout(saveTimer.current);
    saveTimer.current = window.setTimeout(() => {
      void idbSet(next);
      lsSet(next);
    }, 200);
  }, []);

  const commit = useCallback(
    (fn: (d: AppData) => AppData) => {
      setData((prev) => {
        const merged = syncDone(fn(prev));
        const next = { ...merged, updatedAt: nowStamp() };
        dataRef.current = next;
        persist(next);
        return next;
      });
    },
    [persist]
  );

  // 初始化
  useEffect(() => {
    let cancelled = false;
    (async () => {
      // IndexedDB 在极端情况下（隐私模式/被占用）可能长时间不返回，兜底用 localStorage
      const raw =
        (await Promise.race([
          idbGet<AppData>(),
          new Promise<undefined>((r) => window.setTimeout(() => r(undefined), 2500))
        ])) || lsGet<AppData>();
      if (cancelled) return;
      let next = migrate(raw);
      // 恢复计时：若离开期间已结束，先结算这一段；连续番茄开启时始终自动衔接下一段（与是否达标无关）
      if (next.timer && next.timer.startedAt) {
        const t = next.timer;
        if (elapsedOf(t) >= t.durationSec) {
          const item = next.items.find((i) => i.id === t.itemId);
          if (t.phase === 'focus' && item) {
            const settled = syncDone({
              ...next,
              records: [
                ...next.records,
                {
                  id: uid(),
                  ts: nowStamp(),
                  date: dayKey(nowStamp()),
                  periodKey: periodKeyOf(item, next.records),
                  setId: item.setId || '',
                  itemId: item.id,
                  kind: 'focus',
                  seconds: Math.round(t.durationSec)
                }
              ],
              timer: null
            });
            if (autoEnabled(t, settled) && settled.settings.breakMinutes > 0) {
              next = {
                ...settled,
                timer: {
                  itemId: item.id,
                  setId: item.setId || '',
                  phase: 'break',
                  durationSec: Math.max(1, Math.round(settled.settings.breakMinutes * 60)),
                  accumulated: 0,
                  startedAt: nowStamp(),
                  auto: true,
                  chained: true
                }
              };
            } else if (autoEnabled(t, settled)) {
              next = { ...settled, timer: nextAutoFocus(item, settled) };
            } else {
              next = settled;
            }
          } else if (t.phase === 'break') {
            next = syncDone(afterBreak(next, t));
          } else {
            next = { ...next, timer: null };
          }
        }
      }
      // 兜底：历史数据或手工导入里已达标的周期，补齐派生完成标记
      next = syncDone(next);
      // 旧版本地数据没有 updatedAt：首次升级时补上时间戳，避免被文件夹里更旧的文件误覆盖
      if (raw && !next.updatedAt) next = { ...next, updatedAt: nowStamp() };
      // 把归一化/迁移后的结果写回，避免旧格式每次打开都重新迁移
      void idbSet(next);
      lsSet(next);
      dataRef.current = next;
      setData(next);
      setReady(true);
    })();
    return () => {
      cancelled = true;
    };
  }, []);

  const api = useMemo<StoreApi>(() => {
    const findNode = (d: AppData, id: string | null) => (id ? d.nodes.find((n) => n.id === id) : undefined);
    const itemPeriodKey = (d: AppData, item: PlanItem) => periodKeyOf(item, d.records);
    const pushRecord = (d: AppData, r: Omit<StudyRecord, 'id' | 'ts' | 'date'>) => {
      const ts = nowStamp();
      return {
        ...d,
        records: [...d.records, { ...r, id: uid(), ts, date: dayKey(ts) }]
      };
    };
    /** 把一段专注补记为 focus 记录并结束计时 */
    const recordFocus = (d: AppData, item: PlanItem, seconds: number) =>
      pushRecord(
        { ...d, timer: null },
        {
          periodKey: itemPeriodKey(d, item),
          setId: item.setId || '',
          itemId: item.id,
          kind: 'focus',
          seconds
        }
      );
    /**
     * 提前结束或切换时是否记录这段专注：
     * 满 60 秒按实际秒数记录；不足 60 秒仅在它刚好能让目标从未达标变为达标时记录。
     */
    const judgeFocus = (d: AppData, item: PlanItem, seconds: number) => {
      if (seconds <= 0) return { record: false, doneBefore: false, doneAfter: false, focusAfter: 0 };
      const periodKey = itemPeriodKey(d, item);
      const doneBefore = computeProgress(item, d.records, periodKey).done;
      const ts = nowStamp();
      const trial: StudyRecord = {
        id: '__trial__',
        ts,
        date: dayKey(ts),
        periodKey,
        setId: item.setId || '',
        itemId: item.id,
        kind: 'focus',
        seconds
      };
      const after = computeProgress(item, [...d.records, trial], periodKey);
      return {
        record: seconds >= 60 || (!doneBefore && after.done),
        doneBefore,
        doneAfter: after.done,
        focusAfter: after.focusSec
      };
    };
    /** 本次专注的结果提示（结束 / 切换共用） */
    const focusResultText = (item: PlanItem, seconds: number, info: ReturnType<typeof judgeFocus>) => {
      if (!info.record) return `「${item.title}」本次专注 ${fmtSpent(seconds)} 不足 1 分钟且未达标，未计入时长`;
      if (!info.doneBefore && info.doneAfter) return `本次专注 ${fmtSpent(seconds)} 已计入「${item.title}」，目标已达标`;
      return `本次专注 ${fmtSpent(seconds)} 已计入「${item.title}」（累计 ${fmtMinutes(
        info.focusAfter / 60
      )} / ${fmtMinutes(item.targetMinutes)}）`;
    };
    /** 节点当前承载的内容类型；空节点返回 null */
    const lockOf = (d: AppData, nodeId: string | null): 'node' | 'item' | null => {
      const node = findNode(d, nodeId);
      if (!node) return null;
      return contentKindOf(node, d.nodes, d.items);
    };

    return {
      data,
      ready,
      toastMsg,
      toast,
      createNode(draft) {
        // 该层已经被计划元占用时不允许再放子集
        if (lockOf(dataRef.current, draft.parentId) === 'item') return '';
        const id = uid();
        commit((d) => ({
          ...d,
          nodes: [
            ...d.nodes,
            {
              id,
              parentId: draft.parentId,
              name: draft.name.trim() || '未命名集合',
              color: draft.color || PALETTE[d.nodes.length % PALETTE.length],
              icon: draft.icon || '📘',
              createdAt: nowStamp(),
              doneAt: null,
              childKind: null
            }
          ]
        }));
        return id;
      },
      updateNode(id, patch) {
        commit((d) => ({
          ...d,
          nodes: d.nodes.map((n) => (n.id === id ? { ...n, ...patch } : n))
        }));
      },
      deleteNode(id) {
        commit((d) => {
          const dead = new Set<string>([id]);
          let grew = true;
          while (grew) {
            grew = false;
            for (const n of d.nodes) {
              if (n.parentId && dead.has(n.parentId) && !dead.has(n.id)) {
                dead.add(n.id);
                grew = true;
              }
            }
          }
          const deadItems = new Set(d.items.filter((i) => i.setId && dead.has(i.setId)).map((i) => i.id));
          return {
            ...d,
            nodes: d.nodes.filter((n) => !dead.has(n.id)),
            items: d.items.filter((i) => !(i.setId && dead.has(i.setId))),
            records: d.records.filter((r) => !deadItems.has(r.itemId)),
            timer: d.timer && deadItems.has(d.timer.itemId) ? null : d.timer
          };
        });
      },
      toggleNodeDone(id) {
        const node = dataRef.current.nodes.find((n) => n.id === id);
        if (!node) return;
        const next = node.doneAt ? null : nowStamp();
        commit((d) => ({
          ...d,
          nodes: d.nodes.map((n) => (n.id === id ? { ...n, doneAt: next } : n))
        }));
        toast(next ? `「${node.name}」已完成，其下目标不再提醒` : `已恢复「${node.name}」的提醒`);
      },
      duplicateNode(id) {
        commit((d) => {
          const src = findNode(d, id);
          if (!src) return d;
          const idMap = new Map<string, string>();
          const collect: PlanNode[] = [];
          const walk = (nid: string) => {
            const n = findNode(d, nid);
            if (!n) return;
            collect.push(n);
            for (const c of d.nodes.filter((x) => x.parentId === nid)) walk(c.id);
          };
          walk(id);
          const newNodes: PlanNode[] = collect.map((n, idx) => {
            const nid = uid();
            idMap.set(n.id, nid);
            return {
              ...n,
              id: nid,
              name: idx === 0 ? n.name + ' 副本' : n.name,
              createdAt: nowStamp(),
              // 副本是新的开始，不继承完成状态
              doneAt: null
            };
          });
          for (const n of newNodes) {
            const orig = collect.find((c) => idMap.get(c.id) === n.id)!;
            if (orig.parentId && idMap.has(orig.parentId)) n.parentId = idMap.get(orig.parentId)!;
            else n.parentId = orig.parentId;
          }
          const srcItems = d.items.filter((i) => i.setId && idMap.has(i.setId));
          const newItems = srcItems.map((i) => ({
            ...i,
            id: uid(),
            setId: idMap.get(i.setId!)!,
            tasks: i.tasks.map((t) => ({ ...t, id: uid() })),
            createdAt: nowStamp()
          }));
          return { ...d, nodes: [...d.nodes, ...newNodes], items: [...d.items, ...newItems] };
        });
      },
      createItem(setId, draft) {
        // 该层已经是子集时不允许放计划元
        if (lockOf(dataRef.current, setId) === 'node') return '';
        const id = uid();
        commit((d) => {
          const order = d.items.filter((i) => (i.setId ?? null) === (setId ?? null)).length;
          const mode: ItemMode = draft.scope === 'due' ? 'task' : draft.mode;
          return {
            ...d,
            items: [
              ...d.items,
              {
                id,
                setId,
                title: draft.title.trim() || '未命名目标',
                content: draft.content,
                scope: draft.scope,
                dueDate: draft.scope === 'due' ? draft.dueDate || null : null,
                mode,
                targetMinutes: Math.max(1, Math.round(draft.targetMinutes || 25)),
                pomoMinutes: Math.max(0, Math.round(draft.pomoMinutes || 0)),
                tasks: draft.tasks.filter((t) => t.title.trim()),
                order,
                createdAt: nowStamp()
              }
            ]
          };
        });
        return id;
      },
      updateItem(id, draft) {
        commit((d) => {
          const item = d.items.find((i) => i.id === id);
          if (!item) return d;
          const mode: ItemMode = draft.scope === 'due' ? 'task' : draft.mode;
          const oldTaskIds = new Set(item.tasks.map((t) => t.id));
          const keptTasks = draft.tasks.filter((t) => t.title.trim());
          const removed = [...oldTaskIds].filter((tid) => !keptTasks.some((t) => t.id === tid));
          return {
            ...d,
            items: d.items.map((i) =>
              i.id === id
                ? {
                    ...i,
                    title: draft.title.trim() || i.title,
                    content: draft.content,
                    scope: draft.scope,
                    dueDate: draft.scope === 'due' ? draft.dueDate || null : null,
                    mode,
                    targetMinutes: Math.max(1, Math.round(draft.targetMinutes || 25)),
                    pomoMinutes: Math.max(0, Math.round(draft.pomoMinutes || 0)),
                    tasks: keptTasks
                  }
                : i
            ),
            records: removed.length
              ? d.records.filter((r) => !(r.itemId === id && r.taskId && removed.includes(r.taskId)))
              : d.records
          };
        });
      },
      deleteItem(id) {
        commit((d) => ({
          ...d,
          items: d.items.filter((i) => i.id !== id),
          records: d.records.filter((r) => r.itemId !== id),
          timer: d.timer?.itemId === id ? null : d.timer
        }));
      },
      duplicateItem(id) {
        commit((d) => {
          const src = d.items.find((i) => i.id === id);
          if (!src) return d;
          const order = d.items.filter((i) => (i.setId ?? null) === (src.setId ?? null)).length;
          return {
            ...d,
            items: [
              ...d.items,
              {
                ...src,
                id: uid(),
                title: src.title + ' 副本',
                tasks: src.tasks.map((t) => ({ ...t, id: uid() })),
                order,
                createdAt: nowStamp()
              }
            ]
          };
        });
      },
      setItemOrder(orderedIds) {
        commit((d) => ({
          ...d,
          items: d.items.map((i) => {
            const idx = orderedIds.indexOf(i.id);
            return idx >= 0 ? { ...i, order: idx } : i;
          })
        }));
      },
      toggleTask(itemId, taskId) {
        commit((d) => {
          const item = d.items.find((i) => i.id === itemId);
          if (!item) return d;
          const key = itemPeriodKey(d, item);
          const existing = d.records.find(
            (r) => r.itemId === itemId && r.taskId === taskId && r.periodKey === key && r.kind === 'task'
          );
          if (existing) return { ...d, records: d.records.filter((r) => r.id !== existing.id) };
          return pushRecord(d, {
            periodKey: key,
            setId: item.setId || '',
            itemId,
            kind: 'task',
            taskId
          });
        });
      },
      toggleManualDone(itemId) {
        const target = dataRef.current.items.find((i) => i.id === itemId);
        if (!target) return;
        if (target.mode === 'mixed') {
          toast('混合模式要时长达标且任务全部勾选，不能手动标记');
          return;
        }
        commit((d) => {
          const item = d.items.find((i) => i.id === itemId);
          if (!item) return d;
          const key = itemPeriodKey(d, item);
          const existing = d.records.find(
            (r) => r.itemId === itemId && r.periodKey === key && r.kind === 'manual'
          );
          if (existing) return { ...d, records: d.records.filter((r) => r.id !== existing.id) };
          return pushRecord(d, { periodKey: key, setId: item.setId || '', itemId, kind: 'manual' });
        });
      },
      deleteRecord(id) {
        commit((d) => ({ ...d, records: d.records.filter((r) => r.id !== id) }));
      },
      deleteRecordsInRange(startKey, endKey) {
        const removed = dataRef.current.records.filter((r) => r.date >= startKey && r.date <= endKey).length;
        commit((d) => ({
          ...d,
          records: d.records.filter((r) => !(r.date >= startKey && r.date <= endKey))
        }));
        return removed;
      },
      clearRecords() {
        commit((d) => ({ ...d, records: [] }));
      },
      startTimer(itemId) {
        const state = dataRef.current;
        const target = state.items.find((i) => i.id === itemId);
        if (!target || target.scope === 'due') return;
        const prev = state.timer;
        // 切换到另一个目标时，先把上一个目标尚未结算的专注时间处理掉，不再静默丢弃
        const prevItem =
          prev && prev.phase === 'focus' && prev.itemId !== itemId
            ? state.items.find((i) => i.id === prev.itemId)
            : undefined;
        const prevSpent = prevItem && prev ? Math.floor(elapsedOf(prev)) : 0;
        const prevInfo = prevItem ? judgeFocus(state, prevItem, prevSpent) : null;
        commit((d) => {
          const base = prevItem && prevInfo?.record ? recordFocus(d, prevItem, prevSpent) : d;
          const minutes = target.pomoMinutes > 0 ? target.pomoMinutes : base.settings.focusMinutes;
          return {
            ...base,
            timer: {
              itemId,
              setId: target.setId || '',
              phase: 'focus',
              durationSec: Math.max(1, Math.round(minutes * 60)),
              accumulated: 0,
              startedAt: nowStamp(),
              auto: base.settings.autoNextPomodoro !== false,
              chained: false
            }
          };
        });
        if (prevItem && prevInfo && prevSpent > 0) {
          toast(`已切换计时：${focusResultText(prevItem, prevSpent, prevInfo)}`);
        }
      },
      pauseTimer() {
        commit((d) => {
          if (!d.timer || !d.timer.startedAt) return d;
          const acc = elapsedOf(d.timer);
          return { ...d, timer: { ...d.timer, accumulated: acc, startedAt: null, chained: false } };
        });
      },
      resumeTimer() {
        commit((d) => {
          if (!d.timer || d.timer.startedAt) return d;
          return { ...d, timer: { ...d.timer, startedAt: nowStamp() } };
        });
      },
      abandonTimer() {
        const state = dataRef.current;
        const t = state.timer;
        if (!t) return;
        const spent = Math.floor(elapsedOf(t));
        const item = t.phase === 'focus' ? state.items.find((i) => i.id === t.itemId) : undefined;
        if (item && spent > 0) {
          const info = judgeFocus(state, item, spent);
          commit((d) => (info.record ? recordFocus(d, item, spent) : { ...d, timer: null }));
          toast(`已结束计时：${focusResultText(item, spent, info)}`);
          return;
        }
        commit((d) => ({ ...d, timer: null }));
      },
      completeTimer() {
        commit((d) => {
          const t = d.timer;
          if (!t) return d;
          if (t.phase === 'break') return afterBreak(d, t);
          const item = d.items.find((i) => i.id === t.itemId);
          if (!item) return { ...d, timer: null };
          const withRecord = pushRecord({ ...d, timer: null }, {
            periodKey: itemPeriodKey(d, item),
            setId: item.setId || '',
            itemId: item.id,
            kind: 'focus',
            seconds: Math.round(t.durationSec)
          });
          // 连续番茄开启时：无论是否达标都继续循环（达标不再自动返回，由用户手动结束计时）
          if (!autoEnabled(t, d)) return withRecord;
          if (d.settings.breakMinutes > 0) {
            return {
              ...withRecord,
              timer: {
                itemId: item.id,
                setId: item.setId || '',
                phase: 'break',
                durationSec: Math.max(1, Math.round(d.settings.breakMinutes * 60)),
                accumulated: 0,
                startedAt: nowStamp(),
                auto: true,
                chained: true
              }
            };
          }
          // 休息时长设为 0：直接无缝进入下一段专注
          return { ...withRecord, timer: nextAutoFocus(item, withRecord) };
        });
      },
      skipBreak() {
        commit((d) => {
          const t = d.timer;
          if (!t || t.phase !== 'break') return d;
          return afterBreak(d, t);
        });
      },
      updateSettings(patch) {
        commit((d) => ({ ...d, settings: { ...d.settings, ...patch } }));
      },
      applyExternalData(raw) {
        if (!raw || typeof raw !== 'object') return { ok: false, message: '外部数据格式不正确' };
        const next = syncDone(migrate(raw));
        commit(() => next);
        return {
          ok: true,
          message: `已载入本地文件数据：${next.nodes.length} 个集合、${next.items.length} 个目标`
        };
      },
      exportJSON() {
        const blob = new Blob([JSON.stringify(dataRef.current, null, 2)], { type: 'application/json' });
        const url = URL.createObjectURL(blob);
        const a = document.createElement('a');
        a.href = url;
        a.download = `学习计划备份-${dayKey(new Date())}.json`;
        a.click();
        window.setTimeout(() => URL.revokeObjectURL(url), 2000);
      },
      importJSON(text) {
        try {
          const parsed = JSON.parse(text);
          if (!parsed || !Array.isArray(parsed.nodes) || !Array.isArray(parsed.items)) {
            return { ok: false, message: '文件格式不正确，缺少计划集或计划元数据' };
          }
          const next = migrate(parsed);
          commit(() => next);
          return { ok: true, message: `已恢复 ${next.nodes.length} 个集合、${next.items.length} 个目标` };
        } catch {
          return { ok: false, message: '无法解析该文件，请确认是导出得到的 JSON' };
        }
      },
      clearAll() {
        commit((d) => ({ ...EMPTY_DATA, settings: d.settings }));
      }
    };
  }, [data, ready, toastMsg, toast, commit]);

  return <StoreCtx.Provider value={api}>{children}</StoreCtx.Provider>;
}

export function useStore(): StoreApi {
  const ctx = useContext(StoreCtx);
  if (!ctx) throw new Error('useStore must be used inside StoreProvider');
  return ctx;
}

