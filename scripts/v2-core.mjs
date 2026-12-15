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

const browser = await puppeteer.launch({
  executablePath: CHROME,
  headless: 'new',
  userDataDir: path.join(ROOT, '.t-core-' + Date.now()),
  args: ['--no-first-run', '--disable-gpu', '--hide-scrollbars']
});
const page = await browser.newPage();
await page.setViewport({ width: 1360, height: 940 });
const errs = [];
page.on('pageerror', (e) => errs.push(e.message));
page.on('console', (m) => {
  if (m.type() === 'error' && !/Failed to load resource/.test(m.text())) errs.push('console: ' + m.text().slice(0, 160));
});

const store = () => page.evaluate(() => JSON.parse(localStorage.getItem('app-data') || '{}'));
const storeNow = () => page.evaluate(
  () =>
    new Promise((res) => {
      const r = indexedDB.open('study-plan-db', 1);
      r.onupgradeneeded = () => {
        if (!r.result.objectStoreNames.contains('kv')) r.result.createObjectStore('kv');
      };
      r.onsuccess = () => {
        const db = r.result;
        const tx = db.transaction('kv', 'readonly');
        const q = tx.objectStore('kv').get('app-data');
        q.onsuccess = () => res(q.result || JSON.parse(localStorage.getItem('app-data') || '{}'));
      };
    })
);
/** 直接写库（同时写 IndexedDB 与 localStorage 镜像） */
const writeData = (data) =>
  page.evaluate(
    (d) =>
      new Promise((res) => {
        const r = indexedDB.open('study-plan-db', 1);
        r.onupgradeneeded = () => {
          if (!r.result.objectStoreNames.contains('kv')) r.result.createObjectStore('kv');
        };
        r.onsuccess = () => {
          const db = r.result;
          const tx = db.transaction('kv', 'readwrite');
          tx.objectStore('kv').put(d, 'app-data');
          tx.oncomplete = () => {
            localStorage.setItem('app-data', JSON.stringify(d));
            res(true);
          };
        };
      }),
    data
  );
const setInput = (sel, val) =>
  page.evaluate(
    (s, v) => {
      const el = document.querySelector(s);
      if (!el) return false;
      const proto = el.tagName === 'TEXTAREA' ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
      Object.getOwnPropertyDescriptor(proto, 'value').set.call(el, v);
      el.dispatchEvent(new Event('input', { bubbles: true }));
      return true;
    },
    sel,
    val
  );
const clickModalOpt = (label) =>
  page.evaluate((l) => {
    const b = [...document.querySelectorAll('.modal .opt')].find((e) => e.querySelector('b')?.textContent?.trim() === l);
    b?.click();
    return !!b;
  }, label);
const clickModalBtn = (label) =>
  page.evaluate((l) => {
    const b = [...document.querySelectorAll('.modal-foot button')].find((e) => e.textContent.trim() === l);
    b?.click();
    return !!b;
  }, label);
const toolbar = () =>
  page.$$eval('.toolbar button', (els) => els.map((e) => e.textContent.trim()));
const openTile = (name) =>
  page.evaluate((n) => {
    const t = [...document.querySelectorAll('.tile')].find((e) => e.querySelector('.tile-name')?.textContent?.trim() === n);
    t?.click();
    return !!t;
  }, name);

