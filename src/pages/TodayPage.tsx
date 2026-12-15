import { useMemo } from 'react';
import { useStore } from '../store';
import { computeProgress, inDoneBranch, isExpired, itemsInSubtree } from '../lib/progress';
import { dueDaysLeft, fmtMonthDay, fmtShort, weekKey, weekdayCN } from '../lib/date';
import { ItemRow } from '../components/ItemRow';
import { Ring } from '../components/ui';
import { IconPlus } from '../components/icons';
import type { PlanItem, PlanNode } from '../types';

export function TodayPage({
  onOpenItem,
  goPlans
}: {
  onOpenItem: (id: string) => void;
  goPlans: () => void;
}) {
  const { data, toggleNodeDone } = useStore();
  const today = new Date();
  const nodes = data.nodes;

  /** 被「已完成」的计划集（含祖先）挡住的目标：不再出现在今日提醒里 */
  const hiddenItems = useMemo(
    () => data.items.filter((it) => inDoneBranch(nodes, it.setId)),
    [data.items, nodes]
  );

  const doneSets = useMemo(
    () => nodes.filter((n) => !!n.doneAt && itemsInSubtree(nodes, data.items, n.id).length > 0),
    [nodes, data.items]
  );

  const groups = useMemo(() => {
    const daily: PlanItem[] = [];
    const weekly: PlanItem[] = [];
    const due: PlanItem[] = [];
    const general: PlanItem[] = [];
    for (const it of data.items) {
      if (inDoneBranch(nodes, it.setId)) continue;
      if (it.scope === 'daily') daily.push(it);
      else if (it.scope === 'weekly') weekly.push(it);
      else if (it.scope === 'due') {
        if (!isExpired(it)) due.push(it);
      } else general.push(it);
    }
    due.sort((a, b) => ((a.dueDate || '') < (b.dueDate || '') ? -1 : 1));
    return { daily, weekly, due, general };
  }, [data.items, nodes]);

  const todays = useMemo(
    () => [...groups.daily, ...groups.weekly, ...groups.due],
    [groups]
  );

  const hero = useMemo(() => {
    let done = 0;
    let focusSec = 0;
    let tasks = 0;
    for (const it of todays) {
      const p = computeProgress(it, data.records);
      if (p.done) done++;
      focusSec += p.focusSec;
      tasks += p.doneTaskIds.filter((id) => it.tasks.some((t) => t.id === id)).length;
    }
    return { total: todays.length, done, focusMin: Math.round(focusSec / 60), tasks };
  }, [todays, data.records]);

  /** 按所属集合分组显示，根层目标单独一组 */
  const groupBySet = (list: PlanItem[]) => {
    const map = new Map<string, PlanItem[]>();
    const roots: PlanItem[] = [];
    for (const it of list) {
      if (!it.setId) {
        roots.push(it);
        continue;
      }
      if (!map.has(it.setId)) map.set(it.setId, []);
      map.get(it.setId)!.push(it);
    }
    const out: { node: PlanNode | null; items: PlanItem[] }[] = [];
    const nodes = [...map.keys()]
      .map((id) => data.nodes.find((n) => n.id === id))
      .filter(Boolean)
      .sort((a, b) => a!.name.localeCompare(b!.name, 'zh-CN'));
    for (const n of nodes) out.push({ node: n!, items: map.get(n!.id)! });
    if (roots.length) out.push({ node: null, items: roots });
    return out;
  };

  const renderGroups = (list: PlanItem[], opts: { showDue?: boolean } = {}) => (
    <>
      {groupBySet(list).map(({ node, items }) => {
        const left = node?.name && opts.showDue && items[0]?.dueDate ? dueDaysLeft(items[0].dueDate) : null;
        return (
          <div key={node ? node.id : 'root'} style={{ marginBottom: 14 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginBottom: 7 }}>
              <span style={{ fontSize: '0.8125rem' }}>{node ? node.icon : '📌'}</span>
              <span style={{ fontSize: '0.7812rem', fontWeight: 600, color: 'var(--text-2)' }}>
                {node ? node.name : '未归类'}
              </span>
              {left !== null && (
                <span className={'chip ' + (left <= 3 ? 'chip-warn' : '')}>
                  {left === 0 ? '今天截止' : `剩 ${left} 天`}
                </span>
              )}
            </div>
            <div className="item-list">
              {items.map((it) => (
                <ItemRow key={it.id} item={it} onOpen={() => onOpenItem(it.id)} />
              ))}
            </div>
          </div>
        );
      })}
    </>
  );

  return (
    <div>
      <div className="hero">
        <div className="hero-main">
          <div className="hero-date">
            {fmtMonthDay(today)} · {weekdayCN(today)}
          </div>
          <h1 className="hero-title">
            {hero.total > 0 && hero.done === hero.total
              ? '今天的计划全部完成了'
              : hero.done > 0
              ? '保持节奏，继续推进'
              : '开始今天的第一段专注'}
          </h1>
          <div className="hero-stats">
            <div className="hero-stat">
              <b>
                {hero.done}
                <span style={{ fontSize: '0.8125rem', color: 'var(--text-3)' }}>/{hero.total}</span>
              </b>
              <span>目标完成</span>
            </div>
            <div className="hero-stat">
              <b>{hero.focusMin}</b>
              <span>专注分钟</span>
            </div>
            <div className="hero-stat">
              <b>{hero.tasks}</b>
              <span>勾选任务</span>
            </div>
          </div>
        </div>
        <Ring ratio={hero.total ? hero.done / hero.total : 0}>
          {hero.total ? `${Math.round((hero.done / hero.total) * 100)}%` : '—'}
        </Ring>
      </div>

      {doneSets.length > 0 && (
        <div className="done-strip">
          <div className="done-strip-head">
            <span className="done-strip-title">已完成 {doneSets.length} 个计划集</span>
            <span className="done-strip-hint">
              {hiddenItems.length > 0 ? `其下 ${hiddenItems.length} 个目标不再提醒` : '点一下可恢复提醒'}
            </span>
          </div>
          <div className="done-strip-list">
            {doneSets.map((n) => (
              <button
                key={n.id}
                className="done-chip"
                title="点击恢复这个计划集的提醒"
                onClick={() => toggleNodeDone(n.id)}
              >
                <span className="done-chip-ico">{n.icon}</span>
                <span className="done-chip-name">{n.name}</span>
                <span className="done-chip-act">恢复</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {hero.total === 0 && groups.general.length === 0 && hiddenItems.length === 0 && (
        <div className="empty">
          <b>今天还没有任何安排</b>
          新建一个目标，选「每日」或「每周」，这里就会自动汇总；选「一般」则是随时可做的长期目标。
          <div style={{ marginTop: 14 }}>
            <button className="btn btn-primary" onClick={goPlans}>
              <IconPlus size={14} /> 去创建目标
            </button>
          </div>
        </div>
      )}

      {groups.daily.length > 0 && (
        <div className="section">
          <div className="section-head">
            <div className="section-title">
              <span className="dot" /> 每日
              <span style={{ color: 'var(--text-3)', fontWeight: 500 }}>{groups.daily.length}</span>
            </div>
            <span style={{ fontSize: '0.7188rem', color: 'var(--text-3)' }}>0 点自动重置</span>
          </div>
          {renderGroups(groups.daily)}
        </div>
      )}

      {groups.weekly.length > 0 && (
        <div className="section">
          <div className="section-head">
            <div className="section-title">
              <span className="dot" style={{ background: 'var(--success)' }} /> 本周
              <span style={{ color: 'var(--text-3)', fontWeight: 500 }}>{groups.weekly.length}</span>
            </div>
            <span style={{ fontSize: '0.7188rem', color: 'var(--text-3)' }}>{fmtShort(weekKey(today))} 起</span>
          </div>
          {renderGroups(groups.weekly)}
        </div>
      )}

      {groups.due.length > 0 && (
        <div className="section">
          <div className="section-head">
            <div className="section-title">
              <span className="dot" style={{ background: 'var(--warn)' }} /> 截止目标
              <span style={{ color: 'var(--text-3)', fontWeight: 500 }}>{groups.due.length}</span>
            </div>
          </div>
          {renderGroups(groups.due, { showDue: true })}
        </div>
      )}

      {groups.general.length > 0 && (
        <div className="section">
          <div className="section-head">
            <div className="section-title">
              <span className="dot" style={{ background: 'var(--text-3)' }} /> 随时可做
              <span style={{ color: 'var(--text-3)', fontWeight: 500 }}>{groups.general.length}</span>
            </div>
            <span style={{ fontSize: '0.7188rem', color: 'var(--text-3)' }}>不设周期，可反复完成</span>
          </div>
          {renderGroups(groups.general)}
        </div>
      )}
    </div>
  );
}
