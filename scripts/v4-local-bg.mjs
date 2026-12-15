import puppeteer from 'puppeteer-core';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 所有测试产物统一放到项目上一级的 Temp 文件夹
const ROOT = process.env.STUDY_PLAN_TMP || path.resolve(PROJECT_ROOT, '..', 'Temp');
fs.mkdirSync(path.join(ROOT, '.shots'), { recursive: true });
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = process.env.BASE || 'http://localhost:5183';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const results = [];
const check = (name, ok, extra = '') => {
  results.push(ok);
  console.log((ok ? 'PASS · ' : 'FAIL · ') + name + (extra ? ' · ' + extra : ''));
};

const pad = (n) => (n < 10 ? '0' + n : '' + n);
const TODAY = (() => {
  const d = new Date();
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
})();
const DIRNAME = 'picked-folder-' + Date.now();

async function waitFor(fn, timeout = 5000, step = 100) {
  const start = Date.now();
  let last;
  while (Date.now() - start < timeout) {
    try {
      last = await fn();
      if (last) return last;
    } catch (e) {
      last = undefined;
    }
    await sleep(step);
  }
  return last;
}

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  userDataDir: path.join(ROOT, '.v4-local-' + Date.now()),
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

const idbGetKeyInfo = (key) =>
  page.evaluate(
    (k) =>
      new Promise((res) => {
        const r = indexedDB.open('study-plan-db', 1);
        r.onsuccess = () => {
          const db = r.result;
          const tx = db.transaction('kv', 'readonly');
          const q = tx.objectStore('kv').get(k);
          q.onsuccess = () => {
            const v = q.result;
            if (v === undefined) res(null);
            else if (v instanceof Blob) res({ kind: 'blob', type: v.type, size: v.size });
            else if (v && typeof v.getFileHandle === 'function') res({ kind: 'handle', name: v.name });
            else res({ kind: typeof v, value: v });
          };
          q.onerror = () => res(null);
        };
      }),
    key
  );

const idbDelKey = (key) =>
  page.evaluate(
    (k) =>
      new Promise((res) => {
        const r = indexedDB.open('study-plan-db', 1);
        r.onsuccess = () => {
          const tx = r.result.transaction('kv', 'readwrite');
          tx.objectStore('kv').delete(k);
          tx.oncomplete = () => res(true);
          tx.onerror = () => res(false);
        };
      }),
    key
  );

const readOpfs = (rel) =>
  page.evaluate(
    async ([name, rel]) => {
      try {
        const root = await navigator.storage.getDirectory();
        let h = await root.getDirectoryHandle(name);
        const parts = rel.split('/');
        for (let i = 0; i < parts.length - 1; i++) h = await h.getDirectoryHandle(parts[i]);
        const fh = await h.getFileHandle(parts[parts.length - 1]);
        const f = await fh.getFile();
        return { text: await f.text(), size: f.size, type: f.type || '' };
      } catch {
        return null;
      }
    },
    [DIRNAME, rel]
  );

const writeOpfs = (rel, text) =>
  page.evaluate(
    async ([name, rel, text]) => {
      const root = await navigator.storage.getDirectory();
      let h = await root.getDirectoryHandle(name, { create: true });
      const parts = rel.split('/');
      for (let i = 0; i < parts.length - 1; i++) h = await h.getDirectoryHandle(parts[i], { create: true });
      const fh = await h.getFileHandle(parts[parts.length - 1], { create: true });
      const w = await fh.createWritable();
      await w.write(text);
      await w.close();
      return true;
    },
    [DIRNAME, rel, text]
  );

const listOpfs = async (sub = '') => {
  const out = await page.evaluate(
    async ([name, sub]) => {
      try {
        const root = await navigator.storage.getDirectory();
        let h = await root.getDirectoryHandle(name);
        if (sub) {
          for (const part of sub.split('/')) h = await h.getDirectoryHandle(part);
        }
        const names = [];
        for await (const [n] of h.entries()) names.push(n);
        return names.sort();
      } catch {
        return null;
      }
    },
    [DIRNAME, sub]
  );
  return out || [];
};

const setRange = (sel, value) =>
  page.evaluate(
    (s, v) => {
      const el = document.querySelector(s);
      if (!el) return false;
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, String(v));
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    },
    sel,
    value
  );

