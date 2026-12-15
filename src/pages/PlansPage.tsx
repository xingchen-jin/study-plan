import { useEffect, useMemo, useState } from 'react';
import { useStore } from '../store';
import {
  breadcrumb,
  childrenOf,
  contentKindOf,
  inDoneBranch,
  isExpired,
  itemsOf,
  nodeById,
  summarizeCollection
} from '../lib/progress';
import { fmtMinutes } from '../lib/date';
import { Confirm, Menu } from '../components/ui';
import { IconCheck, IconLeft, IconMore, IconPlus } from '../components/icons';
import { ItemRow } from '../components/ItemRow';
import { NodeEditor } from '../components/NodeEditor';
import { ItemEditor } from '../components/ItemEditor';
import type { PlanNode } from '../types';

export function PlansPage({ onOpenItem }: { onOpenItem: (id: string) => void }) {
  const { data, duplicateNode, deleteNode, duplicateItem, deleteItem, setItemOrder, toggleNodeDone, toast } = useStore();
  const [currentId, setCurrentId] = useState<string | null>(null);
  const [menuId, setMenuId] = useState<string | null>(null);
  const [nodeEditor, setNodeEditor] = useState<{ parentId: string | null; node?: PlanNode } | null>(null);
  const [itemEditor, setItemEditor] = useState<{ setId: string | null; itemId?: string } | null>(null);
  const [confirm, setConfirm] = useState<{ title: string; desc: string; onOk: () => void } | null>(null);
  const [dragId, setDragId] = useState<string | null>(null);

  const current = nodeById(data.nodes, currentId);

  // 若当前节点被删除，自动回到根
  useEffect(() => {
    if (currentId && !nodeById(data.nodes, currentId)) setCurrentId(null);
  }, [currentId, data.nodes]);

  const kids = useMemo(() => childrenOf(data.nodes, currentId), [data.nodes, currentId]);
  const sideItems = useMemo(() => itemsOf(data.items, currentId), [data.items, currentId]);
  const activeItems = sideItems.filter((i) => !isExpired(i));
  const archivedItems = sideItems.filter((i) => isExpired(i));

  // 这一层已经被某一类内容占用后，另一类就不能再加
  const lock = current ? contentKindOf(current, data.nodes, data.items) : null;
  const canAddNode = lock !== 'item';
  const canAddItem = lock !== 'node';

  const chain = breadcrumb(data.nodes, currentId);

  const tiles = (list: PlanNode[], archived: boolean) => (
    <div className="card-grid">
      {list.map((n) => {
        const sum = summarizeCollection(data.nodes, data.items, data.records, n);
        const subCount = childrenOf(data.nodes, n.id).length;
        const itemCount = itemsOf(data.items, n.id).length;
        const done = !!n.doneAt;
        const inherited = !done && inDoneBranch(data.nodes, n.parentId);
        return (
          <div
            key={n.id}
            className={
              'tile' +
              (archived ? ' archived' : '') +
              (done ? ' is-done' : '') +
              (inherited ? ' is-subdone' : '')
            }
            role="button"
            tabIndex={0}
            onClick={() => setCurrentId(n.id)}
            onKeyDown={(e) => e.key === 'Enter' && setCurrentId(n.id)}
          >
            <div className="tile-top">
              <div className="tile-ico" style={{ background: n.color + '22', color: n.color }}>
                {n.icon}
              </div>
              <div style={{ flex: 1, minWidth: 0 }}>
                <div className="tile-name">{n.name}</div>
                <div className="tile-tag">
                  {done
                    ? '已完成 · 不再提醒'
                    : inherited
                    ? '上级已完成'
                    : subCount > 0
                    ? `${subCount} 个子集合`
                    : itemCount > 0
                    ? `${itemCount} 个目标`
                    : '空集合'}
                </div>
              </div>
              <button
                className="tile-more btn btn-ghost btn-icon"
                style={{ width: 26, height: 26 }}
                onClick={(e) => {
                  e.stopPropagation();
                  setMenuId(menuId === n.id ? null : n.id);
                }}
              >
                <IconMore size={15} />
              </button>
            </div>

            {sum.total > 0 && (
              <div className="tile-progress">
                <div className={'progress' + (sum.ratio >= 1 ? ' done' : '')}>
                  <i style={{ width: `${done ? 100 : sum.ratio * 100}%`, background: done ? 'var(--success)' : n.color }} />
                </div>
              </div>
            )}

            <div className="tile-foot">
              <span style={{ fontVariantNumeric: 'tabular-nums' }}>
                {sum.total > 0
                  ? `${sum.doneCount}/${sum.total} 目标`
                  : subCount > 0
                  ? `${subCount} 个子集合`
                  : '空集合'}
              </span>
              {sum.focusMinutes > 0 && <span>· {fmtMinutes(sum.focusMinutes)}</span>}
              <button
                className={'tile-done' + (done ? ' on' : '')}
                title={done ? '恢复提醒' : '标记完成，其下目标不再提醒'}
                onClick={(e) => {
                  e.stopPropagation();
                  toggleNodeDone(n.id);
                }}
              >
                <IconCheck size={12} />
                {done ? '已完成' : '完成'}
              </button>
            </div>

            <Menu
              open={menuId === n.id}
              onClose={() => setMenuId(null)}
              items={[
                { label: '编辑', onClick: () => setNodeEditor({ parentId: n.parentId, node: n }) },
                { label: '复制副本', onClick: () => duplicateNode(n.id) },
                {
                  label: '删除',
                  danger: true,
                  onClick: () =>
                    setConfirm({
                      title: `删除「${n.name}」？`,
                      desc: '该集合下所有子集合、目标与学习记录都会一并删除，且无法恢复。',
                      onOk: () => {
                        deleteNode(n.id);
                        setConfirm(null);
                      }
                    })
                }
              ]}
            />
          </div>
        );
      })}
    </div>
  );

  const itemList = (list: typeof sideItems, archived: boolean) => (
    <div className={'item-list' + (archived ? ' archived' : '')}>
      {list.map((it) => (
        <div
          key={it.id}
          draggable={!archived}
          onDragStart={() => setDragId(it.id)}
          onDragOver={(e) => e.preventDefault()}
          onDrop={() => {
            if (!dragId || dragId === it.id) return;
            const ids = activeItems.map((x) => x.id);
            const from = ids.indexOf(dragId);
            const to = ids.indexOf(it.id);
            if (from < 0 || to < 0) return;
            ids.splice(to, 0, ...ids.splice(from, 1));
            setItemOrder(ids);
            setDragId(null);
          }}
          style={{ display: 'flex', gap: 8, alignItems: 'center', opacity: archived ? 0.55 : 1 }}
        >
          {!archived && (
            <span
              title="拖动排序"
              style={{ cursor: 'grab', color: 'var(--text-3)', fontSize: '0.8125rem', padding: '0 2px', userSelect: 'none' }}
            >
              ⠿
            </span>
          )}
          <div style={{ flex: 1, minWidth: 0 }}>
            <ItemRow
              item={it}
              node={undefined}
              onOpen={() => onOpenItem(it.id)}
              onDuplicate={() => {
                duplicateItem(it.id);
                toast('已复制一份目标');
              }}
              onDelete={() =>
                setConfirm({
                  title: `删除目标「${it.title}」？`,
                  desc: '该目标及其全部学习记录会被删除，无法恢复。',
                  onOk: () => {
                    deleteItem(it.id);
                    setConfirm(null);
                  }
                })
              }
            />
          </div>
        </div>
      ))}
    </div>
  );

  const nothingHere = kids.length === 0 && sideItems.length === 0;

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">{current ? current.name : '学习计划集'}</h1>
          <div className="page-sub">
            {current
              ? `${kids.length} 个子集合 · ${sideItems.length} 个目标${current.doneAt ? ' · 已完成，其下目标不再提醒' : ''}`
              : '集合只做分类，可以一直嵌套；时间安排写在每个目标上'}
          </div>
        </div>
        <div className="toolbar">
          {current && (
            <button
              className={'btn' + (current.doneAt ? '' : ' btn-ghost')}
              onClick={() => toggleNodeDone(current.id)}
            >
              <IconCheck size={13} /> {current.doneAt ? '恢复提醒' : '标记完成'}
            </button>
          )}
          {canAddItem && (
            <button className="btn btn-primary" onClick={() => setItemEditor({ setId: currentId })}>
              <IconPlus size={14} /> 新建目标
            </button>
          )}
          {canAddNode && (
            <button className="btn" onClick={() => setNodeEditor({ parentId: currentId })}>
              <IconPlus size={14} /> 新建集合
            </button>
          )}
        </div>
      </div>

      {chain.length > 0 && (
        <div className="crumbs">
          <button onClick={() => setCurrentId(null)}>全部</button>
          {chain.map((n) => (
            <span key={n.id} style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
              <span className="sep">/</span>
              <button onClick={() => setCurrentId(n.id)}>{n.name}</button>
            </span>
          ))}
        </div>
      )}

      {nothingHere ? (
        <div className="empty">
          <b>{currentId ? '这个集合还是空的' : '还没有任何计划'}</b>
          {lock === 'node'
            ? '继续往下建子集合，或者退回去换个地方放目标。'
            : lock === 'item'
            ? '这里放的是具体目标，想再分类请到上一级新建集合。'
            : '先建一个集合做分类，也可以直接把每天要做的事记成目标。'}
          <div style={{ marginTop: 14, display: 'flex', gap: 8, justifyContent: 'center' }}>
            {canAddItem && (
              <button className="btn btn-primary" onClick={() => setItemEditor({ setId: currentId })}>
                <IconPlus size={14} /> 新建目标
              </button>
            )}
            {canAddNode && (
              <button className="btn" onClick={() => setNodeEditor({ parentId: currentId })}>
                新建集合
              </button>
            )}
          </div>
        </div>
      ) : (
        <>
          {kids.length > 0 && tiles(kids, false)}
          {activeItems.length > 0 && (
            <div className="section" style={{ marginTop: kids.length ? 20 : 0 }}>
              {kids.length > 0 && (
                <div className="section-head">
                  <div className="section-title">
                    <span className="dot" style={{ background: 'var(--accent)' }} /> 目标
                    <span style={{ color: 'var(--text-3)', fontWeight: 500 }}>{activeItems.length}</span>
                  </div>
                </div>
              )}
              {itemList(activeItems, false)}
            </div>
          )}
          {archivedItems.length > 0 && (
            <div className="section" style={{ marginTop: 24 }}>
              <div className="section-head">
                <div className="section-title">
                  <span className="dot" style={{ background: 'var(--text-3)' }} /> 已结束
                  <span style={{ color: 'var(--text-3)', fontWeight: 500 }}>{archivedItems.length}</span>
                </div>
                <span style={{ fontSize: '0.7188rem', color: 'var(--text-3)' }}>改掉截止日期就能恢复</span>
              </div>
              {itemList(archivedItems, true)}
            </div>
          )}
        </>
      )}

      {currentId && (
        <button
          className="btn"
          style={{ marginTop: 20 }}
          onClick={() => {
            const c = nodeById(data.nodes, currentId);
            setCurrentId(c?.parentId ?? null);
          }}
        >
          <IconLeft size={14} /> 返回上一级
        </button>
      )}

      {nodeEditor && (
        <NodeEditor parentId={nodeEditor.parentId} node={nodeEditor.node} onClose={() => setNodeEditor(null)} />
      )}
      {itemEditor && (
        <ItemEditor setId={itemEditor.setId} itemId={itemEditor.itemId} onClose={() => setItemEditor(null)} />
      )}
      {confirm && (
        <Confirm title={confirm.title} desc={confirm.desc} onCancel={() => setConfirm(null)} onOk={confirm.onOk} />
      )}
    </div>
  );
}
