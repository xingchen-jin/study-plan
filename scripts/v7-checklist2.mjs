import puppeteer from 'puppeteer-core';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const ROOT = process.env.STUDY_PLAN_TMP || path.resolve(PROJECT_ROOT, '..', 'Temp');
fs.mkdirSync(path.join(ROOT, '.shots'), { recursive: true });
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://localhost:5183';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const check = (name, ok, extra = '') => {
  results.push(!!ok);
  console.log((ok ? 'PASS · ' : 'FAIL · ') + name + (extra ? ' · ' + extra : ''));
};

const pad = (n) => (n < 10 ? '0' + n : '' + n);
const TODAY = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
})();
const STAMP = Date.now();
const FOLDER_A = 'v7-folder-a-' + STAMP;
const FOLDER_B = 'v7-folder-b-' + STAMP;
const FOLDER_C = 'v7-folder-c-' + STAMP;

async function waitFor(fn, timeout = 8000, step = 80) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeout) {
    try {
      last = await fn();
      if (last) return last;
    } catch {
      last = undefined;
    }
    await sleep(step);
  }
  return last;
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  userDataDir: path.join(ROOT, '.v7-checklist2-' + STAMP),
  args: ['--no-first-run', '--disable-gpu', '--hide-scrollbars']
});
const page = await browser.newPage();
await page.setViewport({ width: 1360, height: 1000 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text().slice(0, 200));
});

const storeNow = () =>
  page.evaluate(
    () =>
      new Promise((res) => {
        const r = indexedDB.open('study-plan-db', 1);
        r.onsuccess = () => {
          const db = r.result;
          if (!db.objectStoreNames.contains('kv')) return res(null);
          const tx = db.transaction('kv', 'readonly');
          const q = tx.objectStore('kv').get('app-data');
          q.onsuccess = () => res(q.result || null);
          q.onerror = () => res(null);
        };
        r.onerror = () => res(null);
      })
  );

const writeLocalData = (data) =>
  page.evaluate(
    (d) =>
      new Promise((res) => {
        const r = indexedDB.open('study-plan-db', 1);
        r.onupgradeneeded = () => {
          const db = r.result;
          if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        };
        r.onsuccess = () => {
          const db = r.result;
          const tx = db.transaction('kv', 'readwrite');
          tx.objectStore('kv').put(d, 'app-data');
          tx.oncomplete = () => {
            localStorage.setItem('app-data', JSON.stringify(d));
            res(true);
          };
          tx.onerror = () => res(false);
        };
        r.onerror = () => res(false);
      }),
    data
  );

const wipeBrowserData = () =>
  page.evaluate(
    () =>
      new Promise((res) => {
        localStorage.removeItem('app-data');
        const r = indexedDB.open('study-plan-db', 1);
        r.onsuccess = () => {
          const db = r.result;
          const tx = db.transaction('kv', 'readwrite');
          tx.objectStore('kv').delete('app-data');
          tx.objectStore('kv').delete('fs-dir-handle');
          tx.oncomplete = () => res(true);
          tx.onerror = () => res(false);
        };
        r.onerror = () => res(true);
      })
  );

const reload = async (hash = 'settings') => {
  await page.goto(`${BASE}/#/${hash}`, { waitUntil: 'networkidle2' });
  await page.reload({ waitUntil: 'networkidle2' });
  await sleep(900);
};

const readOpfs = (dirName, rel) =>
  page.evaluate(
    async ([name, rel]) => {
      try {
        const root = await navigator.storage.getDirectory();
        let h = await root.getDirectoryHandle(name);
        const parts = rel.split('/');
        for (let i = 0; i < parts.length - 1; i++) h = await h.getDirectoryHandle(parts[i]);
        const fh = await h.getFileHandle(parts[parts.length - 1]);
        const f = await fh.getFile();
        return { text: await f.text(), lastModified: f.lastModified || 0 };
      } catch {
        return null;
      }
    },
    [dirName, rel]
  );

const writeOpfs = (dirName, rel, text) =>
  page.evaluate(
    async ([name, rel, text]) => {
      try {
        const root = await navigator.storage.getDirectory();
        const dir = await root.getDirectoryHandle(name, { create: true });
        const parts = rel.split('/');
        let h = dir;
        for (let i = 0; i < parts.length - 1; i++) h = await h.getDirectoryHandle(parts[i], { create: true });
        const fh = await h.getFileHandle(parts[parts.length - 1], { create: true });
        const w = await fh.createWritable();
        await w.write(text);
        await w.close();
        return true;
      } catch {
        return false;
      }
    },
    [dirName, rel, text]
  );

