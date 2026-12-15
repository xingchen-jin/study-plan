import { useEffect, useRef } from 'react';
import { useStore } from '../store';
import { playStartCue, playGoalCue, notify, flashTitle } from '../lib/notify';
import type { AppData } from '../types';

/**
 * 计时提示音 / 通知的统一调度（按数据差分触发，首次就绪与刷新恢复不响）：
 * - 开始音：每次开始运行（手动开始、暂停后继续、连续番茄自动衔接的每一段）；
 * - 达成音 + 通知：正在计时的目标新增了一条 done 记录（从未达标变为达标）。
 * 专注 / 休息结束提示音仍在 TimerLayer 到点结算时播放；若到点恰好导致达标，
 * TimerLayer 会跳过结束音，由这里统一播放达成音。
 */
export function TimerCues() {
  const { data, ready } = useStore();
  const prevRef = useRef<AppData | null>(null);
  const startTimerRef = useRef<number | null>(null);

  useEffect(() => {
    if (!ready) {
      prevRef.current = null;
      return;
    }
    const prev = prevRef.current;
    prevRef.current = data;
    if (!prev) return; // 首次就绪 / 刷新恢复：不补响

    const s = data.settings;
    const nt = data.timer;
    const pt = prev.timer;

    const clearStart = () => {
      if (startTimerRef.current) {
        window.clearTimeout(startTimerRef.current);
        startTimerRef.current = null;
      }
    };

    // —— 目标达成：正在计时的目标新增 done 记录（用记录增量判定，兼容一般模式进入下一轮）——
    let goalHit = false;
    if (nt) {
      let wasDone = 0;
      let nowDone = 0;
      for (const r of prev.records) if (r.kind === 'done' && r.itemId === nt.itemId) wasDone++;
      for (const r of data.records) if (r.kind === 'done' && r.itemId === nt.itemId) nowDone++;
      if (nowDone > wasDone) {
        goalHit = true;
        const item = data.items.find((i) => i.id === nt.itemId);
        if (s.sound) playGoalCue();
        if (s.notify) {
          notify(
            '目标已达成',
            `${item?.title || '目标'} · 计时仍在继续，可随时点「结束计时」`,
            'study-goal'
          );
        }
        flashTitle('🎯 目标已达成');
      }
    }

    // —— 开始音：新计时开始 / 从暂停继续 / 连续番茄自动衔接新段 ——
    const startedRun =
      !!nt &&
      !!nt.startedAt &&
      (!pt ||
        pt.itemId !== nt.itemId ||
        pt.phase !== nt.phase ||
        pt.durationSec !== nt.durationSec ||
        !pt.startedAt);

    if (startedRun && nt) {
      clearStart();
      if (s.sound) {
        if (nt.chained === true) {
          // 自动衔接：等段结束音 / 达成音播完再响开始音，避免叠在一起
          const delay = goalHit ? 1500 : 800;
          startTimerRef.current = window.setTimeout(() => {
            startTimerRef.current = null;
            playStartCue();
          }, delay);
        } else {
          playStartCue();
        }
      }
    } else if (!nt || !nt.startedAt) {
      // 暂停或结束：取消尚未播放的自动衔接开始音
      clearStart();
    }
  }, [data, ready]);

  useEffect(
    () => () => {
      if (startTimerRef.current) window.clearTimeout(startTimerRef.current);
    },
    []
  );

  return null;
}
