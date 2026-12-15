import type { AppData } from '../types';
import { dayKey } from './date';
import { idbDelKey, idbGetKey, idbSetKey } from '../db';

/** IndexedDB 中的键：已授权的数据文件夹句柄、背景图 Blob */
export const FS_HANDLE_KEY = 'fs-dir-handle';
export const BG_BLOB_KEY = 'bg-image';

export const MAIN_FILE = 'study-plan-data.json';
export const PREV_FILE = 'study-plan-data.prev.json';
export const BACKUP_DIR = 'backups';
export const ASSET_DIR = 'assets';
export const BG_ASSET_FILE = 'background.jpg';
/** 连接数据文件夹后自动写入的 Windows 小工具：双击即可在资源管理器中打开本文件夹 */
export const OPEN_HELPER_FILE = '打开数据文件夹.bat';
/** 批处理内容只用 ASCII：%~dp0 为本 bat 所在目录（带结尾反斜杠） */
export const OPEN_HELPER_TEXT = '@echo off\r\nstart "" "%~dp0"\r\n';

/** 滚动快照保留份数与最小间隔；每日快照保留天数 */
export const ROLLING_KEEP = 8;
export const DAILY_KEEP = 7;
export const ROLLING_INTERVAL_MS = 10 * 60 * 1000;

export type FsStatus = 'off' | 'needs-permission' | 'connected' | 'error';

export interface FsSnapshot {
  /** 当前浏览器是否支持 File System Access API */
  supported: boolean;
  status: FsStatus;
  folderName: string;
  lastSavedAt: number | null;
  lastError: string | null;
}

export interface ParsedDataFile {
  data: unknown;
  updatedAt: number;
}

/** 数据规模摘要：用于首次连接已有数据的文件夹时，向用户展示两边数据对比 */
export interface DataCounts {
  nodes: number;
  items: number;
  records: number;
}

export interface FolderDataInfo {
  folderName: string;
  /** 数据文件夹里主数据文件的时间（updatedAt，缺失时用文件修改时间） */
  folderUpdatedAt: number;
  folderCounts: DataCounts;
  /** 当前浏览器里数据的最后修改时间 */
  localUpdatedAt: number;
  localCounts: DataCounts;
}

/** 连接已有数据的文件夹时的选择：folder=用文件夹数据覆盖浏览器；local=保留浏览器数据并写入文件夹；cancel=取消连接 */
export type FolderChoice = 'folder' | 'local' | 'cancel';

/** 选择新文件夹前的连接状态快照，用于取消时回滚 */
interface FsRollback {
  handle: FileSystemDirectoryHandle | null;
  folderName: string;
  status: FsStatus;
  lastSavedAt: number | null;
  lastError: string | null;
  lastMainText: string | null;
  lastSavedText: string | null;
}

function countsOf(raw: any): DataCounts {
  return {
    nodes: Array.isArray(raw?.nodes) ? raw.nodes.length : 0,
    items: Array.isArray(raw?.items) ? raw.items.length : 0,
    records: Array.isArray(raw?.records) ? raw.records.length : 0
  };
}

function pad2(n: number): string {
  return n < 10 ? '0' + n : '' + n;
}

/** 2026-12-15 18:30:05 → 20261215-183005 */
export function stampOf(ts: number): string {
  const d = new Date(ts);
  return (
    `${d.getFullYear()}${pad2(d.getMonth() + 1)}${pad2(d.getDate())}` +
    `-${pad2(d.getHours())}${pad2(d.getMinutes())}${pad2(d.getSeconds())}`
  );
}

export function rollingName(ts: number): string {
  return `backup-${stampOf(ts)}.json`;
}

export function dailyName(ts: number): string {
  return `daily-${dayKey(new Date(ts))}.json`;
}

/** 从 backup-YYYYMMDD-HHmmss.json 解析时间戳，格式不匹配返回 null */
export function parseRollingTs(name: string): number | null {
  const m = /^backup-(\d{4})(\d{2})(\d{2})-(\d{2})(\d{2})(\d{2})\.json$/.exec(name);
  if (!m) return null;
  const [, y, mo, d, h, mi, s] = m;
  const ts = new Date(Number(y), Number(mo) - 1, Number(d), Number(h), Number(mi), Number(s)).getTime();
  return Number.isFinite(ts) ? ts : null;
}