const listOpfs = (dirName, rel = '') =>
  page.evaluate(
    async ([name, rel]) => {
      try {
        const root = await navigator.storage.getDirectory();
        let h = await root.getDirectoryHandle(name);
        if (rel) {
          for (const p of rel.split('/')) h = await h.getDirectoryHandle(p);
        }
        const names = [];
        for await (const [n] of h.entries()) names.push(n);
        return names.sort();
      } catch {
        return [];
      }
    },
    [dirName, rel]
  );

const installPicker = async () => {
  await page.evaluate(() => {
    Object.defineProperty(window, 'showDirectoryPicker', {
      configurable: true,
      writable: true,
      value: async () => {
        const root = await navigator.storage.getDirectory();
        return await root.getDirectoryHandle(window.__pickDir, { create: true });
      }
    });
  });
};

const clickBtn = (scope, text) =>
  page.evaluate(
    ([scopeSel, t]) => {
      const root = scopeSel.startsWith('id:')
        ? document.getElementById(scopeSel.slice(3))
        : document.querySelector(scopeSel);
      if (!root) return false;
      const btn = [...root.querySelectorAll('button')].find((b) => b.textContent.replace(/\s+/g, '').includes(t.replace(/\s+/g, '')));
      if (!btn) return false;
      btn.click();
      return true;
    },
    [scope, text]
  );

const modalInfo = () =>
  page.evaluate(() => {
    const m = document.querySelector('.modal');
    if (!m) return null;
    return {
      title: m.querySelector('.modal-title')?.textContent || '',
      text: m.querySelector('.modal-body')?.textContent || '',
      cards: [...m.querySelectorAll('.folder-choice-card')].map((c) => c.textContent || ''),
      hint: m.querySelector('#folder-data-hint')?.textContent || '',
      buttons: [...m.querySelectorAll('.modal-foot button')].map((b) => b.textContent.trim()),
      hasChoice: !!m.querySelector('#folder-data-choice')
    };
  });

const toastText = () => page.evaluate(() => document.querySelector('.toast')?.textContent || '');
const folderStateText = () => page.evaluate(() => document.querySelector('#local-folder-card .folder-state')?.textContent || '');

const remoteSettings = {
  theme: 'office',
  mode: 'system',
  focusMinutes: 25,
  breakMinutes: 5,
  sound: true,
  notify: true,
  showCreatedAt: true,
  bgOpacity: 42,
  bgBlur: 0,
  cardOpacity: 91,
  sidebarOpacity: 84,
  glassBlur: 8,
  borderStrength: 100,
  autoNextPomodoro: true,
  dataFolderPath: '%USERPROFILE%\\Documents\\StudyPlan'
};

const makeData = (prefix, title, updatedAt) => ({
  version: 3,
  updatedAt,
  nodes: [
    {
      id: prefix + '-node',
      parentId: null,
      name: title + '集合',
      color: '#4a6fa5',
      icon: '📘',
      createdAt: updatedAt,
      doneAt: null,
      childKind: 'item'
    }
  ],
  items: [
    {
      id: prefix + '-item',
      setId: prefix + '-node',
      title: title + '目标',
      content: '',
      scope: 'daily',
      dueDate: null,
      mode: 'task',
      targetMinutes: 25,
      pomoMinutes: 0,
      tasks: [{ id: prefix + '-task', title: '任务一' }],
      order: 0,
      createdAt: updatedAt
    }
  ],
  records: [
    {
      id: prefix + '-rec',
      ts: updatedAt,
      date: TODAY,
      periodKey: TODAY,
      setId: prefix + '-node',
      itemId: prefix + '-item',
      kind: 'task',
      taskId: prefix + '-task'
    }
  ],
  settings: remoteSettings,
  timer: null
});

const envelope = (data, updatedAt) =>
  JSON.stringify(
    {
      app: 'study-plan',
      schemaVersion: 3,
      updatedAt,
      savedAt: new Date(updatedAt).toISOString(),
      data
    },
    null,
    2
  );

