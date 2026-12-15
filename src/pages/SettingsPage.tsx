import { useRef, useState } from 'react';
import { useStore } from '../store';
import { useLocal } from '../local';
import { Confirm, Modal, Segmented, Toggle } from '../components/ui';
import { IconDownload, IconUpload, IconBell, IconFolder } from '../components/icons';
import { ensureNotifyPermission } from '../lib/notify';
import { dayKey, addDays } from '../lib/date';
import { DEFAULT_SETTINGS, type Settings } from '../types';

function timeLabel(ts: number): string {
  const d = new Date(ts);
  const p = (n: number) => (n < 10 ? '0' + n : '' + n);
  return `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`;
}

const CARD_PRESETS: { key: string; label: string; patch: Partial<Settings> }[] = [
  { key: 'default', label: '默认', patch: { cardOpacity: 91, sidebarOpacity: 84, glassBlur: 8, borderStrength: 100 } },
  { key: 'clear', label: '通透', patch: { cardOpacity: 72, sidebarOpacity: 62, glassBlur: 4, borderStrength: 70 } },
  { key: 'frosted', label: '磨砂', patch: { cardOpacity: 80, sidebarOpacity: 72, glassBlur: 18, borderStrength: 85 } },
  { key: 'solid', label: '纯色', patch: { cardOpacity: 100, sidebarOpacity: 100, glassBlur: 0, borderStrength: 100 } }
];

const THEMES: { key: 'office' | 'fresh' | 'elegant'; name: string; desc: string; colors: string[] }[] = [
  { key: 'office', name: '灰色办公', desc: '克制、专注', colors: ['#f2f3f5', '#ffffff', '#46617f'] },
  { key: 'fresh', name: '小清新', desc: '轻快、呼吸感', colors: ['#f1f8f4', '#ffffff', '#3d9b78'] },
  { key: 'elegant', name: '典雅', desc: '暖纸感、衬线', colors: ['#f8f5ef', '#fffdf9', '#8a6a46'] }
];