const clickBtn = async (label, scope = 'button') => {
  const ok = await page.evaluate(
    (l, sc) => {
      const b = [...document.querySelectorAll(sc)].find((e) => e.textContent.trim().includes(l) || e.getAttribute('aria-label') === l);
      b?.click();
      return !!b;
    },
    label,
    scope
  );
  await sleep(250);
  return ok;
};

const gotoHash = async (hash) => {
  await page.evaluate((h) => {
    location.hash = '#/' + h;
  }, hash);
  await sleep(500);
};

// 准备一张真实的测试图片文件
const bgPath = path.join(ROOT, 'v4-bg-test.png');
fs.writeFileSync(
  bgPath,
  Buffer.from(
    'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAFgwJ/lK3Q6wAAAABJRU5ErkJggg==',
    'base64'
  )
);

// ============ 1. 初始设置页 ============
await page.goto(BASE + '/#/settings', { waitUntil: 'networkidle2' });
await sleep(800);
const title = await page.$eval('.page-title', (e) => e.textContent.trim());
check('设置页正常打开', title === '设置', title);
const initInfo = await page.evaluate(() => ({
  bgCard: !!document.querySelector('#bg-card'),
  folderCard: !!document.querySelector('#local-folder-card'),
  opacity: document.querySelector('#bg-opacity')?.value,
  blur: document.querySelector('#bg-blur')?.value,
  hasBg: document.documentElement.getAttribute('data-has-bg'),
  folderText: document.querySelector('#local-folder-card')?.textContent || ''
}));
check('新增「自定义背景」与「本地数据文件夹」卡片', initInfo.bgCard && initInfo.folderCard);
check('默认无背景且不透明度/模糊有默认值', initInfo.hasBg === 'false' && initInfo.opacity === '42' && initInfo.blur === '0', JSON.stringify({ o: initInfo.opacity, b: initInfo.blur }));
check('显示建议默认路径与选择按钮', initInfo.folderText.includes('Documents\\StudyPlan') && initInfo.folderText.includes('选择数据文件夹'));
check('桌面 Chromium 支持文件夹自动保存', initInfo.folderText.includes('选择数据文件夹') && !initInfo.folderText.includes('当前浏览器不支持'));

// ============ 2. 背景图上传、透明度、刷新保持 ============
const bgInput = await page.$('#bg-file');
await bgInput.uploadFile(bgPath);
const bgApplied = await waitFor(
  () => page.evaluate(() => document.documentElement.getAttribute('data-has-bg') === 'true' && !!document.querySelector('.bg-preview img')),
  6000
);
check('选择背景图后立即生效并出现预览', !!bgApplied);
await sleep(400); // 等背景层透明度过渡结束
const bgState1 = await page.evaluate(() => ({
  opacityVar: document.documentElement.style.getPropertyValue('--bg-opacity'),
  pseudoOpacity: getComputedStyle(document.body, '::before').opacity,
  bgImage: document.documentElement.style.getPropertyValue('--bg-image').slice(0, 12),
  toast: document.querySelector('.toast')?.textContent || ''
}));
check(
  '背景层使用独立伪元素并应用默认不透明度',
  Math.abs(Number(bgState1.pseudoOpacity) - 0.42) < 0.01 && bgState1.bgImage.includes('blob:'),
  JSON.stringify(bgState1)
);
const bgBlobInfo = await idbGetKeyInfo('bg-image');
check('背景图以压缩后的 Blob 存入 IndexedDB', !!bgBlobInfo && bgBlobInfo.kind === 'blob' && bgBlobInfo.size > 0 && /image\/jpeg/.test(bgBlobInfo.type), JSON.stringify(bgBlobInfo));

await setRange('#bg-opacity', 70);
await sleep(300);
await setRange('#bg-blur', 6);
await sleep(300);
const bgState2 = await page.evaluate(() => ({
  opacityVar: document.documentElement.style.getPropertyValue('--bg-opacity'),
  blurVar: document.documentElement.style.getPropertyValue('--bg-blur'),
  label: [...document.querySelectorAll('.slider-row b')].map((e) => e.textContent.trim())
}));
check('拖动不透明度和模糊滑块即时更新背景层', bgState2.opacityVar === '0.7' && bgState2.blurVar === '6px', JSON.stringify(bgState2));
await page.screenshot({ path: path.join(ROOT, '.shots', 'v4-settings-bg.png') });