// ============ 场景 1：v1 旧数据迁移（集合周期下推到计划元） ============
await page.goto(BASE + '/', { waitUntil: 'domcontentloaded' });
await sleep(600);
const NOW = Date.now();
const legacy = {
  version: 1,
  nodes: [
    { id: 'n1', parentId: null, kind: 'folder', name: '分组A', color: '#4a6fa5', icon: '📁', createdAt: NOW },
    { id: 'n2', parentId: 'n1', kind: 'set', name: '每日集', color: '#5b8c85', icon: '📘', createdAt: NOW, period: 'daily' },
    { id: 'n3', parentId: 'n1', kind: 'set', name: '截止集', color: '#c08552', icon: '📝', createdAt: NOW, dueDate: '2027-01-05' },
    { id: 'n4', parentId: null, kind: 'set', name: '无周期集', color: '#8a7fb5', icon: '📚', createdAt: NOW }
  ],
  items: [
    { id: 'a1', setId: 'n2', title: '旧每日目标', content: '', mode: 'timer', targetMinutes: 30, pomoMinutes: 0, tasks: [], order: 0, createdAt: NOW },
    { id: 'a2', setId: 'n3', title: '旧截止目标', content: '', mode: 'mixed', targetMinutes: 30, pomoMinutes: 0, tasks: [{ id: 't1', title: '旧任务' }], order: 0, createdAt: NOW },
    { id: 'a3', setId: 'n4', title: '旧无周期目标', content: '', mode: 'task', targetMinutes: 25, pomoMinutes: 0, tasks: [{ id: 't2', title: '随便做做' }], order: 0, createdAt: NOW }
  ],
  records: [
    { id: 'r1', ts: NOW, date: '2026-12-14', periodKey: '2026-12-14', setId: 'n2', itemId: 'a1', kind: 'focus', seconds: 600 }
  ],
  settings: { theme: 'office', mode: 'light', focusMinutes: 25, breakMinutes: 5, sound: true, notify: true, showCreatedAt: true },
  timer: null
};
await writeData(legacy);
await page.reload({ waitUntil: 'networkidle2' });
await sleep(1200);

let d = await store();
const a1 = d.items.find((i) => i.id === 'a1');
const a2 = d.items.find((i) => i.id === 'a2');
const a3 = d.items.find((i) => i.id === 'a3');
check('迁移后版本升到 v3', d.version === 3, `version=${d.version}`);
check('集合去掉 kind / period / dueDate', d.nodes.every((n) => n.kind === undefined && n.period === undefined && n.dueDate === undefined), Object.keys(d.nodes[0]).join(','));
check('每日集合下的目标继承「每日」', a1?.scope === 'daily', a1?.scope);
check('截止集合下的目标变成「截止」并带上日期', a2?.scope === 'due' && a2?.dueDate === '2027-01-05', `${a2?.scope}/${a2?.dueDate}`);
check('截止目标被强制为任务模式', a2?.mode === 'task', a2?.mode);
check('无周期集合下的目标归入「一般」', a3?.scope === 'general' && a3?.dueDate === null, a3?.scope);
check('历史记录保留', d.records.length === 1 && d.records[0].seconds === 600, `records=${d.records.length}`);
check('节点锁定内容类型：分组=node，叶子集合=item', d.nodes.find((n) => n.id === 'n1')?.childKind === 'node' && d.nodes.find((n) => n.id === 'n2')?.childKind === 'item', `${d.nodes.find((n) => n.id === 'n1')?.childKind}/${d.nodes.find((n) => n.id === 'n2')?.childKind}`);

// ============ 场景 2：树分层锁 + 编辑器校验（空白起步，全走 UI） ============
await writeData({ version: 2, nodes: [], items: [], records: [], settings: d.settings, timer: null });
await page.reload({ waitUntil: 'networkidle2' });
await sleep(800);
await page.goto(`${BASE}/#/plans`, { waitUntil: 'networkidle2' });
await sleep(700);

// 根层新建集合
await page.evaluate(() => [...document.querySelectorAll('.toolbar button')].find((e) => e.textContent.includes('新建集合'))?.click());
await sleep(400);
await setInput('input[placeholder="例：专业课"]', '课程A');
await clickModalBtn('保存');
await sleep(600);
d = await store();
const nodeA = d.nodes.find((n) => n.name === '课程A');
check('根层新建集合成功，无 kind 属性', !!nodeA && nodeA.parentId === null && nodeA.kind === undefined && typeof nodeA.createdAt === 'number', JSON.stringify(nodeA && nodeA.color));

// 进入课程A：空节点两类都能建
await openTile('课程A');
await sleep(500);
let tb = await toolbar();
check('空集合同时允许新建目标与集合', tb.some((t) => t.includes('新建目标')) && tb.some((t) => t.includes('新建集合')), tb.join('|'));

