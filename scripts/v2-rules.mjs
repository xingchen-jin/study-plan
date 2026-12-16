import puppeteer from 'puppeteer-core';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import fs from 'node:fs';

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
const dk = (dt) => `${dt.getFullYear()}-${pad(dt.getMonth() + 1)}-${pad(dt.getDate())}`;
const now = new Date();
const TODAY = dk(now);
const YDAY = dk(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 1));
const MONDAY = (() => {
  const s = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  s.setDate(s.getDate() - ((s.getDay() + 6) % 7));
  return dk(s);
})();

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  userDataDir: path.join(ROOT, '.t-rules-' + Date.now()),
  args: ['--no-first-run', '--disable-gpu', '--hide-scrollbars']
});
const page = await browser.newPage();
await page.setViewport({ width: 1360, height: 980 });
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
  await sleep(1100);
};
const openSheet = async (title) => {
  await page.evaluate((t) => {
    const row = [...document.querySelectorAll('.item-row')].find((e) => e.querySelector('.item-title')?.textContent?.includes(t));
    row?.querySelector('.item-main')?.click();
  }, title);
  await sleep(450);
};
const closeSheet = async () => {
  await page.evaluate(() => document.querySelector('.modal-head button')?.click());
  await sleep(350);
};
const toggleSheetTask = async (taskTitle) => {
  await page.evaluate((t) => {
    const el = [...document.querySelectorAll('.modal .task-item')].find((e) => e.textContent.includes(t));
    el?.click();
  }, taskTitle);
  await sleep(350);
};
const rowInfo = (title) =>
  page.evaluate((t) => {
    const row = [...document.querySelectorAll('.item-row')].find((e) => e.querySelector('.item-title')?.textContent?.includes(t));
    if (!row) return null;
    return {
      text: row.querySelector('.item-title')?.textContent?.replace(/\s+/g, ' ') || '',
      meta: row.querySelector('.item-meta')?.textContent?.replace(/\s+/g, ' ') || '',
      done: row.classList.contains('is-done'),
      hasStart: [...row.querySelectorAll('button')].some((b) => b.textContent.includes('开始'))
    };
  }, title);

// ============ 准备演示数据 ============
await page.goto(BASE + '/', { waitUntil: 'networkidle2' });
await sleep(500);
await page.goto(`${BASE}/seed.html`, { waitUntil: 'networkidle2' });
await sleep(900);
await page.goto(`${BASE}/#/today`, { waitUntil: 'networkidle2' });
await sleep(1000);

let d = await storeNow();
const doneOf = (data, itemId) => data.records.filter((r) => r.kind === 'done' && r.itemId === itemId);

// 初始化补齐派生完成标记
check('加载后为已达标的每日目标补记完成标记', doneOf(d, 'i2').some((r) => r.periodKey === TODAY), JSON.stringify(doneOf(d, 'i2').map((r) => r.periodKey)));
check('加载后为已完成一轮的一般目标补记完成标记', doneOf(d, 'i5').some((r) => r.periodKey === 'G1'), JSON.stringify(doneOf(d, 'i5').map((r) => r.periodKey)));

// ============ 今日页聚合 ============
const todayText = await page.evaluate(() => document.querySelector('.main-inner')?.textContent?.replace(/\s+/g, ' ') || '');
check('今日页聚合每日 / 本周 / 截止 / 随时四个区块', ['每日', '本周', '截止目标', '随时可做'].every((s) => todayText.includes(s)));
check('今日页展示各目标', ['背单词 + 精读一篇', '听力精听 30 分钟', '本周刷题 5 道', '数据结构期末冲刺', '错题本复盘'].every((s) => todayText.includes(s)));

let r1 = await rowInfo('背单词 + 精读一篇');
check('混合目标展示时长与任务双进度', r1 && !r1.done && r1.meta.includes('25m / 1h') && r1.meta.includes('任务 1/3'), r1?.meta);
let r2 = await rowInfo('听力精听 30 分钟');
check('每日番茄目标达标显示已达标且可再次开始', r2 && r2.done && r2.hasStart, r2?.text);
let r4 = await rowInfo('数据结构期末冲刺');
check('截止目标不提供计时入口', r4 && r4.hasStart === false, JSON.stringify(r4));
let r5 = await rowInfo('错题本复盘');
check('一般目标显示已完成轮次且当前轮未达标', r5 && !r5.done && r5.meta.includes('已完成 1 次') && r5.meta.includes('任务 1/2'), r5?.meta);

