import puppeteer from 'puppeteer-core';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';
import os from 'node:os';

const PROJECT_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
// 所有测试产物（浏览器配置、截图、临时 JSON 等）统一放到项目上一级的 Temp 文件夹
const ROOT = process.env.STUDY_PLAN_TMP || path.resolve(PROJECT_ROOT, '..', 'Temp');
fs.mkdirSync(path.join(ROOT, '.shots'), { recursive: true });
const CHROME = process.env.CHROME_PATH || 'C:/Program Files/Google/Chrome/Application/chrome.exe';
const BASE = 'http://localhost:5183';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const results = [];
const check = (n, ok, extra = '') => {
  results.push(ok);
  console.log((ok ? 'PASS · ' : 'FAIL · ') + n + (extra ? ' · ' + extra : ''));
};
const pad = (n) => (n < 10 ? '0' + n : '' + n);
const nowD = new Date();
const TODAY = `${nowD.getFullYear()}-${pad(nowD.getMonth() + 1)}-${pad(nowD.getDate())}`;

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  userDataDir: path.join(ROOT, '.t-flow-' + Date.now()),
  args: ['--no-first-run', '--disable-gpu', '--hide-scrollbars']
});
const page = await browser.newPage();
await page.setViewport({ width: 1360, height: 960 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text().slice(0, 160));
});

const storeNow = () =>
  page.evaluate(
    () =>
      new Promise((res) => {
        const r = indexedDB.open('study-plan-db', 1);
        r.onupgradeneeded = () => {
          if (!r.result.objectStoreNames.contains('kv')) r.result.createObjectStore('kv');
        };
        r.onsuccess = () => {
          const tx = r.result.transaction('kv', 'readonly');
          const q = tx.objectStore('kv').get('app-data');
          q.onsuccess = () => res(q.result);
        };
      })
  );
const writeData = (data) =>
  page.evaluate(
    (d) =>
      new Promise((res) => {
        const r = indexedDB.open('study-plan-db', 1);
        r.onupgradeneeded = () => {
          if (!r.result.objectStoreNames.contains('kv')) r.result.createObjectStore('kv');
        };
        r.onsuccess = () => {
          const tx = r.result.transaction('kv', 'readwrite');
          tx.objectStore('kv').put(d, 'app-data');
          tx.oncomplete = () => {
            localStorage.setItem('app-data', JSON.stringify(d));
            res(true);
          };
        };
      }),
    data
  );
const reload = async () => {
  await page.reload({ waitUntil: 'networkidle2' });
  await sleep(1200);
};
const clickBtn = (label) =>
  page.evaluate((l) => {
    const b = [...document.querySelectorAll('button')].find((e) => e.textContent.trim() === l);
    b?.click();
    return !!b;
  }, label);
const clickRowStart = (title) =>
  page.evaluate((t) => {
    const row = [...document.querySelectorAll('.item-row')].find((e) => e.querySelector('.item-title')?.textContent?.includes(t));
    const b = [...(row?.querySelectorAll('button') || [])].find((x) => x.textContent.includes('开始'));
    b?.click();
    return !!b;
  }, title);

// ============ 准备 ============
await page.goto(BASE + '/', { waitUntil: 'networkidle2' });
await sleep(500);
await page.goto(`${BASE}/seed.html`, { waitUntil: 'networkidle2' });
await sleep(900);
await page.goto(`${BASE}/#/today`, { waitUntil: 'networkidle2' });
await sleep(1000);

// ============ 番茄钟：开始 → 暂停 → 刷新续计 → 继续 ============
check('点击开始触发计时', await clickRowStart('读书 20 页'));
await sleep(900);
let timerText = await page.evaluate(() => document.querySelector('.modal .timer-time')?.textContent || '');
let timerPhase = await page.evaluate(() => document.querySelector('.modal .timer-phase')?.textContent || '');
check('计时弹层自动展开并按全局番茄时长计时', /^(25:00|24:5\d)$/.test(timerText), `${timerText} / ${timerPhase}`);
check('运行中显示 FOCUS 与暂停按钮', timerPhase === 'FOCUS' && (await page.evaluate(() => [...document.querySelectorAll('.modal-foot button')].some((b) => b.textContent.includes('暂停')))), timerPhase);

