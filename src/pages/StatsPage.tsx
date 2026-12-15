import { useMemo, useState } from 'react';
import { useStore } from '../store';
import { totalsOf } from '../lib/progress';
import {
  addDays,
  addMonths,
  dayKey,
  fmtShort,
  mondayOf,
  monthLabel,
  rangeDays,
  startOfDay,
  weekdayCN,
  fmtMinutes
} from '../lib/date';
import { DistList, DualChart, StatCell, type Bucket } from '../components/charts';
import { Modal, Segmented } from '../components/ui';
import { IconLeft, IconRight, IconCalendar, IconTrash } from '../components/icons';

type Tab = 'day' | 'week' | 'month' | 'custom';

export function StatsPage() {
  const { data, deleteRecord, toast } = useStore();
  const [tab, setTab] = useState<Tab>('day');
  const [cursor, setCursor] = useState<Date>(() => startOfDay(new Date()));
  const [range, setRange] = useState(() => ({
    start: dayKey(addDays(new Date(), -13)),
    end: dayKey(new Date())
  }));
  const [panelOpen, setPanelOpen] = useState(false);
  const [draftStart, setDraftStart] = useState(range.start);
  const [draftEnd, setDraftEnd] = useState(range.end);

  const { start, end } = useMemo(() => {
    if (tab === 'day') {
      const k = dayKey(cursor);
      return { start: k, end: k };
    }
    if (tab === 'week') {
      const mon = mondayOf(cursor);
      return { start: dayKey(mon), end: dayKey(addDays(mon, 6)) };
    }
    if (tab === 'month') {
      const first = new Date(cursor.getFullYear(), cursor.getMonth(), 1);
      const last = new Date(cursor.getFullYear(), cursor.getMonth() + 1, 0);
      return { start: dayKey(first), end: dayKey(last) };
    }
    return { start: range.start, end: range.end };
  }, [tab, cursor, range]);

  const rangeRecords = useMemo(
    () => data.records.filter((r) => r.date >= start && r.date <= end),
    [data.records, start, end]
  );

  const totals = useMemo(() => totalsOf(data.records), [data.records]);
  const rangeTotals = useMemo(() => totalsOf(rangeRecords), [rangeRecords]);

  const itemTitle = (id: string) => data.items.find((i) => i.id === id)?.title || '已删除的目标';

  const buckets: Bucket[] = useMemo(() => {
    if (tab === 'day') {
      const m = new Map<string, Bucket>();
      for (const r of rangeRecords) {
        const name = itemTitle(r.itemId);
        if (!m.has(r.itemId)) m.set(r.itemId, { label: name, minutes: 0, tasks: 0 });
        const b = m.get(r.itemId)!;
        if (r.kind === 'focus') b.minutes += Math.round((r.seconds || 0) / 60);
        if (r.kind === 'task') b.tasks += 1;
      }
      return [...m.values()].filter((b) => b.minutes > 0 || b.tasks > 0).sort((a, b) => b.minutes - a.minutes);
    }
    const days = rangeDays(start, end);
    if (days.length > 62) {
      const map = new Map<string, Bucket>();
      for (const r of rangeRecords) {
        const wk = dayKey(mondayOf(new Date(r.date)));
        if (!map.has(wk)) map.set(wk, { label: fmtShort(wk), minutes: 0, tasks: 0 });
        const b = map.get(wk)!;
        if (r.kind === 'focus') b.minutes += Math.round((r.seconds || 0) / 60);
        if (r.kind === 'task') b.tasks += 1;
      }
      return [...map.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map((x) => x[1]);
    }
    const map = new Map<string, Bucket>();
    for (const d of days) map.set(d, { label: fmtShort(d), minutes: 0, tasks: 0 });
    for (const r of rangeRecords) {
      const b = map.get(r.date);
      if (!b) continue;
      if (r.kind === 'focus') b.minutes += Math.round((r.seconds || 0) / 60);
      if (r.kind === 'task') b.tasks += 1;
    }
    return days.map((d) => map.get(d)!);
  }, [tab, rangeRecords, start, end, data.items]);

  const label = useMemo(() => {
    if (tab === 'day') return `${cursor.getMonth() + 1}月${cursor.getDate()}日 ${weekdayCN(cursor)}`;
    if (tab === 'week') {
      const mon = mondayOf(cursor);
      return `${fmtShort(dayKey(mon))} - ${fmtShort(dayKey(addDays(mon, 6)))}`;
    }
    if (tab === 'month') return monthLabel(cursor);
    return `${range.start.slice(5)} 至 ${range.end.slice(5)}`;
  }, [tab, cursor, range]);

  const shift = (dir: number) => {
    if (tab === 'day') setCursor((c) => addDays(c, dir));
    else if (tab === 'week') setCursor((c) => addDays(c, dir * 7));
    else if (tab === 'month') setCursor((c) => addMonths(c, dir));
  };

  const recent = useMemo(
    () =>
      [...rangeRecords]
        .filter((r) => r.kind === 'focus' || r.kind === 'task')
        .sort((a, b) => b.ts - a.ts)
        .slice(0, 40),
    [rangeRecords]
  );

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">学习统计</h1>
          <div className="page-sub">数据来自本机记录，删除记录会同步影响统计</div>
        </div>
      </div>

      <div className="stat-card">
        <div style={{ fontSize: '0.75rem', color: 'var(--text-2)', fontWeight: 600, marginBottom: 10 }}>累计</div>
        <div className="stat-grid">
          <StatCell value={totals.sessions} unit="次" label="完成的目标" />
          <StatCell
            value={totals.minutes >= 60 ? (totals.minutes / 60).toFixed(1) : totals.minutes}
            unit={totals.minutes >= 60 ? '小时' : '分钟'}
            label="累计专注"
          />
          <StatCell value={totals.tasks} unit="个" label="勾选的任务" />
        </div>
      </div>

      <div className="stat-card">
        <div className="chart-head">
          <Segmented
            value={tab}
            onChange={(v) => setTab(v)}
            options={[
              { value: 'day', label: '日' },
              { value: 'week', label: '周' },
              { value: 'month', label: '月' },
              { value: 'custom', label: '自定义' }
            ]}
          />
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {tab !== 'custom' && (
              <div className="arrow-nav">
                <button onClick={() => shift(-1)} aria-label="上一个">
                  <IconLeft size={14} />
                </button>
                <span className="label">{label}</span>
                <button onClick={() => shift(1)} aria-label="下一个">
                  <IconRight size={14} />
                </button>
              </div>
            )}
            <button
              className="btn btn-icon"
              title="选择日期"
              onClick={() => {
                setDraftStart(start);
                setDraftEnd(end);
                setPanelOpen(true);
              }}
            >
              <IconCalendar size={16} />
            </button>
          </div>
        </div>

        <div style={{ display: 'flex', gap: 18, flexWrap: 'wrap', marginBottom: 12, fontSize: '0.75rem', color: 'var(--text-3)' }}>
          <span>
            区间完成目标 <b style={{ color: 'var(--text)' }}>{rangeTotals.sessions}</b> 个
          </span>
          <span>
            专注 <b style={{ color: 'var(--text)' }}>{fmtMinutes(rangeTotals.minutes)}</b>
          </span>
          <span>
            任务 <b style={{ color: 'var(--text)' }}>{rangeTotals.tasks}</b> 个
          </span>
        </div>

        {tab === 'day' ? (
          <DistList data={buckets} empty="这一天还没有学习记录，开始一段番茄试试" />
        ) : (
          <DualChart data={buckets} />
        )}
      </div>

      <div className="stat-card">
        <div className="chart-head">
          <div style={{ fontSize: '0.75rem', color: 'var(--text-2)', fontWeight: 600 }}>记录明细</div>
          <span style={{ fontSize: '0.7188rem', color: 'var(--text-3)' }}>
            当前区间 {recent.length} 条{recent.length >= 40 ? '（仅显示最近 40 条）' : ''}
          </span>
        </div>
        {recent.length === 0 ? (
          <div style={{ fontSize: '0.7812rem', color: 'var(--text-3)', padding: '14px 0' }}>这个区间还没有记录</div>
        ) : (
          <div className="rec-list">
            {recent.map((r) => (
              <div className="rec-row" key={r.id}>
                <span className="t">
                  {r.date.slice(5)} {new Date(r.ts).toLocaleTimeString('zh-CN', { hour: '2-digit', minute: '2-digit' })}
                </span>
                <span className="n">{itemTitle(r.itemId)}</span>
                <span style={{ color: 'var(--text-3)', flex: '0 0 auto' }}>
                  {r.kind === 'focus' ? `${Math.round((r.seconds || 0) / 60)} 分钟` : '勾选任务'}
                </span>
                <button
                  className="rec-del"
                  title="删除该条记录"
                  onClick={() => {
                    deleteRecord(r.id);
                    toast('记录已删除，统计已同步');
                  }}
                >
                  <IconTrash size={14} />
                </button>
              </div>
            ))}
          </div>
        )}
      </div>

      {panelOpen && (
        <Modal
          title="选择日期区间"
          onClose={() => setPanelOpen(false)}
          footer={
            <>
              <button className="btn" onClick={() => setPanelOpen(false)}>
                取消
              </button>
              <button
                className="btn btn-primary"
                onClick={() => {
                  const s = draftStart <= draftEnd ? draftStart : draftEnd;
                  const e = draftStart <= draftEnd ? draftEnd : draftStart;
                  setRange({ start: s, end: e });
                  setCursor(startOfDay(new Date(s)));
                  if (tab !== 'custom') setTab('custom');
                  setPanelOpen(false);
                }}
              >
                应用
              </button>
            </>
          }
        >
          <div className="row">
            <div className="field">
              <label>开始日期</label>
              <input className="input" type="date" value={draftStart} onChange={(e) => setDraftStart(e.target.value)} />
            </div>
            <div className="field">
              <label>结束日期</label>
              <input className="input" type="date" value={draftEnd} onChange={(e) => setDraftEnd(e.target.value)} />
            </div>
          </div>
          <div className="hint" style={{ fontSize: '0.7188rem', color: 'var(--text-3)' }}>
            选择后会自动切到「自定义」页签；区间超过两个月时按周聚合展示。
          </div>
        </Modal>
      )}
    </div>
  );
}