await sleep(1800); // 等设置防抖写入浏览器
await page.reload({ waitUntil: 'networkidle2' });
await waitFor(() => page.evaluate(() => document.documentElement.getAttribute('data-has-bg') === 'true'), 5000);
const bgAfterReload = await page.evaluate(() => ({
  hasBg: document.documentElement.getAttribute('data-has-bg'),
  opacityVar: document.documentElement.style.getPropertyValue('--bg-opacity'),
  blurVar: document.documentElement.style.getPropertyValue('--bg-blur'),
  previewImg: !!document.querySelector('.bg-preview img'),
  inputs: [document.querySelector('#bg-opacity')?.value, document.querySelector('#bg-blur')?.value]
}));
check(
  '刷新后背景图、不透明度与模糊保持',
  bgAfterReload.hasBg === 'true' && bgAfterReload.opacityVar === '0.7' && bgAfterReload.blurVar === '6px' && bgAfterReload.previewImg && bgAfterReload.inputs[0] === '70' && bgAfterReload.inputs[1] === '6',
  JSON.stringify(bgAfterReload)
);

// ============ 3. 连接数据文件夹（用 OPFS 目录模拟用户选择） ============
await sleep(1200);
await page.evaluate(
  async ([dirName, today]) => {
    // 让系统文件夹选择器返回 OPFS 中的测试目录
    Object.defineProperty(window, 'showDirectoryPicker', {
      configurable: true,
      writable: true,
      value: async () => {
        const root = await navigator.storage.getDirectory();
        return await root.getDirectoryHandle(dirName, { create: true });
      }
    });
    const root = await navigator.storage.getDirectory();
    const dir = await root.getDirectoryHandle(dirName, { create: true });
    const backups = await dir.getDirectoryHandle('backups', { create: true });
    const put = async (name, text) => {
      const fh = await backups.getFileHandle(name, { create: true });
      const w = await fh.createWritable();
      await w.write(text);
      await w.close();
    };
    // 预置超量的旧快照，验证连接保存时自动清理到保留上限
    for (let i = 1; i <= 10; i++) {
      const d = String(i).padStart(2, '0');
      await put(`backup-202001${d}-000000.json`, '{}');
    }
    for (let i = 1; i <= 9; i++) {
      const d = String(i).padStart(2, '0');
      await put(`daily-2020-01-${d}.json`, '{}');
    }
    void today;
  },
  [DIRNAME, TODAY]
);

await clickBtn('选择数据文件夹');
const connected = await waitFor(
  () =>
    page.evaluate(() => {
      const el = document.querySelector('.folder-state');
      return !!el && el.textContent.includes('已连接');
    }),
  6000
);
check('点击选择数据文件夹后连接成功', !!connected);
const folderState = await page.evaluate(() => ({
  state: document.querySelector('.folder-state')?.textContent || '',
  sub: document.querySelector('.folder-sub')?.textContent || '',
  banner: !!document.querySelector('.sync-banner')
}));
check('设置页显示已连接文件夹名称', folderState.state.includes(DIRNAME), folderState.state.trim());
check('首次连接后出现最近保存时间且无待授权横幅', folderState.sub.includes('最近保存') && !folderState.banner, folderState.sub.trim());

const main1 = await waitFor(async () => {
  const r = await readOpfs('study-plan-data.json');
  return r && r.text ? r : null;
}, 5000);
let mainObj = null;
try {
  mainObj = JSON.parse(main1.text);
} catch {}
const store1 = await storeNow();
check(
  '自动生成带信封结构的主数据文件',
  !!mainObj && mainObj.app === 'study-plan' && mainObj.schemaVersion === 3 && mainObj.data && Array.isArray(mainObj.data.nodes),
  mainObj ? `updatedAt=${mainObj.updatedAt}` : 'no main'
);
check(
  '主文件内容与浏览器内数据一致',
  !!mainObj && mainObj.data.settings.bgOpacity === 70 && mainObj.data.settings.bgBlur === 6 && JSON.stringify(mainObj.data.nodes) === JSON.stringify(store1.nodes)
);
const rootFiles1 = await listOpfs('');
check('首次连接只生成主文件（尚无上一版）', rootFiles1.includes('study-plan-data.json') && !rootFiles1.includes('study-plan-data.prev.json'), rootFiles1.join(','));

