let ctx: AudioContext | null = null;

function audioCtx(): AudioContext | null {
  try {
    const Ctor = (window.AudioContext || (window as any).webkitAudioContext) as typeof AudioContext;
    if (!Ctor) return null;
    if (!ctx) ctx = new Ctor();
    if (ctx.state === 'suspended') {
      try {
        const p = ctx.resume();
        if (p && typeof p.catch === 'function') p.catch(() => undefined);
      } catch {
        /* ignore */
      }
    }
    return ctx;
  } catch {
    return null;
  }
}

interface CueNote {
  freq: number;
  /** 相对整段开始的时间偏移（秒） */
  at: number;
  /** 尾音时长（秒） */
  dur: number;
  gain: number;
  type?: OscillatorType;
}

/** 用 WebAudio 合成一段音符序列，不依赖音频文件 */
function playSequence(notes: CueNote[]): void {
  const ac = audioCtx();
  if (!ac) return;
  const now = ac.currentTime + 0.01;
  for (const n of notes) {
    const osc = ac.createOscillator();
    const gain = ac.createGain();
    osc.type = n.type || 'sine';
    osc.frequency.value = n.freq;
    const t = now + n.at;
    gain.gain.setValueAtTime(0, t);
    gain.gain.linearRampToValueAtTime(n.gain, t + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.001, t + n.dur);
    osc.connect(gain).connect(ac.destination);
    osc.start(t);
    osc.stop(t + n.dur + 0.05);
  }
}

/**
 * 开始计时提示音：两个短促上行音 A5 → E6（轻，不打扰）。
 * 手动开始番茄、暂停后继续、连续番茄自动衔接的每一段开始时播放。
 */
const START_NOTES: CueNote[] = [
  { freq: 880, at: 0, dur: 0.2, gain: 0.12 },
  { freq: 1318, at: 0.09, dur: 0.24, gain: 0.12 }
];

/**
 * 专注 / 休息结束提示音：三声柔和上行音（保持原有听感）。
 * 若本段到点恰好导致目标达标，改播目标达成提示音，不与本音叠响。
 */
const END_NOTES: CueNote[] = [880, 1108, 1318].map((freq, i) => ({
  freq,
  at: i * 0.18,
  dur: 0.45,
  gain: 0.18
}));

/**
 * 目标达成提示音：明亮的上行四连音 C6-E6-G6-C7，连响两遍、尾音更长，最醒目。
 * 仅当正在计时的目标从未达标变为达标时播放。
 */
const GOAL_NOTES: CueNote[] = (() => {
  const notes: CueNote[] = [];
  const base = [1047, 1319, 1568, 2093];
  for (let round = 0; round < 2; round++) {
    base.forEach((freq, i) => {
      notes.push({
        freq,
        at: round * 0.85 + i * 0.11,
        dur: round === 1 && i === base.length - 1 ? 0.75 : 0.55,
        gain: 0.2,
        type: 'triangle'
      });
    });
  }
  return notes;
})();

export function playStartCue(): void {
  playSequence(START_NOTES);
}

export function playChime(): void {
  playSequence(END_NOTES);
}

export function playGoalCue(): void {
  playSequence(GOAL_NOTES);
}

export async function ensureNotifyPermission(): Promise<boolean> {
  if (!('Notification' in window)) return false;
  if (Notification.permission === 'granted') return true;
  if (Notification.permission === 'denied') return false;
  try {
    const res = await Notification.requestPermission();
    return res === 'granted';
  } catch {
    return false;
  }
}

export function notify(title: string, body: string, tag = 'study-timer'): void {
  try {
    if ('Notification' in window && Notification.permission === 'granted') {
      new Notification(title, { body, icon: './icons/icon-192.png', tag });
    }
  } catch {
    /* ignore */
  }
}

export function vibrate(pattern: number | number[]): void {
  try {
    if (navigator.vibrate) navigator.vibrate(pattern);
  } catch {
    /* ignore */
  }
}

let baseTitle: string | null = null;
let titleTimer = 0;

export function flashTitle(text: string): void {
  if (baseTitle === null) baseTitle = document.title;
  document.title = text;
  if (titleTimer) window.clearTimeout(titleTimer);
  titleTimer = window.setTimeout(() => {
    document.title = baseTitle || document.title;
    titleTimer = 0;
  }, 4000);
}