// 准备：启动应用并写入本机数据（更新时间较旧）
await page.goto(`${BASE}/#/settings`, { waitUntil: 'networkidle2' });
await waitFor(() => page.evaluate(() => !!document.querySelector('#local-folder-card')), 8000);
const now = Date.now();
const localData = makeData('local', '本机', now - 600000);
const remoteA = makeData('remotea', '文件夹A', now - 300000);
const remoteB = makeData('remoteb', '文件夹B', now - 200000);
const remoteC = makeData('remotec', '文件夹C', now - 100000);
const remoteAText = envelope(remoteA, remoteA.updatedAt);
const remoteBText = envelope(remoteB, remoteB.updatedAt);
const remoteCText = envelope(remoteC, remoteC.updatedAt);

await writeLocalData(localData);
await installPicker();
// 先写 OPFS（reload 前页面已有 storage 权限，写完后刷新）
await writeOpfs(FOLDER_A, 'study-plan-data.json', remoteAText);
await writeOpfs(FOLDER_B, 'study-plan-data.json', remoteBText);
await writeOpfs(FOLDER_C, 'study-plan-data.json', remoteCText);
await reload('settings');
await installPicker();

let cur = await storeNow();
check(
  '准备：本机浏览器已有数据（本机集合 / 本机目标）且尚未连接文件夹',
  cur?.nodes?.[0]?.id === 'local-node' &&
    (await folderStateText()) === '' &&
    (await page.evaluate(() => document.querySelector('#local-folder-card')?.textContent.includes('选择数据文件夹'))),
  JSON.stringify({ node: cur?.nodes?.[0]?.id, state: await folderStateText() })
);

// ============ 一、首次连接已有数据的文件夹 A：弹出选择，选「否」保留本机 ============
await page.evaluate((d) => {
  window.__pickDir = d;
}, FOLDER_A);
await clickBtn('#local-folder-card', '选择数据文件夹');
let modal = await waitFor(modalInfo, 6000);
check(
  '首次连接已有数据的文件夹：弹出「数据文件夹里已有数据」确认弹窗',
  !!modal && modal.title.includes('数据文件夹里已有数据') && modal.hasChoice,
  modal ? JSON.stringify({ title: modal.title, buttons: modal.buttons }) : 'no modal'
);
check(
  '弹窗展示两边数据对比（文件夹 / 当前浏览器、时间与集合/目标/记录数量）',
  !!modal &&
    modal.cards.length === 2 &&
    modal.cards[0].includes('数据文件夹') &&
    modal.cards[0].includes('1 个集合 · 1 个目标 · 1 条记录') &&
    modal.cards[1].includes('当前浏览器') &&
    /1 个集合 · 1 个目标 · \d+ 条记录/.test(modal.cards[1]) &&
    /更新于 \d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(modal.cards[0]) &&
    /更新于 \d{4}-\d{2}-\d{2} \d{2}:\d{2}/.test(modal.cards[1]),
  modal ? JSON.stringify(modal.cards) : ''
);
check(
  '弹窗提供「是，使用文件夹数据」「否，保留当前数据」「取消连接」三个按钮与说明',
  !!modal &&
    modal.buttons.some((b) => b.includes('是，使用文件夹数据')) &&
    modal.buttons.some((b) => b.includes('否，保留当前数据')) &&
    modal.buttons.some((b) => b.includes('取消连接')) &&
    modal.text.includes('是否用文件夹里的数据覆盖当前浏览器里的数据') &&
    modal.hint.includes('选「是，使用文件夹数据」会用文件夹数据替换浏览器当前数据') &&
    modal.hint.includes('取消连接'),
  modal ? modal.hint : ''
);
check(
  '弹窗打开时双方数据都未被改动（等待用户选择）',
  (await storeNow())?.nodes?.[0]?.id === 'local-node' &&
    JSON.parse((await readOpfs(FOLDER_A, 'study-plan-data.json'))?.text || '{}')?.updatedAt === remoteA.updatedAt &&
    !(await readOpfs(FOLDER_A, 'study-plan-data.prev.json')),
  ''
);

