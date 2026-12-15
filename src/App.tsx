import { useEffect, useState } from 'react';
import { useStore, StoreProvider } from './store';
import { TodayPage } from './pages/TodayPage';
import { PlansPage } from './pages/PlansPage';
import { StatsPage } from './pages/StatsPage';
import { SettingsPage } from './pages/SettingsPage';
import { ItemSheet } from './components/ItemSheet';
import { ItemEditor } from './components/ItemEditor';
import { TimerLayer } from './components/TimerLayer';
import { TimerCues } from './components/TimerCues';
import { LocalProvider, useLocal } from './local';
import { IconChart, IconGear, IconLayers, IconToday } from './components/icons';
import type { NavKey } from './types';

const NAV: { key: NavKey; label: string; icon: React.ReactNode }[] = [
  { key: 'today', label: '今日', icon: <IconToday size={17} /> },
  { key: 'plans', label: '计划集', icon: <IconLayers size={17} /> },
  { key: 'stats', label: '统计', icon: <IconChart size={17} /> },
  { key: 'settings', label: '设置', icon: <IconGear size={17} /> }
];

function useTheme() {
  const { data } = useStore();
  const { theme, mode, cardOpacity, sidebarOpacity, glassBlur, borderStrength } = data.settings;
  useEffect(() => {
    const root = document.documentElement;
    root.setAttribute('data-theme', theme);
    const clamp = (v: number, min: number, max: number, fallback: number) =>
      Math.max(min, Math.min(max, Number.isFinite(Number(v)) ? Number(v) : fallback));
    // 卡片 / 侧边栏外观：通过 CSS 变量驱动，纯 CSS 合成，不重绘组件树
    root.style.setProperty('--card-alpha', `${clamp(cardOpacity, 20, 100, 91)}%`);
    root.style.setProperty('--sidebar-alpha', `${clamp(sidebarOpacity, 20, 100, 84)}%`);
    const gb = clamp(glassBlur, 0, 24, 8);
    root.style.setProperty('--glass-blur', `${gb}px`);
    root.style.setProperty('--glass-filter', gb > 0 ? `blur(${gb}px) saturate(1.15)` : 'none');
    root.style.setProperty('--border-strength', `${clamp(borderStrength, 0, 100, 100)}%`);
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const apply = () => {
      const dark = mode === 'dark' || (mode === 'system' && mq.matches);
      root.setAttribute('data-mode', dark ? 'dark' : 'light');
      const meta = document.querySelector('meta[name="theme-color"]');
      const bg = getComputedStyle(root).getPropertyValue('--bg').trim();
      if (meta && bg) meta.setAttribute('content', bg);
    };
    apply();
    if (mode === 'system') {
      mq.addEventListener('change', apply);
      return () => mq.removeEventListener('change', apply);
    }
  }, [theme, mode, cardOpacity, sidebarOpacity, glassBlur, borderStrength]);
}

function Shell() {
  const { data, ready, toastMsg } = useStore();
  const { fs, restorePermission } = useLocal();
  const [nav, setNav] = useState<NavKey>(() => {
    const h = location.hash.replace('#/', '');
    return (['today', 'plans', 'stats', 'settings'].includes(h) ? h : 'today') as NavKey;
  });
  const [openItemId, setOpenItemId] = useState<string | null>(null);
  const [editingItem, setEditingItem] = useState<string | null>(null);
  useTheme();

  useEffect(() => {
    if (location.hash !== '#/' + nav) history.replaceState(null, '', '#/' + nav);
  }, [nav]);

  // 支持浏览器前进/后退与手改 hash
  useEffect(() => {
    const onHash = () => {
      const h = location.hash.replace('#/', '');
      if (['today', 'plans', 'stats', 'settings'].includes(h)) setNav(h as NavKey);
    };
    window.addEventListener('hashchange', onHash);
    return () => window.removeEventListener('hashchange', onHash);
  }, []);

  const openItem = data.items.find((i) => i.id === openItemId);

  return (
    <div className="app">
      <aside className="sidebar">
        <div className="brand">
          <div className="brand-mark">学</div>
          <div>
            <div className="brand-name">学习计划</div>
            <div className="brand-sub">STUDY PLANNER</div>
          </div>
        </div>
        <nav className="nav">
          {NAV.map((n) => (
            <button
              key={n.key}
              className={'nav-item' + (nav === n.key ? ' active' : '')}
              onClick={() => setNav(n.key)}
            >
              <span className="ico">{n.icon}</span>
              {n.label}
            </button>
          ))}
        </nav>
        <div className="sidebar-foot">
          <span>本地存储 · 共 {data.items.length} 个目标</span>
          <span>可安装到主屏离线使用</span>
        </div>
      </aside>

      <main className="main">
        <div className="main-inner">
          {ready && fs.status === 'needs-permission' && (
            <div className="sync-banner" role="status">
              <span>
                数据文件夹「{fs.folderName || '已选文件夹'}」需要重新允许读写，才能继续自动保存到本地
              </span>
              <button className="btn btn-sm btn-primary" onClick={() => void restorePermission()}>
                恢复自动保存
              </button>
            </div>
          )}
          {!ready ? null : (
            <>
              {nav === 'today' && <TodayPage onOpenItem={setOpenItemId} goPlans={() => setNav('plans')} />}
              {nav === 'plans' && <PlansPage onOpenItem={setOpenItemId} />}
              {nav === 'stats' && <StatsPage />}
              {nav === 'settings' && <SettingsPage />}
            </>
          )}
        </div>
      </main>

      <nav className="tabbar">
        {NAV.map((n) => (
          <button key={n.key} className={'tab' + (nav === n.key ? ' active' : '')} onClick={() => setNav(n.key)}>
            {n.icon}
            {n.label}
          </button>
        ))}
      </nav>

      {openItem && (
        <ItemSheet itemId={openItem.id} onClose={() => setOpenItemId(null)} onEdit={() => setEditingItem(openItem.id)} />
      )}
      {editingItem && openItem && (
        <ItemEditor
          setId={openItem.setId}
          itemId={editingItem}
          onClose={() => {
            setEditingItem(null);
            setOpenItemId(null);
          }}
        />
      )}

      <TimerLayer suppressed={!!openItem} />
      <TimerCues />

      {toastMsg && <div className="toast">{toastMsg.text}</div>}
    </div>
  );
}

export default function App() {
  return (
    <StoreProvider>
      <LocalProvider>
        <Shell />
      </LocalProvider>
    </StoreProvider>
  );
}
