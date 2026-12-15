import type { PlanItem, PlanNode, StudyRecord } from '../types';
import { dayKey, parseDay, startOfDay, weekKey } from './date';

/** 一般模式的周期键形如 G1 / G2，每次达标进入下一轮 */
const GENERAL_PREFIX = 'G';

export function doneRoundsOf(records: StudyRecord[], itemId: string): number {
  let n = 0;
  for (const r of records) if (r.itemId === itemId && r.kind === 'done') n++;
  return n;
}

/**
 * 计划元的周期键：决定「当前这份进度」属于哪个周期。
 * 每日/每周按自然日期滚动，截止类一次性，一般模式每完成一次进入下一轮。
 */
export function periodKeyOf(item: PlanItem, records: StudyRecord[] = [], date: Date = new Date()): string {
  switch (item.scope) {
    case 'daily':
      return dayKey(date);
    case 'weekly':
      return weekKey(date);
    case 'due':
      return 'ALL';
    case 'general':
    default:
      return GENERAL_PREFIX + (doneRoundsOf(records, item.id) + 1);
  }
}

/** 截止类计划元是否已过期（越过最后期限） */
export function isExpired(item: PlanItem, now: Date = new Date()): boolean {
  if (item.scope !== 'due' || !item.dueDate) return false;
  return parseDay(item.dueDate).getTime() < startOfDay(now).getTime();
}

/** 集合是否被手动标记为已完成 */
export function isNodeDone(node: PlanNode | null | undefined): boolean {
  return !!node?.doneAt;
}

/**
 * 目标所处的分支上是否已有集合被标记完成（自身集合或任一祖先）。
 * 用于「集合完成后不再提醒其下目标」：今日页据此过滤。
 */
export function inDoneBranch(nodes: PlanNode[], setId: string | null | undefined): boolean {
  if (!setId) return false;
  let cur = nodeById(nodes, setId);
  let guard = 0;
  while (cur && guard++ < 64) {
    if (cur.doneAt) return true;
    cur = cur.parentId ? nodeById(nodes, cur.parentId) : undefined;
  }
  return false;
}

/** 只有「截止日期」类型禁止用番茄钟，其余三种都支持三种完成方式 */
export function itemAllowsTimer(item: PlanItem): boolean {
  return item.scope !== 'due';
}

export interface ItemProgress {
  focusSec: number;
  targetSec: number;
  doneTaskIds: string[];
  totalTasks: number;
  taskDone: boolean;
  timeDone: boolean;
  manual: boolean;
  done: boolean;
  ratio: number;
}

export function computeProgress(item: PlanItem, records: StudyRecord[], periodKey?: string): ItemProgress {
  const key = periodKey ?? periodKeyOf(item, records);
  let focusSec = 0;
  let manual = false;
  const doneTaskIds: string[] = [];
  for (const r of records) {
    if (r.itemId !== item.id || r.periodKey !== key) continue;
    if (r.kind === 'focus') focusSec += r.seconds || 0;
    else if (r.kind === 'task' && r.taskId) doneTaskIds.push(r.taskId);
    // 混合模式不接受手动完成，历史上残留的手动记录也一并忽略
    else if (r.kind === 'manual' && item.mode !== 'mixed') manual = true;
  }
  const totalTasks = item.tasks.length;
  const taskDoneCount = item.tasks.filter((t) => doneTaskIds.includes(t.id)).length;
  const taskDone = totalTasks > 0 && taskDoneCount === totalTasks;
  const targetSec = Math.max(1, item.targetMinutes) * 60;
  const timeDone = focusSec >= targetSec;
  const timeRatio = Math.min(1, focusSec / targetSec);
  const taskRatio = totalTasks ? taskDoneCount / totalTasks : 0;

  let ratio = 0;
  let done = false;
  if (item.mode === 'timer') {
    ratio = timeRatio;
    done = timeDone;
  } else if (item.mode === 'task') {
    ratio = taskRatio;
    done = taskDone;
  } else {
    ratio = (timeRatio + taskRatio) / 2;
    done = timeDone && taskDone;
  }
  if (manual) {
    done = true;
    ratio = 1;
  }
  return {
    focusSec,
    targetSec,
    doneTaskIds,
    totalTasks,
    taskDone,
    timeDone,
    manual,
    done,
    ratio: Math.max(0, Math.min(1, ratio))
  };
}