await page.screenshot({ path: path.join(ROOT, '.shots', 'v7-folder-choice.png') });
await clickBtn('.modal', '否，保留当前数据');
await sleep(200);
const toastKeep = await waitFor(async () => {
  const t = await toastText();
  return t.includes('已保留当前浏览器数据，并写入数据文件夹') ? t : '';
}, 3000);
let folderAMain = null;
await waitFor(async () => {
  const f = await readOpfs(FOLDER_A, 'study-plan-data.json');
  try {
    folderAMain = JSON.parse(f?.text || '{}');
  } catch {
    folderAMain = null;
  }
  return folderAMain?.data?.items?.[0]?.id === 'local-item';
}, 6000);
const prevA = await readOpfs(FOLDER_A, 'study-plan-data.prev.json');
let prevAObj = null;
try {
  prevAObj = prevA ? JSON.parse(prevA.text) : null;
} catch {
  prevAObj = null;
}
check(
  '选「否，保留当前数据」：浏览器数据保持本机，并用本机数据覆盖文件夹主文件',
  (await storeNow())?.nodes?.[0]?.id === 'local-node' &&
    folderAMain?.data?.nodes?.[0]?.id === 'local-node' &&
    folderAMain?.updatedAt > remoteA.updatedAt,
  JSON.stringify({ node: folderAMain?.data?.nodes?.[0]?.id, updatedAt: folderAMain?.updatedAt })
);
check('选「否」时提示已保留当前浏览器数据并写入文件夹', toastKeep.includes('已保留当前浏览器数据'), toastKeep);
check(
  '选「否」覆盖主文件前，原文件夹数据自动保留到 prev 文件',
  prevAObj?.data?.nodes?.[0]?.id === 'remotea-node',
  prevAObj ? prevAObj.data?.nodes?.[0]?.id : 'no prev'
);
check('选「否」后弹窗关闭并保持连接文件夹 A', !(await modalInfo()) && (await folderStateText()).includes(FOLDER_A), await folderStateText());

// ============ 二、更换文件夹 B：选「是，使用文件夹数据」覆盖浏览器 ============
await page.evaluate((d) => {
  window.__pickDir = d;
}, FOLDER_B);
await clickBtn('#local-folder-card', '更换文件夹');
modal = await waitFor(modalInfo, 6000);
check(
  '更换到另一个已有数据的文件夹 B 时同样弹窗询问（当前浏览器有数据时的说明）',
  !!modal && modal.cards[0].includes('1 个集合 · 1 个目标 · 1 条记录') && modal.hint.includes('选「否，保留当前数据」'),
  modal ? modal.hint : 'no modal'
);
await clickBtn('.modal', '是，使用文件夹数据');
const toastUse = await waitFor(async () => {
  const t = await toastText();
  return t.includes('已用数据文件夹的数据覆盖当前浏览器数据') ? t : '';
}, 3000);
const applied = await waitFor(async () => {
  const d = await storeNow();
  return d?.nodes?.[0]?.id === 'remoteb-node' ? d : null;
}, 5000);
check(
  '选「是，使用文件夹数据」：用文件夹 B 的数据覆盖当前浏览器数据（本机数据被替换）',
  !!applied &&
    applied.items?.[0]?.id === 'remoteb-item' &&
    applied.records?.[0]?.id === 'remoteb-rec' &&
    !applied.nodes.some((n) => n.id === 'local-node'),
  applied ? JSON.stringify({ node: applied.nodes[0].id, items: applied.items.length, records: applied.records.length }) : 'not applied'
);
check('选「是」时提示已用数据文件夹数据覆盖当前浏览器数据', toastUse.includes('remoteb') || toastUse.includes('已用数据文件夹的数据覆盖当前浏览器数据'), toastUse);

let folderBRewritten = null;
await waitFor(async () => {
  const f = await readOpfs(FOLDER_B, 'study-plan-data.json');
  try {
    folderBRewritten = JSON.parse(f?.text || '{}');
  } catch {
    folderBRewritten = null;
  }
  return folderBRewritten && folderBRewritten.updatedAt > remoteB.updatedAt;
}, 6000);
check(
  '选「是」后载入的数据会以新时间戳回写文件夹 B（不会又被旧文件覆盖）',
  folderBRewritten?.data?.nodes?.[0]?.id === 'remoteb-node' && folderBRewritten?.updatedAt > remoteB.updatedAt,
  JSON.stringify({ updatedAt: folderBRewritten?.updatedAt, remoteUpdatedAt: remoteB.updatedAt })
);
check('选「是」后弹窗关闭，连接状态为文件夹 B', !(await modalInfo()) && (await folderStateText()).includes(FOLDER_B), await folderStateText());