/** 滚动快照只保留最新 N 份（按文件名时间倒序） */
export function pruneRollingNames(names: string[], keep = ROLLING_KEEP): string[] {
  const rolling = names
    .filter((n) => parseRollingTs(n) !== null)
    .sort((a, b) => (parseRollingTs(b) || 0) - (parseRollingTs(a) || 0));
  return rolling.slice(keep);
}

/** 每日快照只保留最新 N 份（daily-YYYY-MM-DD.json 按字典序即时间序） */
export function pruneDailyNames(names: string[], keep = DAILY_KEEP): string[] {
  const daily = names.filter((n) => /^daily-\d{4}-\d{2}-\d{2}\.json$/.test(n)).sort();
  return daily.slice(0, Math.max(0, daily.length - keep));
}

export interface DataFileEnvelope {
  app: 'study-plan';
  schemaVersion: number;
  updatedAt: number;
  savedAt: string;
  data: AppData;
}

/** 写入文件夹的 JSON：带元信息的信封格式，同时保留 data 方便外部阅读 */
export function buildFileText(data: AppData, now = Date.now()): string {
  const updatedAt = data.updatedAt || now;
  const env: DataFileEnvelope = {
    app: 'study-plan',
    schemaVersion: 3,
    updatedAt,
    // 由 updatedAt 派生，保证同一份数据生成的文件内容稳定（便于去重写入与比较）
    savedAt: new Date(updatedAt).toISOString(),
    data
  };
  return JSON.stringify(env, null, 2);
}

/** 兼容信封格式与旧的手动导出纯数据格式；无法识别返回 null */
export function parseDataFile(text: string): ParsedDataFile | null {
  try {
    const parsed: any = JSON.parse(text);
    if (!parsed || typeof parsed !== 'object') return null;
    if (parsed.app === 'study-plan' && parsed.data && typeof parsed.data === 'object') {
      const updatedAt = typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt) ? parsed.updatedAt : 0;
      return { data: parsed.data, updatedAt };
    }
    if (Array.isArray(parsed.nodes) && Array.isArray(parsed.items)) {
      const updatedAt = typeof parsed.updatedAt === 'number' && Number.isFinite(parsed.updatedAt) ? parsed.updatedAt : 0;
      return { data: parsed, updatedAt };
    }
    return null;
  } catch {
    return null;
  }
}

function dataHasContent(raw: unknown): boolean {
  const d: any = raw;
  if (!d || typeof d !== 'object') return false;
  return (
    (Array.isArray(d.nodes) && d.nodes.length > 0) ||
    (Array.isArray(d.items) && d.items.length > 0) ||
    (Array.isArray(d.records) && d.records.length > 0)
  );
}

function isNotFound(e: unknown): boolean {
  return !!e && typeof e === 'object' && (e as any).name === 'NotFoundError';
}

async function readText(dir: FileSystemDirectoryHandle, name: string): Promise<{ text: string; lastModified: number } | null> {
  try {
    const fh = await dir.getFileHandle(name);
    const file = await fh.getFile();
    return { text: await file.text(), lastModified: file.lastModified || 0 };
  } catch (e) {
    if (isNotFound(e)) return null;
    throw e;
  }
}

async function writeText(dir: FileSystemDirectoryHandle, name: string, text: string): Promise<void> {
  const fh = await dir.getFileHandle(name, { create: true });
  const w = await fh.createWritable();
  try {
    await w.write(text);
  } finally {
    await w.close();
  }
}

async function listNames(dir: FileSystemDirectoryHandle): Promise<string[]> {
  const out: string[] = [];
  const entries = (dir as any).entries?.();
  if (!entries) return out;
  for await (const [name] of entries) out.push(String(name));
  return out;
}

export interface LocalFsDeps {
  /** 读取当前应用数据 */
  getLocal: () => AppData;
  /** 用外部文件数据替换应用数据 */
  applyExternal: (raw: unknown) => { ok: boolean; message: string };
  /** 轻提示（toast） */
  notify: (msg: string) => void;
  /**
   * 首次选择/更换文件夹且文件夹里已有有效数据时询问用户如何处理：
   * 返回 'folder' 用文件夹数据覆盖当前浏览器数据，'local' 保留浏览器数据并写入文件夹，'cancel' 取消连接。
   * 未提供时沿用自动按新旧合并的旧行为。
   */
  confirmUseFolder?: (info: FolderDataInfo) => Promise<FolderChoice>;
}