export function childrenOf(nodes: PlanNode[], parentId: string | null): PlanNode[] {
  return nodes
    .filter((n) => n.parentId === parentId)
    .sort((a, b) => a.name.localeCompare(b.name, 'zh-CN'));
}

/** 某个集合直属的计划元；setId 为 null 表示根层 */
export function itemsOf(items: PlanItem[], setId: string | null): PlanItem[] {
  return items
    .filter((i) => (i.setId ?? null) === setId)
    .sort((a, b) => a.order - b.order || a.createdAt - b.createdAt);
}

/** 指定集合自身及其全部后代节点 */
export function subtreeNodes(nodes: PlanNode[], rootId: string | null): PlanNode[] {
  if (!rootId) return nodes.slice();
  const out: PlanNode[] = [];
  const walk = (pid: string) => {
    for (const n of childrenOf(nodes, pid)) {
      out.push(n);
      walk(n.id);
    }
  };
  walk(rootId);
  return out;
}

/** 集合树下所有计划元；rootId 为 null 时返回全部 */
export function itemsInSubtree(nodes: PlanNode[], items: PlanItem[], rootId: string | null): PlanItem[] {
  if (!rootId) return items.slice();
  // 自身也算在范围内：叶子集合的目标是直接挂在自己身上的
  const ids = new Set<string>([rootId, ...subtreeNodes(nodes, rootId).map((n) => n.id)]);
  return items.filter((i) => i.setId && ids.has(i.setId));
}

/** 节点实际承载的内容类型，用于锁定校验 */
export function contentKindOf(node: PlanNode, nodes: PlanNode[], items: PlanItem[]): 'node' | 'item' | null {
  if (nodes.some((n) => n.parentId === node.id)) return 'node';
  if (items.some((i) => i.setId === node.id)) return 'item';
  return null;
}

export function nodeById(nodes: PlanNode[], id: string | null): PlanNode | undefined {
  if (!id) return undefined;
  return nodes.find((n) => n.id === id);
}

export function breadcrumb(nodes: PlanNode[], id: string | null): PlanNode[] {
  const chain: PlanNode[] = [];
  let cur = nodeById(nodes, id);
  let guard = 0;
  while (cur && guard < 20) {
    chain.unshift(cur);
    cur = nodeById(nodes, cur.parentId);
    guard++;
  }
  return chain;
}

export interface CollectionSummary {
  total: number;
  doneCount: number;
  ratio: number;
  focusMinutes: number;
}

export function summarizeCollection(
  nodes: PlanNode[],
  items: PlanItem[],
  records: StudyRecord[],
  node: PlanNode
): CollectionSummary {
  // 过期目标算「已结束」，不参与进度统计
  const list = itemsInSubtree(nodes, items, node.id).filter((it) => !isExpired(it));
  let ratioSum = 0;
  let doneCount = 0;
  let focusSec = 0;
  for (const it of list) {
    const p = computeProgress(it, records);
    ratioSum += p.ratio;
    if (p.done) doneCount++;
    focusSec += p.focusSec;
  }
  return {
    total: list.length,
    doneCount,
    ratio: list.length ? ratioSum / list.length : 0,
    focusMinutes: Math.round(focusSec / 60)
  };
}

export interface Totals {
  sessions: number;
  minutes: number;
  tasks: number;
}

/** 统计口径：次数=计划元达标次数，时长=专注秒数，任务=勾选次数 */
export function totalsOf(records: StudyRecord[]): Totals {
  let sessions = 0;
  let seconds = 0;
  let tasks = 0;
  for (const r of records) {
    if (r.kind === 'done') sessions++;
    else if (r.kind === 'focus') seconds += r.seconds || 0;
    else if (r.kind === 'task') tasks++;
  }
  return { sessions, minutes: Math.round(seconds / 60), tasks };
}

export function recordsBetween(records: StudyRecord[], startKey: string, endKey: string): StudyRecord[] {
  return records.filter((r) => r.date >= startKey && r.date <= endKey);
}
