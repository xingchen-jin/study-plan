import { useRef, useState } from 'react';
import { useStore } from '../store';
import { Confirm, Modal, Segmented, Toggle } from '../components/ui';
import { IconDownload, IconUpload, IconBell } from '../components/icons';
import { ensureNotifyPermission } from '../lib/notify';
import { dayKey, addDays } from '../lib/date';

const THEMES: { key: 'office' | 'fresh' | 'elegant'; name: string; desc: string; colors: string[] }[] = [
  { key: 'office', name: '灰色办公', desc: '克制、专注', colors: ['#f2f3f5', '#ffffff', '#46617f'] },
  { key: 'fresh', name: '小清新', desc: '轻快、呼吸感', colors: ['#f1f8f4', '#ffffff', '#3d9b78'] },
  { key: 'elegant', name: '典雅', desc: '暖纸感、衬线', colors: ['#f8f5ef', '#fffdf9', '#8a6a46'] }
];

export function SettingsPage() {
  const { data, updateSettings, exportJSON, importJSON, deleteRecordsInRange, clearRecords, clearAll, toast } = useStore();
  const fileRef = useRef<HTMLInputElement>(null);
  const [confirm, setConfirm] = useState<{ title: string; desc: string; onOk: () => void } | null>(null);
  const [cleanOpen, setCleanOpen] = useState(false);
  const [cleanStart, setCleanStart] = useState(dayKey(addDays(new Date(), -30)));
  const [cleanEnd, setCleanEnd] = useState(dayKey(new Date()));

  const s = data.settings;

  return (
    <div>
      <div className="page-head">
        <div>
          <h1 className="page-title">设置</h1>
          <div className="page-sub">所有数据保存在本机浏览器，可随时备份或清除</div>
        </div>
      </div>

      <div className="stat-card">
        <div style={{ fontSize: 12, color: 'var(--text-2)', fontWeight: 600, marginBottom: 12 }}>外观主题</div>
        <div className="theme-grid">
          {THEMES.map((t) => (
            <button
              key={t.key}
              className={'theme-opt' + (s.theme === t.key ? ' on' : '')}
              onClick={() => updateSettings({ theme: t.key })}
            >
              <div className="theme-preview">
                <i style={{ background: t.colors[0] }} />
                <i style={{ background: t.colors[1] }} />
                <i style={{ background: t.colors[2], flex: 0.5 }} />
              </div>
              <b>{t.name}</b>
              <span>{t.desc}</span>
            </button>
          ))}
        </div>
        <div className="divider" />
        <div className="set-row" style={{ borderBottom: 'none' }}>
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13 }}>明暗模式</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-3)' }}>跟随系统会随设备自动切换</div>
          </div>
          <Segmented
            value={s.mode}
            onChange={(v) => updateSettings({ mode: v })}
            options={[
              { value: 'light', label: '浅色' },
              { value: 'dark', label: '深色' },
              { value: 'system', label: '跟随系统' }
            ]}
          />
        </div>
      </div>

      <div className="stat-card">
        <div style={{ fontSize: 12, color: 'var(--text-2)', fontWeight: 600, marginBottom: 6 }}>番茄钟</div>
        <div className="row" style={{ marginTop: 10 }}>
          <div className="field">
            <label>默认专注时长（分钟）</label>
            <input
              className="input"
              type="number"
              min={1}
              max={180}
              value={s.focusMinutes}
              onChange={(e) => updateSettings({ focusMinutes: Math.max(1, Number(e.target.value) || 25) })}
            />
          </div>
          <div className="field">
            <label>休息时长（分钟）</label>
            <input
              className="input"
              type="number"
              min={0}
              max={60}
              value={s.breakMinutes}
              onChange={(e) => updateSettings({ breakMinutes: Math.max(0, Number(e.target.value) || 0) })}
            />
            <span className="hint">填 0 表示不自动休息</span>
          </div>
        </div>
        <div className="set-row">
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13 }}>结束提示音</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-3)' }}>番茄结束时播放三声轻提示</div>
          </div>
          <Toggle checked={s.sound} onChange={(v) => updateSettings({ sound: v })} />
        </div>
        <div className="set-row">
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13 }}>系统通知</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-3)' }}>切到其他标签页时也能收到提醒</div>
          </div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            <button
              className="btn btn-sm"
              onClick={async () => {
                const ok = await ensureNotifyPermission();
                toast(ok ? '通知权限已开启' : '未获得通知权限，仅应用内提醒');
                if (ok) updateSettings({ notify: true });
              }}
            >
              <IconBell size={13} /> 授权
            </button>
            <Toggle checked={s.notify} onChange={(v) => updateSettings({ notify: v })} />
          </div>
        </div>
        <div className="set-row">
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13 }}>显示创建时间</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-3)' }}>在详情里以一行小字显示</div>
          </div>
          <Toggle checked={s.showCreatedAt} onChange={(v) => updateSettings({ showCreatedAt: v })} />
        </div>
      </div>

      <div className="stat-card">
        <div style={{ fontSize: 12, color: 'var(--text-2)', fontWeight: 600, marginBottom: 4 }}>学习记录</div>
        <div className="set-row">
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13 }}>批量清理记录</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-3)' }}>按日期区间删除，统计会同步变化</div>
          </div>
          <button className="btn btn-sm" onClick={() => setCleanOpen(true)}>
            选择区间
          </button>
        </div>
        <div className="set-row">
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13 }}>清空全部记录</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-3)' }}>只删记录，计划集与目标保留（进度会归零）</div>
          </div>
          <button
            className="btn btn-sm btn-danger"
            onClick={() =>
              setConfirm({
                title: '清空所有学习记录？',
                desc: `当前共有 ${data.records.length} 条记录（含完成标记）。清空后所有统计归零，目标进度重新开始。`,
                onOk: () => {
                  clearRecords();
                  setConfirm(null);
                  toast('学习记录已清空');
                }
              })
            }
          >
            清空
          </button>
        </div>
      </div>

      <div className="stat-card">
        <div style={{ fontSize: 12, color: 'var(--text-2)', fontWeight: 600, marginBottom: 4 }}>数据备份</div>
        <div className="set-row">
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13 }}>导出 JSON</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-3)' }}>包含全部计划集、目标、记录与设置</div>
          </div>
          <button className="btn btn-sm" onClick={exportJSON}>
            <IconDownload size={13} /> 导出
          </button>
        </div>
        <div className="set-row">
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13 }}>从 JSON 恢复</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-3)' }}>会覆盖当前全部数据，请先导出备份</div>
          </div>
          <button className="btn btn-sm" onClick={() => fileRef.current?.click()}>
            <IconUpload size={13} /> 导入
          </button>
          <input
            ref={fileRef}
            type="file"
            accept="application/json,.json"
            style={{ display: 'none' }}
            onChange={async (e) => {
              const f = e.target.files?.[0];
              e.target.value = '';
              if (!f) return;
              const text = await f.text();
              const res = importJSON(text);
              toast(res.message);
            }}
          />
        </div>
        <div className="set-row">
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: 13, color: 'var(--danger)' }}>恢复出厂</div>
            <div style={{ fontSize: 11.5, color: 'var(--text-3)' }}>删除全部计划与记录，仅保留外观设置</div>
          </div>
          <button
            className="btn btn-sm btn-danger"
            onClick={() =>
              setConfirm({
                title: '清空所有数据？',
                desc: `${data.nodes.length} 个节点、${data.items.length} 个目标、${data.records.length} 条记录都会被删除，无法恢复。建议先导出备份。`,
                onOk: () => {
                  clearAll();
                  setConfirm(null);
                  toast('数据已清空');
                }
              })
            }
          >
            清空数据
          </button>
        </div>
      </div>

      <div style={{ fontSize: 11.5, color: 'var(--text-3)', textAlign: 'center', padding: '8px 0 4px', lineHeight: 1.9 }}>
        学习计划 · 本地优先 · 可安装到主屏离线使用
        <br />
        数据存在浏览器的 IndexedDB 中，清理浏览器数据会一并删除，建议定期导出备份。
      </div>

      {cleanOpen && (
        <Modal
          title="按区间清理记录"
          onClose={() => setCleanOpen(false)}
          footer={
            <>
              <button className="btn" onClick={() => setCleanOpen(false)}>
                取消
              </button>
              <button
                className="btn btn-primary"
                style={{ background: 'var(--danger)', borderColor: 'var(--danger)' }}
                onClick={() => {
                  const s1 = cleanStart <= cleanEnd ? cleanStart : cleanEnd;
                  const e1 = cleanStart <= cleanEnd ? cleanEnd : cleanStart;
                  const n = deleteRecordsInRange(s1, e1);
                  setCleanOpen(false);
                  toast(`已删除 ${n} 条记录`);
                }}
              >
                删除
              </button>
            </>
          }
        >
          <div className="row">
            <div className="field">
              <label>开始日期</label>
              <input className="input" type="date" value={cleanStart} onChange={(e) => setCleanStart(e.target.value)} />
            </div>
            <div className="field">
              <label>结束日期</label>
              <input className="input" type="date" value={cleanEnd} onChange={(e) => setCleanEnd(e.target.value)} />
            </div>
          </div>
        </Modal>
      )}

      {confirm && (
        <Confirm title={confirm.title} desc={confirm.desc} onCancel={() => setConfirm(null)} onOk={confirm.onOk} />
      )}
    </div>
  );
}