// 新建混合模式每日目标
await page.evaluate(() => [...document.querySelectorAll('.toolbar button')].find((e) => e.textContent.includes('新建目标'))?.click());
await sleep(400);
await setInput('input[placeholder="例：看完两节课并做完习题"]', '混合目标');
await clickModalOpt('混合');
await setInput('.modal input[type="number"]', '30');
await setInput('input[placeholder="输入任务后回车添加"]', '任务一');
await page.focus('input[placeholder="输入任务后回车添加"]');
await page.keyboard.press('Enter');
await sleep(200);
await setInput('input[placeholder="输入任务后回车添加"]', '任务二');
await page.focus('input[placeholder="输入任务后回车添加"]');
await page.keyboard.press('Enter');
await sleep(200);
await clickModalBtn('保存');
await sleep(700);
d = await store();
const mix = d.items.find((i) => i.title === '混合目标');
check('新建混合模式目标成功', !!mix && mix.scope === 'daily' && mix.mode === 'mixed' && mix.targetMinutes === 30, JSON.stringify(mix && { s: mix.scope, m: mix.mode, t: mix.targetMinutes }));
check('目标挂在课程A下', mix?.setId === nodeA?.id);
check('任务清单写入两条', mix?.tasks?.length === 2 && mix.tasks.every((t) => t.id && t.title), JSON.stringify(mix?.tasks?.map((t) => t.title)));

tb = await toolbar();
check('集合里放了目标后，不能再建子集合', !tb.some((t) => t.includes('新建集合')) && tb.some((t) => t.includes('新建目标')), tb.join('|'));

// 返回上一级
await page.evaluate(() => [...document.querySelectorAll('button')].find((e) => e.textContent.includes('返回上一级'))?.click());
await sleep(500);

// 建 课程B → 子集合 B1
await page.evaluate(() => [...document.querySelectorAll('.toolbar button')].find((e) => e.textContent.includes('新建集合'))?.click());
await sleep(400);
await setInput('input[placeholder="例：专业课"]', '课程B');
await clickModalBtn('保存');
await sleep(600);
await openTile('课程B');
await sleep(500);
await page.evaluate(() => [...document.querySelectorAll('.toolbar button')].find((e) => e.textContent.includes('新建集合'))?.click());
await sleep(400);
await setInput('input[placeholder="例：专业课"]', '课程B1');
await clickModalBtn('保存');
await sleep(600);
d = await store();
const nodeB = d.nodes.find((n) => n.name === '课程B');
const nodeB1 = d.nodes.find((n) => n.name === '课程B1');
check('集合可继续嵌套（多层）', nodeB1?.parentId === nodeB?.id && nodeB?.parentId === null, `${nodeB1?.parentId}`);
tb = await toolbar();
check('已含子集合的节点不能再建目标', !tb.some((t) => t.includes('新建目标')) && tb.some((t) => t.includes('新建集合')), tb.join('|'));
// 进入 B1，此时面包屑应为 全部 / 课程B / 课程B1
await openTile('课程B1');
await sleep(500);
const crumbText = await page.evaluate(() => (document.querySelector('.crumbs')?.textContent || '').replace(/\s+/g, ''));
check('面包屑显示完整层级', crumbText.includes('全部/课程B/课程B1'), crumbText);
await page.evaluate(() => [...document.querySelectorAll('.toolbar button')].find((e) => e.textContent.includes('新建目标'))?.click());
await sleep(400);
await setInput('input[placeholder="例：看完两节课并做完习题"]', '期末论文');
await clickModalOpt('截止日期');
await sleep(250);
const lockInfo = await page.evaluate(() =>
  [...document.querySelectorAll('.modal .opt')]
    .filter((e) => ['番茄钟', '任务', '混合'].includes(e.querySelector('b')?.textContent?.trim()))
    .map((e) => ({ label: e.querySelector('b').textContent.trim(), disabled: e.disabled }))
);
const timerOpt = lockInfo.find((x) => x.label === '番茄钟');
const mixedOpt = lockInfo.find((x) => x.label === '混合');
const taskOpt = lockInfo.find((x) => x.label === '任务');
check('截止类目标禁用番茄钟与混合模式', timerOpt?.disabled === true && mixedOpt?.disabled === true && taskOpt?.disabled === false, JSON.stringify(lockInfo));