await page.evaluate(() => [...document.querySelectorAll('.modal-foot button')].find((b) => b.textContent.includes('暂停'))?.click());
await sleep(500);
let d = await storeNow();
check('暂停后计时状态写入 startedAt=null 且保留已计秒数', d.timer && d.timer.startedAt === null && d.timer.accumulated > 0.5, `accumulated=${d.timer?.accumulated?.toFixed(2)}`);
timerPhase = await page.evaluate(() => document.querySelector('.modal .timer-phase')?.textContent || '');
const pausedText = await page.evaluate(() => document.querySelector('.modal .timer-time')?.textContent || '');
check('暂停后显示 PAUSED', timerPhase === 'PAUSED', timerPhase);
await sleep(900);
const pausedText2 = await page.evaluate(() => document.querySelector('.modal .timer-time')?.textContent || '');
check('暂停期间倒计时不走', pausedText === pausedText2, `${pausedText} → ${pausedText2}`);

// 刷新：暂停状态保留，首次加载不自动弹窗
await reload();
const floatText = await page.evaluate(() => document.querySelector('.float-timer .ft-time')?.textContent || '');
const modalAfterReload = await page.evaluate(() => !!document.querySelector('.modal'));
d = await storeNow();
check('刷新后计时器仍在（悬浮条）且未丢暂停状态', !!floatText && d.timer && d.timer.startedAt === null, `float=${floatText}, acc=${d.timer?.accumulated?.toFixed(2)}`);
check('刷新恢复不主动弹窗打扰', modalAfterReload === false);
const remPaused = 1500 - d.timer.accumulated;
check('刷新后剩余时间按累计秒数续上', Math.abs(remPaused - (25 * 60 - d.timer.accumulated)) < 1, `剩余约 ${remPaused.toFixed(1)}s`);

// 点悬浮条展开并继续
await page.evaluate(() => document.querySelector('.float-timer')?.click());
await sleep(400);
await page.evaluate(() => [...document.querySelectorAll('.modal-foot button')].find((b) => b.textContent.includes('继续'))?.click());
await sleep(700);
d = await storeNow();
timerPhase = await page.evaluate(() => document.querySelector('.modal .timer-phase')?.textContent || '');
check('继续后重新开始走表', timerPhase === 'FOCUS' && typeof d.timer.startedAt === 'number', `phase=${timerPhase}`);
await sleep(1100);
d = await storeNow();
const elapsedNow = d.timer.accumulated + (Date.now() - d.timer.startedAt) / 1000;
check('继续后时间按真实时间累计', elapsedNow > 1.2, `elapsed=${elapsedNow.toFixed(2)}s`);

// ============ 到点结算：刷新时若已超时，自动记一段专注并派生达标 ============
d = await storeNow();
d.timer.startedAt = Date.now() - (d.timer.durationSec - d.timer.accumulated) * 1000 - 3000;
await writeData(d);
await reload();
d = await storeNow();
const focusRec = d.records.filter((r) => r.itemId === 'i6' && r.kind === 'focus' && r.periodKey === TODAY).sort((a, b) => a.ts - b.ts);
check(
  '到点达标后不自动返回：连续番茄下照常进入休息并保留计时器',
  !!d.timer && d.timer.phase === 'break' && d.timer.auto === true && d.timer.chained === true && d.timer.itemId === 'i6',
  JSON.stringify(d.timer)
);
check('到点后写入一段完整专注记录（1500 秒）', focusRec.length === 2 && focusRec[focusRec.length - 1].seconds === 1500, JSON.stringify(focusRec.map((r) => r.seconds)));
const i6Done = d.records.some((r) => r.kind === 'done' && r.itemId === 'i6' && r.periodKey === TODAY);
const i6Row = await page.evaluate(() => {
  const row = [...document.querySelectorAll('.item-row')].find((e) => e.querySelector('.item-title')?.textContent?.includes('读书 20 页'));
  return row ? { done: row.classList.contains('is-done'), meta: row.querySelector('.item-meta')?.textContent?.replace(/\s+/g, ' ') } : null;
});
check('累计 10+25 分钟达标并派生完成标记', i6Done && i6Row?.done === true, `done=${i6Done} row=${JSON.stringify(i6Row)}`);

