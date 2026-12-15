import { useState } from 'react';
import { Modal } from './ui';
import { IconPlus, IconTrash } from './icons';
import { useStore } from '../store';
import { MODE_META, SCOPE_META } from '../types';
import type { ItemMode, Task, TimeScope } from '../types';

const uid = () => Math.random().toString(36).slice(2);
const SCOPES: TimeScope[] = ['daily', 'weekly', 'due', 'general'];

export function ItemEditor({
  setId,
  itemId,
  onClose
}: {
  setId: string | null;
  itemId?: string;
  onClose: () => void;
}) {
  const { data, createItem, updateItem, toast } = useStore();
  const editing = itemId ? data.items.find((i) => i.id === itemId) : undefined;

  const [title, setTitle] = useState(editing?.title || '');
  const [content, setContent] = useState(editing?.content || '');
  const [scope, setScope] = useState<TimeScope>(editing?.scope || 'daily');
  const [dueDate, setDueDate] = useState(editing?.dueDate || '');
  const [mode, setMode] = useState<ItemMode>(editing?.mode || 'timer');
  const [targetMinutes, setTargetMinutes] = useState(editing?.targetMinutes || 60);
  const [pomoMinutes, setPomoMinutes] = useState(editing?.pomoMinutes || 0);
  const [tasks, setTasks] = useState<Task[]>(editing?.tasks || []);
  const [newTask, setNewTask] = useState('');

  // 截止类目标只能勾任务，进入这一档时自动切换并锁定时长输入
  const lockedTask = scope === 'due';
  const effectiveMode: ItemMode = lockedTask ? 'task' : mode;
  const needTime = effectiveMode !== 'task';
  const needTasks = effectiveMode !== 'timer';

  const addTask = () => {
    const t = newTask.trim();
    if (!t) return;
    setTasks((prev) => [...prev, { id: uid(), title: t }]);
    setNewTask('');
  };

  const submit = () => {
    if (!title.trim()) {
      toast('请先填写目标名称');
      return;
    }
    if (scope === 'due' && !dueDate) {
      toast('选了截止日期，就得填一个具体日期');
      return;
    }
    if (effectiveMode === 'mixed' && tasks.filter((t) => t.title.trim()).length === 0) {
      toast('混合模式要同时满足时长和任务，至少先加一条任务');
      return;
    }
    const draft = {
      title,
      content,
      scope,
      dueDate: scope === 'due' ? dueDate : null,
      mode: effectiveMode,
      targetMinutes: needTime ? Math.max(1, targetMinutes) : 25,
      pomoMinutes: needTime ? Math.max(0, pomoMinutes) : 0,
      tasks: needTasks ? tasks.filter((t) => t.title.trim()) : []
    };
    if (editing) {
      updateItem(editing.id, draft);
    } else {
      const id = createItem(setId, draft);
      if (!id) toast('这个集合下面已经分了子集合，不能再放目标');
    }
    onClose();
  };

  return (
    <Modal
      title={editing ? '编辑目标' : '新建目标'}
      onClose={onClose}
      footer={
        <>
          <button className="btn" onClick={onClose}>
            取消
          </button>
          <button className="btn btn-primary" onClick={submit}>
            保存
          </button>
        </>
      }
    >
      <div className="field">
        <label>目标名称</label>
        <input
          className="input"
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          placeholder="例：看完两节课并做完习题"
          autoFocus
        />
      </div>

      <div className="field">
        <label>时间维度</label>
        <div className="opt-grid four">
          {SCOPES.map((s) => (
            <button key={s} className={'opt' + (scope === s ? ' on' : '')} onClick={() => setScope(s)}>
              <b>{SCOPE_META[s].label}</b>
              <span>{SCOPE_META[s].short}</span>
            </button>
          ))}
        </div>
        <span className="hint">{SCOPE_META[scope].hint}</span>
      </div>

      {scope === 'due' && (
        <div className="field">
          <label>截止日期</label>
          <input className="input" type="date" value={dueDate} onChange={(e) => setDueDate(e.target.value)} />
          <span className="hint">过期后会归入「已结束」并置灰，改个日期就能恢复。</span>
        </div>
      )}

      <div className="field">
        <label>完成方式</label>
        <div className="opt-grid">
          {(['timer', 'task', 'mixed'] as ItemMode[]).map((m) => {
            const disabled = lockedTask && m !== 'task';
            return (
              <button
                key={m}
                className={'opt' + (effectiveMode === m ? ' on' : '')}
                disabled={disabled}
                style={disabled ? { opacity: 0.45, cursor: 'not-allowed' } : undefined}
                onClick={() => !disabled && setMode(m)}
              >
                <b>{MODE_META[m].label}</b>
                <span>{MODE_META[m].hint}</span>
              </button>
            );
          })}
        </div>
        {lockedTask && <span className="hint">截止日期类目标不涉及计时，只能用任务模式。</span>}
      </div>

      {needTime && (
        <div className="row">
          <div className="field">
            <label>目标时长（分钟）</label>
            <input
              className="input"
              type="number"
              min={1}
              value={targetMinutes}
              onChange={(e) => setTargetMinutes(Number(e.target.value))}
            />
          </div>
          <div className="field">
            <label>单段番茄（分钟）</label>
            <input
              className="input"
              type="number"
              min={0}
              value={pomoMinutes}
              onChange={(e) => setPomoMinutes(Number(e.target.value))}
            />
            <span className="hint">填 0 跟随全局（{data.settings.focusMinutes} 分钟）</span>
          </div>
        </div>
      )}

      {needTasks && (
        <div className="field">
          <label>任务清单</label>
          {effectiveMode === 'mixed' && (
            <div className="hint" style={{ fontSize: '0.7188rem', color: 'var(--text-3)', marginBottom: 6 }}>
              混合模式要「时长够 + 任务全勾」才算完成，至少留一条任务。
            </div>
          )}
          {tasks.map((t, idx) => (
            <div className="task-edit" key={t.id}>
              <input
                className="input"
                value={t.title}
                onChange={(e) =>
                  setTasks((prev) => prev.map((x) => (x.id === t.id ? { ...x, title: e.target.value } : x)))
                }
                placeholder={`任务 ${idx + 1}`}
              />
              <button className="btn btn-ghost btn-icon" onClick={() => setTasks((prev) => prev.filter((x) => x.id !== t.id))}>
                <IconTrash size={15} />
              </button>
            </div>
          ))}
          <div className="task-edit">
            <input
              className="input"
              value={newTask}
              onChange={(e) => setNewTask(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault();
                  addTask();
                }
              }}
              placeholder="输入任务后回车添加"
            />
            <button className="btn btn-icon" onClick={addTask}>
              <IconPlus size={15} />
            </button>
          </div>
        </div>
      )}

      <div className="field">
        <label>内容 / 备注</label>
        <textarea
          className="textarea"
          value={content}
          onChange={(e) => setContent(e.target.value)}
          placeholder="章节范围、页码、要点……可留空"
        />
      </div>
    </Modal>
  );
}