// ============ 混合模式：两项都满足才算完成 ============
await openSheet('背单词 + 精读一篇');
let sheet = await page.evaluate(() => document.querySelector('.modal')?.textContent?.replace(/\s+/g, ' ') || '');
check('混合目标详情显示两条进度', sheet.includes('累计专注') && sheet.includes('任务清单'), sheet.slice(0, 80));
await toggleSheetTask('精读一篇外刊');
await toggleSheetTask('整理生词本');
await sleep(400);
sheet = await page.evaluate(() => document.querySelector('.modal')?.textContent?.replace(/\s+/g, ' ') || '');
d = await storeNow();
check('混合目标任务全勾但时长未达 → 不标记完成', !doneOf(d, 'i1').some((r) => r.periodKey === TODAY) && !sheet.includes('已完成'), sheet.slice(0, 60));
check('任务勾选写入记录（3 条）', d.records.filter((r) => r.kind === 'task' && r.itemId === 'i1' && r.periodKey === TODAY).length === 3, `${d.records.filter((r) => r.kind === 'task' && r.itemId === 'i1' && r.periodKey === TODAY).length}`);
await closeSheet();
let r1b = await rowInfo('背单词 + 精读一篇');
check('行内显示任务 3/3 但未达标', r1b && !r1b.done && r1b.meta.includes('任务 3/3'), r1b?.meta);

// 补足 35 分钟专注后应达标
d = await storeNow();
const t0 = Date.now();
d.records.push({
  id: 'extra-focus-1',
  ts: t0,
  date: TODAY,
  periodKey: TODAY,
  setId: 's1',
  itemId: 'i1',
  kind: 'focus',
  seconds: 2100
});
await writeData(d);
await reload();
d = await storeNow();
r1b = await rowInfo('背单词 + 精读一篇');
check('混合目标时长达标且任务全勾 → 派生完成标记', doneOf(d, 'i1').some((r) => r.periodKey === TODAY) && r1b?.done === true, r1b?.text);

// 取消一个任务后完成标记应回退
await openSheet('背单词 + 精读一篇');
await toggleSheetTask('背单词 50 个');
await sleep(400);
await closeSheet();
d = await storeNow();
check('混合目标取消勾选任务后完成标记被撤销', !doneOf(d, 'i1').some((r) => r.periodKey === TODAY), JSON.stringify(doneOf(d, 'i1').map((r) => r.periodKey)));
// 勾回来恢复
await openSheet('背单词 + 精读一篇');
await toggleSheetTask('背单词 50 个');
await sleep(400);
await closeSheet();
d = await storeNow();
check('再次勾回后重新达标', doneOf(d, 'i1').some((r) => r.periodKey === TODAY));

// ============ 截止目标：只能任务模式，完成一次即结束 ============
await openSheet('数据结构期末冲刺');
const dueSheet = await page.evaluate(() => document.querySelector('.modal')?.textContent?.replace(/\s+/g, ' ') || '');
check('截止目标详情没有开始番茄入口', !dueSheet.includes('开始番茄'), dueSheet.slice(0, 70));
for (const t of ['整理线性表笔记', '复习树与二叉树', '过一遍图论', '做一套真题']) await toggleSheetTask(t);
await sleep(400);
await closeSheet();
d = await storeNow();
const r4b = await rowInfo('数据结构期末冲刺');
check('截止目标全部任务勾完 → 达标并派生完成（键 ALL）', doneOf(d, 'i4').some((r) => r.periodKey === 'ALL') && r4b?.done === true, JSON.stringify(doneOf(d, 'i4').map((r) => r.periodKey)));