const rolling1 = (await listOpfs('backups')).filter((n) => n.startsWith('backup-'));
const daily1 = (await listOpfs('backups')).filter((n) => n.startsWith('daily-'));
check('滚动快照被清理为最近 8 份并写入新快照', rolling1.length === 8 && rolling1.some((n) => n.startsWith('backup-2026') || n.startsWith('backup-2027') || n.startsWith('backup-2025')), rolling1.join(','));
check('每日快照被清理为最近 7 天并包含今天', daily1.length === 7 && daily1.includes(`daily-${TODAY}.json`), daily1.join(','));

const asset1 = await waitFor(async () => {
  const r = await readOpfs('assets/background.jpg');
  return r && r.size > 0 ? r : null;
}, 5000);
check('已设置的背景图自动复制到数据文件夹 assets/background.jpg', !!asset1 && asset1.size > 0, asset1 ? `${asset1.size} bytes, ${asset1.type}` : 'missing');

// ============ 4. 防抖（1.5s）、上一版文件、备份不重复堆积 ============
const mainBefore = (await readOpfs('study-plan-data.json')).text;
const prevCheckBefore = await readOpfs('study-plan-data.prev.json');
await setRange('#bg-opacity', 55);
await sleep(250);
const mainDuring = (await readOpfs('study-plan-data.json')).text;
check('普通设置修改 250ms 内不立即写盘（防抖生效）', mainDuring === mainBefore);
const mainAfter = await waitFor(async () => {
  const r = await readOpfs('study-plan-data.json');
  if (!r) return null;
  try {
    const o = JSON.parse(r.text);
    return o.data?.settings?.bgOpacity === 55 ? r : null;
  } catch {
    return null;
  }
}, 4000);
check('停止编辑约 1.5 秒后自动写入最新设置', !!mainAfter);
const prevAfter = await readOpfs('study-plan-data.prev.json');
check('覆盖主文件前自动保留上一版到 prev', !!prevAfter && prevAfter.text === mainBefore && !prevCheckBefore, prevAfter ? `prev=${prevAfter.size}B` : 'missing');
const rolling2 = (await listOpfs('backups')).filter((n) => n.startsWith('backup-'));
const daily2 = (await listOpfs('backups')).filter((n) => n.startsWith('daily-'));
check('10 分钟内再次保存不会新增滚动/每日快照', rolling2.length === 8 && daily2.length === 7, `${rolling2.length}/${daily2.length}`);

// ============ 5. 结构性变化立即写入 ============
await gotoHash('plans');
await page.evaluate(() => [...document.querySelectorAll('.toolbar button')].find((e) => e.textContent.includes('新建集合'))?.click());
await sleep(350);
await page.evaluate(() => {
  const el = document.querySelector('.modal input[placeholder="例：专业课"]');
  Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, '自动保存测试集');
  el.dispatchEvent(new Event('input', { bubbles: true }));
});
await page.evaluate(() => [...document.querySelectorAll('.modal-foot button')].find((e) => e.textContent.trim() === '保存')?.click());
const tCreate = Date.now();
const mainUrgent = await waitFor(async () => {
  const r = await readOpfs('study-plan-data.json');
  return r && r.text.includes('自动保存测试集') ? r : null;
}, 1300, 60);
const elapsed = Date.now() - tCreate;
check('新建集成立即写入（不等 1.5 秒防抖）', !!mainUrgent && elapsed < 1300, `${elapsed}ms`);
const prevUrgent = await readOpfs('study-plan-data.prev.json');
let prevUrgentObj = null;
try {
  prevUrgentObj = JSON.parse(prevUrgent.text);
} catch {}
check('立即写盘前同样保留上一版', !!prevUrgentObj && prevUrgentObj.data.settings.bgOpacity === 55 && !JSON.stringify(prevUrgentObj.data.nodes).includes('自动保存测试集'));
const rolling3 = (await listOpfs('backups')).filter((n) => n.startsWith('backup-'));
check('短时间内连续保存不产生额外滚动快照', rolling3.length === 8, String(rolling3.length));

