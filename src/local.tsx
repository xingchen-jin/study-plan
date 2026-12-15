import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useStore } from './store';
import type { AppData } from './types';
import { LocalFsEngine, type FsSnapshot, type FolderChoice, type FolderDataInfo } from './lib/localfs';
import { DEFAULT_SETTINGS } from './types';
import { Modal } from './components/ui';
import {
  deleteBackgroundBlob,
  loadBackgroundBlob,
  prepareBackground,
  saveBackgroundBlob
} from './lib/background';

/** 保存节奏：停止编辑后 1.5 秒写入，持续编辑最长 30 秒兜底写入 */
export const SAVE_DEBOUNCE_MS = 1500;
export const SAVE_MAX_WAIT_MS = 30000;

/** 结构性变化或计时状态变化时立即写入 */
function isUrgentChange(prev: AppData, next: AppData): boolean {
  if (prev.nodes.length !== next.nodes.length) return true;
  if (prev.items.length !== next.items.length) return true;
  if (prev.records.length !== next.records.length) return true;
  if (!!prev.timer !== !!next.timer) return true;
  if (
    prev.timer &&
    next.timer &&
    (prev.timer.phase !== next.timer.phase || (prev.timer.startedAt === null) !== (next.timer.startedAt === null))
  ) {
    return true;
  }
  if (prev.nodes.length === next.nodes.length) {
    for (let i = 0; i < prev.nodes.length; i++) {
      if ((prev.nodes[i].doneAt || 0) !== (next.nodes[i].doneAt || 0)) return true;
    }
  }
  return false;
}