// 不填日期直接保存
const beforeCount = d.items.length;
await clickModalBtn('保存');
await sleep(500);
d = await store();
const toast1 = await page.evaluate(() => document.querySelector('.toast')?.textContent || '');
check('截止类目标未填日期被拦截', d.items.length === beforeCount && !d.items.some((i) => i.title === '期末论文'), `toast=${toast1}`);
check('拦截时给出日期提示', toast1.includes('日期'), toast1);

// 填日期后保存
await setInput('.modal input[type="date"]', '2027-03-01');
await sleep(200);
await clickModalBtn('保存');
await sleep(600);
d = await store();
const dueItem = d.items.find((i) => i.title === '期末论文');
check('截止目标保存成功且日期正确', dueItem?.scope === 'due' && dueItem?.dueDate === '2027-03-01', JSON.stringify(dueItem && { s: dueItem.scope, d: dueItem.dueDate }));
check('截止目标模式被强制为任务', dueItem?.mode === 'task', dueItem?.mode);

// 一般模式 + 番茄钟
await page.evaluate(() => [...document.querySelectorAll('.toolbar button')].find((e) => e.textContent.includes('新建目标'))?.click());
await sleep(400);
await setInput('input[placeholder="例：看完两节课并做完习题"]', '随时练习');
await clickModalOpt('一般');
await sleep(250);
const timerEnabled = await page.evaluate(() => {
  const b = [...document.querySelectorAll('.modal .opt')].find((e) => e.querySelector('b')?.textContent?.trim() === '番茄钟');
  return b && !b.disabled;
});
check('一般模式允许选番茄钟', timerEnabled === true);
await clickModalOpt('番茄钟');
await clickModalBtn('保存');
await sleep(600);
d = await store();
const gen = d.items.find((i) => i.title === '随时练习');
check('一般模式目标保存成功', gen?.scope === 'general' && gen?.dueDate === null && gen?.mode === 'timer', JSON.stringify(gen && { s: gen.scope, m: gen.mode }));

// 行内复制 / 删除
const beforeDup = d.items.length;
await page.evaluate(() => {
  const row = [...document.querySelectorAll('.item-row')].find((e) => e.textContent.includes('随时练习'));
  row?.querySelector('[title="复制目标"]')?.click();
});
await sleep(500);
d = await store();
check('行内复制目标生成副本', d.items.length === beforeDup + 1 && d.items.some((i) => i.title === '随时练习 副本'), `items=${d.items.length}`);
await page.evaluate(() => {
  const row = [...document.querySelectorAll('.item-row')].find((e) => e.textContent.includes('随时练习 副本'));
  row?.querySelector('[title="删除目标"]')?.click();
});
await sleep(400);
await clickModalBtn('确认删除');
await sleep(500);
d = await store();
check('行内删除目标需二次确认后生效', d.items.length === beforeDup && !d.items.some((i) => i.title === '随时练习 副本'), `items=${d.items.length}`);

// 删除集合连带子集与目标：删 课程B（含 课程B1、期末论文、随时练习）
await page.evaluate(() => [...document.querySelectorAll('.crumbs button')].find((e) => e.textContent.trim() === '全部')?.click());
await sleep(500);
await page.evaluate(() => {
  const tile = [...document.querySelectorAll('.tile')].find((e) => e.querySelector('.tile-name')?.textContent?.trim() === '课程B');
  tile?.querySelector('.tile-more')?.click();
});
await sleep(300);
await page.evaluate(() => [...document.querySelectorAll('.menu button')].find((e) => e.textContent.trim() === '删除')?.click());
await sleep(400);
await clickModalBtn('确认删除');
await sleep(600);
d = await store();
check(
  '删除集合连带子集合、目标与记录',
  !d.nodes.some((n) => n.name === '课程B' || n.name === '课程B1') && !d.items.some((i) => i.title === '期末论文' || i.title === '随时练习') && d.items.some((i) => i.title === '混合目标'),
  `nodes=${d.nodes.length}, items=${d.items.length}`
);

check('无控制台异常', errs.length === 0, errs.join(' | '));
await page.screenshot({ path: path.join(ROOT, '.shots', 'v2-core-end.png') });
await browser.close();
const failed = results.filter((x) => !x).length;
console.log(`\n结果：${results.length - failed} 通过 / ${failed} 失败`);
process.exit(failed ? 1 : 0);