export function SettingsPage() {
  const { data, updateSettings, exportJSON, importJSON, deleteRecordsInRange, clearRecords, clearAll, toast } = useStore();
  const local = useLocal();
  const fileRef = useRef<HTMLInputElement>(null);
  const bgFileRef = useRef<HTMLInputElement>(null);
  const [confirm, setConfirm] = useState<{ title: string; desc: string; confirmText?: string; onOk: () => void } | null>(null);
  const [cleanOpen, setCleanOpen] = useState(false);
  const [cleanStart, setCleanStart] = useState(dayKey(addDays(new Date(), -30)));
  const [cleanEnd, setCleanEnd] = useState(dayKey(new Date()));

  const s = data.settings;

  return (
    <div className="settings-page">
      <div className="page-head">
        <div>
          <h1 className="page-title">设置</h1>
          <div className="page-sub">数据保存在本机浏览器，也可自动写入本地文件夹；可随时备份或清除</div>
        </div>
      </div>

      <div className="settings-grid">
      <div className="stat-card">
        <div style={{ fontSize: '0.75rem', color: 'var(--text-2)', fontWeight: 600, marginBottom: 12 }}>外观主题</div>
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
            <div style={{ fontSize: '0.8125rem' }}>明暗模式</div>
            <div style={{ fontSize: '0.7188rem', color: 'var(--text-3)' }}>跟随系统会随设备自动切换</div>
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

      <div className="stat-card" id="bg-card">
        <div className="sec-kicker">背景与卡片外观</div>
        <div className="bg-row">
          <div className={'bg-preview' + (local.hasBg ? ' has' : '')}>
            {local.hasBg && local.bgUrl ? <img src={local.bgUrl} alt="背景预览" /> : <span>默认背景</span>}
          </div>
          <div className="bg-info">
            <div className="bg-title">{local.hasBg ? '已设置背景图' : '还没有背景图'}</div>
            <div className="bg-hint">
              支持 JPG / PNG / WebP，自动压缩到最长边 2560px，保存在本机浏览器
              {local.fs.status === 'connected' ? '，并会复制一份到数据文件夹的 assets/background.jpg。' : '。'}
            </div>
            <div className="toolbar">
              <button className="btn btn-sm btn-primary" onClick={() => bgFileRef.current?.click()} disabled={local.bgBusy}>
                {local.bgBusy ? '处理中…' : local.hasBg ? '更换背景图' : '选择背景图'}
              </button>
              {local.hasBg && (
                <button className="btn btn-sm" onClick={() => void local.removeBackground()} disabled={local.bgBusy}>
                  移除背景
                </button>
              )}
            </div>
            <input
              ref={bgFileRef}
              id="bg-file"
              type="file"
              accept="image/*"
              style={{ display: 'none' }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                e.target.value = '';
                if (f) void local.chooseBackground(f);
              }}
            />
          </div>
        </div>
        <div className="slider-list">
          <div className="slider-row">
            <label htmlFor="bg-opacity">背景图不透明度</label>
            <input
              id="bg-opacity"
              type="range"
              min={0}
              max={100}
              step={1}
              value={s.bgOpacity}
              onChange={(e) => updateSettings({ bgOpacity: Number(e.target.value) })}
            />
            <b>{s.bgOpacity}%</b>
          </div>
          <div className="slider-hint">
            数值越大背景图越明显，0% 完全隐藏；文字和卡片始终在背景图上方。
            {!local.hasBg ? ' 选择背景图后生效。' : ''}
          </div>
          <div className="slider-row">
            <label htmlFor="bg-blur">柔和模糊</label>
            <input
              id="bg-blur"
              type="range"
              min={0}
              max={12}
              step={1}
              value={s.bgBlur}
              onChange={(e) => updateSettings({ bgBlur: Number(e.target.value) })}
            />
            <b>{s.bgBlur}px</b>
          </div>
          <div className="slider-hint">只模糊背景图本身，不影响文字和卡片。</div>

          <div className="appearance-sub">
            <span>卡片与导航</span>
            <div className="preset-row" role="group" aria-label="卡片外观预设">
              {CARD_PRESETS.map((p) => {
                const on =
                  s.cardOpacity === p.patch.cardOpacity &&
                  s.sidebarOpacity === p.patch.sidebarOpacity &&
                  s.glassBlur === p.patch.glassBlur &&
                  s.borderStrength === p.patch.borderStrength;
                return (
                  <button
                    key={p.key}
                    className={'preset-btn' + (on ? ' on' : '')}
                    data-preset={p.key}
                    onClick={() => updateSettings(p.patch)}
                  >
                    {p.label}
                  </button>
                );
              })}
            </div>
          </div>
          <div className="slider-row">
            <label htmlFor="card-opacity">卡片不透明度</label>
            <input
              id="card-opacity"
              type="range"
              min={20}
              max={100}
              step={1}
              value={s.cardOpacity}
              onChange={(e) => updateSettings({ cardOpacity: Number(e.target.value) })}
            />
            <b>{s.cardOpacity}%</b>
          </div>
          <div className="slider-hint">控制卡片、目标行与面板的底色不透明度，越小越通透；100% 完全不透明。</div>
          <div className="slider-row">
            <label htmlFor="sidebar-opacity">侧边栏不透明度</label>
            <input
              id="sidebar-opacity"
              type="range"
              min={20}
              max={100}
              step={1}
              value={s.sidebarOpacity}
              onChange={(e) => updateSettings({ sidebarOpacity: Number(e.target.value) })}
            />
            <b>{s.sidebarOpacity}%</b>
          </div>
          <div className="slider-hint">控制左侧导航栏（移动端底部导航）的底色不透明度。</div>
          <div className="slider-row">
            <label htmlFor="glass-blur">毛玻璃模糊</label>
            <input
              id="glass-blur"
              type="range"
              min={0}
              max={24}
              step={1}
              value={s.glassBlur}
              onChange={(e) => updateSettings({ glassBlur: Number(e.target.value) })}
            />
            <b>{s.glassBlur}px</b>
          </div>
          <div className="slider-hint">同时作用于卡片与侧边栏的毛玻璃效果；0px 关闭，低性能设备更流畅。</div>
          <div className="slider-row">
            <label htmlFor="border-strength">边框强度</label>
            <input
              id="border-strength"
              type="range"
              min={0}
              max={100}
              step={1}
              value={s.borderStrength}
              onChange={(e) => updateSettings({ borderStrength: Number(e.target.value) })}
            />
            <b>{s.borderStrength}%</b>
          </div>
          <div className="slider-hint">控制卡片、目标行与面板的描边明显程度；0% 隐藏描边，100% 为默认。</div>
        </div>
      </div>

      <div className="stat-card" id="local-folder-card">
        <div className="sec-kicker">本地数据文件夹 · 自动保存</div>
        {!local.fs.supported ? (
          <div className="folder-box">
            <div className="folder-note">
              当前浏览器不支持自动写入本地文件夹（移动端或 Firefox / Safari 等暂不支持该能力）。
              数据仍会实时保存在本机浏览器（IndexedDB / localStorage），不受页面刷新影响，可在下方导出 JSON 手动备份。
            </div>
          </div>
        ) : (
          <>
            {local.fs.status === 'off' && (
              <div className="folder-box">
                <div className="folder-note">
                  选择一个本机文件夹，之后每次修改都会自动写入 JSON 文件，刷新页面、清理浏览器数据都不怕。
                </div>
                <div className="folder-path">
                  建议默认路径：<code>%USERPROFILE%\Documents\StudyPlan</code>（即 <code>C:\Users\&lt;用户名&gt;\Documents\StudyPlan</code>）；macOS / Linux 可选 <code>~/Documents/StudyPlan</code>
                </div>
                <div className="toolbar">
                  <button className="btn btn-primary btn-sm" onClick={() => void local.pickFolder()}>
                    <IconFolder size={13} /> 选择数据文件夹
                  </button>
                  <button className="btn btn-sm" onClick={() => void local.openFolder()}>
                    <IconFolder size={13} /> 打开数据文件夹
                  </button>
                </div>
              </div>
            )}
            {local.fs.status === 'needs-permission' && (
              <div className="folder-box">
                <div className="folder-note">
                  已记住数据文件夹「<b>{local.fs.folderName || '已选文件夹'}</b>」，浏览器需要你点一下才能继续读写。
                </div>
                <div className="toolbar">
                  <button className="btn btn-primary btn-sm" onClick={() => void local.restorePermission()}>
                    恢复自动保存
                  </button>
                  <button className="btn btn-sm" onClick={() => void local.pickFolder()}>
                    更换文件夹
                  </button>
                </div>
              </div>
            )}
            {local.fs.status === 'connected' && (
              <div className="folder-box">
                <div className="folder-state">
                  <span className="folder-dot" /> 已连接：<code>{local.fs.folderName}</code>
                </div>
                <div className="folder-sub">
                  {local.fs.lastSavedAt
                    ? `最近保存：${timeLabel(local.fs.lastSavedAt)} · `
                    : '正在准备首次保存… · '}
                  停止编辑约 1.5 秒后写入，最长 30 秒兜底；离开页面时强制写入
                </div>
                <div className="toolbar">
                  <button className="btn btn-sm btn-primary" onClick={() => void local.saveNow()}>
                    立即保存
                  </button>
                  <button className="btn btn-sm" onClick={() => void local.openFolder()}>
                    <IconFolder size={13} /> 打开数据文件夹
                  </button>
                  <button className="btn btn-sm" onClick={() => void local.pickFolder()}>
                    更换文件夹
                  </button>
                  <button
                    className="btn btn-sm"
                    onClick={() =>
                      setConfirm({
                        title: '断开数据文件夹？',
                        desc: `只会让应用不再自动写入「${local.fs.folderName}」，文件夹里的 JSON 文件不会被删除；浏览器内的数据仍保留。`,
                        confirmText: '断开连接',
                        onOk: () => {
                          void local.disconnectFolder();
                          setConfirm(null);
                        }
                      })
                    }
                  >
                    断开连接
                  </button>
                </div>
              </div>
            )}
            {local.fs.status === 'error' && (
              <div className="folder-box">
                <div className="folder-error">{local.fs.lastError || '数据文件夹不可用'}</div>
                <div className="folder-sub">
                  数据仍安全保存在浏览器中{local.fs.folderName ? `；原文件夹：${local.fs.folderName}` : ''}。
                </div>
                <div className="toolbar">
                  <button className="btn btn-primary btn-sm" onClick={() => void local.pickFolder()}>
                    重新选择文件夹
                  </button>
                  <button className="btn btn-sm" onClick={() => void local.disconnectFolder()}>
                    断开连接
                  </button>
                </div>
              </div>
            )}
            {local.fs.lastError && local.fs.status !== 'error' && local.fs.status !== 'needs-permission' && (
              <div className="folder-error" style={{ marginTop: 8 }}>
                {local.fs.lastError}
              </div>
            )}
            <div className="folder-open-row">
              <label className="folder-open-label" htmlFor="data-folder-path">
                「打开数据文件夹」按钮复制的路径
              </label>
              <input
                id="data-folder-path"
                className="input"
                type="text"
                value={s.dataFolderPath}
                placeholder={DEFAULT_SETTINGS.dataFolderPath}
                spellCheck={false}
                onChange={(e) => updateSettings({ dataFolderPath: e.target.value })}
                onBlur={() => {
                  if (!s.dataFolderPath.trim()) updateSettings({ dataFolderPath: DEFAULT_SETTINGS.dataFolderPath });
                }}
              />
              <div className="folder-sub">
                浏览器不会把已选文件夹的真实绝对路径交给网页，也无法直接从网页拉起资源管理器：点「打开数据文件夹」会复制上面的路径，粘贴到 Windows 文件资源管理器地址栏回车即可跳转（地址栏支持 %USERPROFILE%）。连接成功后，文件夹里还会自动生成「打开数据文件夹.bat」，双击也能直接打开本目录（仅 Windows）。
              </div>
            </div>
            <div className="folder-files">
              <span className="folder-files-title">文件夹里会保存：</span>
              <span>
                <code>study-plan-data.json</code> 最新主文件
              </span>
              <span>
                <code>study-plan-data.prev.json</code> 上一版
              </span>
              <span>
                <code>backups/backup-*.json</code> 最近 8 份滚动快照（约 10 分钟一份）
              </span>
              <span>
                <code>backups/daily-*.json</code> 最近 7 天每日快照
              </span>
              <span>
                <code>assets/background.jpg</code> 背景图备份（若设置过背景）
              </span>
              <span>
                <code>打开数据文件夹.bat</code> 双击直接打开本文件夹（仅 Windows）
              </span>
            </div>
          </>
        )}
      </div>

      <div className="stat-card">
        <div style={{ fontSize: '0.75rem', color: 'var(--text-2)', fontWeight: 600, marginBottom: 6 }}>番茄钟</div>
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
            <span className="hint">填 0 表示不休息；连续番茄会直接进入下一段</span>
          </div>
        </div>
        <div className="set-row">
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: '0.8125rem' }}>连续番茄</div>
            <div style={{ fontSize: '0.7188rem', color: 'var(--text-3)' }}>
              休息结束或跳过休息后自动开始下一段专注，持续循环；目标达成会单独提示但不会自动停止，可随时点「结束计时」；关闭后每段结束即停
            </div>
          </div>
          <Toggle checked={s.autoNextPomodoro} onChange={(v) => updateSettings({ autoNextPomodoro: v })} />
        </div>
        <div className="set-row">
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: '0.8125rem' }}>提示音（开始 / 结束 / 达成）</div>
            <div style={{ fontSize: '0.7188rem', color: 'var(--text-3)' }}>
              开始计时两个短音、段结束三声轻提示、目标达成四连音连响两遍，均由此开关控制
            </div>
          </div>
          <Toggle checked={s.sound} onChange={(v) => updateSettings({ sound: v })} />
        </div>
        <div className="set-row">
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: '0.8125rem' }}>系统通知</div>
            <div style={{ fontSize: '0.7188rem', color: 'var(--text-3)' }}>切到其他标签页时也能收到提醒</div>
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
            <div style={{ fontSize: '0.8125rem' }}>显示创建时间</div>
            <div style={{ fontSize: '0.7188rem', color: 'var(--text-3)' }}>在详情里以一行小字显示</div>
          </div>
          <Toggle checked={s.showCreatedAt} onChange={(v) => updateSettings({ showCreatedAt: v })} />
        </div>
      </div>

      <div className="stat-card">
        <div style={{ fontSize: '0.75rem', color: 'var(--text-2)', fontWeight: 600, marginBottom: 4 }}>学习记录</div>
        <div className="set-row">
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: '0.8125rem' }}>批量清理记录</div>
            <div style={{ fontSize: '0.7188rem', color: 'var(--text-3)' }}>按日期区间删除，统计会同步变化</div>
          </div>
          <button className="btn btn-sm" onClick={() => setCleanOpen(true)}>
            选择区间
          </button>
        </div>
        <div className="set-row">
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: '0.8125rem' }}>清空全部记录</div>
            <div style={{ fontSize: '0.7188rem', color: 'var(--text-3)' }}>只删记录，计划集与目标保留（进度会归零）</div>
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
        <div style={{ fontSize: '0.75rem', color: 'var(--text-2)', fontWeight: 600, marginBottom: 4 }}>数据备份</div>
        <div className="set-row">
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: '0.8125rem' }}>导出 JSON</div>
            <div style={{ fontSize: '0.7188rem', color: 'var(--text-3)' }}>包含全部计划集、目标、记录与设置</div>
          </div>
          <button className="btn btn-sm" onClick={exportJSON}>
            <IconDownload size={13} /> 导出
          </button>
        </div>
        <div className="set-row">
          <div style={{ flex: 1 }}>
            <div style={{ fontSize: '0.8125rem' }}>从 JSON 恢复</div>
            <div style={{ fontSize: '0.7188rem', color: 'var(--text-3)' }}>会覆盖当前全部数据，请先导出备份</div>
          </div>
          <button className="btn btn-sm" onClick={() => fileRef.current?.click()}>
            <IconUpload size={13} /> 导入
          </button>
          <input
            ref={fileRef}
            id="import-json"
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
            <div style={{ fontSize: '0.8125rem', color: 'var(--danger)' }}>恢复出厂</div>
            <div style={{ fontSize: '0.7188rem', color: 'var(--text-3)' }}>删除全部计划与记录，仅保留外观设置</div>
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

      <div
        className="settings-foot"
        style={{ fontSize: '0.7188rem', color: 'var(--text-3)', textAlign: 'center', padding: '8px 0 4px', lineHeight: 1.9 }}
      >
        学习计划 · 本地优先 · 可安装到主屏离线使用
        <br />
        数据先保存在浏览器 IndexedDB 中；连接本地数据文件夹后会自动同步写入 JSON，清理浏览器数据前建议保留数据文件夹或导出备份。
      </div>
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
        <Confirm title={confirm.title} desc={confirm.desc} confirmText={confirm.confirmText} onCancel={() => setConfirm(null)} onOk={confirm.onOk} />
      )}
    </div>
  );
}