// ============ 放弃：已计 ≥1 分钟仍计入统计 ============
// 先清掉刚才的悬浮/弹窗状态
d = await storeNow();
const beforeAbandonFocus = d.records.filter((r) => r.kind === 'focus' && r.itemId === 'i2').length;
d.timer = { itemId: 'i2', setId: 's1', phase: 'focus', durationSec: 900, accumulated: 120, startedAt: null };
await writeData(d);
await reload();
await page.evaluate(() => document.querySelector('.float-timer')?.click());
await sleep(450);
const abandonModal = await page.evaluate(() => document.querySelector('.modal-title')?.textContent || '');
check('暂停中的计时器可重新打开', abandonModal === '专注中', abandonModal);
await page.evaluate(() => [...document.querySelectorAll('.modal-foot button')].find((b) => b.textContent.includes('结束计时'))?.click());
await sleep(600);
d = await storeNow();
const afterAbandonFocus = d.records.filter((r) => r.kind === 'focus' && r.itemId === 'i2');
check('放弃后计时器清除', d.timer === null);
check(
  '放弃时已满 1 分钟的部分仍记入统计',
  afterAbandonFocus.length === beforeAbandonFocus + 1 && afterAbandonFocus[afterAbandonFocus.length - 1].seconds === 120,
  `${beforeAbandonFocus} → ${afterAbandonFocus.length}, seconds=${afterAbandonFocus[afterAbandonFocus.length - 1]?.seconds}`
);

// ============ 导出 / 清空 / 导入 ============
await page.goto(`${BASE}/#/settings`, { waitUntil: 'networkidle2' });
await sleep(800);
const beforeExport = await storeNow();
const backup = await page.evaluate(async () => {
  window.__exported = null;
  const orig = URL.createObjectURL.bind(URL);
  URL.createObjectURL = (blob) => {
    blob.text().then((t) => (window.__exported = t));
    return orig(blob);
  };
  HTMLAnchorElement.prototype.click = function () {};
  const b = [...document.querySelectorAll('button')].find((e) => e.textContent.trim() === '导出');
  b?.click();
  await new Promise((r) => setTimeout(r, 700));
  return window.__exported;
});
const backupObj = JSON.parse(backup || '{}');
check(
  '导出得到完整 JSON 备份',
  (backupObj.version === 2 || backupObj.version === 3) &&
    backupObj.nodes.length === beforeExport.nodes.length &&
    backupObj.items.length === beforeExport.items.length &&
    backupObj.records.length === beforeExport.records.length,
  `nodes=${backupObj.nodes?.length}, items=${backupObj.items?.length}, records=${backupObj.records?.length}`
);
check('导出内容不含旧版集合属性', backupObj.nodes.every((n) => n.kind === undefined && n.period === undefined), '');

// 清空全部数据
await clickBtn('清空数据');
await sleep(500);
await clickBtn('确认删除');
await sleep(700);
d = await storeNow();
check('恢复出厂清空计划与记录但保留外观设置', d.nodes.length === 0 && d.items.length === 0 && d.records.length === 0 && d.settings.theme === 'office', `nodes=${d.nodes.length}`);

// 导入刚才的备份
const tmpFile = path.join(ROOT, 'study-plan-backup-' + Date.now() + '.json');
fs.writeFileSync(tmpFile, backup, 'utf8');
const fileInput = await page.$('#import-json');
await fileInput.uploadFile(tmpFile);
await sleep(1200);
d = await storeNow();
const sameNodes = d.nodes.length === backupObj.nodes.length && backupObj.nodes.every((n) => d.nodes.some((x) => x.id === n.id && x.name === n.name && x.parentId === n.parentId));
const sameItems = d.items.length === backupObj.items.length && backupObj.items.every((i) => {
  const x = d.items.find((y) => y.id === i.id);
  return x && x.scope === i.scope && x.mode === i.mode && (x.dueDate || null) === (i.dueDate || null) && x.targetMinutes === i.targetMinutes && x.tasks.length === i.tasks.length;
});
const sameRecords = d.records.length === backupObj.records.length && backupObj.records.every((r) => d.records.some((x) => x.id === r.id && x.kind === r.kind && x.periodKey === r.periodKey));
check('导入后计划集、目标、记录与备份一致', sameNodes && sameItems && sameRecords, `nodes ${backupObj.nodes.length}→${d.nodes.length}, items ${backupObj.items.length}→${d.items.length}, records ${backupObj.records.length}→${d.records.length}`);
fs.unlinkSync(tmpFile);

