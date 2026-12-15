import React from 'react';

export interface Bucket {
  label: string;
  minutes: number;
  tasks: number;
}

const PAD_L = 34;
const PAD_R = 34;
const PAD_T = 12;
const PAD_B = 26;
const W = 720;

export function DualChart({ data, height = 200 }: { data: Bucket[]; height?: number }) {
  const H = height;
  const plotW = W - PAD_L - PAD_R;
  const plotH = H - PAD_T - PAD_B;
  const maxMin = Math.max(10, ...data.map((d) => d.minutes));
  const maxTask = Math.max(2, ...data.map((d) => d.tasks));
  const n = Math.max(1, data.length);
  const slot = plotW / n;
  const barW = Math.min(30, slot * 0.56);
  const step = Math.ceil(n / 12);
  const y = (v: number, max: number) => PAD_T + plotH - (v / max) * plotH;

  const linePts = data
    .map((d, i) => `${PAD_L + slot * i + slot / 2},${y(d.tasks, maxTask)}`)
    .join(' ');

  return (
    <div className="chart-wrap">
      <div className="legend" style={{ marginBottom: 6 }}>
        <span>
          <i style={{ background: 'var(--accent)' }} />
          专注分钟
        </span>
        <span>
          <i className="line" style={{ background: 'var(--success)' }} />完成任务数
        </span>
      </div>
      <svg viewBox={`0 0 ${W} ${H}`} width="100%" style={{ display: 'block', height: 'auto', aspectRatio: `${W} / ${H}` }}>
        {[0, 0.5, 1].map((f) => (
          <g key={f}>
            <line
              x1={PAD_L}
              x2={W - PAD_R}
              y1={PAD_T + plotH * f}
              y2={PAD_T + plotH * f}
              stroke="var(--border)"
              strokeDasharray="3 4"
            />
            <text x={PAD_L - 7} y={PAD_T + plotH * f + 3.5} textAnchor="end" fontSize="9.5" fill="var(--text-3)">
              {Math.round(maxMin * (1 - f))}
            </text>
            <text x={W - PAD_R + 7} y={PAD_T + plotH * f + 3.5} fontSize="9.5" fill="var(--text-3)">
              {Math.round(maxTask * (1 - f))}
            </text>
          </g>
        ))}
        {data.map((d, i) => {
          const barH = (d.minutes / maxMin) * plotH;
          return (
            <g key={i}>
              <rect
                x={PAD_L + slot * i + (slot - barW) / 2}
                y={PAD_T + plotH - barH}
                width={barW}
                height={Math.max(d.minutes > 0 ? 2 : 0, barH)}
                rx={Math.min(4, barW / 2)}
                fill="var(--accent)"
                opacity={d.minutes > 0 ? 0.85 : 0}
              >
                <title>{`${d.label}｜${d.minutes} 分钟｜${d.tasks} 个任务`}</title>
              </rect>
              {i % step === 0 && (
                <text x={PAD_L + slot * i + slot / 2} y={H - 8} textAnchor="middle" fontSize="9.5" fill="var(--text-3)">
                  {d.label}
                </text>
              )}
            </g>
          );
        })}
        <polyline points={linePts} fill="none" stroke="var(--success)" strokeWidth="1.8" strokeLinejoin="round" opacity="0.9" />
        {data.map((d, i) => (
          <circle key={'c' + i} cx={PAD_L + slot * i + slot / 2} cy={y(d.tasks, maxTask)} r="2.4" fill="var(--success)">
            <title>{`${d.label}｜${d.tasks} 个任务`}</title>
          </circle>
        ))}
      </svg>
    </div>
  );
}

export function DistList({ data, empty }: { data: Bucket[]; empty: string }) {
  const maxMin = Math.max(1, ...data.map((d) => d.minutes));
  if (!data.length) return <div className="empty" style={{ padding: '28px 16px' }}>{empty}</div>;
  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
      {data.map((d) => (
        <div key={d.label} style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
          <div style={{ width: 118, fontSize: '0.75rem', overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }} title={d.label}>
            {d.label}
          </div>
          <div className="progress" style={{ flex: 1, height: 8 }}>
            <i style={{ width: `${(d.minutes / maxMin) * 100}%` }} />
          </div>
          <div
            style={{
              width: 104,
              textAlign: 'right',
              fontSize: '0.7188rem',
              color: 'var(--text-3)',
              fontVariantNumeric: 'tabular-nums',
              flex: '0 0 auto'
            }}
          >
            {d.minutes} 分 · {d.tasks} 任务
          </div>
        </div>
      ))}
    </div>
  );
}

export function StatCell({ value, unit, label }: { value: React.ReactNode; unit?: string; label: string }) {
  return (
    <div className="stat-cell">
      <b>
        {value}
        {unit && <em>{unit}</em>}
      </b>
      <span>{label}</span>
    </div>
  );
}
