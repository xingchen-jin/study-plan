const pad = (n: number) => (n < 10 ? '0' + n : '' + n);

export function dayKey(d: Date | number): string {
  const date = typeof d === 'number' ? new Date(d) : d;
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

export function parseDay(key: string): Date {
  const [y, m, d] = key.split('-').map(Number);
  return new Date(y, (m || 1) - 1, d || 1);
}

export function startOfDay(d: Date): Date {
  return new Date(d.getFullYear(), d.getMonth(), d.getDate());
}

export function addDays(d: Date, n: number): Date {
  const r = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  r.setDate(r.getDate() + n);
  return r;
}

export function addMonths(d: Date, n: number): Date {
  const r = new Date(d.getFullYear(), d.getMonth(), d.getDate());
  r.setMonth(r.getMonth() + n);
  return r;
}

/** 周一为一周起点 */
export function mondayOf(d: Date): Date {
  const s = startOfDay(d);
  const wd = (s.getDay() + 6) % 7; // 周一=0
  return addDays(s, -wd);
}

export function weekKey(d: Date | number): string {
  const date = typeof d === 'number' ? new Date(d) : d;
  return dayKey(mondayOf(date));
}

export function dayDiff(a: Date, b: Date): number {
  const ms = startOfDay(a).getTime() - startOfDay(b).getTime();
  return Math.round(ms / 86400000);
}

const WD = ['周日', '周一', '周二', '周三', '周四', '周五', '周六'];

export function weekdayCN(d: Date): string {
  return WD[d.getDay()];
}

export function fmtMonthDay(d: Date): string {
  return `${d.getMonth() + 1}月${d.getDate()}日`;
}

export function fmtFull(key: string): string {
  const d = parseDay(key);
  return `${d.getFullYear()}年${d.getMonth() + 1}月${d.getDate()}日`;
}

export function fmtShort(key: string): string {
  const d = parseDay(key);
  return `${d.getMonth() + 1}/${d.getDate()}`;
}

export function monthLabel(d: Date): string {
  return `${d.getFullYear()}年${d.getMonth() + 1}月`;
}

export function rangeDays(startKey: string, endKey: string): string[] {
  const out: string[] = [];
  let cur = parseDay(startKey);
  const end = parseDay(endKey);
  let guard = 0;
  while (cur <= end && guard < 800) {
    out.push(dayKey(cur));
    cur = addDays(cur, 1);
    guard++;
  }
  return out;
}

export function fmtClock(totalSec: number): string {
  const s = Math.max(0, Math.round(totalSec));
  const m = Math.floor(s / 60);
  const r = s % 60;
  if (m >= 60) {
    const h = Math.floor(m / 60);
    return `${h}:${pad(m % 60)}:${pad(r)}`;
  }
  return `${pad(m)}:${pad(r)}`;
}

export function fmtDuration(minutes: number): string {
  const m = Math.round(minutes);
  if (m < 60) return `${m} 分钟`;
  const h = Math.floor(m / 60);
  const rest = m % 60;
  return rest === 0 ? `${h} 小时` : `${h} 小时 ${rest} 分`;
}

export function fmtMinutes(minutes: number): string {
  if (minutes >= 60) {
    const h = Math.floor(minutes / 60);
    const m = Math.round(minutes % 60);
    return m === 0 ? `${h}h` : `${h}h${m}m`;
  }
  return `${Math.round(minutes)}m`;
}

export function dueDaysLeft(dueDate: string): number {
  return dayDiff(parseDay(dueDate), startOfDay(new Date()));
}

export function nowStamp(): number {
  return Date.now();
}