// ============ 三、更换文件夹 C 时取消：不覆盖数据、不改动文件夹 C、保留原连接 ============
await page.evaluate((d) => {
  window.__pickDir = d;
}, FOLDER_C);
await clickBtn('#local-folder-card', '更换文件夹');
modal = await waitFor(modalInfo, 6000);
check('更换文件夹 C 时弹出询问', !!modal && modal.cards[0].includes('1 个集合 · 1 个目标 · 1 条记录'), modal ? modal.title : 'no modal');
await clickBtn('.modal', '取消连接');
await sleep(350);
const folderCAfterCancel = await readOpfs(FOLDER_C, 'study-plan-data.json');
const folderCPrev = await readOpfs(FOLDER_C, 'study-plan-data.prev.json');
const folderCNames = await listOpfs(FOLDER_C);
check(
  '选「取消连接」：文件夹 C 主数据保持原样（不覆盖、不生成 prev）',
  JSON.parse(folderCAfterCancel?.text || '{}')?.updatedAt === remoteC.updatedAt && !folderCPrev,
  JSON.stringify({ names: folderCNames, prev: !!folderCPrev })
);
check(
  '选「取消连接」：浏览器数据保持文件夹 B 的数据，且回滚保留之前的连接（文件夹 B）',
  (await storeNow())?.nodes?.[0]?.id === 'remoteb-node' &&
    !(await modalInfo()) &&
    (await folderStateText()).includes(FOLDER_B),
  JSON.stringify({ node: (await storeNow())?.nodes?.[0]?.id, state: await folderStateText() })
);

// 刷新后浏览器数据仍为文件夹 B 的数据
await sleep(300);
await reload('settings');
await installPicker();
cur = await storeNow();
check(
  '覆盖后刷新页面：浏览器内仍是文件夹 B 的数据（已持久化）',
  cur?.nodes?.[0]?.id === 'remoteb-node' && cur?.items?.[0]?.id === 'remoteb-item',
  JSON.stringify({ node: cur?.nodes?.[0]?.id, items: cur?.items?.length })
);

// ============ 四、模拟清理浏览器缓存后首次连接：空浏览器用文件夹数据恢复 ============
await wipeBrowserData();
await reload('settings');
cur = await storeNow();
const wipedCard = await page.evaluate(() => document.querySelector('#local-folder-card')?.textContent || '');
check(
  '准备：浏览器数据已清空（本机无集合/目标/记录）',
  (!cur || !cur.items?.length) && wipedCard.includes('选择数据文件夹'),
  JSON.stringify({ items: cur?.items?.length || 0 })
);

await page.evaluate((d) => {
  window.__pickDir = d;
}, FOLDER_B);
await installPicker();
await clickBtn('#local-folder-card', '选择数据文件夹');
modal = await waitFor(modalInfo, 6000);
check(
  '清理浏览器数据后连接文件夹 B：弹窗显示浏览器暂无数据并推荐用文件夹数据恢复',
  !!modal &&
    modal.cards[1].includes('当前浏览器') &&
    modal.cards[1].includes('暂无数据') &&
    modal.cards[1].includes('暂无保存时间') &&
    modal.hint.includes('当前浏览器里没有数据') &&
    modal.hint.includes('推荐选「是，使用文件夹数据」恢复'),
  modal ? JSON.stringify({ cards: modal.cards, hint: modal.hint }) : 'no modal'
);
await clickBtn('.modal', '是，使用文件夹数据');
const restored = await waitFor(async () => {
  const d = await storeNow();
  return d?.nodes?.[0]?.id === 'remoteb-node' && d?.items?.[0]?.id === 'remoteb-item' ? d : null;
}, 5000);
const toastRestore = await toastText();
check(
  '清缓存后首次连接选「是」：数据文件夹里的目标/记录恢复回浏览器',
  !!restored && restored.records?.[0]?.id === 'remoteb-rec',
  restored ? JSON.stringify({ node: restored.nodes[0].id, records: restored.records.length }) : 'not restored'
);
check('恢复时提示已用数据文件夹的数据覆盖当前浏览器数据', toastRestore.includes('已用数据文件夹的数据覆盖当前浏览器数据'), toastRestore);
await sleep(500);
await reload('settings');
cur = await storeNow();
check(
  '恢复后刷新页面：浏览器已保留恢复的数据（不再因清缓存丢失）',
  cur?.nodes?.[0]?.id === 'remoteb-node' && cur?.items?.[0]?.id === 'remoteb-item',
  JSON.stringify({ node: cur?.nodes?.[0]?.id, connected: await folderStateText() })
);

check('全流程无页面运行时错误', errs.length === 0, errs.slice(0, 3).join(' | '));

const passed = results.filter(Boolean).length;
console.log(`\n结果：${passed}/${results.length} 项通过`);
await browser.close();
process.exit(passed === results.length ? 0 : 1);