/**
 * 本地数据文件夹引擎：
 * - 首次由用户通过系统文件夹选择器授权一个真实目录
 * - 目录句柄保存在 IndexedDB，重启后可恢复权限并继续自动保存
 * - 写入 data / prev / 滚动快照 / 每日快照，全部用原子替换写
 */
export class LocalFsEngine {
  readonly supported: boolean = typeof window !== 'undefined' && typeof (window as any).showDirectoryPicker === 'function';

  private handle: FileSystemDirectoryHandle | null = null;
  private folderName = '';
  private status: FsStatus = 'off';
  private lastSavedAt: number | null = null;
  private lastError: string | null = null;

  private inited = false;
  private chain: Promise<boolean> = Promise.resolve(true);
  private lastMainText: string | null = null;
  private lastSavedText: string | null = null;
  /** pick() 结束时交给调用方展示的结果提示（比选文件夹前的通用 toast 更重要） */
  private notice: string | null = null;
  /** 本次 pick() 是否被用户在确认弹窗中取消（取消后可能已回滚到之前连接的文件夹） */
  private pickCanceled = false;

  private listeners = new Set<(s: FsSnapshot) => void>();

  constructor(private deps: LocalFsDeps) {}

  /** 取走最近一次连接操作产生的重要提示（取后清空） */
  takeNotice(): string | null {
    const n = this.notice;
    this.notice = null;
    return n;
  }

  snapshot(): FsSnapshot {
    return {
      supported: this.supported,
      status: this.status,
      folderName: this.folderName,
      lastSavedAt: this.lastSavedAt,
      lastError: this.lastError
    };
  }

