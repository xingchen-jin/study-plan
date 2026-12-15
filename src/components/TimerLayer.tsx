import { useEffect, useRef, useState } from 'react';
import { Modal } from './ui';
import { IconPause, IconPlay, IconStop } from './icons';
import { useStore, remainingOf } from '../store';
import { fmtClock } from '../lib/date';
import { useNow } from '../lib/useNow';
import { playChime, notify, vibrate, flashTitle } from '../lib/notify';

export function TimerLayer({ suppressed = false }: { suppressed?: boolean }) {
  const { data, ready, completeTimer, pauseTimer, resumeTimer, abandonTimer, skipBreak } = useStore();
  const timer = data.timer;
  const [open, setOpen] = useState(false);
  const now = useNow(500, !!timer);
  const lastSig = useRef<string>('');
  const handled = useRef<string>('');

  const sig = timer ? `${timer.itemId}|${timer.phase}|${timer.durationSec}` : '';

  // 新计时开始时自动展开（首次加载/刷新恢复不弹窗，避免打扰）
  // 从目标详情里开始计时时不抢焦点：详情里已经有一块同样大的计时面板
  const firstRun = useRef(true);
  useEffect(() => {
    if (!ready) return;
    if (firstRun.current) {
      firstRun.current = false;
      lastSig.current = sig;
      return;
    }
    if (sig && sig !== lastSig.current) {
      lastSig.current = sig;
      if (!suppressed) setOpen(true);
      return;
    }
    if (!sig) setOpen(false);
    lastSig.current = sig;
  }, [sig, ready, suppressed]);

  // 到点结算
  useEffect(() => {
    if (!timer) return;
    const rem = remainingOf(timer, now);
    if (rem > 0.4) return;
    if (handled.current === sig) return;
    handled.current = sig;
    if (timer.phase === 'focus') {
      if (data.settings.sound) playChime();
      vibrate([180, 90, 180]);
      if (data.settings.notify) {
        const item = data.items.find((i) => i.id === timer.itemId);
        notify('专注结束', `${item?.title || '目标'} · 这一段番茄已完成`);
      }
      flashTitle('⏰ 专注结束');
    } else {
      if (data.settings.sound) playChime();
      vibrate([120, 80, 120]);
      if (data.settings.notify) notify('休息结束', '准备好开始下一段番茄吧');
      flashTitle('☕ 休息结束');
    }
    completeTimer();
  }, [now, timer, sig, completeTimer, data.settings.sound, data.settings.notify, data.items]);

  if (!timer) return null;
  const item = data.items.find((i) => i.id === timer.itemId);
  const rem = remainingOf(timer, now);
  const ratio = 1 - rem / timer.durationSec;
  const running = !!timer.startedAt;

  const size = 208;
  const stroke = 10;
  const r = (size - stroke) / 2;
  const c = 2 * Math.PI * r;

  if (!open) {
    return (
      <div className="float-timer" onClick={() => setOpen(true)}>
        <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span
            style={{
              width: 8,
              height: 8,
              borderRadius: '50%',
              background: timer.phase === 'focus' ? 'var(--accent)' : 'var(--success)',
              animation: running ? 'pulse 2s ease-in-out infinite' : 'none'
            }}
          />
          <span className="ft-time">{fmtClock(rem)}</span>
          <span className="ft-name">{item?.title || '计时中'}</span>
        </span>
        <span style={{ display: 'flex', gap: 4 }}>
          <button
            className="btn btn-ghost btn-icon"
            onClick={(e) => {
              e.stopPropagation();
              running ? pauseTimer() : resumeTimer();
            }}
          >
            {running ? <IconPause size={14} /> : <IconPlay size={14} />}
          </button>
          <button
            className="btn btn-ghost btn-icon"
            onClick={(e) => {
              e.stopPropagation();
              abandonTimer();
            }}
          >
            <IconStop size={13} />
          </button>
        </span>
      </div>
    );
  }

  return (
    <Modal
      title={timer.phase === 'focus' ? '专注中' : '休息中'}
      onClose={() => setOpen(false)}
      footer={
        <>
          <button className="btn btn-ghost" onClick={abandonTimer} style={{ marginRight: 'auto' }}>
            放弃本段
          </button>
          {timer.phase === 'break' ? (
            <button className="btn btn-primary" onClick={skipBreak}>
              跳过休息
            </button>
          ) : (
            <button className="btn btn-primary" onClick={() => (running ? pauseTimer() : resumeTimer())}>
              {running ? <IconPause size={13} /> : <IconPlay size={13} />}
              {running ? '暂停' : '继续'}
            </button>
          )}
        </>
      }
    >
      <div className="timer-wrap">
        <div className="timer-face">
          <svg width={size} height={size}>
            <circle cx={size / 2} cy={size / 2} r={r} stroke="var(--surface-3)" strokeWidth={stroke} fill="none" />
            <circle
              cx={size / 2}
              cy={size / 2}
              r={r}
              stroke={timer.phase === 'focus' ? 'var(--accent)' : 'var(--success)'}
              strokeWidth={stroke}
              fill="none"
              strokeDasharray={c}
              strokeDashoffset={c * (1 - Math.min(1, ratio))}
              strokeLinecap="round"
              style={{ transition: 'stroke-dashoffset .4s linear' }}
            />
          </svg>
          <div className="timer-center">
            <div className="timer-time">{fmtClock(rem)}</div>
            <div className="timer-phase">{running ? (timer.phase === 'focus' ? 'FOCUS' : 'BREAK') : 'PAUSED'}</div>
          </div>
        </div>
        <div style={{ textAlign: 'center' }}>
          <div style={{ fontSize: 14, fontWeight: 550 }}>{item?.title}</div>
          <div style={{ fontSize: 12, color: 'var(--text-3)', marginTop: 3 }}>
            {timer.phase === 'focus'
              ? `本段 ${Math.round(timer.durationSec / 60)} 分钟 · 结束后自动进入休息`
              : `休息 ${Math.round(timer.durationSec / 60)} 分钟`}
          </div>
        </div>
        <div style={{ fontSize: 11.5, color: 'var(--text-3)', textAlign: 'center', maxWidth: 320 }}>
          关闭此窗口不会中断计时，底部会保留悬浮计时器；即使刷新页面也会按真实时间继续。
        </div>
      </div>
      <style>{`@keyframes pulse{0%,100%{opacity:1}50%{opacity:.35}}`}</style>
    </Modal>
  );
}