// ============ 6. 刷新后凭已保存句柄自动重连 ============
await page.reload({ waitUntil: 'networkidle2' });
await sleep(800);
const storeReload = await storeNow();
check('刷新后数据仍在（含新建集合与背景设置）', !!storeReload && storeReload.nodes.some((n) => n.name === '自动保存测试集') && storeReload.settings.bgOpacity === 55);
await gotoHash('settings');
const reconnected = await waitFor(
  () =>
    page.evaluate((dn) => {
      const el = document.querySelector('.folder-state');
      return !!el && el.textContent.includes(dn);
    }, DIRNAME),
  5000
);
check('刷新后无需重新选择文件夹，自动恢复连接', !!reconnected);
check('浏览器内的文件夹句柄持久化在 IndexedDB', (await idbGetKeyInfo('fs-dir-handle'))?.kind === 'handle');

// ============ 7. 文件夹数据较新时载入 ============
const baseData = await storeNow();
const remoteUpdatedAt = Date.now() + 60000;
const remoteData = {
  ...baseData,
  version: 3,
  updatedAt: remoteUpdatedAt,
  nodes: [
    ...baseData.nodes,
    {
      id: 'remote-node-1',
      parentId: null,
      name: '文件夹里的新集合',
      color: '#4a6fa5',
      icon: '📘',
      createdAt: Date.now(),
      doneAt: null,
      childKind: null
    }
  ]
};
await writeOpfs(
  'study-plan-data.json',
  JSON.stringify(
    { app: 'study-plan', schemaVersion: 3, updatedAt: remoteUpdatedAt, savedAt: new Date(remoteUpdatedAt).toISOString(), data: remoteData },
    null,
    2
  )
);
await page.reload({ waitUntil: 'networkidle2' });
await sleep(700);
const appliedRemote = await waitFor(async () => {
  const d = await storeNow();
  return d && d.nodes.some((n) => n.name === '文件夹里的新集合') ? d : null;
}, 5000);
check('启动时发现文件夹数据较新则自动载入', !!appliedRemote && appliedRemote.nodes.some((n) => n.id === 'remote-node-1'));
const syncedBack = await waitFor(async () => {
  const r = await readOpfs('study-plan-data.json');
  try {
    const o = JSON.parse(r.text);
    return o.data.nodes.some((n) => n.id === 'remote-node-1') && o.updatedAt > 0 && o.updatedAt <= Date.now() + 1000 ? o : null;
  } catch {
    return null;
  }
}, 4000);
check('载入外部较新数据后自动回写时间戳并保持同步', !!syncedBack && syncedBack.updatedAt !== remoteUpdatedAt, syncedBack ? `updatedAt=${syncedBack.updatedAt}` : 'no');

// ============ 8. 主文件损坏时另存并重建 ============
await writeOpfs('study-plan-data.json', 'not json {{{');
await page.reload({ waitUntil: 'networkidle2' });
await sleep(700);
const recovered = await waitFor(async () => {
  const r = await readOpfs('study-plan-data.json');
  try {
    const o = JSON.parse(r.text);
    return o.app === 'study-plan' && o.data.nodes.some((n) => n.id === 'remote-node-1') ? o : null;
  } catch {
    return null;
  }
}, 6000);
check('主文件损坏时不会崩溃，自动用本机数据重建', !!recovered);
const rootFiles2 = await listOpfs('');
const corruptName = rootFiles2.find((n) => n.startsWith('study-plan-data.json.corrupt-'));
const corruptContent = corruptName ? await readOpfs(corruptName) : null;
check('损坏的原主文件被另存为 corrupt 备份', !!corruptName && corruptContent?.text === 'not json {{{', corruptName || 'missing');
const storeRecovered = await storeNow();
check('恢复后本机数据完整（含外部载入的集合）', storeRecovered.nodes.some((n) => n.id === 'remote-node-1'));