  subscribe(fn: (s: FsSnapshot) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  private emit(): void {
    const snap = this.snapshot();
    for (const fn of this.listeners) fn(snap);
  }

  private queryPerm(request: boolean): Promise<PermissionState> {
    const h: any = this.handle;
    if (!h) return Promise.resolve('denied');
    if (typeof h.queryPermission !== 'function') return Promise.resolve('granted');
    const opts = { mode: 'readwrite' as const };
    if (!request) return h.queryPermission(opts);
    if (typeof h.requestPermission === 'function') return h.requestPermission(opts);
    return h.queryPermission(opts);
  }

  private handleFsError(e: any): void {
    const name = e?.name || '';
    if (name === 'NotAllowedError' || name === 'SecurityError') {
      this.status = 'needs-permission';
      this.lastError = '浏览器暂停了文件夹的写入权限，请点击「恢复自动保存」';
    } else if (name === 'NotFoundError') {
      this.status = 'error';
      this.lastError = '数据文件夹或文件已不可用（可能被移动、删除），请重新选择文件夹';
    } else {
      this.status = 'error';
      this.lastError = '写入本地文件夹失败：' + (e?.message || String(e));
    }
    this.emit();
  }

  /** 启动时读取上次授权的文件夹并检查权限，不主动弹窗 */
  async init(): Promise<void> {
    if (this.inited) return;
    this.inited = true;
    if (!this.supported) {
      this.emit();
      return;
    }
    let handle: FileSystemDirectoryHandle | undefined;
    try {
      handle = await idbGetKey<FileSystemDirectoryHandle>(FS_HANDLE_KEY);
    } catch {
      handle = undefined;
    }
    if (!handle || typeof (handle as any).getFileHandle !== 'function') {
      this.emit();
      return;
    }
    this.handle = handle;
    this.folderName = handle.name || '已选文件夹';
    try {
      const perm = await this.queryPerm(false);
      if (perm === 'granted') {
        this.status = 'connected';
        this.lastError = null;
        this.emit();
        await this.ensureOpenHelper();
        await this.reconcile(false);
      } else {
        this.status = 'needs-permission';
        this.lastError = '浏览器需要你点击一次以恢复文件夹读写权限';
        this.emit();
      }
    } catch (e) {
      this.handle = null;
      this.folderName = '';
      this.status = 'off';
      this.emit();
    }
  }

  /** 弹出系统文件夹选择器（需要用户手势）；测试可通过覆盖 window.showDirectoryPicker 注入 */
  async pick(): Promise<boolean> {
    if (!this.supported) return false;
    let handle: FileSystemDirectoryHandle;
    try {
      const picker = (window as any).showDirectoryPicker;
      handle = await picker.call(window, { id: 'study-plan-data', mode: 'readwrite', startIn: 'documents' });
    } catch (e: any) {
      if (e?.name === 'AbortError') return false;
      this.lastError = '无法打开文件夹选择器：' + (e?.message || String(e));
      this.emit();
      return false;
    }
    if (!handle) return false;
    // 保留旧连接状态：用户若在“是否用文件夹数据覆盖”弹窗中点取消，可回滚到之前已连接的文件夹
    const rollback: FsRollback = {
      handle: this.handle,
      folderName: this.folderName,
      status: this.status,
      lastSavedAt: this.lastSavedAt,
      lastError: this.lastError,
      lastMainText: this.lastMainText,
      lastSavedText: this.lastSavedText
    };
    this.handle = handle;
    this.folderName = handle.name || '已选文件夹';
    this.lastMainText = null;
    this.lastSavedText = null;
    this.lastSavedAt = null;
    this.notice = null;
    this.pickCanceled = false;
    try {
      await idbSetKey(FS_HANDLE_KEY, handle);
    } catch {
      /* 句柄持久化失败不影响本次使用，只是下次需要重新选择 */
    }
    this.status = 'connected';
    this.lastError = null;
    this.emit();
    try {
      await this.ensureOpenHelper();
      await this.reconcile(true, rollback);
    } catch (e) {
      this.handleFsError(e);
      return false;
    }
    return !this.pickCanceled && this.status === 'connected';
  }

  /** 用户在首次连接确认弹窗中选择取消：恢复之前的连接状态（若之前未连接则回到未连接），不写入任何数据 */
  private async abortPick(rollback?: FsRollback): Promise<void> {
    this.pickCanceled = true;
    if (rollback) {
      this.handle = rollback.handle;
      this.folderName = rollback.folderName;
      this.status = rollback.status;
      this.lastSavedAt = rollback.lastSavedAt;
      this.lastError = rollback.lastError;
      this.lastMainText = rollback.lastMainText;
      this.lastSavedText = rollback.lastSavedText;
      try {
        if (rollback.handle) await idbSetKey(FS_HANDLE_KEY, rollback.handle);
        else await idbDelKey(FS_HANDLE_KEY);
      } catch {
        /* ignore */
      }
      this.emit();
      return;
    }
    this.handle = null;
    this.folderName = '';
    this.status = 'off';
    this.lastSavedAt = null;
    this.lastError = null;
    this.lastMainText = null;
    this.lastSavedText = null;
    try {
      await idbDelKey(FS_HANDLE_KEY);
    } catch {
      /* ignore */
    }
    this.emit();
  }

  /** 用户点击后重新申请权限（必须由用户手势触发） */
  async restorePermission(): Promise<boolean> {
    if (!this.handle) return false;
    try {
      const perm = await this.queryPerm(true);
      if (perm !== 'granted') {
        this.status = 'needs-permission';
        this.lastError = '未授予文件夹读写权限';
        this.emit();
        return false;
      }
      this.status = 'connected';
      this.lastError = null;
      this.emit();
      await this.ensureOpenHelper();
      await this.reconcile(false);
      return this.status === 'connected';
    } catch (e) {
      this.handleFsError(e);
      return false;
    }
  }

  /** 断开文件夹（不删除磁盘文件）；下次可重新选择 */
  async disconnect(): Promise<void> {
    this.handle = null;
    this.folderName = '';
    this.status = 'off';
    this.lastSavedAt = null;
    this.lastError = null;
    this.lastMainText = null;
    this.lastSavedText = null;
    try {
      await idbDelKey(FS_HANDLE_KEY);
    } catch {
      /* ignore */
    }
    this.emit();
  }

  /**
   * 启用/恢复文件夹时的核对：
   * - 交互式连接（首次选择 / 更换文件夹）且文件夹已有有效数据 → 先询问用户是否用文件夹数据覆盖浏览器数据；
   * - 自动恢复（刷新页面恢复授权）→ 文件较新或本机无数据时静默载入文件数据；
   * - 文件较旧/缺失/保留本机 → 立即用本机数据写一次（旧主文件自动进入 prev）；
   * - 文件损坏 → 原损坏内容另存为 corrupt，再用本机数据重建。
   */
  private async reconcile(interactive = false, rollback?: FsRollback): Promise<void> {
    const dir = this.handle;
    if (!dir) return;
    let existing: { text: string; lastModified: number } | null = null;
    try {
      existing = await readText(dir, MAIN_FILE);
    } catch (e) {
      this.handleFsError(e);
      return;
    }

    const local = this.deps.getLocal();
    if (existing) {
      const parsed = parseDataFile(existing.text);
      if (parsed) {
        this.lastMainText = existing.text;
        const fileUpdated = parsed.updatedAt || existing.lastModified || 0;
        const localUpdated = local.updatedAt || 0;
        const localHas = dataHasContent(local);
        const remoteHas = dataHasContent(parsed.data);
        const sameAsLocal =
          parsed.updatedAt === localUpdated && JSON.stringify(parsed.data) === JSON.stringify(local);

        if (
          interactive &&
          typeof this.deps.confirmUseFolder === 'function' &&
          remoteHas &&
          !sameAsLocal
        ) {
          const choice = await this.deps
            .confirmUseFolder({
              folderName: this.folderName,
              folderUpdatedAt: fileUpdated,
              folderCounts: countsOf(parsed.data),
              localUpdatedAt: localUpdated,
              localCounts: {
                nodes: local.nodes.length,
                items: local.items.length,
                records: local.records.length
              }
            })
            .catch((): FolderChoice => 'cancel');
          if (choice === 'cancel') {
            await this.abortPick(rollback);
            return;
          }
          if (choice === 'folder') {
            const res = this.deps.applyExternal(parsed.data);
            if (res.ok) {
              this.notice = `已用数据文件夹的数据覆盖当前浏览器数据（${res.message}）`;
              this.emit();
              return;
            }
          } else {
            // 保留本机数据：刷新本机数据时间戳，让本次选择成为双方公认的最新版本，再由自动保存写入文件夹
            const res = this.deps.applyExternal(local);
            if (res.ok) {
              this.notice = '已保留当前浏览器数据，并写入数据文件夹';
              this.emit();
              return;
            }
            await this.saveNow('connect');
            return;
          }
        }

        const remoteNewer =
          (localUpdated > 0 && fileUpdated > localUpdated) ||
          (localUpdated === 0 && !localHas && remoteHas && fileUpdated > 0);
        if (remoteNewer) {
          const res = this.deps.applyExternal(parsed.data);
          if (res.ok) {
            const msg = `已载入数据文件夹中较新的数据：${res.message}`;
            if (interactive) this.notice = msg;
            else this.deps.notify(msg);
            this.emit();
            return;
          }
        }
      } else {
        const corruptName = `${MAIN_FILE}.corrupt-${stampOf(Date.now())}.json`;
        try {
          await writeText(dir, corruptName, existing.text);
        } catch {
          /* 即使另存失败也继续用本机数据重建主文件 */
        }
        this.lastMainText = null;
        this.lastError = `主数据文件无法解析，已另存为 ${corruptName}，并用本机数据重新生成`;
        this.deps.notify(this.lastError);
        this.emit();
      }
    }
    await this.saveNow('connect');
  }

  /** 调度一次保存（串行执行，避免并发写乱序） */
  saveNow(_reason = 'auto'): Promise<boolean> {
    this.chain = this.chain.then(
      () => this.doSave(),
      () => this.doSave()
    );
    return this.chain;
  }

  private async doSave(): Promise<boolean> {
    const dir = this.handle;
    if (!dir) return false;
    if (this.status !== 'connected') return false;
    try {
      const perm = await this.queryPerm(false);
      if (perm !== 'granted') {
        this.status = 'needs-permission';
        this.lastError = '浏览器暂停了文件夹的写入权限，请点击「恢复自动保存」';
        this.emit();
        return false;
      }

      const now = Date.now();
      const data = this.deps.getLocal();
      const text = buildFileText(data, now);
      if (text === this.lastSavedText) {
        return true;
      }

      // 1) 上一版：覆盖主文件前，把磁盘上旧的主文件内容保留到 prev
      if (this.lastMainText !== null && this.lastMainText !== text) {
        try {
          await writeText(dir, PREV_FILE, this.lastMainText);
        } catch (e) {
          // prev 写失败不阻塞主文件保存
          console.warn('[localfs] prev write failed', e);
        }
      }

      // 2) 主文件（createWritable 在 close 时原子替换）
      await writeText(dir, MAIN_FILE, text);
      this.lastMainText = text;
      this.lastSavedText = text;
      this.lastSavedAt = now;
      this.lastError = null;
      this.emit();

      // 3) 快照与保留策略（快照失败不影响主文件已保存的事实）
      try {
        await this.writeSnapshots(dir, text, now);
      } catch (e) {
        console.warn('[localfs] snapshot failed', e);
      }
      return true;
    } catch (e) {
      this.handleFsError(e);
      return false;
    }
  }

  /**
   * 在数据文件夹根目录写入「打开数据文件夹.bat」：用户在资源管理器里双击即可打开本目录。
   * 浏览器无法直接从网页拉起资源管理器，这是桌面端最接近「打开文件夹」的补充；
   * 写入失败（如权限受限、只读介质）静默忽略，不影响连接与自动保存。
   */
  private async ensureOpenHelper(): Promise<void> {
    const dir = this.handle;
    if (!dir) return;
    try {
      await writeText(dir, OPEN_HELPER_FILE, OPEN_HELPER_TEXT);
    } catch (e) {
      console.warn('[localfs] open helper write failed', e);
    }
  }

  private async writeSnapshots(dir: FileSystemDirectoryHandle, text: string, now: number): Promise<void> {
    const backups = await dir.getDirectoryHandle(BACKUP_DIR, { create: true });
    const names = await listNames(backups);

    // 滚动快照：最多每 10 分钟一份，保留最近 8 份
    let rolling = names.filter((n) => parseRollingTs(n) !== null);
    const latestTs = rolling.reduce((max, n) => Math.max(max, parseRollingTs(n) || 0), 0);
    if (!latestTs || now - latestTs >= ROLLING_INTERVAL_MS) {
      const name = rollingName(now);
      await writeText(backups, name, text);
      rolling = [...rolling, name];
    }
    for (const old of pruneRollingNames(rolling, ROLLING_KEEP)) {
      await backups.removeEntry(old).catch(() => undefined);
    }

    // 每日快照：每天首次写入时留一份，保留最近 7 天
    let daily = names.filter((n) => /^daily-\d{4}-\d{2}-\d{2}\.json$/.test(n));
    const todayName = dailyName(now);
    if (!daily.includes(todayName)) {
      await writeText(backups, todayName, text);
      daily = [...daily, todayName];
    }
    for (const old of pruneDailyNames(daily, DAILY_KEEP)) {
      await backups.removeEntry(old).catch(() => undefined);
    }
  }

  /** 把背景图额外复制到数据文件夹的 assets/background.jpg（作为随数据迁移的备份） */
  async writeBackgroundAsset(blob: Blob): Promise<void> {
    const dir = this.handle;
    if (!dir || this.status !== 'connected') return;
    try {
      const assets = await dir.getDirectoryHandle(ASSET_DIR, { create: true });
      const fh = await assets.getFileHandle(BG_ASSET_FILE, { create: true });
      const w = await fh.createWritable();
      try {
        await w.write(blob);
      } finally {
        await w.close();
      }
    } catch (e) {
      console.warn('[localfs] background asset write failed', e);
    }
  }

  /** 从数据文件夹读回背景图（换设备/清浏览器数据后可用于恢复） */
  async readBackgroundAsset(): Promise<Blob | null> {
    const dir = this.handle;
    if (!dir || this.status !== 'connected') return null;
    try {
      const assets = await dir.getDirectoryHandle(ASSET_DIR);
      const fh = await assets.getFileHandle(BG_ASSET_FILE);
      return await fh.getFile();
    } catch {
      return null;
    }
  }

  async removeBackgroundAsset(): Promise<void> {
    const dir = this.handle;
    if (!dir || this.status !== 'connected') return;
    try {
      const assets = await dir.getDirectoryHandle(ASSET_DIR);
      await assets.removeEntry(BG_ASSET_FILE);
    } catch {
      /* 文件不存在或文件夹不可用，忽略 */
    }
  }
}
