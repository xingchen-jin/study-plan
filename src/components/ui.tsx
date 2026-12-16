import React, { useEffect, useRef } from 'react';
import { IconX } from './icons';

/**
 * 全局页面滚动锁（引用计数）。
 * 弹层可以嵌套或同时存在（例如目标详情 + 编辑弹层）；若每个弹层各自记录/恢复
 * body.style.overflow，后挂载的先卸载或同时卸载时会把 'hidden' 写回 body 且无人恢复，
 * 页面就再也无法滚动。这里只在第一个弹层打开时锁定、最后一个关闭时恢复原始值。
 */
let scrollLockCount = 0;
let scrollLockPrevOverflow: string | null = null;

function useBodyScrollLock(): void {
  useEffect(() => {
    if (scrollLockCount === 0) {
      scrollLockPrevOverflow = document.body.style.overflow;
      document.body.style.overflow = 'hidden';
    }
    scrollLockCount++;
    return () => {
      scrollLockCount = Math.max(0, scrollLockCount - 1);
      if (scrollLockCount === 0) {
        document.body.style.overflow = scrollLockPrevOverflow ?? '';
        scrollLockPrevOverflow = null;
      }
    };
  }, []);
}

export function Modal({
  title,
  onClose,
  children,
  footer,
  wide
}: {
  title?: React.ReactNode;
  onClose: () => void;
  children: React.ReactNode;
  footer?: React.ReactNode;
  wide?: boolean;
}) {
  useBodyScrollLock();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  return (
    <div className="overlay" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className={'modal' + (wide ? ' wide' : '')} role="dialog" aria-modal="true">
        <div className="modal-head">
          <div className="modal-title">{title}</div>
          <button className="btn btn-ghost btn-icon" onClick={onClose} aria-label="关闭">
            <IconX size={17} />
          </button>
        </div>
        <div className="modal-body">{children}</div>
        {footer && <div className="modal-foot">{footer}</div>}
      </div>
    </div>
  );
}

export function Confirm({
  title,
  desc,
  confirmText = '确认删除',
  danger = true,
  onCancel,
  onOk
}: {
  title: string;
  desc?: string;
  confirmText?: string;
  danger?: boolean;
  onCancel: () => void;
  onOk: () => void;
}) {
  return (
    <Modal
      title={title}
      onClose={onCancel}
      footer={
        <>
          <button className="btn" onClick={onCancel}>
            取消
          </button>
          <button className={'btn ' + (danger ? 'btn-primary' : 'btn-primary')} style={danger ? { background: 'var(--danger)', borderColor: 'var(--danger)' } : undefined} onClick={onOk}>
            {confirmText}
          </button>
        </>
      }
    >
      <p style={{ margin: '2px 0 8px', color: 'var(--text-2)', fontSize: '0.8438rem', lineHeight: 1.65 }}>{desc}</p>
    </Modal>
  );
}

export function Ring({
  ratio,
  size = 78,
  stroke = 7,
  color = 'var(--accent)',
  track = 'var(--surface-3)',
  children
}: {
  ratio: number;
  size?: number;
  stroke?: number;
  color?: string;
  track?: string;
  children?: React.ReactNode;
}) {
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;
  const clamped = Math.max(0, Math.min(1, ratio));
  return (
    <div className="ring" style={{ width: size, height: size }}>
      <svg width={size} height={size}>
        <circle cx={size / 2} cy={size / 2} r={r} stroke={track} strokeWidth={stroke} fill="none" />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          stroke={color}
          strokeWidth={stroke}
          fill="none"
          strokeDasharray={c}
          strokeDashoffset={c * (1 - clamped)}
          strokeLinecap="round"
          style={{ transition: 'stroke-dashoffset .5s ease' }}
        />
      </svg>
      <div className="ring-label">{children}</div>
    </div>
  );
}

export function Menu({
  open,
  onClose,
  items
}: {
  open: boolean;
  onClose: () => void;
  items: { label: string; onClick: () => void; danger?: boolean }[];
}) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!open) return;
    const fn = (e: MouseEvent) => {
      if (ref.current && !ref.current.contains(e.target as Node)) onClose();
    };
    document.addEventListener('mousedown', fn);
    return () => document.removeEventListener('mousedown', fn);
  }, [open, onClose]);
  if (!open) return null;
  return (
    <div className="menu" ref={ref} onClick={(e) => e.stopPropagation()}>
      {items.map((it) => (
        <button
          key={it.label}
          className={it.danger ? 'danger' : ''}
          onClick={(e) => {
            e.stopPropagation();
            onClose();
            it.onClick();
          }}
        >
          {it.label}
        </button>
      ))}
    </div>
  );
}

export function Segmented<T extends string>({
  value,
  options,
  onChange
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="segmented">
      {options.map((o) => (
        <button key={o.value} className={value === o.value ? 'on' : ''} onClick={() => onChange(o.value)}>
          {o.label}
        </button>
      ))}
    </div>
  );
}

export function Toggle({ checked, onChange }: { checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button
      onClick={() => onChange(!checked)}
      aria-pressed={checked}
      style={{
        width: 38,
        height: 22,
        borderRadius: 99,
        background: checked ? 'var(--accent)' : 'var(--surface-3)',
        position: 'relative',
        transition: 'background .18s',
        border: '1px solid ' + (checked ? 'var(--accent)' : 'var(--border-strong)'),
        flex: '0 0 auto'
      }}
    >
      <span
        style={{
          position: 'absolute',
          top: 2,
          left: checked ? 18 : 2,
          width: 16,
          height: 16,
          borderRadius: '50%',
          background: checked ? 'var(--on-accent)' : 'var(--surface)',
          transition: 'left .18s',
          boxShadow: '0 1px 3px rgba(0,0,0,.18)'
        }}
      />
    </button>
  );
}
