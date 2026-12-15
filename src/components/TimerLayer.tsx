import { useEffect, useRef, useState } from 'react';
import { Modal } from './ui';
import { IconPause, IconPlay, IconStop } from './icons';
import { useStore, remainingOf } from '../store';
import { computeProgress, periodKeyOf } from '../lib/progress';
import { dayKey, fmtClock } from '../lib/date';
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
      const item = data.items.find((i) => i.id === timer.itemId);
      // 本段到点是否恰好让目标从未达标变为达标：是则交给 TimerCues 播达成音，这里不叠响结束音
      let willGoal = false;
      if (item) {
        const before = computeProgress(item, data.records);
        if (!before.done) {
          const ts = Date.now();
          const trial = {
            id: '__trial__',
            ts,
            date: dayKey(ts),
            periodKey: periodKeyOf(item, data.records),
            setId: item.setId || '',
            itemId: item.id,
            kind: 'focus' as const,
            seconds: Math.round(timer.durationSec)
          };
          willGoal = computeProgress(item, [...data.records, trial]).done;
        }
      }
      if (!willGoal) {
        if (data.settings.sound) playChime();
        vibrate([180, 90, 180]);
        if (data.settings.notify) {
          const continuous = timer.auto !== false && data.settings.autoNextPomodoro !== false;
          notify(
            '专注结束',
            continuous
              ? `${item?.title || '目标'} · 这一段番茄已完成${data.settings.breakMinutes > 0 ? '，休息后自动继续' : '，下一段已自动开始'}`
              : `${item?.title || '目标'} · 这一段番茄已完成`
          );
        }
        flashTitle('⏰ 专注结束');
      }
    } else {
      if (data.settings.sound) playChime();
      vibrate([120, 80, 120]);
      if (data.settings.notify) {
        const continuous = timer.auto !== false && data.settings.autoNextPomodoro !== false;
        notify('休息结束', continuous ? '下一段专注已自动开始' : '准备好开始下一段番茄吧');
      }
      flashTitle('☕ 休息结束');
    }
    completeTimer();
  }, [now, timer, sig, completeTimer, data.settings.sound, data.settings.notify, data.settings.breakMinutes, data.items, data.records]);

  if (!timer) return null;
  const item = data.items.find((i) => i.id === timer.itemId);
  const rem = remainingOf(timer, now);
  const ratio = 1 - rem / timer.durationSec;
  const running = !!timer.startedAt;
  const continuous = timer.auto !== false && data.settings.autoNextPomodoro !== false;
  const progress = item ? computeProgress(item, data.records) : null;
  const remainMin = progress ? Math.max(0, Math.ceil((progress.targetSec - progress.focusSec) / 60)) : 0;
  const taskLeft = item
    ? item.tasks.length - progress!.doneTaskIds.filter((id) => item.tasks.some((t) => t.id === id)).length
    : 0;
  const remainParts: string[] = [];
  if (item && item.mode !== 'task' && remainMin > 0) remainParts.push(`还差专注 ${remainMin} 分钟`);
  if (item && item.mode !== 'timer' && taskLeft > 0) remainParts.push(`任务 ${taskLeft} 项`);
  const remainText =
    remainParts.length > 0
      ? remainParts.join('、')
      : item?.mode === 'mixed' && progress?.timeDone
      ? '等待勾选任务'
      : '';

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
            title="结束计时"
            aria-label="结束计时"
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
            结束计时
          </button>
          {timer.phase === 'break' ? (
            <button className="btn btn-primary" onClick={skipBreak}>
              {continuous ? '跳过休息并继续' : '跳过休息'}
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
          <div style={{ fontSize: '0.875rem', fontWeight: 550 }}>{item?.title}</div>
          <div style={{ fontSize: '0.75rem', color: 'var(--text-3)', marginTop: 3 }}>
            {timer.phase === 'focus'
              ? continuous
                ? `本段 ${Math.max(1, Math.round(timer.durationSec / 60))} 分钟 · 结束后进入休息，再自动开始下一段`
                : `本段 ${Math.max(1, Math.round(timer.durationSec / 60))} 分钟 · 结束后自动进入休息`
              : continuous
              ? `休息 ${Math.max(1, Math.round(timer.durationSec / 60))} 分钟 · 结束后自动开始下一段专注`
              : `休息 ${Math.max(1, Math.round(timer.durationSec / 60))} 分钟`}
          </div>
        </div>
        {continuous && item && (
          <div
            className={
              'timer-cont' + (timer.phase === 'break' ? ' is-break' : '') + (progress?.done ? ' is-done' : '')
            }
          >
            <span className="timer-cont-badge">{progress?.done ? '目标已达标' : '连续番茄'}</span>
            <span>
              {progress?.done
                ? '计时仍在继续，可随时点「结束计时」'
                : timer.phase === 'break'
                ? '跳过休息会直接开始下一段，目标达成会单独提示'
                : remainText
                ? `达标前自动衔接 · ${remainText}`
                : '目标达成会单独提示，计时继续，可随时结束'}
            </span>
          </div>
        )}
        <div style={{ fontSize: '0.7188rem', color: 'var(--text-3)', textAlign: 'center', maxWidth: 340 }}>
          {continuous
            ? '连续番茄进行中：关闭窗口不会中断计时，底部会保留悬浮计时器；点「结束计时」可随时结束。'
            : '关闭此窗口不会中断计时，底部会保留悬浮计时器；即使刷新页面也会按真实时间继续。'}
        </div>
      </div>
      <style>{`@keyframes pulse{0%,100%{opacity:1}50%{opacity:.35}}`}</style>
    </Modal>
  );
}
