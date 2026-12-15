import { useState } from 'react';
import { Confirm, Modal } from './ui';
import { IconCheck, IconCopy, IconPause, IconPlay, IconStop, IconTrash } from './icons';
import { useStore, remainingOf } from '../store';
import { doneRoundsOf } from '../lib/progress';
import { breadcrumb, computeProgress, inDoneBranch, isExpired, itemAllowsTimer } from '../lib/progress';
import { fmtClock, fmtMinutes } from '../lib/date';
import { useNow } from '../lib/useNow';
import { MODE_META, SCOPE_META } from '../types';

export function ItemSheet({
  itemId,
  onClose,
  onEdit
}: {
  itemId: string;
  onClose: () => void;
  onEdit: () => void;
}) {
  const {
    data,
    toggleTask,
    toggleManualDone,
    startTimer,
    pauseTimer,
    resumeTimer,
    abandonTimer,
    duplicateItem,
    deleteItem,
    toast
  } = useStore();
  const now = useNow(1000, !!data.timer);
  const [confirmDel, setConfirmDel] = useState(false);
  const item = data.items.find((i) => i.id === itemId);
  if (!item) return null;
  const chain = breadcrumb(data.nodes, item.setId);
  const progress = computeProgress(item, data.records);
  const canTimer = itemAllowsTimer(item) && item.mode !== 'task';
  const active = data.timer && data.timer.itemId === item.id ? data.timer : null;
  const expired = isExpired(item);
  const branchDone = inDoneBranch(data.nodes, item.setId);
  const rounds = item.scope === 'general' ? doneRoundsOf(data.records, item.id) : 0;

  return (
    <Modal
      title={
        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span>{item.title}</span>
          <span className={'chip ' + (progress.done ? 'chip-success' : 'chip-accent')}>
            {progress.done ? '已完成' : MODE_META[item.mode].label}
          </span>
        </span>
      }
      onClose={onClose}
      footer={
        <>
          <div style={{ display: 'flex', gap: 2, marginRight: 'auto', alignItems: 'center' }}>
            <button className="btn btn-ghost btn-sm" onClick={onEdit}>
              编辑
            </button>
            <button
              className="btn btn-ghost btn-icon"
              title="复制目标"
              onClick={() => {
                duplicateItem(item.id);
                toast('已复制一份目标');
                onClose();
              }}
            >
              <IconCopy size={15} />
            </button>
            <button className="btn btn-ghost btn-icon" title="删除目标" onClick={() => setConfirmDel(true)}>
              <IconTrash size={15} />
            </button>
          </div>
          {item.mode !== 'mixed' && (
            <button className="btn" onClick={() => toggleManualDone(item.id)}>
              {progress.manual ? '取消完成' : item.scope === 'general' ? '完成一次' : '标记完成'}
            </button>
          )}
          {canTimer && !active && (
            <button className="btn btn-primary" onClick={() => startTimer(item.id)}>
              <IconPlay size={13} /> 开始番茄
            </button>
          )}
        </>
      }
    >
      <div className="detail-head">
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <span className="chip">{chain.length ? chain[chain.length - 1].name : '未归类'}</span>
          <span className={'chip chip-scope scope-' + item.scope}>{SCOPE_META[item.scope].label}</span>
          {item.scope === 'due' && item.dueDate && (
            <span className={'chip ' + (expired ? 'chip-warn' : '')}>截止 {item.dueDate}</span>
          )}
          {rounds > 0 && <span className="chip">已完成 {rounds} 次</span>}
          {branchDone && <span className="chip chip-success">所属集合已完成</span>}
          {data.settings.showCreatedAt && (
            <span className="chip" style={{ background: 'transparent', border: 'none', color: 'var(--text-3)' }}>
              建于 {new Date(item.createdAt).toLocaleDateString('zh-CN')}
            </span>
          )}
        </div>
        {chain.length > 0 && (
          <div style={{ fontSize: '0.7188rem', color: 'var(--text-3)', marginTop: 6 }}>
            {chain.map((n) => n.name).join(' / ')}
          </div>
        )}
        {item.content && <div className="detail-content">{item.content}</div>}
      </div>

      {active && (
        <div className={'timer-panel' + (active.phase === 'break' ? ' is-break' : '')}>
          <div className="timer-phase">
            <span className="timer-live" />
            {active.phase === 'focus' ? '专注中' : '休息中'}
            {!active.startedAt && ' · 已暂停'}
            <span className="timer-total">本段 {Math.max(1, Math.round(active.durationSec / 60))} 分钟</span>
          </div>
          <div className="timer-clock">{fmtClock(remainingOf(active, now))}</div>
          <div className="timer-track">
            <i
              style={{
                width: `${Math.min(
                  100,
                  Math.max(0, (1 - remainingOf(active, now) / Math.max(1, active.durationSec)) * 100)
                )}%`
              }}
            />
          </div>
          {active.auto !== false && data.settings.autoNextPomodoro !== false && (
            <div className={'timer-cont-inline' + (progress.done ? ' is-done' : '')}>
              <span className="timer-cont-badge">{progress.done ? '目标已达标' : '连续番茄'}</span>
              <span>
                {progress.done
                  ? '计时仍在继续，可随时点「结束计时」'
                  : active.phase === 'break'
                  ? '休息结束或跳过后自动开始下一段专注'
                  : '达标前自动衔接下一段专注，达成后会提示'}
              </span>
            </div>
          )}
          <div className="timer-actions">
            <button
              className="btn btn-primary btn-lg"
              onClick={() => (active.startedAt ? pauseTimer() : resumeTimer())}
            >
              {active.startedAt ? <IconPause size={14} /> : <IconPlay size={14} />}
              {active.startedAt ? '暂停' : '继续'}
            </button>
            <button className="btn btn-danger btn-lg" onClick={abandonTimer}>
              <IconStop size={13} /> 结束计时
            </button>
          </div>
        </div>
      )}

      {item.mode !== 'task' && (
        <div style={{ marginBottom: 14 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--text-2)', marginBottom: 6 }}>
            <span>累计专注</span>
            <span style={{ fontVariantNumeric: 'tabular-nums' }}>
              {fmtMinutes(progress.focusSec / 60)} / {fmtMinutes(item.targetMinutes)}
            </span>
          </div>
          <div className={'progress' + (progress.timeDone ? ' done' : '')}>
            <i style={{ width: `${Math.min(100, (progress.focusSec / progress.targetSec) * 100)}%` }} />
          </div>
        </div>
      )}

      {item.tasks.length > 0 && (
        <div style={{ marginTop: 4 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', fontSize: '0.75rem', color: 'var(--text-2)', marginBottom: 2 }}>
            <span>任务清单</span>
            <span>
              {progress.doneTaskIds.filter((id) => item.tasks.some((t) => t.id === id)).length}/{item.tasks.length}
            </span>
          </div>
          {item.tasks.map((t) => {
            const on = progress.doneTaskIds.includes(t.id);
            return (
              <div className="task-item" key={t.id} onClick={() => toggleTask(item.id, t.id)} style={{ cursor: 'pointer' }}>
                <span className={'check square' + (on ? ' on' : '')}>{on && <IconCheck size={12} />}</span>
                <span className={on ? 'on' : ''} style={{ flex: 1 }}>
                  {t.title}
                </span>
              </div>
            );
          })}
        </div>
      )}

      {item.mode === 'mixed' && (
        <div className={'mix-state' + (progress.done ? ' ok' : '')}>
          <b>{progress.done ? '已达标' : '未达标'}</b>
          <span>
            {progress.done
              ? '专注时长与任务清单都已满足'
              : `还需：${[
                  !progress.timeDone
                    ? `专注 ${Math.max(1, Math.ceil((progress.targetSec - progress.focusSec) / 60))} 分钟`
                    : '',
                  !progress.taskDone
                    ? `任务 ${Math.max(
                        0,
                        item.tasks.length -
                          progress.doneTaskIds.filter((id) => item.tasks.some((t) => t.id === id)).length
                      )} 项`
                    : ''
                ]
                  .filter(Boolean)
                  .join('、')}`}
          </span>
        </div>
      )}

      {item.mode === 'task' && item.tasks.length === 0 && (
        <div className="hint" style={{ fontSize: '0.7812rem', color: 'var(--text-3)' }}>
          这个任务模式目标还没有子任务，编辑时添加即可勾选。
        </div>
      )}

      {!canTimer && item.mode !== 'task' && (
        <div className="hint" style={{ fontSize: '0.7188rem', color: 'var(--text-3)', marginTop: 10 }}>
          截止日期类目标不支持计时，只能勾选任务。
        </div>
      )}

      {branchDone && (
        <div className="hint" style={{ fontSize: '0.7188rem', color: 'var(--text-3)', marginTop: 10 }}>
          所属计划集已标记完成，这个目标暂不进入今日提醒；到计划集里点「恢复提醒」就会回来。
        </div>
      )}

      {item.scope === 'general' && (
        <div className="hint" style={{ fontSize: '0.7188rem', color: 'var(--text-3)', marginTop: 10 }}>
          一般模式没有周期，达标一次后会清零重新开始，随时可以再来一轮。
        </div>
      )}

      {confirmDel && (
        <Confirm
          title={`删除目标「${item.title}」？`}
          desc="该目标及其全部学习记录会被删除，无法恢复。"
          onCancel={() => setConfirmDel(false)}
          onOk={() => {
            deleteItem(item.id);
            setConfirmDel(false);
            onClose();
          }}
        />
      )}
    </Modal>
  );
}