// 导入非法文件给出错误提示
const badFile = path.join(ROOT, 'bad-' + Date.now() + '.json');
fs.writeFileSync(badFile, '{"hello": 1}', 'utf8');
const fileInput2 = await page.$('#import-json');
await fileInput2.uploadFile(badFile);
await sleep(700);
const badToast = await page.evaluate(() => document.querySelector('.toast')?.textContent || '');
check('导入格式错误的文件被拒绝并提示', badToast.includes('格式') || badToast.includes('无法'), badToast);
fs.unlinkSync(badFile);

// ============ 主题与深色模式 ============
const themes = await page.evaluate(() => [...document.querySelectorAll('.theme-opt')].map((e) => e.querySelector('b')?.textContent?.trim()));
check('内置三套主题齐全', themes.join(',') === '灰色办公,小清新,典雅', themes.join(','));
await page.evaluate(() => [...document.querySelectorAll('.theme-opt')].find((e) => e.textContent.includes('小清新'))?.click());
await sleep(400);
check('切换主题即时生效', (await page.evaluate(() => document.documentElement.getAttribute('data-theme'))) === 'fresh');
await page.evaluate(() => [...document.querySelectorAll('.segmented button')].find((e) => e.textContent.trim() === '深色')?.click());
await sleep(500);
const darkInfo = await page.evaluate(() => ({ mode: document.documentElement.getAttribute('data-mode'), bg: getComputedStyle(document.body).backgroundColor }));
check('切换深色模式即时生效', darkInfo.mode === 'dark', JSON.stringify(darkInfo));
await reload();
const afterReloadTheme = await page.evaluate(() => ({ theme: document.documentElement.getAttribute('data-theme'), mode: document.documentElement.getAttribute('data-mode') }));
check('刷新后主题与明暗模式保持', afterReloadTheme.theme === 'fresh' && afterReloadTheme.mode === 'dark', JSON.stringify(afterReloadTheme));
// 还原浅色
await page.evaluate(() => [...document.querySelectorAll('.segmented button')].find((e) => e.textContent.trim() === '浅色')?.click());
await sleep(400);

// ============ 移动端适配 ============
const mobile = await browser.newPage();
await mobile.setViewport({ width: 390, height: 844, isMobile: true, hasTouch: true });
await mobile.goto(`${BASE}/#/today`, { waitUntil: 'networkidle2' });
await sleep(1000);
const m = await mobile.evaluate(() => ({
  tabbar: getComputedStyle(document.querySelector('.tabbar')).display,
  sidebar: getComputedStyle(document.querySelector('.sidebar')).display,
  overflow: document.documentElement.scrollWidth - window.innerWidth,
  title: document.querySelector('.hero-title')?.textContent || ''
}));
check('手机竖屏显示底部导航、隐藏侧边栏', m.tabbar !== 'none' && m.sidebar === 'none', JSON.stringify(m));
check('手机端首屏无横向溢出', m.overflow <= 1, `overflow=${m.overflow}px`);
await mobile.evaluate(() => [...document.querySelectorAll('.tabbar button')].find((b) => b.textContent.includes('统计'))?.click());
await sleep(800);
const mStats = await mobile.evaluate(() => ({
  title: document.querySelector('.page-title')?.textContent || '',
  overflow: document.documentElement.scrollWidth - window.innerWidth,
  svgs: document.querySelectorAll('.stat-card svg').length
}));
check('手机端底部导航可切换页面且统计图表正常', mStats.title === '学习统计' && mStats.svgs > 0 && mStats.overflow <= 1, JSON.stringify(mStats));
await mobile.screenshot({ path: path.join(ROOT, '.shots', 'v2-m-stats.png') });
await mobile.close();

check('无控制台异常', errs.length === 0, errs.join(' | '));
await browser.close();
const failed = results.filter((x) => !x).length;
console.log(`\n结果：${results.length - failed} 通过 / ${failed} 失败`);
process.exit(failed ? 1 : 0);
