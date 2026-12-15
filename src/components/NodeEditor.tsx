import { useState } from 'react';
import { Modal } from './ui';
import { useStore } from '../store';
import { ICONS, PALETTE } from '../types';
import type { PlanNode } from '../types';

/** 集合只承载分类：名字 + 外观。时间维度已经下放到每个计划元上。 */
export function NodeEditor({
  parentId,
  node,
  onClose
}: {
  parentId: string | null;
  node?: PlanNode;
  onClose: () => void;
}) {
  const { createNode, updateNode, toast, data } = useStore();
  const editing = !!node;
  const [name, setName] = useState(node?.name || '');
  const [icon, setIcon] = useState(node?.icon || '📘');
  const [color, setColor] = useState(node?.color || PALETTE[0]);

  const submit = () => {
    if (!name.trim()) {
      toast('请填写名称');
      return;
    }
    if (editing && node) {
      updateNode(node.id, { name: name.trim(), icon, color });
    } else {
      const id = createNode({ parentId, name: name.trim(), icon, color });
      if (!id) toast('这一层已经放了计划目标，不能再建子集合');
    }
    onClose();
  };

  return (
    <Modal
      title={editing ? '编辑集合' : parentId ? '新建子集合' : '新建集合'}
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
        <label>名称</label>
        <input
          className="input"
          value={name}
          onChange={(e) => setName(e.target.value)}
          placeholder="例：专业课"
          autoFocus
        />
      </div>

      <div className="field">
        <label>外观</label>
        <div className="icon-grid" style={{ marginBottom: 8 }}>
          {ICONS.map((ic) => (
            <button key={ic} className={'icon-opt' + (icon === ic ? ' on' : '')} onClick={() => setIcon(ic)}>
              {ic}
            </button>
          ))}
        </div>
        <div className="swatches">
          {PALETTE.map((c) => (
            <button
              key={c}
              className={'swatch' + (color === c ? ' on' : '')}
              style={{ background: c }}
              onClick={() => setColor(c)}
            />
          ))}
        </div>
      </div>

      <span className="hint">集合只做分类，可以一直往下嵌套；具体的时间安排写在每个计划目标上。</span>

      {data.settings.showCreatedAt && editing && node && (
        <div style={{ fontSize: '0.6875rem', color: 'var(--text-3)', marginTop: 10 }}>
          创建于 {new Date(node.createdAt).toLocaleString('zh-CN')}
        </div>
      )}
    </Modal>
  );
}