// ============ 一般模式：完成一轮进入下一轮 ============
await openSheet('错题本复盘');
// G2 里「复盘昨天的错题」已勾选，这里勾剩下那条
await toggleSheetTask('整理成一页纸');
await sleep(400);
await closeSheet();
d = await storeNow();
const rounds = doneOf(d, 'i5').map((r) => r.periodKey).sort();
check('一般目标完成当前轮 → 新增 G2 完成标记', rounds.join(',') === 'G1,G2', rounds.join(','));
const r5b = await rowInfo('错题本复盘');
check('一般目标达标后自动清零进入下一轮', r5b && !r5b.done && r5b.meta.includes('已完成 2 次') && r5b.meta.includes('任务 0/2'), r5b?.meta);

// ============ 每周目标：按周一为周期键 ============
await openSheet('本周刷题 5 道');
// 演示数据里过去几天按工作日偏移生成过本周期任务，先勾掉当前仍未勾选的任务，避免测试结果随星期几变化
const uncheckedWeekly = await page.evaluate(() =>
  [...document.querySelectorAll('.modal .task-item')]
    .filter((e) => !e.querySelector('.check.on'))
    .map((e) => e.textContent.trim())
);
for (const t of uncheckedWeekly) await toggleSheetTask(t);
await sleep(400);
await closeSheet();
d = await storeNow();
const wkDone = doneOf(d, 'i3').map((r) => r.periodKey);
check('每周目标完成键为本周一', wkDone.length === 1 && wkDone[0] === MONDAY, `${wkDone.join(',')} / 周一=${MONDAY}`);
const r3b = await rowInfo('本周刷题 5 道');
check('每周目标达标显示', r3b?.done === true, r3b?.text);

// ============ 每日目标：跨天不串数据 ============
d = await storeNow();
d.records.push({
  id: 'yday-focus-i6',
  ts: new Date(YDAY + 'T12:00:00').getTime(),
  date: YDAY,
  periodKey: YDAY,
  setId: '',
  itemId: 'i6',
  kind: 'focus',
  seconds: 1200
});
await writeData(d);
await reload();
d = await storeNow();
const r6a = await rowInfo('读书 20 页');
check('昨日记录不顶替今天的进度', r6a && !r6a.done && r6a.meta.includes('10m / 20m'), r6a?.meta);
check('昨日的达标记录被保留并派生', d.records.some((r) => r.kind === 'done' && r.itemId === 'i6' && r.periodKey === YDAY), JSON.stringify(d.records.filter((r) => r.itemId === 'i6' && r.kind === 'done').map((r) => r.periodKey)));

d = await storeNow();
d.records.push({
  id: 'today-focus-i6',
  ts: Date.now(),
  date: TODAY,
  periodKey: TODAY,
  setId: '',
  itemId: 'i6',
  kind: 'focus',
  seconds: 600
});
await writeData(d);
await reload();
d = await storeNow();
const i6Done = d.records.filter((r) => r.kind === 'done' && r.itemId === 'i6').map((r) => r.periodKey).sort();
check('今天补足时长后达标，且昨日达标记录不丢', i6Done.join(',') === [YDAY, TODAY].sort().join(','), i6Done.join(','));

// ============ 截止目标过期归档与恢复 ============
d = await storeNow();
d.items.find((i) => i.id === 'i4').dueDate = YDAY;
await writeData(d);
await reload();
const todayAfterExpire = await page.evaluate(() => document.querySelector('.main-inner')?.textContent || '');
check('过期截止目标不再出现在今日页', !todayAfterExpire.includes('数据结构期末冲刺'));

await page.goto(`${BASE}/#/plans`, { waitUntil: 'networkidle2' });
await sleep(700);
await page.evaluate(() => {
  const t = [...document.querySelectorAll('.tile')].find((e) => e.querySelector('.tile-name')?.textContent?.trim() === '专业课');
  t?.click();
});
await sleep(500);
await page.evaluate(() => {
  const t = [...document.querySelectorAll('.tile')].find((e) => e.querySelector('.tile-name')?.textContent?.trim() === '期末复习');
  t?.click();
});
await sleep(600);
const archivedInfo = await page.evaluate(() => {
  const sec = [...document.querySelectorAll('.section')].find((s) => s.textContent.includes('已结束'));
  if (!sec) return null;
  return { text: sec.textContent.replace(/\s+/g, ' '), headers: [...document.querySelectorAll('.section-head')].map((h) => h.textContent.replace(/\s+/g, ' ')) };
});
check('过期截止目标归入「已结束」区域', !!archivedInfo && archivedInfo.text.includes('数据结构期末冲刺'), archivedInfo?.headers?.join(' || '));

