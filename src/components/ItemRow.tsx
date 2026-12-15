import { IconCheck, IconClock, IconCopy, IconList, IconPlay, IconTarget, IconTrash } from './icons';
import { useStore } from '../store';
import { computeProgress, doneRoundsOf, itemAllowsTimer } from '../lib/progress';
import { fmtMinutes } from '../lib/date';
import { MODE_META, SCOPE_META } from '../types';
import type { PlanItem, PlanNode } from '../types';

/**
 * 一行计划元。
 * 交互约定：整行点击进入详情（详情里可编辑），行内按钮只做「开始/暂停」和「完成」，
 * 不再放一个和整行点击重复的「详情」按钮。
 */
export function ItemRow({
  item,
  node,
  onOpen,
  showSet,
  onDuplicate,
  onDelete
}: {
  item: PlanItem;
  node?: PlanNode;
  onOpen: () => void;
  showSet?: boolean;
  onDuplicate?: () => void;
  onDelete?: () => void;
}) {
  const { data, startTimer, pauseTimer, resumeTimer, toggleManualDone, toast } = useStore();
  const p = computeProgress(item, data.records);
  const active = data.timer?.itemId === item.id ? data.timer : null;
  const canTimer = itemAllowsTimer(item) && item.mode !== 'task';
  const running = !!active?.startedAt;
  const rounds = item.scope === 'general' ? doneRoundsOf(data.records, item.id) : 0;

  // 混合模式只认「时长达标 + 任务全勾」，不给手动完成的入口
  const manualCapable = item.mode !== 'mixed';

  const meta: string[] = [];
  if (item.mode !== 'task') meta.push(`${fmtMinutes(p.focusSec / 60)} / ${fmtMinutes(item.targetMinutes)}`);
  if (item.tasks.length)
    meta.push(`任务 ${p.doneTaskIds.filter((id) => item.tasks.some((t) => t.id === id)).length}/${item.tasks.length}`);
  if (rounds > 0) meta.push(`已完成 ${rounds} 次`);
  if (item.scope === 'due' && item.dueDate) meta.push(`截止 ${item.dueDate.slice(5)}`);

  const checkTitle = !manualCapable
    ? '混合模式：时长达标且任务全部勾选才算完成'
    : p.done
    ? p.manual
      ? '撤销完成'
      : '已经达标'
    : '标记完成';

  const onCheck = () => {
    if (!manualCapable) {
      toast('混合模式要时长达标且任务全部勾选，不能手动标记');
      return;
    }
    if (p.done && !p.manual) {
      toast('这个目标已经达标了');
      return;
    }
    toggleManualDone(item.id);
  };

  return (
    <div
      className={'item-row' + (p.done ? ' is-done' : '') + (manualCapable ? '' : ' is-strict')}
      role="button"
      tabIndex={0}
      onClick={onOpen}
      onKeyDown={(e) => {
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onOpen();
        }
      }}
    >
      <div
        style={{
          width: 30,
          height: 30,
          borderRadius: 9,
          flex: '0 0 auto',
          display: 'grid',
          placeItems: 'center',
          background: p.done ? 'var(--success-soft)' : 'var(--surface-2)',
          color: p.done ? 'var(--success)' : 'var(--text-3)'
        }}
      >
        {item.mode === 'timer' ? <IconClock size={15} /> : item.mode === 'task' ? <IconList size={15} /> : <IconTarget size={15} />}
      </div>

      <div className="item-main">
        <div className="item-title">
          {item.title}
          <span className={'chip chip-scope scope-' + item.scope}>{SCOPE_META[item.scope].short}</span>
          {p.done && <span className="chip chip-success">达标</span>}
        </div>
        <div className="item-meta">
          {showSet && node && (
            <span className="set-label">
              {node.icon} {node.name}
            </span>
          )}
          {item.mode !== 'task' && (
            <span className="progress">
              <i
                style={{
                  width: `${Math.min(100, (p.focusSec / p.targetSec) * 100)}%`,
                  background: p.timeDone || p.done ? 'var(--success)' : 'var(--accent)'
                }}
              />
            </span>
          )}
          <span className="meta-text">
            {MODE_META[item.mode].label}
            {meta.length ? ' · ' + meta.join(' · ') : ''}
          </span>
        </div>
      </div>

      <div className="item-actions" onClick={(e) => e.stopPropagation()}>
        {canTimer &&
          (active ? (
            <button
              className="btn btn-sm"
              onClick={() => (running ? pauseTimer() : resumeTimer())}
              title={running ? '暂停' : '继续'}
            >
              {running ? '暂停' : '继续'}
            </button>
          ) : (
            <button className="btn btn-sm btn-primary" onClick={() => startTimer(item.id)}>
              <IconPlay size={11} /> 开始
            </button>
          ))}
        <button
          className={'row-check' + (p.done ? ' on' : '') + (manualCapable ? '' : ' strict')}
          title={checkTitle}
          aria-label={checkTitle}
          aria-pressed={p.done}
          onClick={onCheck}
        >
          {p.done && <IconCheck size={13} />}
        </button>
        {(onDuplicate || onDelete) && (
          <div className="row-tools">
            {onDuplicate && (
              <button
                className="btn btn-ghost btn-icon"
                title="复制目标"
                onClick={(e) => {
                  e.stopPropagation();
                  onDuplicate();
                }}
              >
                <IconCopy size={14} />
              </button>
            )}
            {onDelete && (
              <button
                className="btn btn-ghost btn-icon"
                title="删除目标"
                onClick={(e) => {
                  e.stopPropagation();
                  onDelete();
                }}
              >
                <IconTrash size={14} />
              </button>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