function fmtDateTime(ts: number): string {
  if (!ts) return '未知时间';
  const d = new Date(ts);
  const p = (n: number) => (n < 10 ? '0' + n : '' + n);
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`;
}

function statsText(c: { nodes: number; items: number; records: number }): string {
  if (c.nodes + c.items + c.records === 0) return '暂无数据';
  return `${c.nodes} 个集合 · ${c.items} 个目标 · ${c.records} 条记录`;
}

interface LocalApi {
  fs: FsSnapshot;
  /** 背景图的 object URL（未设置时为 null） */
  bgUrl: string | null;
  hasBg: boolean;
  bgBusy: boolean;
  pickFolder: () => Promise<void>;
  restorePermission: () => Promise<void>;
  saveNow: () => Promise<void>;
  disconnectFolder: () => Promise<void>;
  /** 打开数据文件夹：复制路径并提示粘贴到资源管理器地址栏；剪贴板不可用时弹出手动复制 */
  openFolder: () => Promise<void>;
  chooseBackground: (file: File) => Promise<void>;
  removeBackground: () => Promise<void>;
}

const LocalCtx = createContext<LocalApi | null>(null);

export function LocalProvider({ children }: { children: React.ReactNode }) {
  const store = useStore();
  const storeRef = useRef(store);
  storeRef.current = store;
  const { data, ready } = store;

  // 首次连接已有数据的文件夹时：询问是否用文件夹数据覆盖当前浏览器数据
  const [folderPrompt, setFolderPrompt] = useState<FolderDataInfo | null>(null);
  const folderPromptResolveRef = useRef<((choice: FolderChoice) => void) | null>(null);

  const engineRef = useRef<LocalFsEngine | null>(null);
  if (!engineRef.current) {
    engineRef.current = new LocalFsEngine({
      getLocal: () => storeRef.current.data,
      applyExternal: (raw) => storeRef.current.applyExternalData(raw),
      notify: (msg) => storeRef.current.toast(msg),
      confirmUseFolder: (info) =>
        new Promise<FolderChoice>((resolve) => {
          folderPromptResolveRef.current = resolve;
          setFolderPrompt(info);
        })
    });
  }
  const engine = engineRef.current;

  const answerFolderPrompt = useCallback((choice: FolderChoice) => {
    setFolderPrompt(null);
    const resolve = folderPromptResolveRef.current;
    folderPromptResolveRef.current = null;
    resolve?.(choice);
  }, []);

  const [fs, setFs] = useState<FsSnapshot>(() => engine.snapshot());

  useEffect(() => engine.subscribe(setFs), [engine]);

  // 数据就绪后再读取上次授权的文件夹
  useEffect(() => {
    if (!ready) return;
    void engine.init();
  }, [ready, engine]);

  // —— 自动保存调度 ——
  const prevDataRef = useRef<AppData | null>(null);
  const debounceRef = useRef<number | null>(null);
  const maxWaitRef = useRef<number | null>(null);
  const dirtyRef = useRef(false);

  const clearTimers = useCallback(() => {
    if (debounceRef.current) {
      window.clearTimeout(debounceRef.current);
      debounceRef.current = null;
    }
    if (maxWaitRef.current) {
      window.clearTimeout(maxWaitRef.current);
      maxWaitRef.current = null;
    }
  }, []);

  useEffect(() => {
    if (!ready) return;
    const prev = prevDataRef.current;
    prevDataRef.current = data;
    if (!prev || prev === data) return;
    if (engine.snapshot().status !== 'connected') return;

    const run = () => {
      clearTimers();
      dirtyRef.current = false;
      void engine.saveNow('auto');
    };

    dirtyRef.current = true;
    if (isUrgentChange(prev, data)) {
      run();
      return;
    }
    if (debounceRef.current) window.clearTimeout(debounceRef.current);
    debounceRef.current = window.setTimeout(run, SAVE_DEBOUNCE_MS);
    if (!maxWaitRef.current) maxWaitRef.current = window.setTimeout(run, SAVE_MAX_WAIT_MS);
  }, [data, ready, engine, clearTimers]);

  // 离开页面 / 切到后台时强制写入
  useEffect(() => {
    const flush = () => {
      if (engine.snapshot().status !== 'connected') return;
      if (!dirtyRef.current && !debounceRef.current && !maxWaitRef.current) return;
      clearTimers();
      dirtyRef.current = false;
      void engine.saveNow('leave');
    };
    const onVis = () => {
      if (document.visibilityState === 'hidden') flush();
    };
    document.addEventListener('visibilitychange', onVis);
    window.addEventListener('pagehide', flush);
    return () => {
      document.removeEventListener('visibilitychange', onVis);
      window.removeEventListener('pagehide', flush);
    };
  }, [engine, clearTimers]);

  useEffect(() => clearTimers, [clearTimers]);

  // —— 背景图 ——
  const [bgBlob, setBgBlob] = useState<Blob | null>(null);
  const [bgUrl, setBgUrl] = useState<string | null>(null);
  const [bgBusy, setBgBusy] = useState(false);
  const [bgLoaded, setBgLoaded] = useState(false);
  const bgBlobRef = useRef<Blob | null>(null);
  bgBlobRef.current = bgBlob;

  useEffect(() => {
    let alive = true;
    loadBackgroundBlob()
      .then((b) => {
        if (alive && b) setBgBlob(b);
      })
      .catch(() => undefined)
      .finally(() => {
        if (alive) setBgLoaded(true);
      });
    return () => {
      alive = false;
    };
  }, []);

  useEffect(() => {
    if (!bgBlob) {
      setBgUrl(null);
      return;
    }
    const url = URL.createObjectURL(bgBlob);
    setBgUrl(url);
    return () => URL.revokeObjectURL(url);
  }, [bgBlob]);

  // 把背景图、透明度、模糊应用到 CSS 变量
  useEffect(() => {
    const root = document.documentElement;
    const has = !!bgBlob && !!bgUrl;
    root.setAttribute('data-has-bg', has ? 'true' : 'false');
    if (has && bgUrl) root.style.setProperty('--bg-image', `url("${bgUrl}")`);
    else root.style.removeProperty('--bg-image');
    const op = Number(data.settings.bgOpacity);
    const blur = Number(data.settings.bgBlur);
    root.style.setProperty('--bg-opacity', String(has ? Math.max(0, Math.min(100, op || 0)) / 100 : 0));
    root.style.setProperty('--bg-blur', `${has ? Math.max(0, Math.min(20, blur || 0)) : 0}px`);
  }, [bgBlob, bgUrl, data.settings.bgOpacity, data.settings.bgBlur]);

  // 连接数据文件夹后：本机有背景图则复制进 assets；本机没有则尝试从文件夹恢复
  useEffect(() => {
    if (fs.status !== 'connected' || !bgLoaded) return;
    let alive = true;
    (async () => {
      const local = bgBlobRef.current;
      if (local) {
        await engine.writeBackgroundAsset(local);
        return;
      }
      const fromFolder = await engine.readBackgroundAsset();
      if (!fromFolder || !alive || bgBlobRef.current) return;
      await saveBackgroundBlob(fromFolder);
      if (alive) {
        setBgBlob(fromFolder);
        storeRef.current.toast('已从数据文件夹恢复背景图');
      }
    })();
    return () => {
      alive = false;
    };
  }, [fs.status, bgLoaded, engine]);

  const pickFolder = useCallback(async () => {
    if (!engine.supported) {
      storeRef.current.toast('当前浏览器不支持自动写入文件夹，数据仍保存在本机浏览器中');
      return;
    }
    const ok = await engine.pick();
    const notice = engine.takeNotice();
    const snap = engine.snapshot();
    if (ok) {
      storeRef.current.toast(notice || `已连接数据文件夹「${snap.folderName}」，后续修改会自动保存`);
    } else if (snap.lastError) {
      storeRef.current.toast(snap.lastError);
    }
  }, [engine]);

  const restorePermission = useCallback(async () => {
    const ok = await engine.restorePermission();
    const snap = engine.snapshot();
    if (ok) storeRef.current.toast(`已恢复自动保存：${snap.folderName}`);
    else if (snap.lastError) storeRef.current.toast(snap.lastError);
  }, [engine]);

  const saveNow = useCallback(async () => {
    const ok = await engine.saveNow('manual');
    const snap = engine.snapshot();
    if (ok) storeRef.current.toast(`已保存到「${snap.folderName}」`);
    else storeRef.current.toast(snap.lastError || '保存失败，请检查数据文件夹');
  }, [engine]);

  const disconnectFolder = useCallback(async () => {
    await engine.disconnect();
    storeRef.current.toast('已断开数据文件夹，数据仍保存在本机浏览器中');
  }, [engine]);

  // 剪贴板不可用时的降级：弹窗展示路径供手动复制
  const [manualPath, setManualPath] = useState<string | null>(null);
  const openFolder = useCallback(async () => {
    const raw = storeRef.current.data.settings.dataFolderPath;
    const path = typeof raw === 'string' && raw.trim() ? raw.trim() : DEFAULT_SETTINGS.dataFolderPath;
    try {
      if (!navigator.clipboard || typeof navigator.clipboard.writeText !== 'function') {
        throw new Error('clipboard unavailable');
      }
      await navigator.clipboard.writeText(path);
      storeRef.current.toast(`已复制数据文件夹路径：${path}（粘贴到文件资源管理器地址栏回车即可打开）`);
    } catch {
      setManualPath(path);
    }
  }, []);

  const chooseBackground = useCallback(
    async (file: File) => {
      setBgBusy(true);
      try {
        const blob = await prepareBackground(file);
        const ok = await saveBackgroundBlob(blob);
        if (!ok) throw new Error('背景图保存失败，可能是浏览器存储不可用');
        setBgBlob(blob);
        if (engine.snapshot().status === 'connected') void engine.writeBackgroundAsset(blob);
        storeRef.current.toast('背景图已更新');
      } catch (e: any) {
        storeRef.current.toast(e?.message || '背景图设置失败');
      } finally {
        setBgBusy(false);
      }
    },
    [engine]
  );

  const removeBackground = useCallback(async () => {
    setBgBusy(true);
    try {
      await deleteBackgroundBlob();
      setBgBlob(null);
      if (engine.snapshot().status === 'connected') await engine.removeBackgroundAsset();
      storeRef.current.toast('已移除背景图');
    } finally {
      setBgBusy(false);
    }
  }, [engine]);

  const api = useMemo<LocalApi>(
    () => ({
      fs,
      bgUrl,
      hasBg: !!bgBlob && !!bgUrl,
      bgBusy,
      pickFolder,
      restorePermission,
      saveNow,
      disconnectFolder,
      openFolder,
      chooseBackground,
      removeBackground
    }),
    [fs, bgUrl, bgBlob, bgBusy, pickFolder, restorePermission, saveNow, disconnectFolder, openFolder, chooseBackground, removeBackground]
  );

  return (
    <LocalCtx.Provider value={api}>
      {children}
      {manualPath && (
        <Modal
          title="打开数据文件夹"
          onClose={() => setManualPath(null)}
          footer={
            <button className="btn btn-primary" onClick={() => setManualPath(null)}>
              知道了
            </button>
          }
        >
          <div className="folder-note">
            当前浏览器不允许自动写入剪贴板，请手动复制下面的路径，粘贴到 Windows 文件资源管理器的地址栏并回车即可打开：
          </div>
          <div className="copy-path" id="manual-folder-path">
            <code>{manualPath}</code>
          </div>
          <div className="folder-sub">
            如果已经连接了数据文件夹，里面还有一个「打开数据文件夹.bat」，在资源管理器里双击它也能直接打开所在文件夹（仅 Windows）。
          </div>
        </Modal>
      )}
      {folderPrompt && (
        <Modal
          title="数据文件夹里已有数据"
          onClose={() => answerFolderPrompt('cancel')}
          footer={
            <>
              <button className="btn btn-ghost" onClick={() => answerFolderPrompt('cancel')}>
                取消连接
              </button>
              <button className="btn" onClick={() => answerFolderPrompt('local')}>
                否，保留当前数据
              </button>
              <button className="btn btn-primary" onClick={() => answerFolderPrompt('folder')}>
                是，使用文件夹数据
              </button>
            </>
          }
        >
          <div className="folder-note">
            你选择的文件夹「<b>{folderPrompt.folderName}</b>」里已经有学习计划数据。是否用文件夹里的数据覆盖当前浏览器里的数据？
          </div>
          <div className="folder-choice" id="folder-data-choice">
            <div className="folder-choice-card">
              <div className="folder-choice-kicker">数据文件夹</div>
              <div className="folder-choice-time">更新于 {fmtDateTime(folderPrompt.folderUpdatedAt)}</div>
              <div className="folder-choice-stats">{statsText(folderPrompt.folderCounts)}</div>
            </div>
            <div className="folder-choice-card">
              <div className="folder-choice-kicker">当前浏览器</div>
              <div className="folder-choice-time">
                {folderPrompt.localUpdatedAt ? `更新于 ${fmtDateTime(folderPrompt.localUpdatedAt)}` : '暂无保存时间'}
              </div>
              <div className="folder-choice-stats">{statsText(folderPrompt.localCounts)}</div>
            </div>
          </div>
          <div className="folder-sub" id="folder-data-hint">
            {folderPrompt.localCounts.nodes +
              folderPrompt.localCounts.items +
              folderPrompt.localCounts.records ===
            0
              ? '当前浏览器里没有数据（例如清理过浏览器缓存或换了浏览器），推荐选「是，使用文件夹数据」恢复。'
              : '选「是，使用文件夹数据」会用文件夹数据替换浏览器当前数据，适合恢复备份或换设备；选「否，保留当前数据」会保留浏览器当前数据，并用它覆盖文件夹里的主数据文件。'}
            关闭弹窗或点「取消连接」不会改动任何一方的数据。
          </div>
        </Modal>
      )}
    </LocalCtx.Provider>
  );
}

export function useLocal(): LocalApi {
  const ctx = useContext(LocalCtx);
  if (!ctx) throw new Error('useLocal must be used inside LocalProvider');
  return ctx;
}