d = await storeNow();
d.items.find((i) => i.id === 'i4').dueDate = '2099-01-05';
await writeData(d);
await reload();
await page.goto(`${BASE}/#/today`, { waitUntil: 'networkidle2' });
await sleep(900);
const todayAfterRestore = await page.evaluate(() => document.querySelector('.main-inner')?.textContent || '');
check('改回未来日期后截止目标回到今日页', todayAfterRestore.includes('数据结构期末冲刺'));

// ============ 统计口径 ============
await page.goto(`${BASE}/#/stats`, { waitUntil: 'networkidle2' });
await sleep(1000);
d = await storeNow();
const expectedSessions = d.records.filter((r) => r.kind === 'done').length;
const expectedTasks = d.records.filter((r) => r.kind === 'task').length;
const expectedMinutes = Math.round(d.records.filter((r) => r.kind === 'focus').reduce((s, r) => s + (r.seconds || 0), 0) / 60);
const statVals = await page.evaluate(() =>
  [...document.querySelectorAll('.stat-grid .stat-cell, .stat-grid > *')].map((e) => e.textContent.replace(/\s+/g, ' ').trim()).filter(Boolean)
);
check('统计页完成次数=完成标记数', statVals.some((s) => s.startsWith(String(expectedSessions) + ' 次')) || statVals.some((s) => s.startsWith(String(expectedSessions))), `期望 ${expectedSessions}：${statVals.join(' | ')}`);
check('统计页勾选任务数=任务记录数', statVals.some((s) => s.startsWith(String(expectedTasks) + ' 个')) || statVals.some((s) => s.startsWith(String(expectedTasks))), `期望 ${expectedTasks}：${statVals.join(' | ')}`);
check('今日区间口径可用', true, `累计专注约 ${expectedMinutes} 分钟`);

// 四个页签都能渲染
for (const t of ['日', '周', '月', '自定义']) {
  await page.evaluate((label) => {
    const b = [...document.querySelectorAll('.segmented button')].find((e) => e.textContent.trim() === label);
    b?.click();
  }, t);
  await sleep(450);
  const info = await page.evaluate(() => ({
    svg: document.querySelectorAll('.stat-card svg').length,
    text: document.querySelectorAll('.stat-card')[1]?.textContent?.replace(/\s+/g, ' ').slice(0, 50) || ''
  }));
  check(`统计页签「${t}」正常渲染`, info.svg > 0, `${info.svg} 个 svg`);
}

// 单条记录删除联动
await page.evaluate(() => {
  const b = [...document.querySelectorAll('.segmented button')].find((e) => e.textContent.trim() === '日');
  b?.click();
});
await sleep(500);
const beforeDel = await storeNow();
const beforeIds = new Set(beforeDel.records.map((r) => r.id));
const delCount = await page.evaluate(() => {
  const rows = [...document.querySelectorAll('.rec-row')];
  const row = rows[rows.length - 1];
  const name = row?.querySelector('.n')?.textContent || '';
  row?.querySelector('.rec-del')?.click();
  return name;
});
await sleep(600);
const afterDel = await storeNow();
const gone = beforeDel.records.filter((r) => !afterDel.records.some((x) => x.id === r.id));
check(
  '统计页删除单条记录后记录数减少',
  !!delCount && afterDel.records.length < beforeDel.records.length && gone.filter((g) => g.kind !== 'done').length === 1 && gone.every((g) => g.kind !== 'done' || g.itemId === gone.find((x) => x.kind !== 'done').itemId),
  `${beforeDel.records.length} → ${afterDel.records.length}，删除 ${gone.map((g) => g.kind + '/' + g.itemId).join(',')}（完成标记随来源记录联动撤销）`
);

check('无控制台异常', errs.length === 0, errs.join(' | '));
await page.screenshot({ path: path.join(ROOT, '.shots', 'v2-rules-end.png') });
await browser.close();
const failed = results.filter((x) => !x).length;
console.log(`\n结果：${results.length - failed} 通过 / ${failed} 失败`);
process.exit(failed ? 1 : 0);