// ============ 9. 从数据文件夹恢复背景图，再移除背景 ============
await gotoHash('settings');
await waitFor(() => page.evaluate(() => !!document.querySelector('.folder-state')), 4000);
const assetBefore = await readOpfs('assets/background.jpg');
check('恢复前数据文件夹里存在背景图备份', !!assetBefore && assetBefore.size > 0);
await idbDelKey('bg-image');
await page.reload({ waitUntil: 'networkidle2' });
await waitFor(() => page.evaluate(() => document.querySelector('.page-title')?.textContent === '设置'), 4000);
const restoredBg = await waitFor(
  () => page.evaluate(() => document.documentElement.getAttribute('data-has-bg') === 'true' && !!document.querySelector('.bg-preview img')),
  7000
);
check('本机没有背景图时自动从数据文件夹恢复', !!restoredBg);
const restoredInfo = await idbGetKeyInfo('bg-image');
check('恢复后的背景图重新存入本机 IndexedDB', !!restoredInfo && restoredInfo.kind === 'blob' && restoredInfo.size > 0);
const restoredOpacity = await page.evaluate(() => document.documentElement.style.getPropertyValue('--bg-opacity'));
check('恢复背景后仍应用已保存的不透明度', restoredOpacity === '0.55', restoredOpacity);

await clickBtn('移除背景');
const removed = await waitFor(() => page.evaluate(() => document.documentElement.getAttribute('data-has-bg') === 'false'), 4000);
check('移除背景后背景层隐藏并回到默认背景', !!removed && (await page.evaluate(() => document.documentElement.style.getPropertyValue('--bg-opacity'))) === '0');
check('移除后本机 IndexedDB 不再保留背景 Blob', (await idbGetKeyInfo('bg-image')) === null);
const assetAfterRemove = await readOpfs('assets/background.jpg');
check('移除后数据文件夹中的背景图备份同步删除', assetAfterRemove === null);

// ============ 10. 断开连接（不删除磁盘文件） ============
await clickBtn('断开连接');
const confirmBtn = await page.evaluate(() => {
  const b = [...document.querySelectorAll('.modal-foot button')].find((e) => e.textContent.trim() === '断开连接');
  b?.click();
  return !!b;
});
check('断开连接需要二次确认', confirmBtn);
const disconnected = await waitFor(
  () => page.evaluate(() => !!document.querySelector('#local-folder-card') && document.querySelector('#local-folder-card').textContent.includes('选择数据文件夹')),
  4000
);
check('断开后回到未连接状态并移除句柄', !!disconnected && (await idbGetKeyInfo('fs-dir-handle')) === null);
const mainStill = await readOpfs('study-plan-data.json');
check('断开连接不会删除文件夹中的 JSON 文件', !!mainStill && mainStill.text.includes('文件里的新集合') === false && mainStill.text.includes('文件夹里的新集合'));

// ============ 11. 不支持 API 的浏览器（移动端/其他浏览器）降级提示 ============
const page2 = await browser.newPage();
const errs2 = [];
page2.on('pageerror', (e) => errs2.push(e.message));
await page2.evaluateOnNewDocument(() => {
  try {
    Object.defineProperty(window, 'showDirectoryPicker', { configurable: true, value: undefined });
  } catch {}
});
await page2.goto(BASE + '/#/settings', { waitUntil: 'networkidle2' });
await sleep(1000);
const fallback = await page2.evaluate(() => {
  const card = document.querySelector('#local-folder-card');
  const text = card?.textContent || '';
  return {
    unsupported: text.includes('当前浏览器不支持自动写入本地文件夹'),
    hasPickBtn: !!card && [...card.querySelectorAll('button')].some((b) => b.textContent.includes('选择数据文件夹')),
    hasData: !!document.querySelector('.page-title'),
    title: document.querySelector('.page-title')?.textContent?.trim()
  };
});
check('不支持文件夹 API 时展示降级说明且不出现无效按钮', fallback.unsupported && !fallback.hasPickBtn && fallback.hasData, JSON.stringify(fallback));
check('降级页面数据仍从浏览器本地正常加载', fallback.title === '设置' && errs2.length === 0, errs2.join(' | '));
await page2.close();

check('测试期间无控制台/页面异常', errs.length === 0, errs.join(' | '));

await browser.close();
const pass = results.filter(Boolean).length;
console.log(`\n结果：${pass} 通过 / ${results.length - pass} 失败`);
process.exit(pass === results.length ? 0 : 1);
